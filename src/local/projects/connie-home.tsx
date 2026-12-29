// Home, as the design prototype draws it: a box to ask Connie (a message or a footage folder), Connie's status
// line and the conversation under it, then the latest projects. Connie answers through Claude Code on this Mac
// (server/chat.ts); the page polls the thread while a reply streams in.
import { ArrowUp, ChevronRight, Copy, Folder, Plus, Square, X } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { FolderPicker } from "../folder-picker";
import { Dialog } from "../ui/dialog";
import { go, plural, projectsApi, type Card } from "./api";
import { COLUMNS, columnOf } from "./home";

type Msg = { id: string; by: "you" | "connie"; text: string; at: string; footage?: string; error?: string };
type Chat = { available: boolean; claude: { state: "missing" | "update" | "signin" | "ok"; say: string | null }; root: string; messages: Msg[]; running: boolean; activity: string | null };
const post = async (url: string, body: unknown = {}): Promise<Chat> => {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
};
const chatApi = {
  get: (): Promise<Chat> => fetch("/api/chat").then((r) => r.json()),
  send: (text: string, folder: string | null) => post("/api/chat/send", { text, folder }),
  stop: () => post("/api/chat/stop"),
  fresh: () => post("/api/chat/new"),
};

export const ConnieHome: React.FC = () => {
  const [chat, setChat] = useState<Chat | null>(null);
  const [text, setText] = useState("");
  const [folder, setFolder] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [cards, setCards] = useState<Card[] | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void chatApi.get().then(setChat).catch(() => null);
  }, []);
  // Posters reload when Connie finishes a reply, and every few seconds while she works: she files a project
  // mid-run and may then wait on notes for hours, so the run's end alone would leave it off the list.
  useEffect(() => {
    const load = () => void projectsApi.cards().then(setCards).catch(() => setCards([]));
    load();
    if (!chat?.running) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [chat?.running]);
  // While Connie answers, read the thread twice a second so the reply fills in as it streams.
  useEffect(() => {
    if (!chat?.running) return;
    const t = setInterval(() => void chatApi.get().then(setChat).catch(() => null), 500);
    return () => clearInterval(t);
  }, [chat?.running]);
  const last = chat?.messages.at(-1);
  // Follow the reply while it streams; opening Home keeps the heading in view.
  useEffect(() => {
    if (chat?.running) end.current?.scrollIntoView({ block: "nearest" }); // a promise in newer Chrome: never the effect's return value
  }, [chat?.running, chat?.messages.length, last?.text.length]);

  const send = async () => {
    if (!text.trim() && !folder) return;
    setSending(true);
    try {
      setChat(await chatApi.send(text, folder));
      setText("");
      setFolder(null);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };
  // Chrome never tells a page where a dropped folder lives, only its name: a dropped path or file link is used,
  // otherwise the + button or a pasted path.
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    const uri = e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain");
    const p = uri.startsWith("file://") ? decodeURI(uri.replace(/^file:\/\//, "").split("\n")[0].trim()) : uri.startsWith("/") ? uri.trim() : null;
    if (p) setFolder(p.replace(/\/+$/, ""));
    else toast("The browser can't tell where a dropped folder is. Click + to choose it, or paste its path.");
  };

  const busy = sending || !!chat?.running;
  const recent = (cards ?? []).slice(0, 8);
  return (
    <section className="proto w-full min-w-0 pb-10" onDragOver={(e) => e.preventDefault()} onDrop={drop}>
      <div className="hero">
        <h1>What do you want to make today?</h1>
        <p className="promise">Runs on this Mac. Nothing is uploaded.</p>
      </div>

      <div className={`composer-h ${folder || text ? "has-stuff" : ""}`}>
        <div className="c-field">
          {folder && (
            <div className="flex w-full items-center gap-2 rounded-[10px] bg-app-well px-2.5 py-1.5 text-[13px]">
              <Folder className="size-4 shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1 truncate" title={folder}>{folder.split("/").filter(Boolean).pop()}<span className="text-ink-3"> · footage for a new project</span></span>
              <button type="button" aria-label="Remove the folder" className="text-ink-3 hover:text-ink" onClick={() => setFolder(null)}><X className="size-4" /></button>
            </div>
          )}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (!busy) void send();
              }
            }}
            rows={1}
            placeholder={chat?.messages.length ? "Reply to Connie" : "Ask Connie, or add a footage folder"}
            aria-label="Ask Connie"
          />
        </div>
        <div className="phrases">
          {PHRASES.map(([label, sentence]) => (
            <button key={label} type="button" className="phrase" onClick={() => setText(sentence)}>{label}</button>
          ))}
        </div>
        <div className="c-row">
          <button type="button" className="c-add" title="Choose a footage folder" aria-label="Choose a footage folder" onClick={() => setPicking(true)}>
            <Plus />
          </button>
          <span className="drop-hint">{folder ? "Say what to make from it, or just Start" : "A folder or a path becomes a new project's footage"}</span>
          <span className="fill" />
          <button type="button" className="c-start" disabled={busy || (!text.trim() && !folder)} onClick={() => void send()}>
            Start <ArrowUp />
          </button>
        </div>
      </div>

      <AgentLine chat={chat} text={text} onStop={() => void chatApi.stop().then(setChat)} onFresh={() => void chatApi.fresh().then(setChat).catch((e) => toast.error((e as Error).message))} />

      {!!chat?.messages.length && (
        <div className="mx-auto mt-3 max-w-[760px] space-y-3">
          {chat.messages.map((m) =>
            m.by === "you" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[80%] rounded-[14px] bg-app-well px-3.5 py-2 text-[14px] leading-[1.5]">
                  {m.text && <p className="whitespace-pre-wrap">{m.text}</p>}
                  {m.footage && <p className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-2"><Folder className="size-3.5" />{m.footage}</p>}
                </div>
              </div>
            ) : (
              <div key={m.id} className="rounded-[14px] border border-app-hairline px-4 py-3 text-[14px] leading-[1.55]">
                {m.text ? <Rich text={m.text} /> : !m.error && <span className="text-ink-3">…</span>}
                {m.error && <p className="mt-1 text-[13px] text-red-600">{m.error}</p>}
              </div>
            ),
          )}
          <div ref={end} />
        </div>
      )}

      <section className="recent">
        <div className="sec-h">
          Recent projects
          <button type="button" className="more" onClick={() => go("/?home=projects")}>
            All projects <ChevronRight />
          </button>
        </div>
        {!cards && <div className="le-skeleton h-40 w-full" />}
        {cards?.length === 0 && <p className="text-[13px] text-ink-3">No projects yet. Ask Connie above, or choose a footage folder with +.</p>}
        <div className="posters">
          {recent.map((c) => (
            <Poster key={c.id} c={c} />
          ))}
        </div>
      </section>

      {picking && (
        <Dialog title="Choose the footage folder" onClose={() => setPicking(false)} width="max-w-2xl" footer={<button className="le-btn-primary h-8" onClick={() => setPicking(false)}>Use this folder</button>}>
          <FolderPicker onFolder={(d) => setFolder(d)} chosen={folder} />
        </Dialog>
      )}
    </section>
  );
};

