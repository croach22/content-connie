// Brand: the design prototype's page as it is (proto.css), one page per account (pack): logo, name and one line,
// colours and fonts, each caption style drawn over one of the pack's stills, and its logos and badges. Read-only
// over /api/packs; the styles saved from the editor on this Mac get their own entry in the list.
import { ChevronRight, Package, Palette } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import type { packs as packsFn } from "../../server/packs";
import { loadFontFromTextItem } from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";
import { go, mediaUrl } from "./projects/api";
import { EmptyState } from "./ui/empty-state";

type Pack = ReturnType<typeof packsFn>[number];
type Shadow = {
  color: string;
  opacity: number;
  blur: number;
  x: number;
  y: number;
};
// The render's caption look (tools/graphics/captions.settings.json, resolved for the pack).
type Cap = {
  font?: string;
  weight?: string;
  fill?: string;
  stroke?: string;
  stroke_px?: number;
  text_transform?: string;
  shadow?: Shadow;
  max_words?: number;
  max_chars?: number;
  host_closeup?: { fill?: string; stroke?: string } | null;
};
// A caption style saved from the editor's Captions tab (brand-guide.json).
type Saved = {
  id: string;
  name: string;
  whenToUse?: string;
  isDefault?: boolean;
  style?: {
    color?: string;
    fontFamily?: string;
    fontWeight?: string;
    textCase?: string;
    strokeColor?: string;
    strokeWidth?: number;
    shadowColor?: string;
    shadowOpacity?: number;
    shadowBlur?: number;
    shadowOffsetX?: number;
    shadowOffsetY?: number;
  };
};
// The page's words for the pack's own caption look, from its brand guide; still is a full path (server/packs.ts).
type CapCardWords = {
  name?: string;
  use?: string;
  still?: string | null;
  shape?: string;
  sample?: string;
  rules?: string[];
};
type Guide = {
  captionStyles?: Saved[];
  textStyles?: Saved[];
  colors?: { name: string; hex: string }[];
  captions?: CapCardWords;
};
type Look = {
  font?: string;
  weight?: string;
  fill?: string;
  stroke?: string;
  strokePx?: number;
  transform?: string;
  shadow?: Shadow;
};
type Style = {
  key: string;
  name: string;
  use?: string;
  isDefault?: boolean;
  look: Look;
  rules: string[];
  still?: string | null;
  shape?: string;
  sample?: string;
};

const WEIGHT: Record<string, string> = {
  "300": "Light",
  "400": "Regular",
  "500": "Medium",
  "600": "SemiBold",
  "700": "Bold",
  "800": "ExtraBold",
  "900": "Black",
};
const hexA = (hex: string, a: number) =>
  hex +
  Math.round(a * 255)
    .toString(16)
    .padStart(2, "0");

const fromSaved = (s: Saved): Style => {
  const x = s.style ?? {};
  return {
    key: s.id,
    name: s.name,
    use: s.whenToUse,
    isDefault: s.isDefault,
    look: {
      font: x.fontFamily,
      weight: x.fontWeight,
      fill: x.color,
      stroke: x.strokeColor,
      strokePx: x.strokeWidth,
      transform: x.textCase,
      shadow: x.shadowOpacity
        ? {
            color: x.shadowColor ?? "#000000",
            opacity: x.shadowOpacity,
            blur: x.shadowBlur ?? 0,
            x: x.shadowOffsetX ?? 0,
            y: x.shadowOffsetY ?? 0,
          }
        : undefined,
    },
    rules: [],
  };
};
// The pack's render look, with the rules its settings already state.
const fromRender = (c: Cap, w?: CapCardWords): Style => ({
  key: "render",
  name: w?.name ?? "Captions in a render",
  use: w?.use ?? "What Connie's captions step draws",
  still: w?.still,
  shape: w?.shape,
  sample: w?.sample,
  look: {
    font: c.font,
    weight: c.weight,
    fill: c.fill,
    stroke: c.stroke,
    strokePx: c.stroke_px,
    transform: c.text_transform,
    shadow: c.shadow,
  },
  rules:
    w?.rules ??
    ([
      c.max_words && `Up to ${c.max_words} words a page`,
      c.max_chars && `${c.max_chars} characters at most`,
      c.text_transform &&
        c.text_transform !== "none" &&
        `${c.text_transform[0].toUpperCase()}${c.text_transform.slice(1)}`,
      c.stroke_px
        ? `Outline ${c.stroke}`
        : c.shadow?.opacity
          ? "Soft shadow, no outline"
          : null,
      c.host_closeup?.fill &&
        `Host close-ups: ${c.host_closeup.fill}${c.host_closeup.stroke ? ` with a ${c.host_closeup.stroke} outline` : ""}`,
    ].filter(Boolean) as string[]),
});

