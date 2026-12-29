// Settings, as the design prototype lays it out: one row per setting (what it is, its value, an action).
// Saved to ~/.connie/config.json through /api/config; the server enforces the folder list.
import { FolderPlus, X } from "lucide-react";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";

type Config = { roots: string[]; packs: string[]; reviewRoot: string | null; musicDir: string | null; sfxDir: string | null; picturesDir: string | null; brandDir: string | null; ledgerDir: string | null; python: string | null; trendsDir: string; builders: number };
type Loaded = { config: Config; missing: string[]; home: string };

const OPTIONAL: { key: keyof Omit<Config, "roots" | "packs" | "builders">; label: string; help: string; placeholder: string }[] = [
  { key: "trendsDir", label: "Template builds", help: "Where videos made from a template are saved.", placeholder: "~/Movies/Connie Trends" },
  { key: "reviewRoot", label: "Review episodes", help: "A folder of ep01, ep02… clip projects. Leave empty if you don't review episodes.", placeholder: "Not set" },
  { key: "musicDir", label: "Music", help: "Songs: the Library's Music, and the beds review timelines look up by filename.", placeholder: "Not set" },
  { key: "sfxDir", label: "Sound effects", help: "The Library's Sound effects.", placeholder: "Not set" },
  { key: "picturesDir", label: "Pictures & memes", help: "The Library's Pictures & memes.", placeholder: "Not set" },
  { key: "brandDir", label: "Brand assets", help: "Logos and badges, one sub-folder per account.", placeholder: "Not set" },
  { key: "ledgerDir", label: "B-roll ledgers", help: "Tagged shot lists (.json) the Library search reads.", placeholder: "Not set" },
  { key: "python", label: "Python", help: "Interpreter for transcription and contact sheets. Empty uses the one setup made.", placeholder: "Set up automatically" },
];

