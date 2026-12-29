import { fitText, layoutText } from "../../utils/text/autofit-text";
import type { TextItem } from "../../items/text/text-item-type";
import type { EditorStarterItem } from "../../items/item-type";

// Re-size an agent-produced (or any autofit) text box from REAL font metrics on
// hydrate. The backend can't measure text (no glyph metrics), so it ships a
// guessed width/height; the editor is where the fonts live, so we recompute the
// box here — the "measure where you render" fix. Idempotent for editor-created
// items (they were already fitted), corrective for agent items.
//
// IMPORTANT: `fitText`/`layoutText` fall back to a crude char-count estimate when
// the font isn't loaded (see autofit-text.ts). Run this only once fonts are
// ready, or re-run when they become ready — otherwise it's no better than the
// backend guess.
export function normalizeTextItemBox(item: TextItem): TextItem {
  // Only auto-size boxes that opted into fitting. A user-fixed box
  // (resizeOnEdit=false) or a width-pinned box must be left exactly as-is.
  if (!item.resizeOnEdit) return item;
  if (item.widthFitting) return item;
  // Only correct UNFITTED agent boxes. Every editor-authored item (and any box
  // this pass already fitted) carries `maxWidth` — leave those exactly as the
  // user last saw them. Re-fitting UI boxes on load is needless and drifts from
  // the editor's own layout.
  if (item.maxWidth !== undefined) return item;

  const padding = item.padding ?? 0;
  // The wrap ceiling: editor items carry `maxWidth`; agent items fall back to
  // their current width (the intended box width the agent chose).
  const maxWidth = item.maxWidth ?? item.width;
  const wrapWidth = Math.max(1, maxWidth - padding * 2);
  const baseFontSize = item.baseFontSize ?? item.fontSize;
  const isAutofit = item.maxLines !== undefined;

  const content = isAutofit
    ? fitText({
        text: item.text,
        maxWidth: wrapWidth,
        maxLines: item.maxLines ?? 2,
        baseFontSize,
        minFontSize: Math.min(item.minFontSize ?? baseFontSize, baseFontSize),
        fontFamily: item.fontFamily,
        fontStyle: item.fontStyle,
        lineHeight: item.lineHeight,
        letterSpacing: item.letterSpacing,
        textTransform: item.textTransform,
      })
    : layoutText({
        text: item.text,
        maxWidth: wrapWidth,
        fontSize: item.fontSize,
        fontFamily: item.fontFamily,
        fontStyle: item.fontStyle,
        lineHeight: item.lineHeight,
        letterSpacing: item.letterSpacing,
        textTransform: item.textTransform,
      });

  const width = content.width + padding * 2;
  const height = content.height + padding * 2;
  if (
    width === item.width &&
    height === item.height &&
    content.fontSize === item.fontSize
  ) {
    return item; // already correct — no-op (keeps referential identity)
  }

  // Preserve the box center + horizontal alignment (matches editAndRelayoutText).
  const prevCenterX = item.left + item.width / 2;
  const prevCenterY = item.top + item.height / 2;
  let left: number;
  if (item.align === "left") left = item.left;
  else if (item.align === "right") left = item.left + item.width - width;
  else left = Math.round(prevCenterX - width / 2);
  const top = Math.round(prevCenterY - height / 2);

  return {
    ...item,
    fontSize: content.fontSize,
    baseFontSize,
    maxWidth,
    width,
    height,
    left,
    top,
  };
}

// Normalize every text item in a hydrated items map. Non-text items pass through.
export function normalizeTimelineText(
  items: Record<string, EditorStarterItem>,
): Record<string, EditorStarterItem> {
  let changed = false;
  const out: Record<string, EditorStarterItem> = {};
  for (const [id, item] of Object.entries(items)) {
    if (item.type === "text") {
      const next = normalizeTextItemBox(item);
      if (next !== item) changed = true;
      out[id] = next;
    } else {
      out[id] = item;
    }
  }
  return changed ? out : items;
}
