import { interpolate, spring, Easing } from "remotion";
import { DEFAULT_COMPOSITION_WIDTH } from "../../../../constants";

// ═══════════════════════════════════════════════════════════════════
// Shared Caption Animation Module
//
// Every animation returns a CSSProperties-compatible object.
// Templates just spread the result into their style prop.
// The animation system is fully decoupled from layout.
// ═══════════════════════════════════════════════════════════════════

// --- Types ---

export type AnimationType =
  | "none"
  | "fade"
  | "rise"
  | "drop"
  | "scale-pop"
  | "typewriter"
  | "bounce"
  | "blur-reveal"
  | "slide-left"
  | "slide-right"
  | "split-reveal"
  | "stamp";

export type EasingCurve = "ease-out" | "ease-in-out" | "spring" | "linear";

export interface CaptionAnimation {
  type: AnimationType;
  duration: number; // ms, enter animation duration
  easing: EasingCurve; // ease-out, ease-in-out, spring, linear
  stagger: number; // ms delay between successive elements
}

export interface AnimationResult {
  opacity?: number;
  transform?: string;
  filter?: string;
  clipPath?: string;
}

// --- Constants ---

export const ANIMATION_BOUNDS = {
  minDwell: 300, // ms — minimum time text is fully visible before exit
  maxTransition: 500, // ms — max duration for any single enter/exit
  defaultDuration: 250, // ms
  defaultStagger: 80, // ms — delay between successive lines/words
};

export const DEFAULT_ANIMATION: CaptionAnimation = {
  type: "fade",
  duration: ANIMATION_BOUNDS.defaultDuration,
  easing: "ease-out",
  stagger: ANIMATION_BOUNDS.defaultStagger,
};

// --- Exit animation mapping ---

const EXIT_MAPPING: Record<AnimationType, AnimationType> = {
  none: "none",
  fade: "fade",
  rise: "drop",
  drop: "rise",
  "scale-pop": "scale-pop",
  typewriter: "fade",
  bounce: "fade",
  "blur-reveal": "blur-reveal",
  "slide-left": "slide-right",
  "slide-right": "slide-left",
  "split-reveal": "split-reveal",
  stamp: "fade",
};

export function getExitAnimation(enterType: AnimationType): AnimationType {
  return EXIT_MAPPING[enterType];
}

// --- Easing functions ---

function getEasing(curve: EasingCurve): ((t: number) => number) | undefined {
  switch (curve) {
    case "ease-out":
      return Easing.out(Easing.cubic);
    case "ease-in-out":
      return Easing.inOut(Easing.cubic);
    case "linear":
      return undefined; // Remotion default
    case "spring":
      return undefined; // handled separately via spring()
  }
}

// --- Core animation computation ---

/**
 * Compute the enter animation progress (0 → 1) for an element.
 *
 * @param frame - current Remotion frame
 * @param fps - frames per second
 * @param elementStartMs - when this element should start appearing (ms)
 * @param animation - the animation config
 * @param elementIndex - index of this element (for stagger)
 */
export function getEnterProgress(
  frame: number,
  fps: number,
  elementStartMs: number,
  animation: CaptionAnimation,
  elementIndex: number,
): number {
  const staggerMs = elementIndex * animation.stagger;
  const animStartMs = elementStartMs + staggerMs;
  const animStartFrame = (animStartMs / 1000) * fps;
  const durationFrames = Math.max(
    1,
    Math.round((animation.duration / 1000) * fps),
  );

  if (animation.easing === "spring") {
    const elapsed = frame - animStartFrame;
    if (elapsed < 0) return 0;
    // Stamp: high damping = hard slam with minimal rebound
    // Bounce: lower damping = visible oscillation
    const springConfig =
      animation.type === "stamp"
        ? { damping: 28, stiffness: 380, mass: 0.8 }
        : { damping: 10, stiffness: 200, mass: 0.9 };
    return spring({
      frame: elapsed,
      fps,
      config: springConfig,
    });
  }

  return interpolate(
    frame,
    [animStartFrame, animStartFrame + durationFrames],
    [0, 1],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: getEasing(animation.easing),
    },
  );
}

/**
 * Compute the exit animation progress (1 → 0) for an element.
 */
