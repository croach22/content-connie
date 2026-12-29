/**
 * Estimate which visual line each token falls on when rendered as
 * inline-block spans with CSS wrapping at maxWidth.
 *
 * Returns an array where result[i] = index of the first token on
 * the same visual line as token i.
 */
export function estimateVisualLines(
  tokens: { text: string }[],
  maxWidthPx: number,
  fontSizePx: number,
  gapPx?: number,
): number[] {
  const charWidth = fontSizePx * 0.4;
  const gap = gapPx ?? fontSizePx * 0.25;
  const lineFirstIdx: number[] = [];
  let currentLineWidth = 0;
  let currentLineStart = 0;

  for (let i = 0; i < tokens.length; i++) {
    const wordWidth = tokens[i].text.length * charWidth;
    const needed = currentLineWidth > 0 ? gap + wordWidth : wordWidth;

    if (currentLineWidth > 0 && currentLineWidth + needed > maxWidthPx) {
      currentLineStart = i;
      currentLineWidth = wordWidth;
    } else {
      currentLineWidth += needed;
    }
    lineFirstIdx.push(currentLineStart);
  }

  return lineFirstIdx;
}