// The prototype's starters: shown while the box has focus, each fills in a sentence to send.
const PHRASES: [string, string][] = [
  ["a street interview", "Make a street interview from this."],
  ["a talking-head video", "Make a talking-head video from this."],
  ["clips from a long interview", "Make clips from a long interview from this."],
  ["rebuild a template", "Rebuild a template with this footage."],
];

// A recent project as the prototype draws it: a 4:3 still, the name, then account · videos · board column.
// On hover, a line of the board's steps marks how far it has got.
const Poster: React.FC<{ c: Card }> = ({ c }) => {
  const col = columnOf(c);
  const steps = COLUMNS.slice(1, -1);
  const at = steps.indexOf(col);
  const meta = [c.client, c.clips ? plural(c.clips, "video") : "No videos yet", c.problem ? "Pack can't be read" : c.missing ? "Drive not connected" : col].filter(Boolean).join(" · ");
  return (
    <a className="poster" href={c.href} onClick={(e) => /^\/\?(p|board)=/.test(c.href) && !(e.metaKey || e.ctrlKey) && (e.preventDefault(), go(c.href))}>
      <div className={`pic w169 ${c.thumb ? "" : "blank"}`} style={c.thumb ? { backgroundImage: `url("${c.thumb}")` } : undefined}>
        {c.progress && (
          <div className="stepline">
            {steps.map((s, i) => (
              <i key={s} className={col === "Done" || i < at ? "done" : i === at ? "now" : ""} />
            ))}
            <span>{c.progress.waiting ? `Waiting on ${c.progress.waiting === "you" ? "you" : "Connie"}` : col}</span>
          </div>
        )}
      </div>
      <div className="nm">{c.name}</div>
      <div className="meta" title={c.problem ?? undefined}>{meta}</div>
    </a>
  );
};

