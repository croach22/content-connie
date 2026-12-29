// Small shared pieces for the home screens: a dialog that closes on Escape or a click outside, and the "…" menu.
import { MoreHorizontal, X } from "lucide-react";
import React, { useEffect, useState } from "react";

export const Dialog: React.FC<{ title: string; onClose: () => void; width?: string; footer?: React.ReactNode; children: React.ReactNode }> = ({ title, onClose, width = "max-w-md", footer, children }) => {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/25 p-6 backdrop-blur-[2px]" onClick={onClose}>
      <div className={`flex max-h-full w-full ${width} flex-col overflow-hidden rounded-[16px] border border-app-hairline bg-white shadow-[0_20px_60px_rgba(0,0,0,0.18)]`} onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="flex h-14 shrink-0 items-center justify-between px-5">
          <span className="truncate text-[16px] font-semibold text-ink">{title}</span>
          <button onClick={onClose} className="grid size-8 place-items-center rounded-app text-ink-3 hover:bg-black/[0.05] hover:text-ink" aria-label="Close">
            <X className="size-4" />
          </button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 pb-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-app-hairline px-5 py-3.5">{footer}</div>}
      </div>
    </div>
  );
};

export type MenuItem = { label: string; onClick: () => void; danger?: boolean };
// align "start" opens the list rightwards from the button, for a button near a narrow card's left edge.
export const Menu: React.FC<{ label: string; items: MenuItem[]; align?: "start" | "end" }> = ({ label, items, align = "end" }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label={label}
        aria-expanded={open}
        className={`grid size-7 place-items-center rounded-app bg-black/70 text-neutral-200 transition-opacity hover:bg-black hover:text-white focus-visible:opacity-100 ${open ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div role="menu" className={`absolute ${align === "start" ? "left-0" : "right-0"} top-8 z-40 w-48 overflow-hidden rounded-app-card border border-app-hairline-strong bg-app-raised py-1 shadow-xl`}>
            {items.map((i) => (
              <button key={i.label} role="menuitem" onClick={() => (setOpen(false), i.onClick())} className={`flex h-8 w-full items-center px-3 text-left text-[12px] hover:bg-black/[0.06] ${i.danger ? "text-red-600" : "text-ink"}`}>
                {i.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
};
