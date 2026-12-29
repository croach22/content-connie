// The ghost pin that follows the mouse over a ruler or scrub bar, and the small box it opens on click.
// Used by the editor's timeline ruler and by Director's scrub bar and transcript, so a note feels the same everywhere.
import { Plus } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const WIDTH = 260;

export const GhostPin: React.FC<{ left: number; armed: boolean }> = ({ left, armed }) => (
  <span
    className={`pointer-events-none absolute top-[3px] z-[3] grid size-4 -translate-x-1/2 place-items-center rounded-full border transition-colors ${
      armed ? "border-white bg-app-accent text-white" : "border-app-accent/50 bg-white text-app-accent"
    }`}
    style={{ left }}
  >
    <Plus className="size-2.5" />
  </span>
);

// Fixed to the window, not the timeline, so a scrolling track area can't clip it.
export const NoteBox: React.FC<{ x: number; y: number; label: string; onAdd: (text: string) => void; onClose: () => void }> = ({ x, y, label, onAdd, onClose }) => {
  const [text, setText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  // Whatever opens this on pointerdown must also cancel its mousedown, or that takes the focus straight back.
  useEffect(() => input.current?.focus({ preventScroll: true }), []);
  const add = () => {
    if (!text.trim()) return;
    onAdd(text.trim());
    onClose();
  };
  const left = Math.max(8, Math.min(x - WIDTH / 2, window.innerWidth - WIDTH - 8));
  const below = y < 140; // no room above
  const pressed = useRef(false); // the click that opened this box ends on the cover, and must not close it
  const keep = (e: React.SyntheticEvent) => e.stopPropagation();
  // React passes a portal's events on to the ruler that opened it, where a press would seek and move this box.
  // Focus stays in the text box, or typing would drive the player.
  return createPortal(
    <div
      onPointerDown={keep}
      onPointerMove={keep}
      onClick={keep}
      onMouseDown={(e) => (e.stopPropagation(), e.target !== input.current && e.preventDefault())}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <div className="fixed inset-0 z-[60]" onPointerDown={() => (pressed.current = true)} onClick={() => pressed.current && !text.trim() && onClose()} />
      <div
        role="dialog"
        aria-label={`Note at ${label}`}
        className={`fixed z-[61] ${below ? "" : "-translate-y-full"} rounded-app-card border border-app-hairline-strong bg-app-raised p-2 text-[12px] shadow-xl`}
        style={{ left, top: below ? y + 26 : y - 6, width: WIDTH }}
      >
        <textarea
          ref={input}
          value={text}
          rows={2}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              add();
            }
          }}
          placeholder="What should change here?"
          className="le-input h-auto w-full resize-none py-1.5 leading-5"
        />
        <div className="mt-1.5 flex items-center gap-1.5">
          <span className="mr-auto min-w-0 truncate tabular-nums text-app-accent">{label}</span>
          <button type="button" className="le-btn-ghost h-6 px-2" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="le-btn-primary h-6 px-2" disabled={!text.trim()} onClick={add}>
            Add comment
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