// The one place Connie's state shows on Home: missing, working (with what it is doing), or here.
const AgentLine: React.FC<{ chat: Chat | null; text: string; onStop: () => void; onFresh: () => void }> = ({ chat, text, onStop, onFresh }) => {
  if (!chat) return <div className="agent-line" />;
  if (!chat.available) {
    const sentence = `Use the Connie skills in ${chat.root}/skill: ${text.trim() || "what can you make from my footage?"}`;
    return (
      <div className="agent-line block">
        <p className="flex items-center gap-2.5"><span className="dot" />Claude Code isn't installed on this Mac, so Connie can't answer here. Paste this into Claude instead:</p>
        <div className="mt-2 flex items-start gap-2 rounded-[10px] bg-app-well px-3 py-2 font-mono text-[12.5px] text-ink">
          <span className="min-w-0 flex-1 break-words">{sentence}</span>
          <button type="button" className="le-btn-ghost h-7 shrink-0 px-2 text-[12.5px]" onClick={() => void navigator.clipboard.writeText(sentence).then(() => toast.success("Copied"))}><Copy className="size-3.5" /> Copy</button>
        </div>
      </div>
    );
  }
  // Installed but too old, or nobody signed in: say the one thing to do instead of failing on the first message.
  if (!chat.running && chat.claude.state !== "ok")
    return (
      <div className="agent-line">
        <span className="dot" />
        <span className="min-w-0 flex-1">{chat.claude.say}, then reload this page.</span>
      </div>
    );
  return (
    <div className={`agent-line ${chat.running ? "work" : "ok"}`}>
      <span className="dot" />
      <span className="min-w-0 flex-1 truncate">{chat.running ? `Connie is working: ${chat.activity ?? "thinking"}…` : "Connie is here. Claude Code on this Mac."}</span>
      {chat.running ? (
        <button type="button" className="btn-s ghost" onClick={onStop}><Square className="size-3" /> Stop</button>
      ) : (
        !!chat.messages.length && <button type="button" className="btn-s ghost" onClick={onFresh}>New conversation</button>
      )}
    </div>
  );
};

// Connie's reply as written: paragraphs, "- " lists and **bold**, nothing else.
const Rich: React.FC<{ text: string }> = ({ text }) => (
  <div className="space-y-2">
    {text.split(/\n{2,}/).map((para, i) => {
      // Runs of "- " lines become one list; the lines around them stay paragraphs.
      const runs: { list: boolean; lines: string[] }[] = [];
      for (const l of para.split("\n")) {
        const list = /^\s*[-*•]\s/.test(l);
        if (runs.at(-1)?.list === list) runs.at(-1)!.lines.push(l);
        else runs.push({ list, lines: [l] });
      }
      return (
        <div key={i} className="space-y-1">
          {runs.map((r, j) =>
            r.list ? (
              <ul key={j} className="list-disc space-y-0.5 pl-5">{r.lines.map((l, k) => <li key={k}><Bold text={l.replace(/^\s*[-*•]\s/, "")} /></li>)}</ul>
            ) : (
              <p key={j} className="whitespace-pre-wrap"><Bold text={r.lines.join("\n")} /></p>
            ),
          )}
        </div>
      );
    })}
  </div>
);
const Bold: React.FC<{ text: string }> = ({ text }) => <>{text.split(/\*\*(.+?)\*\*/g).map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s))}</>;