export function getExitProgress(
  frame: number,
  fps: number,
  elementEndMs: number,
  animation: CaptionAnimation,
): number {
  const animStartFrame = (elementEndMs / 1000) * fps;
  const durationFrames = Math.max(
    1,
    Math.round((animation.duration / 1000) * fps),
  );

  return interpolate(
    frame,
    [animStartFrame - durationFrames, animStartFrame],
    [1, 0],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
      easing: getEasing(animation.easing),
    },
  );
}

// --- Apply animation to get CSS properties ---

/**
 * Compute enter animation styles for a given progress value.
 *
 * @param type - animation type
 * @param progress - 0 (not started) to 1 (fully entered)
 * @param fontSize - current font size (for proportional offsets)
 * @param compositionWidth - video width (for slide offsets)
 */
export function applyEnterAnimation(
  type: AnimationType,
  progress: number,
  fontSize: number,
  compositionWidth?: number,
): AnimationResult {
  if (type === "none") {
    return { opacity: progress >= 0 ? 1 : 0 };
  }

  // Spring-based animations (bounce, stamp) overshoot past 1.0 — don't clamp them
  if (progress >= 1 && type !== "bounce" && type !== "stamp") {
    return { opacity: 1 };
  }

  switch (type) {
    case "fade":
      return { opacity: progress };

    case "rise": {
      const offset = fontSize * 0.3 * (1 - progress);
      return {
        opacity: progress,
        transform: `translateY(${offset}px)`,
      };
    }

    case "drop": {
      const offset = fontSize * 0.3 * (1 - progress);
      return {
        opacity: progress,
        transform: `translateY(${-offset}px)`,
      };
    }

    case "scale-pop": {
      // Gentler pop — starts 8% down (was 15%).
      const scale = interpolate(progress, [0, 1], [0.92, 1]);
      return {
        opacity: progress,
        transform: `scale(${scale})`,
      };
    }

    case "typewriter":
      // Typewriter is just a fast fade per word — stagger does the work
      return { opacity: progress };

    case "bounce": {
      // Spring easing overshoots past 1.0 then settles — that overshoot
      // drives the bounce. Softer travel for a subtler bounce (was 0.5).
      const offset = fontSize * 0.28 * (1 - progress);
      const opacity = Math.min(Math.max(progress, 0) * 3, 1);
      return {
        opacity,
        transform: `translateY(${offset}px)`,
      };
    }

    case "blur-reveal": {
      const blur = interpolate(progress, [0, 1], [24, 0]);
      return {
        opacity: progress,
        filter: `blur(${blur}px)`,
      };
    }

    case "slide-left": {
      const offset =
        (compositionWidth ?? DEFAULT_COMPOSITION_WIDTH) * 0.08 * (1 - progress);
      return {
        opacity: progress,
        transform: `translateX(${-offset}px)`,
      };
    }

    case "slide-right": {
      const offset =
        (compositionWidth ?? DEFAULT_COMPOSITION_WIDTH) * 0.08 * (1 - progress);
      return {
        opacity: progress,
        transform: `translateX(${offset}px)`,
      };
    }

    case "split-reveal": {
      const revealPct = interpolate(progress, [0, 1], [0, 100]);
      const glowIntensity = interpolate(progress, [0, 0.9, 1], [1, 1, 0]);
      const glowSpread = 8;
      return {
        clipPath: `inset(0 ${100 - revealPct}% 0 0)`,
        filter:
          glowIntensity > 0
            ? `drop-shadow(${glowSpread}px 0 ${glowSpread * 2}px rgba(255,255,255,${(glowIntensity * 0.9).toFixed(2)}))`
            : undefined,
      };
    }

    case "stamp": {
      // Gentler overshoot — starts 25% oversized (was 80%) for a subtler slam.
      const scale = interpolate(progress, [0, 1], [1.25, 1]);
      const opacity = Math.min(progress / 0.3, 1);
      return {
        opacity,
        transform: `scale(${scale})`,
      };
    }

    default:
      return { opacity: 1 };
  }
}

/**
 * Compute exit animation styles.
 * Progress goes from 1 (fully visible) to 0 (fully exited).
 */
