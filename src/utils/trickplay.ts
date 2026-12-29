// utils/trickplay.ts
export interface SpriteSheet {
  url: string; // tiles_00001.jpg, tiles_00002.jpg …
  cols: number;
  rows: number;
  interval: number; // seconds between thumbs
  w: number;
  h: number;
  start: number; // first second covered by this sheet
  end: number; // last  second (non-inclusive)
}

/** One `#EXTINF` + `#EXT-X-TILES` + URL triple, before any timing is decided. */
interface RawSegment {
  url: string;
  cols: number;
  rows: number;
  w: number;
  h: number;
  /** The segment length the manifest declares. Not trustworthy on its own. */
  extinf: number | null;
  /** Tile interval implied by `#EXT-X-TILES:DURATION`. The historical reading. */
  legacyInterval: number;
}

const tilesPerSheet = (s: RawSegment) => s.cols * s.rows;

/**
 * The segment length that repeats. Everything but a short tail is the same
 * length, so the mode is the steady-state segment, and the tail is the outlier
 * we do NOT want setting the tile interval.
 */
const modalSegment = (segs: RawSegment[]): RawSegment | null => {
  const byLength = new Map<number, { count: number; seg: RawSegment }>();
  for (const s of segs) {
    if (s.extinf === null || !(s.extinf > 0) || tilesPerSheet(s) <= 0) continue;
    const entry = byLength.get(s.extinf);
    if (entry) entry.count++;
    else byLength.set(s.extinf, { count: 1, seg: s });
  }

  let best: { count: number; seg: RawSegment } | null = null;
  for (const entry of byLength.values()) {
    if (best === null || entry.count > best.count) best = entry;
  }
  return best?.seg ?? null;
};

/**
 * Parse a MediaConvert trickplay manifest into sheets with real timings.
 *
 * ## Why this needs a duration
 *
 * Neither timing header in these manifests is true, and they are wrong in
 * opposite directions. Measured against frames pulled from the source video on
 * asset 178070 (`TARP 260817.mp4`), where the real interval is 0.51986 s/tile:
 *
 *   - `#EXT-X-TILES:DURATION=1`, halved by the historical `/2` reading, gives
 *     0.5 s/tile — 3.8% fast.
 *   - `#EXTINF:17` over 32 tiles gives 0.53125 s/tile — 2.2% slow.
 *
 * Either way the error is a constant *rate*, so it accumulates: sheet starts
 * chain off each other, and by the end of a 38-minute source the old reading
 * was picking a frame 90 seconds from the one asked for. Short clips looked
 * fine, which is why this survived so long.
 *
 * `#EXTINF` is still useful — it correctly says *which* segment is the short
 * one — it just has the wrong absolute scale, because it is written rounded up
 * to a whole second. So we keep its proportions and pin the total to a length
 * we actually trust: the asset's own duration.
 *
 *     scale     = durationInSeconds / sum(#EXTINF)
 *     interval  = modal #EXTINF * scale / tilesPerSheet
 *
 * The interval is taken from the steady-state segment and then applied to every
 * sheet, because the tiles are laid down at one uniform rate for the whole
 * video (verified: tile index against time fits a straight line through the
 * origin). A short final segment is simply a partly-filled sheet, so it keeps
 * the same interval and just has unused cells at the end.
 *
 * Note this is self-cancelling. If ingest is ever fixed so `#EXTINF` sums to
 * the true duration, `scale` becomes 1 and this does nothing.
 *
 * @param durationInSeconds The source's real duration. **Omit it and you get
 *   exactly the old behaviour**, drift included — that is deliberate, so a
 *   caller that has no duration to hand is never made worse, and callers can be
 *   migrated one at a time.
 */
export async function loadSpriteSheets(
  manifestUrl: string,
  durationInSeconds?: number | null,
): Promise<SpriteSheet[]> {
  const txt = await fetch(manifestUrl).then((r) => r.text());
  const lines = txt.trim().split("\n");

  const segments: RawSegment[] = [];
  let pendingExtinf: number | null = null;
  let cur: Omit<RawSegment, "url" | "extinf"> | null = null;

  for (const l of lines) {
    if (l.startsWith("#EXTINF")) {
      const value = Number.parseFloat(l.split(":")[1]);
      pendingExtinf = Number.isFinite(value) && value > 0 ? value : null;
    } else if (l.startsWith("#EXT-X-TILES")) {
      const match = RegExp(
        /RESOLUTION=(\d+x\d+),LAYOUT=(\d+x\d+),DURATION=(\d+)/,
      ).exec(l);
      if (!match) continue;
      const [, res, layout, dur] = match;

      const [w, h] = res.split("x").map(Number);
      const [cols, rows] = layout.split("x").map(Number);
      // The historical reading, kept verbatim as the no-duration fallback.
      const legacyInterval = +dur > 1 ? +dur : +dur / 2;

      cur = { w, h, cols, rows, legacyInterval };
    } else if (!l.startsWith("#") && l.trim()) {
      if (cur === null) continue;
      segments.push({
        ...cur,
        url: new URL(l, manifestUrl).toString(),
        extinf: pendingExtinf,
      });
      pendingExtinf = null;
    }
  }

  const declaredTotal = segments.reduce((sum, s) => sum + (s.extinf ?? 0), 0);
  const canRescale =
    durationInSeconds != null &&
    Number.isFinite(durationInSeconds) &&
    durationInSeconds > 0 &&
    declaredTotal > 0;
  const scale = canRescale ? durationInSeconds / declaredTotal : 1;

  let steadyInterval: number | null = null;
  if (canRescale) {
    const modal = modalSegment(segments);
    if (modal?.extinf != null) {
      steadyInterval = (modal.extinf * scale) / tilesPerSheet(modal);
    }
  }

  const sheets: SpriteSheet[] = [];
  let cursor = 0;
  for (const s of segments) {
    const interval = steadyInterval ?? s.legacyInterval;
    const coverage =
      canRescale && s.extinf !== null
        ? s.extinf * scale
        : tilesPerSheet(s) * s.legacyInterval;

    sheets.push({
      url: s.url,
      cols: s.cols,
      rows: s.rows,
      w: s.w,
      h: s.h,
      interval,
      start: cursor,
      end: cursor + coverage,
    });
    cursor += coverage;
  }

  return sheets;
}

/* given t (s) → correct sheet + localIndex */
export function sheetForTime(t: number, sheets: SpriteSheet[]) {
  const s = sheets.find((s) => t >= s.start && t < s.end) ?? sheets.at(-1)!;
  const local = Math.max(0, t - s.start);
  // Clamp: an out-of-range index used to reach KeyframeTile, which turns it
  // into a background position past 100% and silently draws a neighbouring
  // row rather than failing.
  const lastIndex = Math.max(0, s.cols * s.rows - 1);
  const idx =
    s.interval > 0 ? Math.min(lastIndex, Math.floor(local / s.interval)) : 0;
  return { sheet: s, idx };
}
