"use client";

// Presentational control primitives shared by the caption and text style
// builders (the Captions and Text panels and the Brand Guide modals). Kept editor-
// agnostic — value + onChange only — so any builder reuses the same look
// instead of reimplementing sliders / swatches / font pickers.

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ChevronRight } from "lucide-react";
import { GOOGLE_FONTS_LIST } from "@/components/nle-editor/editor/data/google-fonts-list";
import { loadFontFromTextItem } from "@/components/nle-editor/editor/utils/text/load-font-from-text-item";

export const SectionLabel: React.FC<{
  children: React.ReactNode;
  hint?: string;
}> = ({ children, hint }) => (
  // The hint is a tooltip: inline it crowded every label row.
  <div className="mb-1.5 flex items-baseline gap-2">
    <span
      title={hint}
      className="text-[10px] font-medium uppercase tracking-wide text-ink-3"
    >
      {children}
    </span>
  </div>
);

/**
 * A collapsible section of a style builder, in the editor's Details style.
 * Open state is remembered per `id`, so a builder opens the way it was left.
 */
export const BuilderGroup: React.FC<{
  id: string;
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ id, title, defaultOpen = true, children }) => {
  const key = `connie:builder-group:${id}`;
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(key);
      if (stored !== null) setOpen(stored === "1");
    } catch {
      // No stored preference.
    }
  }, [key]);
  const toggle = () =>
    setOpen((prev) => {
      try {
        window.localStorage.setItem(key, prev ? "0" : "1");
      } catch {
        // Not persisted; the choice still holds for this session.
      }
      return !prev;
    });
  return (
    <section className="border-b border-black/[0.06]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex h-8 w-full items-center gap-1 px-3 text-left text-[11px] font-semibold text-ink hover:text-ink"
      >
        <ChevronRight
          className={`size-3 text-ink-3 transition-transform duration-150 ${
            open ? "rotate-90" : ""
          }`}
        />
        {title}
      </button>
      {open ? <div className="space-y-3 px-3 pb-3">{children}</div> : null}
    </section>
  );
};

export const ColorSwatchRow: React.FC<{
  value: string;
  onChange: (color: string) => void;
  swatches: string[];
}> = ({ value, onChange, swatches }) => {
  const isPreset = swatches.some(
    (c) => c.toLowerCase() === value.toLowerCase(),
  );
  return (
    <div className="flex flex-wrap gap-1.5">
      {swatches.map((c) => {
        const selected = c.toLowerCase() === value.toLowerCase();
        return (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            className={`h-6 w-6 rounded-[var(--editor-control-radius)] border-2 transition-transform cursor-pointer ${
              selected
                ? "border-blue-500 scale-105"
                : "border-black/15 hover:border-black/40"
            }`}
            style={{ backgroundColor: c }}
          />
        );
      })}
      {/* Custom picker */}
      <label
        className={`relative h-6 w-6 cursor-pointer rounded-[var(--editor-control-radius)] border-2 ${
          !isPreset ? "border-blue-500" : "border-black/30"
        }`}
        style={{
          background: !isPreset
            ? value
            : "conic-gradient(from 0deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
        }}
        title="Custom color"
      >
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
};

// A single-color dropdown: a labeled chip showing the current color; clicking
// opens a floating menu with the starter swatches + native picker.
export const ColorDropdown: React.FC<{
  label: string;
  value: string;
  onChange: (c: string) => void;
  swatches: string[];
}> = ({ label, value, onChange, swatches }) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const toggle = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setPos({ top: rect.bottom + 6, left: rect.left });
    }
    setOpen((o) => !o);
  }, []);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        title={`${label} color`}
        className={`flex items-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
          open
            ? "border-blue-500 text-ink"
            : "border-black/15 text-ink-2 hover:border-black/40 hover:text-ink"
        }`}
      >
        <span
          className="h-4 w-4 rounded-sm border border-black/20"
          style={{ backgroundColor: value }}
        />
        {label}
        <span className="text-[8px] leading-none opacity-60">▼</span>
      </button>
      {open && (
        <div
          className="fixed z-[9999] w-56 rounded-lg border border-black/10 bg-white p-3 shadow-xl"
          style={{ top: pos.top, left: pos.left }}
        >
          <SectionLabel>{label} color</SectionLabel>
          <ColorSwatchRow
            value={value}
            onChange={onChange}
            swatches={swatches}
          />
        </div>
      )}
    </div>
  );
};

