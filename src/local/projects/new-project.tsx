// The two things made by hand: a project, and a blank clip inside one. Claude makes both when it hands a cut over.
import React, { useState } from "react";
import { toast } from "sonner";
import { FolderPicker } from "../folder-picker";
import { Dialog } from "../ui/dialog";
import { go, projectsApi, projectUrl, timelineUrl, type ProjectView } from "./api";

const Field: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="block space-y-1.5">
    <span className="flex items-baseline justify-between">
      <span className="le-label">{label}</span>
      {hint && <span className="text-[11px] text-ink-3">{hint}</span>}
    </span>
    {children}
  </label>
);

export const NewProject: React.FC<{ clients: string[]; onClose: () => void }> = ({ clients, onClose }) => {
  const [name, setName] = useState("");
  const [client, setClient] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const { id } = await projectsApi.create({ name, client, folder });
      onClose();
      go(projectUrl(id));
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="New project"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="le-btn h-9 rounded-[10px] px-3.5">Cancel</button>
          <button disabled={busy || !name.trim() || !folder} onClick={() => void create()} className="le-btn-primary h-9 rounded-[10px] px-3.5">Create project</button>
        </>
      }
    >
      <Field label="Name">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} className="le-input" placeholder="Show: Guest" spellCheck={false} />
      </Field>
      <Field label="Client">
        <input value={client} onChange={(e) => setClient(e.target.value)} className="le-input" list="clients" spellCheck={false} />
        <datalist id="clients">{clients.map((c) => <option key={c} value={c} />)}</datalist>
      </Field>
      <div className="space-y-1.5">
        <div className="le-label">Footage folder</div>
        <FolderPicker onFolder={setFolder} />
      </div>
    </Dialog>
  );
};

// w/h size the little outline drawn on each button.
const SIZES = [
  { value: "1080x1920", label: "9:16", w: 14, h: 24 },
  { value: "1440x1080", label: "4:3", w: 24, h: 18 },
  { value: "1920x1080", label: "16:9", w: 28, h: 16 },
  { value: "1080x1080", label: "1:1", w: 20, h: 20 },
];

export const NewClip: React.FC<{ project: ProjectView; onClose: () => void }> = ({ project, onClose }) => {
  const [name, setName] = useState("");
  const [size, setSize] = useState(SIZES[0].value);
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try {
      const [width, height] = size.split("x").map(Number);
      // Timelines live in a Connie/ folder beside the footage they cut (the server keeps a shoot's existing one).
      const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "clip";
      const { path } = await projectsApi.newTimeline({ path: `${project.folders[0]}/Connie/${slug}.v1.editor.json`, name: name.trim(), width, height, fps: 30, project: project.id, clip: name.trim() });
      location.href = timelineUrl(path);
    } catch (e) {
      toast.error((e as Error).message === "file exists" ? "A clip with that name is already in this folder" : (e as Error).message);
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="New clip"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="le-btn h-8">Cancel</button>
          <button disabled={busy || !name.trim()} onClick={() => void create()} className="le-btn-primary h-8">Create clip</button>
        </>
      }
    >
      <Field label="Name">
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && void create()} className="le-input" spellCheck={false} />
      </Field>
      <div className="space-y-1.5">
        <div className="le-label">Frame</div>
        <div className="grid grid-cols-4 gap-1.5">
          {SIZES.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => setSize(s.value)}
              aria-pressed={size === s.value}
              title={s.value.replace("x", " × ")}
              className={`flex h-[68px] flex-col items-center justify-end gap-1.5 rounded-app border pb-2 transition-colors ${size === s.value ? "border-app-accent bg-app-accent/10 text-ink" : "border-app-hairline bg-app-well text-ink-2 hover:border-app-hairline-strong hover:text-ink"}`}
            >
              <span className="rounded-[2px] border border-current opacity-80" style={{ width: s.w, height: s.h }} />
              <span className="text-[11px] font-medium leading-none">{s.label}</span>
            </button>
          ))}
        </div>
      </div>
    </Dialog>
  );
};
