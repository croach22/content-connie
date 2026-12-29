// Small modals for the Captions and Text tabs: a confirm and the "save style" form. They stand
// in for shadcn's Dialog/AlertDialog, which the app doesn't ship (no Radix dialog).
// Rendered into document.body; Escape or a backdrop click closes.
import { Loader2 } from "lucide-react";
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

const Modal: React.FC<{ open: boolean; onClose: () => void; children: React.ReactNode }> = ({ open, onClose, children }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-app-card border border-app-hairline-strong bg-app-surface p-4 text-ink shadow-2xl"
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};

export const ConfirmDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}> = ({ open, onOpenChange, title, description, confirmLabel, onConfirm }) => (
  <Modal open={open} onClose={() => onOpenChange(false)}>
    <h2 className="text-[14px] font-semibold">{title}</h2>
    <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">{description}</p>
    <div className="mt-4 flex justify-end gap-2">
      <button type="button" className="le-btn" onClick={() => onOpenChange(false)}>
        Cancel
      </button>
      <button
        type="button"
        autoFocus
        className="le-btn-primary"
        onClick={() => {
          onOpenChange(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
    </div>
  </Modal>
);

export interface SaveBrandStyleValues {
  name: string;
  whenToUse: string;
  isDefault: boolean;
}

// "update" pre-fills from an existing style; the caller passes its id to the upsert.
export const SaveToBrandGuideDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: "caption" | "text";
  onSave: (values: SaveBrandStyleValues) => Promise<void>;
  mode?: "create" | "update";
  initialValues?: SaveBrandStyleValues;
}> = ({ open, onOpenChange, kind, onSave, mode = "create", initialValues }) => {
  const [name, setName] = useState("");
  const [whenToUse, setWhenToUse] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initName = initialValues?.name ?? "";
  const initWhenToUse = initialValues?.whenToUse ?? "";
  const initIsDefault = initialValues?.isDefault ?? false;
  useEffect(() => {
    if (!open) return;
    setName(initName);
    setWhenToUse(initWhenToUse);
    setIsDefault(initIsDefault);
    setSaving(false);
    setError(null);
  }, [open, initName, initWhenToUse, initIsDefault]);

  const handleSave = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setError("Give this style a name.");
    setSaving(true);
    setError(null);
    try {
      await onSave({ name: trimmed, whenToUse: whenToUse.trim(), isDefault });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to save.");
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={() => !saving && onOpenChange(false)}>
      <h2 className="text-[14px] font-semibold">{mode === "update" ? `Update ${kind} style` : `Save ${kind} style`}</h2>
      <p className="mt-1 text-[12px] text-ink-2">
        {mode === "update" ? `Update this saved ${kind} style.` : `Saved styles show under Yours in every project on this Mac.`}
      </p>
      <div className="mt-4 flex flex-col gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="le-label">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={kind === "caption" ? "e.g. Bold Yellow Pop" : "e.g. Clean Title"}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSave();
              }
            }}
            className="le-input"
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="le-label">
            When to use <span className="font-normal normal-case text-ink-3">(optional)</span>
          </span>
          <textarea
            value={whenToUse}
            onChange={(e) => setWhenToUse(e.target.value)}
            rows={2}
            placeholder="e.g. Punchy hooks and short-form."
            className="le-input h-auto resize-y py-2"
          />
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-[12px] text-ink">
          <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="size-3.5 accent-app-accent" />
          Make this the default {kind} style
        </label>
        {error && <p className="text-[12px] text-red-600">{error}</p>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="le-btn" onClick={() => onOpenChange(false)} disabled={saving}>
          Cancel
        </button>
        <button type="button" className="le-btn-primary" onClick={() => void handleSave()} disabled={saving}>
          {saving && <Loader2 className="size-3.5 animate-spin" />}
          {mode === "update" ? "Update style" : "Save"}
        </button>
      </div>
    </Modal>
  );
};