export function applyExitAnimation(
  enterType: AnimationType,
  progress: number,
  fontSize: number,
  compositionWidth?: number,
): AnimationResult {
  const exitType = getExitAnimation(enterType);

  if (exitType === "none" || progress <= 0) {
    return { opacity: progress <= 0 ? 0 : 1 };
  }

  // For symmetric exits, just use the enter animation with inverted progress
  // For asymmetric exits (bounce→fade, stamp→fade, typewriter→fade),
  // the exit type is already different
  return applyEnterAnimation(exitType, progress, fontSize, compositionWidth);
}

// --- Convenience: compute full animation style for an element ---

/**
 * All-in-one: compute the combined enter + exit animation styles for an element.
 *
 * @param frame - current Remotion frame
 * @param fps - frames per second
 * @param elementStartMs - when this element starts (its token startMs)
 * @param elementEndMs - when this element ends (its token endMs, or page end)
 * @param animation - animation config
 * @param elementIndex - index for stagger
 * @param fontSize - for proportional offsets
 * @param compositionWidth - for slide offsets
 */
export function getAnimationStyle(
  frame: number,
  fps: number,
  elementStartMs: number,
  elementEndMs: number,
  animation: CaptionAnimation,
  elementIndex: number,
  fontSize: number,
  compositionWidth?: number,
): AnimationResult {
  if (animation.type === "none") {
    // Still need basic appear/disappear
    const currentMs = (frame / fps) * 1000;
    return {
      opacity: currentMs >= elementStartMs && currentMs <= elementEndMs ? 1 : 0,
    };
  }

  const enterProgress = getEnterProgress(
    frame,
    fps,
    elementStartMs,
    animation,
    elementIndex,
  );

  // Check if we should be exiting
  const exitAnimation: CaptionAnimation = {
    ...animation,
    type: getExitAnimation(animation.type),
  };
  const exitProgress = getExitProgress(frame, fps, elementEndMs, exitAnimation);

  // Spring-based animations (bounce, stamp) overshoot past 1.0 and oscillate.
  // Keep applying enter styles until the spring fully settles (progress ≈ 1.0).
  const isSpring = animation.easing === "spring";
  const isSettled = isSpring
    ? Math.abs(enterProgress - 1) < 0.005
    : enterProgress >= 1;

  // If still entering (or spring still oscillating), use enter styles
  if (!isSettled) {
    return applyEnterAnimation(
      animation.type,
      enterProgress,
      fontSize,
      compositionWidth,
    );
  }

  // If exiting, use exit styles
  if (exitProgress < 1) {
    return applyExitAnimation(
      animation.type,
      exitProgress,
      fontSize,
      compositionWidth,
    );
  }

  // Fully visible (between enter and exit)
  return { opacity: 1 };
}

// --- Stagger helpers ---

export type CaptionModeForAnimation = "emphasis" | "body-line" | "body-word";

/**
 * Get the stagger delay for an element based on caption mode.
 */
export function getElementStagger(
  index: number,
  mode: CaptionModeForAnimation,
  animationType: AnimationType,
  staggerMs: number,
): number {
  switch (mode) {
    case "emphasis":
      // Each line staggers
      return index * staggerMs;
    case "body-line":
      // For typewriter: each word within the line staggers
      // For all others: no stagger (single line enters as one unit)
      return animationType === "typewriter" ? index * staggerMs : 0;
    case "body-word":
      // No stagger — only one word visible at a time
      return 0;
  }
}

/**
 * Check if an animation type is available for a given caption mode.
 */
export function isAnimationAvailable(
  type: AnimationType,
  mode: CaptionModeForAnimation,
): boolean {
  // Typewriter is disabled for word-by-word (only one word visible at a time)
  if (type === "typewriter" && mode === "body-word") {
    return false;
  }
  return true;
}

/**
 * Convert a CSSProperties-like AnimationResult to an inline style object.
 */
export function animationResultToStyle(
  result: AnimationResult,
): React.CSSProperties {
  const style: React.CSSProperties = {};
  if (result.opacity !== undefined) style.opacity = result.opacity;
  if (result.transform) style.transform = result.transform;
  if (result.filter) style.filter = result.filter;
  if (result.clipPath) style.clipPath = result.clipPath;
  return style;
}
