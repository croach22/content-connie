import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Z_INDEX_VOICEOVER_COUNTDOWN } from "../z-indices";

export const VoiceoverCountdown: React.FC<{
  value: number;
}> = ({ value }) => {
  const [scale, setScale] = useState(1.2);

  useEffect(() => {
    setScale(1.2);
    const raf = requestAnimationFrame(() => setScale(1));
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return createPortal(
    <div
      style={{ zIndex: Z_INDEX_VOICEOVER_COUNTDOWN }}
      className="fixed inset-0 flex items-center justify-center bg-black/70"
    >
      <span
        className="text-[120px] font-bold text-ink tabular-nums transition-transform duration-300"
        style={{ transform: `scale(${scale})` }}
      >
        {value}
      </span>
    </div>,
    document.body,
  );
};
