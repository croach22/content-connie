import { Caption } from "@remotion/captions";

/**
 * Proportionally rescale a caption page's word tokens from one time window into
 * another — used whenever a page's start/end changes (the Pages panel's numeric
 * retime and a timeline edge-drag both funnel through here). Preserves the
 * relative spacing of the words inside the page.
 *
 * Lives in the editor lib (not the Pages panel) so both the panel and the
 * timeline extend handler share ONE implementation and can't drift.
 */
export function rescalePage(
  captions: Caption[],
  oldStartMs: number,
  oldEndMs: number,
  newStartMs: number,
  newEndMs: number,
): Caption[] {
  const oldSpan = Math.max(1, oldEndMs - oldStartMs);
  const newSpan = Math.max(1, newEndMs - newStartMs);
  const map = (ms: number) =>
    newStartMs + ((ms - oldStartMs) / oldSpan) * newSpan;
  return captions.map((c) => ({
    ...c,
    startMs: Math.round(map(c.startMs)),
    endMs: Math.round(map(c.endMs)),
    timestampMs: Math.round(map(c.timestampMs ?? c.startMs)),
  }));
}
