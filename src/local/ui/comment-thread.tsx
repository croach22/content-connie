// Notes on one version: numbered, pinned to a time or a range, one level of replies, open or done.
// `internal` adds the visibility switch, badges and source line; leave it off for anything a client sees.
import { Check, CornerDownRight, Globe, Lock, RotateCcw, X } from "lucide-react";
import React, { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { ago } from "./format";
import { TimeChip, type Span } from "./review-player";

export type ThreadComment = {
  id: string;
  clipSeconds: number;
  endSeconds?: number;
  text: string;
  author: { name: string; role: string };
  kind: string;
  parentId: string | null;
  number: number;
  createdAt: string;
  visibility?: "public" | "internal";
  resolved?: boolean;
  origin?: string;
  versionId?: string;
  source?: { file: string; seconds: number } | null;
};
export type NoteStatus = "all" | "open" | "done";

// Top-level notes only: replies ride with their parent, and an approval isn't something to resolve.
const countable = (c: ThreadComment) => !c.parentId && c.kind !== "approval";
export const noteCounts = (comments: ThreadComment[]) => {
  const roots = comments.filter(countable);
  const done = roots.filter((c) => c.resolved).length;
  return { all: roots.length, open: roots.length - done, done };
};

export const NoteFilter: React.FC<{ value: NoteStatus; onChange: (v: NoteStatus) => void; counts: { all: number; open: number; done: number } }> = ({ value, onChange, counts }) => (
  <div className="flex gap-1 text-[12px]">
    {(["all", "open", "done"] as const).map((f) => (
      <button key={f} type="button" onClick={() => onChange(f)} aria-pressed={value === f} className={`h-7 rounded-app px-2 capitalize ${value === f ? "bg-app-raised text-ink" : "text-ink-2 hover:text-ink"}`}>
        {f} <span className="tabular-nums text-ink-3">{counts[f]}</span>
      </button>
    ))}
  </div>
);

export const CommentThread: React.FC<{
  comments: ThreadComment[];
  seek: (s: number) => void;
  onLoop?: (range: Span) => void;
  status?: NoteStatus;
  internal?: boolean;
  activeId?: string | null;
  onReply?: (parent: ThreadComment, text: string) => Promise<void>;
  onResolve?: (c: ThreadComment) => void;
}> = ({ comments, seek, onLoop, status = "all", internal, activeId, onReply, onResolve }) => {
  const all = comments.filter((c) => !c.parentId).sort((a, b) => a.clipSeconds - b.clipSeconds);
  const roots = all.filter((c) => status === "all" || (countable(c) && Boolean(c.resolved) === (status === "done")));
  const replies = (id: string) => comments.filter((c) => c.parentId === id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (!roots.length)
    return (
      <div className="px-4 py-10 text-center text-[12px] leading-5 text-ink-3">
        {all.length ? (status === "open" ? "No open notes. Everything here is done." : "Nothing marked done yet.") : "No notes yet. Pause where something's off and write it below, or press I and O to mark a range first."}
      </div>
    );
  return (
    <div className="space-y-2 p-3">
      {roots.map((c) => (
        <Note key={c.id} c={c} replies={replies(c.id)} seek={seek} onLoop={onLoop} internal={internal} active={activeId === c.id} onReply={onReply} onResolve={onResolve} />
      ))}
    </div>
  );
};

const Avatar: React.FC<{ c: ThreadComment }> = ({ c }) => (
  <span className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${c.author.role === "client" ? "bg-teal-400 text-black" : "bg-app-accent text-white"}`}>
    {c.author.name.slice(0, 1).toUpperCase()}
  </span>
);
const Badge: React.FC<{ c: ThreadComment }> = ({ c }) =>
  c.visibility === "internal" ? (
    <span className="inline-flex items-center gap-1 rounded border border-amber-400/30 px-1 text-[10px] text-amber-600">
      <Lock className="size-2.5" /> Internal{c.origin === "timeline" ? " · timeline" : ""}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded border border-app-hairline-strong px-1 text-[10px] text-ink-2">
      <Globe className="size-2.5" /> Public
    </span>
  );

const Note: React.FC<{
  c: ThreadComment; replies: ThreadComment[]; seek: (s: number) => void; onLoop?: (range: Span) => void; internal?: boolean; active: boolean;
  onReply?: (p: ThreadComment, t: string) => Promise<void>; onResolve?: (c: ThreadComment) => void;
}> = ({ c, replies, seek, onLoop, internal, active, onReply, onResolve }) => {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const go = () => (c.endSeconds != null && onLoop ? onLoop([c.clipSeconds, c.endSeconds]) : seek(c.clipSeconds));
  return (
    <div className={`rounded-app-card border p-3 ${active ? "border-app-accent/60 bg-app-raised" : "border-app-hairline bg-app-surface"} ${c.resolved ? "opacity-50" : ""}`}>
      <div className="flex items-center gap-2 text-[12px]">
        <Avatar c={c} />
        <span className="font-semibold text-ink">{c.author.name}</span>
        <span className="text-ink-3">#{c.number}</span>
        <TimeChip s={c.clipSeconds} end={c.endSeconds} onClick={go} />
        {c.kind === "approval" && <span className="rounded bg-emerald-400/15 px-1.5 text-[10px] text-emerald-600">Looks good</span>}
        {c.resolved && <span className="inline-flex items-center gap-0.5 text-[10px] text-emerald-600"><Check className="size-2.5" /> Done</span>}
        <span className="flex-1" />
        {internal && <Badge c={c} />}
        <span className="text-[11px] text-ink-3">{ago(c.createdAt)}</span>
      </div>
      <p className="mt-1.5 whitespace-pre-wrap text-[12.5px] leading-relaxed text-ink">{c.text}</p>
      {internal && c.source && (
        <div className="mt-1 font-mono text-[10.5px] text-ink-3">
          {c.source.file} @ {c.source.seconds.toFixed(2)}s{c.versionId ? ` · ${c.versionId}` : ""}
        </div>
      )}
      {replies.map((r) => (
        <div key={r.id} className="mt-2 border-l-2 border-app-hairline-strong pl-3">
          <div className="flex items-center gap-2 text-[12px]">
            <Avatar c={r} />
            <span className="font-semibold text-ink">{r.author.name}</span>
            {internal && <Badge c={r} />}
            <span className="text-[11px] text-ink-3">{ago(r.createdAt)}</span>
          </div>
          <p className="mt-1 whitespace-pre-wrap text-[12.5px] text-ink">{r.text}</p>
        </div>
      ))}
      <div className="mt-2 flex gap-3 text-[11px] text-ink-3">
        {onReply && c.origin !== "timeline" && (
          <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setOpen((o) => !o)}>
            <CornerDownRight className="size-3" /> Reply
          </button>
        )}
        {onResolve && c.origin !== "timeline" && countable(c) && (
          <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => onResolve(c)}>
            {c.resolved ? <RotateCcw className="size-3" /> : <Check className="size-3" />} {c.resolved ? "Reopen" : "Mark done"}
          </button>
        )}
      </div>
      {open && onReply && (
        <form
          className="mt-2 flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!text.trim()) return;
            await onReply(c, text.trim());
            setText("");
            setOpen(false);
          }}
        >
          <input autoFocus className="le-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply…" />
          <button className="le-btn-primary">Send</button>
        </form>
      )}
    </div>
  );
};

// Composer pinned to the playhead, or to the marked range. Enter sends, Shift+Enter is a new line;
// Esc leaves the box so the player's keys work again.
export type ComposerHandle = { focus: () => void };
export const Composer = forwardRef<
  ComposerHandle,
  { at: number; range?: Span | null; onClearRange?: () => void; onSend: (text: string, visibility: "public" | "internal") => Promise<void>; onDone?: () => void; internal?: boolean; footer?: React.ReactNode }
>(({ at, range, onClearRange, onSend, onDone, internal, footer }, ref) => {
  const [text, setText] = useState("");
  const [vis, setVis] = useState<"public" | "internal">("internal");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => box.current?.focus() }));
  const leave = () => (box.current?.blur(), onDone?.());
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await onSend(text.trim(), internal ? vis : "public");
      setText("");
      leave();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="shrink-0 border-t border-app-hairline bg-app-well p-3">
      <div className="mb-1.5 flex items-center gap-2 text-[11px] text-ink-3">
        {range ? (
          <>
            <TimeChip s={range[0]} end={range[1]} />
            <span>Range note</span>
            <button type="button" className="inline-flex items-center gap-0.5 hover:text-ink" onClick={onClearRange} title="Back to a note at one moment (Esc)">
              <X className="size-3" /> Clear
            </button>
          </>
        ) : (
          <>
            <TimeChip s={at} /> <span>Pinned where you paused. Press I then O to mark a range.</span>
          </>
        )}
      </div>
      <textarea
        ref={box}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), void send());
          if (e.key === "Escape") leave();
        }}
        rows={3}
        placeholder="Leave a note… (C)"
        className="w-full resize-none rounded-app border border-app-hairline bg-app-surface p-2 text-[12.5px] text-ink outline-none placeholder:text-ink-3 focus:border-app-accent"
      />
      <div className="mt-2 flex items-center gap-2">
        {internal && (
          <div className="flex rounded-app border border-app-hairline p-0.5 text-[11px]">
            {(["internal", "public"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setVis(v)} className={`inline-flex items-center gap-1 rounded px-2 py-0.5 ${vis === v ? "bg-app-raised text-ink" : "text-ink-2"}`}>
                {v === "internal" ? <Lock className="size-3" /> : <Globe className="size-3" />} {v === "internal" ? "Internal" : "Public"}
              </button>
            ))}
          </div>
        )}
        {footer}
        <span className="flex-1" />
        <button type="button" className="le-btn-primary" disabled={!text.trim() || busy} onClick={() => void send()}>
          Send
        </button>
      </div>
    </div>
  );
});
Composer.displayName = "Composer";
