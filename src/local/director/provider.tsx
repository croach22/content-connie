// Director mode's shared state: the chat with Connie, her run, and sending a round. Comments go by themselves a few
// seconds after the last one, so quick comments travel as one round. Wraps both views: either can leave comments.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useFullState } from "@/components/nle-editor/editor/utils/use-context";
import { saveState } from "@/components/nle-editor/editor/state/persistance";
import type { ReviewComment } from "@/components/nle-editor/editor/state/types";
import type { RunState } from "../../../server/connie-runs";
import type { Beat, Message, Status } from "../../../server/director";
import type { Polish } from "../../../server/polish";
import { useComments } from "../comments";
import { listen } from "../live";
import { getProjectPath } from "../project-api";

// finished: a video filed already built, shown without steps.
type View = { status: Status; current: string; messages: Message[]; beats: Beat[]; polish: Polish; finished: boolean; run: RunState };
type Extra = { text?: string; approved?: boolean; polish?: boolean };
const NO_POLISH: Polish = { aroll: null, started: false, stops: [], here: null, next: null, building: null, finished: false, done: false };
type Ctx = View & { loaded: boolean; online: boolean; drafts: ReviewComment[]; sending: boolean; autoSend: boolean; send: (extra?: Extra) => Promise<boolean>; stopRun: () => Promise<void>; retryRun: () => Promise<void>; openVersion: (path: string) => Promise<void> };
const NO_RUN: RunState = { running: false, activity: null, error: null, said: null, at: null, cost: null, queued: false, elsewhere: false, missing: false };
const GATHER_MS = 3000; // comments left within this of each other go as one round

// Kept across a dev-server module reload, which would otherwise leave an open page reading a new, empty context.
// Outside a provider the page reads as not loaded yet, never null.
const DirectorContext: React.Context<Ctx | null> = ((globalThis as { __connieDirector?: React.Context<Ctx | null> }).__connieDirector ??= createContext<Ctx | null>(null));
const idle = async () => {};
const NOT_LOADED: Ctx = { status: "offline", current: "", messages: [], beats: [], polish: NO_POLISH, finished: false, run: NO_RUN, loaded: false, online: false, drafts: [], sending: false, autoSend: false, send: async () => false, stopRun: idle, retryRun: idle, openVersion: idle };
export const useDirector = (): Ctx => useContext(DirectorContext) ?? NOT_LOADED;

export const isDraft = (c: ReviewComment) => !c.resolved && !c.sentAt;

export const DirectorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const path = getProjectPath()!;
  const [view, setView] = useState<View>({ status: "offline", current: path, messages: [], beats: [], polish: NO_POLISH, finished: false, run: NO_RUN });
  const [sending, setSending] = useState(false);
  const state = useFullState();
  const live = useRef(state);
  live.current = state;
  const { comments, write } = useComments();
  const drafts = useMemo(() => comments.filter(isDraft), [comments]);

  // Until the first update arrives the steps aren't known; the panel shows nothing rather than a guess.
  const [loaded, setLoaded] = useState(false);
  const [online, setOnline] = useState(true);
  useEffect(
    () =>
      listen(
        `/api/director/events?path=${encodeURIComponent(path)}`,
        (data) => {
          const v = JSON.parse(data) as View | null;
          if (v?.messages && v.polish) (setView(v), setLoaded(true), setOnline(true));
        },
        setOnline,
      ),
    [path],
  );

  // Saved first: Claude reads the notes out of the project file as well as from the round.
  const send = useCallback(
    async (extra: Extra = {}) => {
      setSending(true);
      try {
        await saveState(live.current.undoableState, live.current.assetStatus);
        const { fps } = live.current.undoableState;
        const sent = (live.current.undoableState.comments ?? []).filter(isDraft).sort((a, b) => a.frame - b.frame);
        const res = await fetch(`/api/director/send?path=${encodeURIComponent(path)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...extra,
            edits: sent.map((c) => ({ text: c.text, about: c.about, source: c.source, point: c.point, under: c.under, frame: c.general ? null : c.frame, seconds: c.general ? null : c.frame / fps })),
          }),
        });
        if (!res.ok) throw new Error(await res.text());
        setView(await res.json());
        const ids = new Set(sent.map((c) => c.id));
        const sentAt = new Date().toISOString();
        write((all) => all.map((c) => (ids.has(c.id) ? { ...c, sentAt } : c)));
        return true;
      } catch (e) {
        toast.error("Couldn't send", { description: (e as Error).message });
        return false;
      } finally {
        setSending(false);
      }
    },
    [path, write],
  );

  // Notes go on their own, on a video filed already built too: the server starts Connie when no session listens.
  const autoSend = loaded;
  const draftKey = drafts.map((c) => `${c.id}:${c.text}`).join("|");
  useEffect(() => {
    if (!autoSend || !draftKey || sending) return;
    const t = setTimeout(() => void send(), GATHER_MS);
    return () => clearTimeout(t);
  }, [autoSend, draftKey, sending, send]);

  const stopRun = useCallback(async () => {
    const res = await fetch(`/api/director/stop?path=${encodeURIComponent(path)}`, { method: "POST" });
    if (res.ok) setView(await res.json());
  }, [path]);

  const retryRun = useCallback(async () => {
    const res = await fetch(`/api/director/retry?path=${encodeURIComponent(path)}`, { method: "POST" });
    if (res.ok) setView(await res.json());
  }, [path]);

  const openVersion = useCallback(async (next: string) => {
    await saveState(live.current.undoableState, live.current.assetStatus).catch(() => {});
    location.href = `/?project=${encodeURIComponent(next)}`;
  }, []);

  const value = useMemo(() => ({ ...view, loaded, online, drafts, sending, autoSend, send, stopRun, retryRun, openVersion }), [view, loaded, online, drafts, sending, autoSend, send, stopRun, retryRun, openVersion]);
  return <DirectorContext.Provider value={value}>{children}</DirectorContext.Provider>;
};

// Where Connie is with the latest round, in one line, for the Comments tab and the Agent panel.
export const runLine = (run: RunState, sentLast: boolean): string | null => {
  if (run.missing) return "Saved. Claude Code isn't installed on this Mac, so Connie can't pick it up.";
  if (run.running) return `Connie is working: ${run.activity ?? "Thinking"}`;
  if (run.error) return run.error;
  if (run.elsewhere && sentLast) return "Sent to Connie in your Claude chat. She picks it up there.";
  return null;
};

export const StatusLine: React.FC = () => {
  const { run, messages } = useDirector();
  const line = runLine(run, messages.at(-1)?.by === "director");
  if (!line) return null;
  return (
    <div className="flex items-center gap-1.5 text-[11px] text-ink-2" role="status">
      <span className={`size-1.5 shrink-0 rounded-full ${run.running ? "animate-pulse bg-app-accent" : "bg-ink-3"}`} />
      {line}
    </div>
  );
};
