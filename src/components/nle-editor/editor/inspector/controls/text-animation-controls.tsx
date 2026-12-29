import React, { memo, useCallback } from "react";
import type {
  AnimationType,
  EasingCurve,
} from "../../items/captions/templates/shared/caption-animations";
import { useMultiItemChange } from "../../utils/use-multi-item-change";

const ANIMATION_OPTIONS: { value: AnimationType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade" },
  { value: "rise", label: "Rise" },
  { value: "drop", label: "Drop" },
  { value: "scale-pop", label: "Pop" },
  { value: "bounce", label: "Bounce" },
  { value: "blur-reveal", label: "Blur" },
  { value: "slide-left", label: "Slide L" },
  { value: "slide-right", label: "Slide R" },
  { value: "split-reveal", label: "Reveal" },
  { value: "stamp", label: "Stamp" },
];

const TextAnimationControlsUnmemoized: React.FC<{
  animationType?: AnimationType;
  itemId?: string;
  itemIds?: string[];
}> = ({ animationType, itemId, itemIds }) => {
  const changeItems = useMultiItemChange(itemId, itemIds);

  const handleChange = useCallback(
    (type: AnimationType) => {
      const easing: EasingCurve =
        type === "bounce" || type === "stamp" ? "spring" : "ease-out";
      changeItems((i) => {
        if (i.type !== "text") return i;
        return {
          ...i,
          animationType: type,
          animationDuration: 250,
          animationEasing: easing,
        };
      });
    },
    [changeItems],
  );

  const current = animationType ?? "none";

  return (
    <div className="grid grid-cols-3 gap-1">
      {ANIMATION_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => handleChange(opt.value)}
          className={`cursor-pointer rounded px-1.5 py-1 text-[10px] font-medium transition-colors ${
            current === opt.value
              ? "bg-blue-600 text-white"
              : "bg-black/5 text-ink-2 hover:text-ink hover:bg-black/10"
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
};

export const TextAnimationControls = memo(TextAnimationControlsUnmemoized);
