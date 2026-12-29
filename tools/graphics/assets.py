"""Picture assets for the graphics pass: cut-out photos of named people and round badges (a game's options,
would-you-rather). memes.py calls these; results are cached in <bank>/people and <bank>/badges.
"""
from __future__ import annotations

import json
import subprocess
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
UA = {"User-Agent": "connie-graphics/0.1"}
GREEN, WHITE = (52, 199, 89), (255, 255, 255)
ACCENT = (17, 17, 17)   # badge fill and logo lettering: the pack's cues "accent", set by memes.py
EMOJI_FONT = "/System/Library/Fonts/Apple Color Emoji.ttc"


def person(bank: Path, name: str) -> Path | None:
    """Cut-out PNG of a named person from their Wikipedia lead photo, or None if there isn't one."""
    out = bank / "people" / f"{name.replace(' ', '_')}.png"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(name.replace(" ", "_"))
    try:
        info = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20).read())
        src = info.get("originalimage", {}).get("source")
        if not src or info.get("type") == "disambiguation":
            return None
        raw = out.with_suffix(".src" + Path(urllib.parse.urlparse(src).path).suffix.lower())
        raw.write_bytes(urllib.request.urlopen(urllib.request.Request(src, headers=UA), timeout=60).read())
    except Exception:
        return None
    r = subprocess.run([str(HERE / "cutout"), str(raw), str(out)], capture_output=True, text=True)
    return out if r.returncode == 0 and out.exists() else None


def emoji_png(ch: str, size: int = 160) -> Image.Image:
    """An emoji drawn with Apple Color Emoji (bitmap font: 160 px is its native size)."""
    font = ImageFont.truetype(EMOJI_FONT, 160)
    im = Image.new("RGBA", (200, 200), (0, 0, 0, 0))
    ImageDraw.Draw(im).text((100, 100), ch, font=font, embedded_color=True, anchor="mm")
    im = im.crop(im.getbbox())
    return im.resize((size, int(size * im.height / im.width)), Image.LANCZOS)