const useFont = (font?: string, weight?: string) => {
  const [ready, setReady] = useState(!font);
  useEffect(() => {
    if (!font) return setReady(true);
    void loadFontFromTextItem({
      fontFamily: font,
      fontVariant: "normal",
      fontWeight: String(weight ?? "700"),
      fontInfosDuringRendering: null,
    }).finally(() => setReady(true));
  }, [font, weight]);
  return ready;
};
// A light logo (white on clear) gets the dark tile, as the design draws it; read from the picture's own pixels.
const useDark = (src: string | null) => {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    if (!src) return;
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = c.height = 32;
      const x = c.getContext("2d", { willReadFrequently: true });
      if (!x) return;
      x.drawImage(img, 0, 0, 32, 32);
      const d = x.getImageData(0, 0, 32, 32).data;
      let sum = 0,
        n = 0;
      for (let i = 0; i < d.length; i += 4)
        if (d[i + 3] > 128)
          ((sum +=
            (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255),
            n++);
      setDark(n > 0 && sum / n > 0.82);
    };
    img.src = src;
  }, [src]);
  return dark;
};

const Caption: React.FC<{ s: Style }> = ({ s }) => {
  const ready = useFont(s.look.font, s.look.weight);
  const tall = s.shape === "9:16";
  const t = s.sample ?? "This is how it reads";
  const sh = s.look.shadow;
  return (
    <span
      className="cap"
      style={{
        fontFamily: `${s.look.font ?? "Inter"}, system-ui, sans-serif`,
        fontWeight: Number(s.look.weight) || 700,
        fontSize: tall ? 22 : 30,
        opacity: ready ? 1 : 0,
        color: s.look.fill,
        WebkitTextStroke: s.look.strokePx
          ? `${Math.max(1, Math.min(s.look.strokePx / 1.5, 5))}px ${s.look.stroke}`
          : undefined,
        textShadow:
          sh && sh.opacity > 0
            ? `${sh.x / 2}px ${sh.y / 2}px ${sh.blur / 2}px ${hexA(sh.color, sh.opacity)}`
            : undefined,
      }}
    >
      {s.look.transform === "uppercase"
        ? t.toUpperCase()
        : s.look.transform === "lowercase"
          ? t.toLowerCase()
          : t}
    </span>
  );
};