export const SettingsSection: React.FC = () => {
  const [data, setData] = useState<Loaded | null>(null);
  const [claude, setClaude] = useState<{ state: string; say: string | null; version: string | null } | null>(null);
  useEffect(() => {
    void fetch("/api/config").then((r) => r.json()).then(setData);
    void fetch("/api/chat").then((r) => r.json()).then((c) => setClaude(c.claude)).catch(() => setClaude({ state: "missing", say: "Claude Code isn't installed on this Mac", version: null }));
  }, []);
  if (!data) return <div className="le-skeleton h-40 w-full max-w-2xl" />;

  const tilde = (p: string) => (p.startsWith(data.home) ? "~" + p.slice(data.home.length) : p);
  const save = async (patch: Partial<Config>, done: string) => {
    const res = await fetch("/api/config", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
    if (!res.ok) return void toast.error(await res.text());
    setData(await res.json());
    toast.success(done, { duration: 1500 });
  };

  return (
    <div className="proto w-full max-w-[772px] pb-10">
      <div className="page-head">
        <h1>Settings</h1>
      </div>
      {/* Folders first: a new Mac can't open its footage until its drive is here. */}
      <FolderList
        label="Folders"
        help="Connie only opens files inside these folders. Add the folder or drive your footage is on; projects and exports live there too."
        add="Add folder…"
        placeholder="Paste a folder path, e.g. /Volumes/My Drive or ~/Footage"
        list={data.config.roots}
        missing={data.missing}
        tilde={tilde}
        onSave={(roots, done) => void save({ roots }, done)}
      />
      <FolderList
        label="Packs"
        help="The pack folders Workflows, Brand and Sounds read. Add one pack, or a folder that holds several."
        add="Add pack…"
        placeholder="Paste a pack folder, e.g. ~/packs"
        list={data.config.packs ?? []}
        missing={data.missing}
        tilde={tilde}
        onSave={(packs, done) => void save({ packs }, done)}
      />
      {OPTIONAL.map((o) => (
        <PathField key={o.key} label={o.label} help={o.help} placeholder={o.placeholder} value={data.config[o.key]} missing={data.missing} tilde={tilde} onSave={(v) => void save({ [o.key]: v } as Partial<Config>, `${o.label} saved`)} />
      ))}
      <Builders value={data.config.builders} onSave={(builders) => void save({ builders }, "Saved")} />
      <div className="set-row">
        <span className="k">Connie</span>
        <span>{claude === null ? "…" : claude.state === "ok" ? `Claude Code ${claude.version ?? ""} on this Mac · signed in` : `${claude.say}, then reload this page.`}</span>
        <span />
      </div>
    </div>
  );
};

// A list of folders as one row: each path (marked when its drive is missing, removable on hover), then an add box.
const FolderList: React.FC<{ label: string; help: string; add: string; placeholder: string; list: string[]; missing: string[]; tilde: (p: string) => string; onSave: (list: string[], done: string) => void }> = ({ label, help, add, placeholder, list, missing, tilde, onSave }) => {
  const [adding, setAdding] = useState<string | null>(null);
  const commit = () => {
    const p = adding?.trim();
    if (!p) return void toast.error("Paste a folder path first");
    setAdding(null);
    onSave([...list, p], `${label === "Packs" ? "Pack folder" : "Folder"} added`);
  };
  return (
    <div className="set-row" style={{ alignItems: "start" }}>
      <span className="k pt-1">{label}</span>
      <span className="min-w-0">
        <span className="block space-y-1.5">
          {list.map((r) => (
            <span key={r} className="group flex min-w-0 items-center gap-2">
              <span className="mono block min-w-0 flex-1 truncate leading-[22px]" title={r}>{tilde(r)}</span>
              {missing.includes(r) && <span className="shrink-0 text-[12.5px] text-amber-600">Not found (drive unplugged?)</span>}
              <button onClick={() => onSave(list.filter((x) => x !== r), `${label === "Packs" ? "Pack folder" : "Folder"} removed`)} className="grid size-6 shrink-0 place-items-center rounded-md text-ink-3 opacity-0 hover:bg-black/[0.06] hover:text-ink group-hover:opacity-100" title="Stop reading this folder" aria-label={`Remove ${r}`}>
                <X className="size-3.5" />
              </button>
            </span>
          ))}
        </span>
        {adding !== null && (
          <form className="mt-2 flex gap-2" onSubmit={(e) => (e.preventDefault(), commit())}>
            <input autoFocus value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setAdding(null)} placeholder={placeholder} className="set-in" spellCheck={false} />
            <button type="submit" className="btn-s dark">Add</button>
          </form>
        )}
        <span className="quiet mt-1.5 block text-[12.5px]">{adding !== null ? "Tip: in Finder, right-click a folder, hold Option and choose Copy as Pathname." : help}</span>
      </span>
      <button className="btn-s" onClick={() => setAdding(adding === null ? "" : null)}>
        <FolderPlus />
        {add}
      </button>
    </div>
  );
};

// How many of a batch's videos Connie cuts at once: each is a Claude agent with its own transcription, so a Mac
// with less memory keeps this low.
const Builders: React.FC<{ value: number; onSave: (n: number) => void }> = ({ value, onSave }) => (
  <div className="set-row" style={{ alignItems: "start" }}>
    <span className="k pt-1">Videos built at once</span>
    <span className="min-w-0">
      <select value={value} onChange={(e) => onSave(Number(e.target.value))} className="set-in" style={{ width: 96 }} aria-label="Videos built at once">
        {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <span className="quiet mt-1.5 block text-[12.5px]">When a project becomes several videos, how many Connie cuts at the same time. Each one uses this Mac's memory and your Claude plan.</span>
    </span>
    <span />
  </div>
);

const PathField: React.FC<{ label: string; help: string; placeholder: string; value: string | null; missing: string[]; tilde: (p: string) => string; onSave: (v: string | null) => void }> = ({ label, help, placeholder, value, missing, tilde, onSave }) => {
  const shown = value ? tilde(value) : "";
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => text.trim() !== shown && onSave(text.trim() || null);
  return (
    <div className="set-row" style={{ alignItems: "start" }}>
      <span className="k pt-1">{label}</span>
      <span className="min-w-0">
        <input value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} placeholder={placeholder} className="set-in" spellCheck={false} aria-label={label} />
        <span className="quiet mt-1.5 block text-[12.5px]">
          {help}
          {value && missing.includes(value) && <span className="text-amber-600"> Not found right now.</span>}
        </span>
      </span>
      <span />
    </div>
  );
};