def badge(bank: Path, key: str, emoji: str = "", label: str = "", picture: Path | None = None,
          ring=WHITE, fill=None, d: int = 300) -> Path:
    """Round badge: a coloured disc with a white rim, an emoji or picture inside, optional label under it."""
    out = bank / "badges" / f"{key}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    fill = fill or ACCENT
    lab_h = 70 if label else 0
    im = Image.new("RGBA", (d, d + lab_h), (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    dr.ellipse([0, 0, d - 1, d - 1], fill=ring)
    dr.ellipse([12, 12, d - 13, d - 13], fill=fill)
    if picture:
        p = Image.open(picture).convert("RGBA")
        p.thumbnail((int(d * 0.66), int(d * 0.66)))
        im.alpha_composite(p, ((d - p.width) // 2, (d - p.height) // 2))
    elif emoji:
        e = emoji_png(emoji, int(d * 0.55))
        im.alpha_composite(e, ((d - e.width) // 2, (d - e.height) // 2))
    if label:
        f = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf", 48)
        dr.text((d // 2, d + 36), label, font=f, fill=WHITE, anchor="mm", stroke_width=5, stroke_fill=fill)
    im.save(out)
    return out


FACES = HERE.parent / "reframe" / "faces"


def logo(bank: Path, source: str, file: str) -> Path:
    """The pack's logo as its reels show it: accent lettering, white outline, transparent around it (cached as `file`)."""
    out = bank / file
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    from PIL import ImageChops, ImageFilter
    src = Image.open(bank / source).convert("RGB")   # the show's source logo, white strokes on colour
    m = src.convert("L").point(lambda v: max(0, min(255, (v - 150) * 255 // 90)))   # white strokes of the source
    outline = m.filter(ImageFilter.MaxFilter(17))
    im = Image.new("RGBA", src.size, WHITE + (0,))
    im.putalpha(outline)
    im.alpha_composite(Image.composite(Image.new("RGBA", src.size, ACCENT + (255,)), Image.new("RGBA", src.size, (0, 0, 0, 0)), m))
    im = im.crop(im.getbbox())
    im.save(out)
    return out


def _face(img: Path) -> dict | None:
    """Biggest face in an image, as fractions (x, y, w, h), via the reframe stage's Vision helper."""
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        Image.open(img).convert("RGB").save(Path(d) / "f.jpg")
        out = subprocess.run([str(FACES), d], capture_output=True, text=True).stdout
    for line in out.splitlines():
        if line.startswith("{"):
            fs = json.loads(line)["faces"]
            return max(fs, key=lambda f: f["w"] * f["h"]) if fs else None
    return None


def photo_card(bank: Path, name: str, w: int = 420, h: int = 525) -> Path | None:
    """Head-and-shoulders card (4:5) of a named person, cropped around the face in their photo: one the director sent,
    saved as people/<Name>.src.<ext>, wins over Wikipedia's."""
    out = bank / "cards" / f"{name.replace(' ', '_')}.jpg"
    if out.exists():
        return out
    src = next((bank / "people").glob(f"{name.replace(' ', '_')}.src.*"), None)
    if not src:
        if not person(bank, name):
            return None
        src = next((bank / "people").glob(f"{name.replace(' ', '_')}.src.*"))
    f = _face(src)
    im = Image.open(src).convert("RGB")
    W, H = im.size
    if f:
        cx, cy, fw = (f["x"] + f["w"] / 2) * W, (f["y"] + f["h"] / 2) * H, f["w"] * W
        cw = min(W, fw * 2.6)
        ch = min(H, cw * h / w)
        cw = ch * w / h
        x0 = max(0, min(W - cw, cx - cw / 2))
        y0 = max(0, min(H - ch, cy - ch * 0.4))
        im = im.crop((int(x0), int(y0), int(x0 + cw), int(y0 + ch)))
    out.parent.mkdir(parents=True, exist_ok=True)
    im.resize((w, h), Image.LANCZOS).save(out, quality=92)
    return out


def wiki_picture(bank: Path, title: str, w: int = 540, h: int = 480) -> Path | None:
    """The lead image of a Wikipedia page (song cover, show, race or brand logo) as an inset card, aspect kept.
    Logos and drawings (SVG or transparent) sit on a white card, as the show puts race logos."""
    out = bank / "pictures" / f"{title.replace(' ', '_').replace('/', '-')}.png"
    if out.exists():
        return out
    url = "https://en.wikipedia.org/api/rest_v1/page/summary/" + urllib.parse.quote(title.replace(" ", "_"))
    try:
        info = json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20).read())
    except Exception as e:
        print(f"  no Wikipedia page for {title!r}: {e}")
        return None
    orig = (info.get("originalimage") or {}).get("source", "")
    src = orig if orig and not orig.lower().endswith(".svg") else (info.get("thumbnail") or {}).get("source", "")
    if not src:
        print(f"  no picture on the Wikipedia page for {title!r}")
        return None
    if "/thumb/" in src:
        import re
        src = re.sub(r"/\d+px-", "/960px-", src)      # Wikimedia serves only its standard thumbnail widths
    import io
    try:
        im = Image.open(io.BytesIO(urllib.request.urlopen(urllib.request.Request(src, headers=UA), timeout=30).read()))
    except Exception as e:
        print(f"  couldn't download the picture for {title!r}: {e}")
        return None
    drawn = orig.lower().endswith(".svg") or im.mode in ("RGBA", "LA", "P")
    im = im.convert("RGBA")
    if drawn:
        pad = 28
        k = min((w - 2 * pad) / im.width, (h - 2 * pad) / im.height)
        im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
        card = Image.new("RGBA", (im.width + 2 * pad, im.height + 2 * pad), (0, 0, 0, 0))
        ImageDraw.Draw(card).rounded_rectangle([0, 0, card.width - 1, card.height - 1], radius=28, fill=WHITE + (255,))
        card.alpha_composite(im, (pad, pad))
        im = card
    else:
        k = min(w / im.width, h / im.height)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out)
    return out


def frame_head(bank: Path, key: str, video: Path, t: float, box: tuple[int, int, int, int]) -> Path:
    """A guest's head cut out of a source frame (box = region of the frame around them, in pixels)."""
    out = bank / "heads" / f"{key}.png"
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    raw = out.with_suffix(".frame.png")
    subprocess.run(["nice", "-n", "19", "ffmpeg", "-v", "error", "-y", "-threads", "2", "-ss", str(t), "-i", str(video),
                    "-frames:v", "1", "-vf", f"crop={box[2] - box[0]}:{box[3] - box[1]}:{box[0]}:{box[1]}", str(raw)], check=True)
    subprocess.run([str(HERE / "cutout"), str(raw), str(out)], capture_output=True, check=True)
    return out


RUSHMORE_SLOTS = [(282, 190, 122, 160), (395, 238, 98, 130), (488, 305, 88, 120), (622, 300, 102, 140)]  # on a 900-wide copy


def rushmore(bank: Path, key: str, heads: list[Path]) -> list[Path]:
    """Mount Rushmore re-carved: one image per pick, each adding the next head in stone over a president.
    heads are cut-out PNGs (person() or frame_head()). Three picks skip Roosevelt, the smallest face."""
    from PIL import ImageChops, ImageEnhance, ImageFilter, ImageOps
    base = bank / "classics-extra" / "rushmore.jpg"
    if not base.exists():
        base.parent.mkdir(parents=True, exist_ok=True)
        url = ("https://upload.wikimedia.org/wikipedia/commons/thumb/8/87/Mount_Rushmore_detail_view_%28100MP%29.jpg/"
               "1920px-Mount_Rushmore_detail_view_%28100MP%29.jpg")
        base.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read())
    R = Image.open(base).convert("RGBA")
    k = R.width / 900
    stones = []
    with_face = []
    for hp in heads:
        if _face(hp):
            with_face.append(hp)
        else:
            print(f"  rushmore: no face in {hp.name}, left out (a band or logo photo can't go in stone)")
    heads = with_face
    slots = RUSHMORE_SLOTS if len(heads) >= 4 else [s for i, s in enumerate(RUSHMORE_SLOTS) if i != 2]
    for hp, (x, y, w, h) in zip(heads, slots):
        im = Image.open(hp).convert("RGBA")
        f = _face(hp)
        if f:
            W, H = im.size
            cx, cy, s = (f["x"] + f["w"] / 2) * W, (f["y"] + f["h"] * 0.45) * H, f["w"] * W * 1.45
            im = im.crop((int(cx - s / 2), int(cy - s * 0.62), int(cx + s / 2), int(cy + s * 0.62)))
        size = (int(w * k), int(h * k))
        a = im.split()[3].resize(size, Image.LANCZOS)
        g = ImageEnhance.Contrast(ImageOps.grayscale(im.convert("RGB"))).enhance(1.2)
        g = ImageOps.colorize(g, (78, 70, 62), (240, 232, 218)).resize(size, Image.LANCZOS).convert("RGBA")
        m = Image.new("L", size, 0)
        ImageDraw.Draw(m).ellipse([size[0] * .08, size[1] * .04, size[0] * .92, size[1] * .96], fill=255)
        g.putalpha(ImageChops.multiply(m.filter(ImageFilter.GaussianBlur(size[0] * .05)), a))
        stones.append((g, (int(x * k - size[0] / 2), int(y * k - size[1] / 2))))
    outs = []
    for n in range(1, len(stones) + 1):
        o = R.copy()
        for g, pos in stones[:n]:
            o.alpha_composite(g, pos)
        p = bank / "rushmore" / f"{key}-{n}.jpg"
        p.parent.mkdir(parents=True, exist_ok=True)
        o.convert("RGB").save(p, quality=90)
        outs.append(p)
    return outs


def placeholder_card(out_dir: Path, text: str, w: int = 540, h: int = 480) -> Path:
    """Grey dashed card saying what the director should drop in ("Race photo of Sonya"), placed where that picture
    would go. It's for the draft only: the agent lists every one in its hand-over message."""
    out = out_dir / f"{''.join(c if c.isalnum() else '_' for c in text)[:60]}.png"
    if out.exists():
        return out
    im = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, w - 1, h - 1], radius=28, fill=(40, 40, 40, 215))
    dash, gap, inset = 22, 14, 14
    for x in range(inset + 20, w - inset - 20, dash + gap):
        for y in (inset, h - inset - 4):
            d.rectangle([x, y, min(x + dash, w - inset - 20), y + 4], fill=(255, 255, 255, 230))
    for y in range(inset + 20, h - inset - 20, dash + gap):
        for x in (inset, w - inset - 4):
            d.rectangle([x, y, x + 4, min(y + dash, h - inset - 20)], fill=(255, 255, 255, 230))
    small = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf", 34)
    big = ImageFont.truetype("/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf", 46)
    lines, line = [], ""
    for word in text.split():
        trial = f"{line} {word}".strip()
        if d.textlength(trial, font=big) > w - 90 and line:
            lines.append(line)
            line = word
        else:
            line = trial
    lines.append(line)
    block = 50 + 58 * len(lines)
    y = (h - block) / 2
    d.text((w / 2, y), "ADD", font=small, fill=(255, 205, 60, 255), anchor="mt")
    for k, ln in enumerate(lines):
        d.text((w / 2, y + 50 + 58 * k), ln, font=big, fill=(255, 255, 255, 255), anchor="mt")
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out)
    return out