const Slider: React.FC<{
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}> = ({ min, max, step, value, onChange, onDragStart, onDragEnd }) => (
  <input
    type="range"
    min={min}
    max={max}
    step={step}
    value={value}
    onPointerDown={onDragStart}
    onPointerUp={onDragEnd}
    onChange={(e) => onChange(Number(e.target.value))}
    className="h-1 w-full appearance-none rounded-full bg-white/15 accent-blue-500 cursor-pointer [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-blue-500"
  />
);

// Inline slider row — label (left, muted) · track (flex) · live value (right).
export const SliderRow: React.FC<{
  label: string;
  display: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (v: number) => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
}> = ({
  label,
  display,
  min,
  max,
  step,
  value,
  onChange,
  onDragStart,
  onDragEnd,
}) => (
  <div className="flex items-center gap-2.5">
    <span
      title={label}
      className="w-[68px] shrink-0 truncate text-[11px] text-ink-2"
    >
      {label}
    </span>
    {/* The track never drops under 72px, or it vanishes behind its thumb. */}
    <div className="min-w-[72px] flex-1">
      <Slider
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      />
    </div>
    <span className="w-11 shrink-0 text-right text-[11px] tabular-nums text-ink-2">
      {display}
    </span>
  </div>
);

export type FontOption = { family: string; label: string };

const loadFont = (fontFamily: string) =>
  loadFontFromTextItem({
    fontFamily,
    fontVariant: "normal",
    fontWeight: "400",
    fontInfosDuringRendering: null,
  });

/**
 * Font choice as one control. `select` is a dropdown showing the current font in
 * its own face; `suggested` leads the menu (each drawn in its face), the full
 * Google list follows behind search. `onHover` reports the row under the
 * pointer (null on leave) so a host can preview it without committing.
 */
