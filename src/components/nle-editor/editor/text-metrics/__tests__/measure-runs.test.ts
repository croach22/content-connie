import { describe, expect, test } from "vitest";
import golden from "../__fixtures__/measure-runs-golden.json";
import { findFont, measureRuns, type TextRun } from "../measure-runs";
import { fontKeyId, metricFonts } from "../metric-fonts";
import fontMetrics from "@/generated/font-metrics.json";

const round = (n: number) => Math.round(n * 100) / 100;

describe("measureRuns", () => {
  test("matches the golden fixtures", () => {
    for (const c of golden) {
      const m = measureRuns(c.runs as TextRun[], {
        maxWidthPx: c.maxWidthPx,
        lineHeight: c.lineHeight,
      });
      expect({
        name: c.name,
        widthPx: round(m.widthPx),
        heightPx: round(m.heightPx),
        estimated: m.estimated,
        lines: m.lines.length,
      }).toEqual({
        name: c.name,
        widthPx: c.expected.widthPx,
        heightPx: c.expected.heightPx,
        estimated: c.expected.estimated,
        lines: c.expected.lines.length,
      });
    }
  });

  test("every preset and element font is in the baked tables", () => {
    const baked = new Set(
      (
        fontMetrics as {
          fonts: { family: string; weight: number; style: string }[];
        }
      ).fonts.map((f) =>
        fontKeyId({
          family: f.family,
          weight: f.weight,
          style: f.style as "normal" | "italic",
        }),
      ),
    );
    const missing = metricFonts()
      .map(fontKeyId)
      .filter((id) => !baked.has(id));
    expect(missing, "run npm run gen:font-metrics").toEqual([]);
  });

  test("wraps greedily and never breaks inside a word", () => {
    const run = {
      family: "Inter",
      weight: 600,
      sizePx: 46,
      text: "one two three four five six seven",
    };
    const wide = measureRuns([run], { maxWidthPx: 5000, lineHeight: 1 });
    const narrow = measureRuns([run], { maxWidthPx: 250, lineHeight: 1 });
    expect(wide.lines).toHaveLength(1);
    expect(narrow.lines.length).toBeGreaterThan(1);
    expect(
      narrow.lines
        .map((l) => l.fragments.map((f) => f.text).join(" "))
        .join(" "),
    ).toBe(run.text);
    for (const l of narrow.lines)
      expect(l.widthPx <= 250 || l.fragments.length === 1).toBe(true);
  });

  test("width scales linearly with size; line height uses the tallest run", () => {
    const a = measureRuns(
      [{ family: "Inter", weight: 600, sizePx: 40, text: "scale" }],
      { maxWidthPx: 9999, lineHeight: 1.2 },
    );
    const b = measureRuns(
      [{ family: "Inter", weight: 600, sizePx: 80, text: "scale" }],
      { maxWidthPx: 9999, lineHeight: 1.2 },
    );
    expect(b.widthPx).toBeCloseTo(a.widthPx * 2, 6);
    const mixed = measureRuns(
      [
        { family: "Inter", weight: 600, sizePx: 40, text: "small " },
        {
          family: "Playfair Display",
          weight: 900,
          style: "italic",
          sizePx: 160,
          text: "BIG",
        },
      ],
      { maxWidthPx: 9999, lineHeight: 1 },
    );
    expect(mixed.heightPx).toBe(160);
  });

  test("same input in any order of calls gives the same answer", () => {
    const runs: TextRun[] = [
      { family: "Oswald", weight: 600, sizePx: 64, text: "order independent" },
    ];
    const first = measureRuns(runs, { maxWidthPx: 500, lineHeight: 1.1 });
    measureRuns([{ family: "Inter", weight: 400, sizePx: 10, text: "noise" }], {
      maxWidthPx: 50,
      lineHeight: 1,
    });
    expect(measureRuns(runs, { maxWidthPx: 500, lineHeight: 1.1 })).toEqual(
      first,
    );
  });

  test("findFont falls back to the nearest weight, then estimates unknown families", () => {
    expect(findFont("Inter", 650)?.weight).toBeGreaterThanOrEqual(600);
    expect(findFont("No Such Family", 400)).toBeNull();
  });
});
