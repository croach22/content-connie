import { useLayoutEffect, useRef, useState, useCallback } from "react";

/**
 * Hook that measures actual DOM positions of word spans to determine
 * which visual line each word is on. Returns an array where result[i]
 * is the index of the first word on the same visual line as word i.
 *
 * This replaces character-width estimation with real DOM measurement,
 * guaranteeing the animation grouping matches the actual CSS layout.
 */
export function useLineGrouping(wordCount: number): {
  lineGrouping: number[] | null;
  wordRefCallback: (index: number) => (el: HTMLSpanElement | null) => void;
} {
  const spanRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [lineGrouping, setLineGrouping] = useState<number[] | null>(null);
  const prevWordCount = useRef(wordCount);

  // Reset refs array when word count changes
  if (prevWordCount.current !== wordCount) {
    spanRefs.current = new Array(wordCount).fill(null);
    prevWordCount.current = wordCount;
  }

  const wordRefCallback = useCallback(
    (index: number) => (el: HTMLSpanElement | null) => {
      spanRefs.current[index] = el;
    },
    [],
  );

  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs every render to catch layout changes; equality check prevents loops
  useLayoutEffect(() => {
    if (wordCount === 0) {
      setLineGrouping(null);
      return;
    }

    const spans = spanRefs.current;
    if (spans.length !== wordCount || spans.some((s) => s == null)) {
      return;
    }

    // Use a threshold proportional to span height to handle mixed-font lines.
    // Different font families (e.g. Bebas Neue vs Playfair Display) have
    // different ascent/descent metrics, causing offsetTop to differ by several
    // pixels even for words on the same visual line.  A 1px threshold
    // incorrectly splits those into separate lines.
    const firstHeight = spans[0]!.offsetHeight;
    const threshold = Math.max(firstHeight * 0.3, 3);

    const grouping: number[] = [];
    let currentLineTop = -Infinity;
    let currentLineStart = 0;

    for (let i = 0; i < spans.length; i++) {
      const top = spans[i]!.offsetTop;
      if (Math.abs(top - currentLineTop) > threshold) {
        currentLineTop = top;
        currentLineStart = i;
      }
      grouping.push(currentLineStart);
    }

    setLineGrouping((prev) => {
      // Avoid unnecessary re-renders if grouping hasn't changed
      if (
        prev &&
        prev.length === grouping.length &&
        prev.every((v, idx) => v === grouping[idx])
      ) {
        return prev;
      }
      return grouping;
    });
  });

  return { lineGrouping, wordRefCallback };
}