export const FontPicker: React.FC<{
  value: string;
  onChange: (fontFamily: string) => void;
  variant?: "browse" | "select";
  suggested?: FontOption[];
  onHover?: (fontFamily: string | null) => void;
  /** Fill the row instead of capping the trigger at 170px. */
  fullWidth?: boolean;
}> = ({
  value,
  onChange,
  variant = "browse",
  suggested,
  onHover,
  fullWidth,
}) => {
  const [search, setSearch] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });

  const q = search.trim().toLowerCase();
  const suggestedFiltered = useMemo(
    () =>
      (suggested ?? []).filter(
        (f) =>
          !q ||
          f.family.toLowerCase().includes(q) ||
          f.label.toLowerCase().includes(q),
      ),
    [suggested, q],
  );
  const filtered = useMemo(() => {
    const inSuggested = new Set((suggested ?? []).map((f) => f.family));
    return GOOGLE_FONTS_LIST.filter(
      (f) =>
        !inSuggested.has(f.fontFamily) &&
        (!q || f.fontFamily.toLowerCase().includes(q)),
    );
  }, [suggested, q]);

  const close = useCallback(() => {
    setIsOpen(false);
    onHover?.(null);
  }, [onHover]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        close();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("mousedown", handler);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", handler);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen, close]);

  const open = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
    setSearch("");
    if (isOpen) close();
    else setIsOpen(true);
  }, [isOpen, close]);

  const pick = (fontFamily: string) => {
    loadFont(fontFamily);
    onChange(fontFamily);
    close();
  };

  const hover = (fontFamily: string) => {
    if (!onHover) return;
    loadFont(fontFamily);
    onHover(fontFamily);
  };

  const row = (family: string, label: string, ownFace: boolean) => (
    <button
      key={family}
      type="button"
      onClick={() => pick(family)}
      onMouseEnter={() => hover(family)}
      className={`flex w-full items-center justify-between gap-2 px-2.5 text-left transition-colors ${
        ownFace ? "h-8 text-[14px]" : "h-7 text-[12px]"
      } ${
        family === value
          ? "bg-black/10 text-ink"
          : "text-ink-2 hover:bg-black/[0.06] hover:text-ink"
      }`}
      style={ownFace ? { fontFamily: `'${family}', sans-serif` } : undefined}
    >
      <span className="truncate">{label}</span>
      {ownFace && label.toLowerCase() !== family.toLowerCase() ? (
        <span className="shrink-0 font-sans text-[10px] text-ink-3">
          {family}
        </span>
      ) : null}
    </button>
  );

  return (
    <div
      ref={containerRef}
      className={fullWidth ? "block w-full" : "inline-block"}
    >
      {variant === "select" ? (
        <button
          ref={buttonRef}
          type="button"
          onClick={open}
          title="Choose font"
          aria-expanded={isOpen}
          className={`flex h-8 items-center justify-between gap-1.5 rounded-[var(--editor-control-radius)] border bg-editor-control px-2.5 text-[13px] transition-colors cursor-pointer ${
            fullWidth ? "w-full" : "max-w-[170px]"
          } ${
            isOpen
              ? "border-black/30 text-ink"
              : "border-editor-starter-border text-ink hover:border-black/25"
          }`}
        >
          <span
            className="truncate"
            style={{ fontFamily: `'${value}', sans-serif` }}
          >
            {value}
          </span>
          <span className="text-[8px] leading-none text-ink-3">▼</span>
        </button>
      ) : (
        <button
          ref={buttonRef}
          type="button"
          onClick={open}
          className="h-7 rounded-[var(--editor-control-radius)] border border-dashed border-black/20 px-2 text-[12px] text-ink-2 transition-colors hover:border-black/40 hover:text-ink cursor-pointer"
        >
          + Browse all fonts
        </button>
      )}
      {isOpen && (
        <div
          className="fixed z-[9999] overflow-hidden rounded-[var(--editor-control-radius)] border border-editor-starter-border bg-editor-control shadow-xl"
          style={{
            top: pos.top,
            left: pos.left,
            width: Math.max(pos.width, 220),
          }}
          onMouseLeave={() => onHover?.(null)}
        >
          <div className="border-b border-editor-starter-border p-1.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search fonts…"
              className="h-7 w-full rounded-[3px] bg-black/[0.04] px-2 text-[12px] text-ink placeholder:text-ink-3 outline-none"
              autoFocus
            />
          </div>
          <div className="max-h-72 overflow-auto py-1 custom-scroll">
            {suggestedFiltered.length > 0 ? (
              <>
                <div className="px-2.5 pb-1 pt-1.5 text-[10px] font-medium uppercase tracking-wide text-ink-3">
                  Suggested
                </div>
                {suggestedFiltered.map((f) => row(f.family, f.label, true))}
                <div className="px-2.5 pb-1 pt-2.5 text-[10px] font-medium uppercase tracking-wide text-ink-3">
                  All fonts
                </div>
              </>
            ) : null}
            {/* The long tail stays in the UI face: loading 100 typefaces just
                to draw a menu would stall it. Hovering one loads it. */}
            {filtered
              .slice(0, 100)
              .map((font) => row(font.fontFamily, font.fontFamily, false))}
            {suggestedFiltered.length === 0 && filtered.length === 0 ? (
              <div className="px-2.5 py-3 text-[11px] text-ink-3">
                No fonts match
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
};
