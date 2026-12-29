import { Easing, interpolate } from "remotion";
import type { DrawToken } from "./types";

// Animation primitives every element draw shares, so entrances time the same way.

const ease = Easing.out(Easing.cubic);

/** 0→1 over `frames` from `start`, eased out, clamped. */
export const ramp = (frame: number, start: number, frames: number): number =>
  interpolate(frame, [start, start + frames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: ease,
  });

/** Frame a page word starts; carried lead words (token < 0) were already spoken. */
export const wordStartFrame = (
  tokens: DrawToken[],
  token: number,
  fps: number,
): number =>
  token < 0 || tokens[token] == null
    ? -Infinity
    : ((tokens[token] as DrawToken).startMs / 1000) * fps;

/** Linear mix of two #rrggbb colours. */
export const mixHex = (a: string, b: string, t: number): string => {
  const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
  return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",")})`;
};