// A landscape still beside the words doesn't fit the column (the design overlaps them), so it stacks above them.
const CapCard: React.FC<{ s: Style }> = ({ s }) => {
  const [w, h] = (s.shape ?? "4:3").split(":").map(Number);
  return (
    <div className={`cap-card ${w / h > 0.7 ? "wide" : ""}`}>
      <div
        className="pv"
        style={{
          aspectRatio: `${w}/${h}`,
          backgroundImage: s.still ? `url("${mediaUrl(s.still)}")` : undefined,
        }}
      >
        <Caption s={s} />
      </div>
      <div className="cap-t">
        <b>{s.name}</b>
        {s.use && <span className="quiet">{s.use}</span>}
        <ul>
          {(s.rules.length
            ? s.rules
            : [
                [s.look.font, WEIGHT[String(s.look.weight)] ?? s.look.weight]
                  .filter(Boolean)
                  .join(" "),
                s.look.fill?.toUpperCase(),
              ].filter(Boolean)
          ).map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>
    </div>
  );
};

// Colours named by the guide when it names them, otherwise by the role they play; fonts with their weights.
const Look: React.FC<{
  styles: Style[];
  named?: Guide["colors"];
  accent?: string | null;
  closeup?: Cap["host_closeup"];
}> = ({ styles, named, accent, closeup }) => {
  const colours = useMemo(() => {
    const out = new Map<string, string>();
    for (const c of named ?? []) out.set(c.hex.toUpperCase(), c.name);
    if (!named?.length) {
      const add = (hex: string | undefined, role: string) =>
        hex && !out.has(hex.toUpperCase()) && out.set(hex.toUpperCase(), role);
      for (const s of styles) {
        add(s.look.fill, "Caption text");
        if (s.look.strokePx) add(s.look.stroke, "Caption outline");
      }
      add(closeup?.fill ?? undefined, "Close-up text");
      add(closeup?.stroke ?? undefined, "Close-up outline");
      add(accent ?? undefined, "Accent");
    }
    return [...out];
  }, [styles, named, accent, closeup]);
  const fonts = useMemo(
    () => [
      ...new Map(
        styles
          .filter((s) => s.look.font)
          .map((s) => [`${s.look.font}|${s.look.weight ?? ""}`, s.look]),
      ).values(),
    ],
    [styles],
  );
  if (!colours.length && !fonts.length) return null;
  return (
    <section className="br-sec">
      <h3>Colours and fonts</h3>
      <div className="br-look">
        {colours.map(([hex, name]) => (
          <div key={hex} className="br-sw">
            <i style={{ background: hex }} />
            <b>{name}</b>
            <span>{hex}</span>
          </div>
        ))}
        {fonts.map((f) => (
          <FontCard key={`${f.font}${f.weight}`} f={f} />
        ))}
      </div>
    </section>
  );
};
const FontCard: React.FC<{ f: Look }> = ({ f }) => {
  const ready = useFont(f.font, f.weight);
  return (
    <div className="br-font">
      <span
        style={{
          fontFamily: `${f.font}, system-ui, sans-serif`,
          fontWeight: Number(f.weight) || 400,
          opacity: ready ? 1 : 0,
        }}
      >
        Aa
      </span>
      <b>{f.font}</b>
      <span>{WEIGHT[String(f.weight)] ?? f.weight}</span>
    </div>
  );
};

const FileTile: React.FC<{ f: string }> = ({ f }) => {
  const url = mediaUrl(f);
  const dark = useDark(url);
  return (
    <a
      href="#"
      onClick={(e) => (
        e.preventDefault(),
        go(
          `/?home=library&dir=${encodeURIComponent(f.slice(0, f.lastIndexOf("/")))}`,
        )
      )}
      className={dark ? "dark" : ""}
      title={f.split("/").pop()}
      style={{ backgroundImage: `url("${url}")` }}
    />
  );
};
const Files: React.FC<{
  files: string[];
  more?: string | null;
  sub?: string;
}> = ({ files, more, sub }) => (
  <section className="br-sec">
    <h3>
      Logos and badges
      {more && (
        <a
          className="br-more"
          href="#"
          onClick={(e) => (
            e.preventDefault(),
            go(`/?home=library&dir=${encodeURIComponent(more)}`)
          )}
        >
          In Library <ChevronRight />
        </a>
      )}
    </h3>
    {sub && <p className="lb-p">{sub}</p>}
    {files.length ? (
      <div className="br-files">
        {files.map((f) => (
          <FileTile key={f} f={f} />
        ))}
      </div>
    ) : (
      <p className="lb-p">
        None yet. The graphics step reads logos and badges from the pack's bank
        folder.
      </p>
    )}
  </section>
);

const Head: React.FC<{
  logo: string | null;
  name: string;
  line?: string | null;
}> = ({ logo, name, line }) => {
  const url = logo ? mediaUrl(logo) : null;
  const dark = useDark(url);
  return (
    <div className="br-head">
      <span
        className={`br-logo ${dark ? "dark" : ""}`}
        style={url ? { backgroundImage: `url("${url}")` } : undefined}
      >
        {!url && (
          <span className="grid size-full place-items-center text-[26px] font-semibold text-ink-3">
            {name[0]}
          </span>
        )}
      </span>
      <div>
        <h2>{name}</h2>
        {line && <div className="quiet">{line}</div>}
      </div>
    </div>
  );
};

const CAPS_SUB =
  "Connie captions this account’s videos in these. Change one in the editor’s Captions tab and save it.";
const PackBrand: React.FC<{ p: Pack }> = ({ p }) => {
  const cap = p.captions.value as Cap | undefined;
  const guide = (p.brand ?? null) as Guide | null;
  const card = guide?.captions;
  const styles = [
    ...(cap ? [fromRender(cap, card)] : []),
    ...(guide?.captionStyles ?? []).map((s) => ({
      ...fromSaved(s),
      still: card?.still,
      shape: card?.shape,
      sample: card?.sample,
    })),
  ];
  return (
    <>
      <Head logo={p.logo} name={p.name ?? p.client ?? p.id} line={p.tagline} />
      <Look
        styles={styles}
        named={guide?.colors}
        accent={p.accent}
        closeup={cap?.host_closeup}
      />
      <section className="br-sec">
        <h3>Caption styles</h3>
        <p className="lb-p">{CAPS_SUB}</p>
        {!cap && (
          <p className="lb-p text-amber-700">
            Couldn't read the caption look: {p.captions.error}
          </p>
        )}
        <div className="cap-grid">
          {styles.map((s) => (
            <CapCard key={s.key} s={s} />
          ))}
        </div>
      </section>
      <Files
        files={[...p.logos, ...p.badges]}
        more={p.logo && p.logo.slice(0, p.logo.lastIndexOf("/"))}
      />
      {p.cuesError && (
        <p className="lb-p text-amber-700">
          Couldn't read the graphics look: {p.cuesError}
        </p>
      )}
    </>
  );
};

// Styles saved from the editor on this Mac, and the logos in Library › Brand assets. The standard caption look comes
// first: it is what a video with no pack is captioned in.
const ThisMac: React.FC<{ guide: Guide | null; standard: Cap | null }> = ({ guide, standard }) => {
  const [assets, setAssets] = useState<{
    set: boolean;
    roots: string[];
    files: { path: string }[];
  } | null>(null);
  useEffect(
    () =>
      void fetch("/api/catalog/shelf?kind=brand")
        .then((r) => r.json())
        .then(setAssets)
        .catch(() => setAssets({ set: false, roots: [], files: [] })),
    [],
  );
  const styles = [
    ...(standard ? [fromRender(standard, { name: "Standard captions", use: "What Connie draws on a video with no pack" })] : []),
    ...(guide?.captionStyles ?? []).map(fromSaved),
  ];
  return (
    <>
      <Head
        logo={null}
        name="Saved on this Mac"
        line="Styles saved from the editor that no pack holds yet"
      />
      <Look styles={styles} named={guide?.colors} />
      <section className="br-sec">
        <h3>Caption styles</h3>
        <p className="lb-p">Videos with no pack are captioned in the standard look. Save a style in the editor's Captions tab to add it here.</p>
        {!guide && <div className="le-skeleton h-28" />}
        <div className="cap-grid">
          {styles.map((s) => (
            <CapCard key={s.key} s={s} />
          ))}
        </div>
      </section>
      {(guide?.textStyles?.length ?? 0) > 0 && (
        <section className="br-sec">
          <h3>Text styles</h3>
          <ul className="lb-p">
            {guide!.textStyles!.map((s) => (
              <li key={s.id}>
                {s.name}
                {s.whenToUse && <span className="quiet"> · {s.whenToUse}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!assets ? (
        <div className="le-skeleton h-24" />
      ) : assets.set ? (
        <Files
          files={assets.files.map((f) => f.path)}
          more={assets.roots[0]}
          sub="From Library › Brand assets."
        />
      ) : (
        <section className="br-sec">
          <h3>Logos and badges</h3>
          <div className="lb-empty">
            <span className="cv">C</span>
            <div>
              <b>No brand assets folder yet.</b> Pick it in Settings, under
              Where things live.
            </div>
          </div>
        </section>
      )}
    </>
  );
};

const MAC = "this-mac";
export const BrandSection: React.FC = () => {
  const [packs, setPacks] = useState<Pack[] | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [standard, setStandard] = useState<Cap | null>(null);
  useEffect(() => {
    void fetch("/api/packs")
      .then((r) => r.json())
      .then((j) => (setPacks(j.packs), setStandard(j.standard?.captions?.value ?? null)))
      .catch(() => setPacks([]));
    void fetch("/api/brand-guide")
      .then((r) => r.json())
      .then(setGuide)
      .catch(() => setGuide({}));
  }, []);
  const asked = new URLSearchParams(location.search).get("pack");
  const id =
    asked === MAC || packs?.some((p) => p.id === asked)
      ? asked
      : (packs?.[0]?.id ?? MAC);
  const p = packs?.find((x) => x.id === id);
  const count = (x: Pack) =>
    (x.captions.value ? 1 : 0) +
    ((x.brand as Guide | null)?.captionStyles?.length ?? 0);
  const Row: React.FC<{ to: string; label: string; n?: number }> = ({
    to,
    label,
    n,
  }) => (
    <a
      href="#"
      onClick={(e) => (
        e.preventDefault(),
        go(`/?home=brand&pack=${encodeURIComponent(to)}`)
      )}
      className={`ti ${to === id ? "on" : ""}`}
    >
      <Palette />
      <span>{label}</span>
      {n !== undefined && <span className="n">{n}</span>}
    </a>
  );
  return (
    <div className="proto w-full min-w-0">
      <div className="page-head">
        <h1>Brand</h1>
        <span className="sub">
          How each account looks: colours, fonts, caption styles and logos.
        </span>
      </div>
      <div className="lib br">
        <nav className="tree">
          <h4>Accounts</h4>
          {!packs && <div className="le-skeleton h-8" />}
          {packs?.map((x) => (
            <Row
              key={x.dir}
              to={x.id}
              label={x.name ?? x.client ?? x.id}
              n={count(x)}
            />
          ))}
          <div className="gap" />
          <h4>Not in a pack</h4>
          <Row
            to={MAC}
            label="Saved on this Mac"
            n={(guide?.captionStyles?.length ?? 0) + (standard ? 1 : 0)}
          />
        </nav>
        <div className="min-w-0">
          {packs?.length === 0 && id !== MAC && (
            <EmptyState
              icon={Package}
              title="No packs yet"
              text="A pack holds one account's look. Add its folder in Settings to see it here."
              action={{
                label: "Open Settings",
                onClick: () => go("/?home=settings"),
              }}
            />
          )}
          {p ? (
            <PackBrand key={p.dir} p={p} />
          ) : id === MAC && packs ? (
            <ThisMac guide={guide} standard={standard} />
          ) : null}
        </div>
      </div>
    </div>
  );
};
