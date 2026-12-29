// The Agent panel: Connie's steps, the conversation, what Connie is doing, Approve and the message box.
// Everything leaves through the Director provider's send, so rounds keep the format scripts/director.ts reads.
import { ArrowUp, Check, Loader2, MapPin, Square, X } from "lucide-react";
import { toast } from "sonner";
import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { ReviewComment } from "@/components/nle-editor/editor/state/types";
import type { Message } from "../../../server/director";
import { useComments } from "../comments";
import { runLine, useDirector } from "../director/provider";
import { getProjectPath } from "../project-api";
import { clock, timeOfDay } from "../ui/format";
import { batchApi, unitTitle, useBatchAround } from "../projects/batch-panel";
import { projectUrl } from "../projects/api";
import { stepsOf, versionName, waitingLine, type Step, type StepId } from "./steps";

const AUTO_NOTE = "Auto: build the remaining steps one after another without waiting for me, and stop at the last one.";

// Manual or Auto is remembered per shoot folder, so every version of a video keeps it.
const useAuto = (path: string) => {
  const key = `connie:auto:${path.split("/").slice(0, -1).join("/")}`;
  const [auto, set] = useState(() => localStorage.getItem(key) === "1");
  return [auto, (on: boolean) => (set(on), localStorage.setItem(key, on ? "1" : "0"))] as const;
};

// In a many-video project the stepper starts with the project's batch steps: what Connie proposed, then the cuts
// with a count. Both open the project page, where those are reviewed; the video's own A-roll is its cut.
type BatchSteps = { unit: string; cuts: string; open: () => void };
const Stepper: React.FC<{ steps: Step[]; here: StepId; auto: boolean; onAuto?: (on: boolean) => void; onOpen: (p: string) => void; batch?: BatchSteps | null }> = ({ steps, here, auto, onAuto, onOpen, batch }) => {
  const path = getProjectPath();
  return (
    <div className="shrink-0 border-b border-app-hairline px-4 pb-3 pt-4">
      <ol className="flex items-start" aria-label="Steps">
        {batch && (
          <li className="relative flex flex-1 flex-col items-start">
            <span className="absolute left-3 right-0 top-[5px] h-px bg-ink" />
            <button type="button" onClick={batch.open} title={`Open the ${batch.unit.toLowerCase()}`} className="relative z-[1] flex flex-col items-start gap-1.5 bg-white pr-1 text-left">
              <span className="grid size-[11px] place-items-center rounded-full border-[1.5px] border-ink bg-ink" />
              <span className="whitespace-nowrap text-[12px] text-ink-2 hover:text-ink">{batch.unit}</span>
            </button>
          </li>
        )}
        {steps.map((s, i) => {
          // In Auto a step is passed once the next one is built on it, without its own approval.
          const done = !s.stale && (s.approved || steps.slice(i + 1).some((l) => l.project && !l.stale));
          const on = s.id === here;
          const batchStep = !!batch && s.id === "aroll";
          const canOpen = batchStep || (!!s.project && s.project !== path);
          const name = batchStep ? `Cuts ${batch.cuts}` : s.name;
          return (
            <li key={s.id} className="relative flex flex-1 flex-col items-start last:flex-none">
              {i < steps.length - 1 && <span className={`absolute left-3 right-0 top-[5px] h-px ${done ? "bg-ink" : "bg-app-hairline-strong"}`} />}
              <button
                type="button"
                disabled={!canOpen}
                onClick={() => (batchStep ? batch.open() : canOpen && onOpen(s.project!))}
                aria-current={on ? "step" : undefined}
                title={batchStep ? "Open all the cuts" : s.project ? (canOpen ? `Open ${s.name}` : undefined) : "Not built yet"}
                className="relative z-[1] flex flex-col items-start gap-1.5 bg-white pr-1 text-left disabled:cursor-default"
              >
                <span
                  className={`grid size-[11px] place-items-center rounded-full border-[1.5px] ${
                    done ? "border-ink bg-ink" : on ? "border-ink bg-white ring-[3px] ring-inset ring-white" : s.building ? "border-app-accent bg-white" : "border-app-hairline-strong bg-white"
                  }`}
                >
                  {on && !done && <span className="size-[5px] rounded-full bg-ink" />}
                </span>
                <span className={`whitespace-nowrap text-[12px] ${on ? "font-semibold text-ink" : s.project ? "text-ink-2 hover:text-ink" : "text-ink-3"}`}>{name}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {/* A batch finished together moves on only when every video is approved, so it has no Auto. */}
      {onAuto && <div className="mt-2.5 flex justify-end">
        <div className="flex rounded-[10px] bg-app-raised p-[2px] text-[12px] font-medium" role="radiogroup" aria-label="Run mode">
          {[false, true].map((a) => (
            <button
              key={String(a)}
              type="button"
              role="radio"
              aria-checked={auto === a}
              onClick={() => onAuto(a)}
              title={a ? "Approving runs every remaining step without stopping, then stops at the last one" : "Connie stops after each step for you to approve"}
              className={`h-6 rounded-[8px] px-2.5 ${auto === a ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-ink-2 hover:text-ink"}`}
            >
              {a ? "Auto" : "Manual"}
            </button>
          ))}
        </div>
      </div>}
    </div>
  );
};

const Where: React.FC<{ c: Pick<ReviewComment, "about" | "point" | "general"> }> = ({ c }) =>
  c.point ? (
    <span className="flex items-center gap-1 text-[11.5px] text-ink-3">
      <MapPin className="size-3 shrink-0" /> On the picture
    </span>
  ) : c.about ? (
    <span className="line-clamp-2 text-[11.5px] text-ink-3">On {c.about}</span>
  ) : null;

const ConnieLine: React.FC<{ m: Message; step: string; onOpen: (p: string) => void }> = ({ m, step, onOpen }) => {
  const here = m.project === getProjectPath();
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-[12px] text-ink-3">
        <Check className="size-3.5" />
        <span>
          {[step, versionName(m.project).match(/[-.](v\d+)(?:$|[-.])/)?.[1], timeOfDay(m.at)].filter(Boolean).join(" · ")}
        </span>
        {!here && (
          <button type="button" onClick={() => onOpen(m.project)} className="ml-auto text-ink-2 underline underline-offset-2 hover:text-ink">
            Open
          </button>
        )}
      </div>
      <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.5] text-ink">{m.text}</div>
    </div>
  );
};

// A comment the player bar points at is outlined; rows carry data-key so the panel can scroll to them.
const LIT = "rounded-[8px] bg-white ring-2 ring-app-accent";

const YourLine: React.FC<{ m: Message; stepName: (id?: string) => string; firstStop: string; onSeek: (f: number) => void; missing: boolean; lit?: string | null }> = ({ m, stepName, firstStop, onSeek, missing, lit }) => {
  const here = m.project === getProjectPath();
  return (
    <div className="ml-8 space-y-1 rounded-[14px] bg-app-well px-3.5 py-2.5 text-[13px] leading-[1.45]">
      {m.approved && <div className="font-medium">Approved {stepName(m.stop)}</div>}
      {m.polish && !m.approved && <div className="font-medium">Go on to {firstStop}</div>}
      {m.edits?.map((e, i) => (
        <div key={i} data-key={`${m.id}:${i}`} className={`-mx-1.5 flex gap-2 px-1.5 py-0.5 ${lit === `${m.id}:${i}` ? LIT : ""}`}>
          <button type="button" disabled={!here || e.frame == null} onClick={() => onSeek(e.frame!)} className="w-9 shrink-0 self-start text-left tabular-nums text-app-accent disabled:text-ink-3">
            {e.seconds == null ? "All" : clock(e.seconds)}
          </button>
          <span className="min-w-0 break-words">
            <Where c={{ about: e.about, point: e.point }} />
            {e.text}
          </span>
        </div>
      ))}
      {m.text && m.text !== AUTO_NOTE && <div className="whitespace-pre-wrap break-words">{m.text}</div>}
      {m.text === AUTO_NOTE && <div className="text-ink-2">Auto: run the rest</div>}
      <div className="text-[11px] text-ink-3">
        You · {timeOfDay(m.at)} · {m.read ? "Connie has it" : missing ? "Saved, not seen yet" : "Sent to Connie"}
      </div>
    </div>
  );
};

export type AgentHandle = { focus: () => void; show: (key: string) => void };

export const AgentPanel = React.forwardRef<AgentHandle, { frame: number; fps: number; onSeek: (frame: number) => void; lit?: string | null }>(({ frame, fps, onSeek, lit }, ref) => {
  const { messages, drafts, send, sending, polish, status, openVersion, loaded, online, finished, run, stopRun, retryRun, autoSend } = useDirector();
  const { addNote, write } = useComments();
  const path = getProjectPath()!;
  const [auto, setAuto] = useAuto(path);
  const [text, setText] = useState("");
  const [atFrame, setAtFrame] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => ({
    focus: () => (setAtFrame(true), input.current?.focus()),
    show: (key) => document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }),
  }));
  useEffect(() => void end.current?.scrollIntoView({ block: "end" }), [messages.length]);

  const around = useBatchAround(path, messages.length);
  // In a many-video project a video's A-roll is its cut. Finished as a batch, a stop is built only once it is the
  // batch's stop, so an approval here doesn't read as Connie starting the next one for this video alone.
  const many = !!around;
  const batchFinish = around?.view.workflow.finish === "batch";
  const batchStop = around?.view.finishing?.stop;
  const { steps, here } = useMemo(() => {
    const s = stepsOf(messages, polish, path);
    if (!many) return s;
    return { ...s, steps: s.steps.map((x) => ({ ...x, name: x.id === "aroll" ? "Cut" : x.name, building: x.building && (!batchFinish || x.id === "aroll" || x.id === batchStop) })) };
  }, [messages, polish, path, many, batchFinish, batchStop]);
  const cuts = around?.view.batch.kept ? around.view.batch.cuts : null;
  const batchSteps = around && cuts ? { unit: unitTitle(around.view), cuts: `${cuts.filter((c) => c.state === "approved").length}/${cuts.length}`, open: () => location.assign(projectUrl(around.id)) } : null;
  const step = steps.find((s) => s.id === here)!;
  const next = steps[steps.indexOf(step) + 1];
  const stepName = (id?: string) => steps.find((s) => s.id === (id ?? "aroll"))?.name ?? "this cut";
  // A whole video has no steps: its versions carry none.
  const stepOfLine = (m: Message) => (m.stop ? stepName(m.stop) : finished ? "" : (steps.find((s) => s.project === m.project)?.name ?? steps[0].name));
  const live = online ? runLine(run, messages.at(-1)?.by === "director") : "Can't reach the editor. Reconnecting…";
  const busy = live ?? waitingLine(steps, status);

  const add = () => {
    if (!text.trim()) return;
    addNote(text.trim(), atFrame ? frame : null);
    setText("");
  };
  // Approving the first step locks it (APPROVED) and asks for the next in the same breath; it asks first,
  // because every later step is built on it.
  const approve = async () => {
    // Finished as a batch, a cut is approved through the batch, which starts every video's stops with the last one.
    if (step.id === "aroll" && around && batchFinish) {
      setConfirming(false);
      await batchApi.send({ id: around.id, approveCut: path }).catch((e) => toast.error((e as Error).message));
      return;
    }
    if (batchFinish) {
      await send({ approved: true });
      return;
    }
    if (step.id === "aroll") {
      setConfirming(false);
      if (!(await send({ approved: true }))) return;
      await send(auto ? { polish: true, text: AUTO_NOTE } : { polish: true });
      return;
    }
    const ok = await send(auto && next ? { approved: true, text: AUTO_NOTE } : { approved: true });
    if (ok && next?.project && !next.stale) await openVersion(next.project);
  };

  // Once the last step has been approved the video is done: from then on the panel is only the chat,
  // even when later edits hand over new versions. Home's status reads the same `done`.
  const done = polish.done || finished;
  const label = batchFinish ? `Approve ${step.noun}` : auto && next && step.id === steps[0].id ? `Approve ${step.noun}, finish the rest` : next ? `Approve ${step.noun}, ${next.start}` : "Approve, it's done";
  const builtOn = steps.slice(1).map((x) => x.noun);
  const builtOnLine = builtOn.length ? `${(builtOn.length > 1 ? `${builtOn.slice(0, -1).join(", ")} and ${builtOn.at(-1)}` : builtOn[0]).replace(/^./, (c) => c.toUpperCase())} get built on it.` : "";

  const n = drafts.length;
  const older = step.project && step.project !== path;
  let action: React.ReactNode = null;
  if (done) action = null;
  else if (older) action = <p className="text-[12.5px] text-ink-2">This is an earlier version. The latest is in the version menu.</p>;
  else if (step.stale) action = <p className="text-[12.5px] text-ink-2">An earlier step changed, so Connie rebuilds this one.</p>;
  else if (step.building) action = null;
  else if (step.approved) {
    const ready = next?.project && !next.stale;
    action = (
      <div className="flex items-center gap-2">
        <span className="flex items-center gap-1.5 text-[13px] font-medium">
          <Check className="size-4" /> {`${step.name} approved`}
        </span>
        {ready && (
          <button type="button" className="le-btn ml-auto h-8 px-3 text-[13px]" onClick={() => void openVersion(next.project!)}>
            Go to {next.name}
          </button>
        )}
        {batchFinish && next && batchStop !== next.id && <span className="ml-auto text-[12.5px] text-ink-2">{next.name} starts once every video's {step.id === "aroll" ? "cut" : step.name} is approved</span>}
        {step.id === "aroll" && !polish.started && !batchFinish && (
          <button type="button" className="le-btn-primary ml-auto h-8 px-3 text-[13px]" disabled={sending} onClick={() => void send({ polish: true })}>
            Go on to {steps[1]?.name}
          </button>
        )}
      </div>
    );
  } else if (confirming) {
    action = (
      <div className="rounded-[12px] border border-app-hairline bg-app-well/60 p-3" role="group" aria-label="Confirm approval">
        <p className="text-[13.5px] leading-[1.45]">
          <span className="font-medium">Happy with this {step.noun}?</span> {builtOnLine}
        </p>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={sending} onClick={() => void approve()} className="le-btn-primary h-9 flex-1 rounded-[10px] text-[13px]">
            Yes, continue
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="le-btn h-9 flex-1 rounded-[10px] text-[13px]">
            Not yet
          </button>
        </div>
      </div>
    );
  } else {
    action = (
      <>
        <button
          type="button"
          disabled={sending || n > 0}
          title={n ? "Your comments are on their way to Connie" : undefined}
          onClick={() => (step.id === "aroll" ? setConfirming(true) : void approve())}
          className="flex h-10 w-full items-center justify-center rounded-[12px] bg-app-primary text-[14px] font-semibold text-white transition-colors hover:bg-[#26262a] disabled:opacity-40"
        >
          {label}
        </button>
        {auto && next && <p className="mt-1.5 text-[12px] text-ink-3">Auto runs {next.name} through {steps.at(-1)!.name} without stopping.</p>}
      </>
    );
  }

  if (!loaded) return <div className="h-full" aria-busy />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {!done && <Stepper steps={steps} here={here} auto={auto} onAuto={batchFinish ? undefined : setAuto} onOpen={(p) => void openVersion(p)} batch={batchSteps} />}
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
        {messages.length === 0 && (
          <p className="text-[13px] leading-[1.5] text-ink-2">
            {`Play the ${finished ? "video" : "cut"}. Click the picture or a line of the transcript to leave a comment.${autoSend ? " Each one goes to Connie a few seconds after you leave it." : ""}`}
          </p>
        )}
        {messages.map((m) => (m.by === "claude" ? <ConnieLine key={m.id} m={m} step={stepOfLine(m)} onOpen={(p) => void openVersion(p)} /> : <YourLine key={m.id} m={m} stepName={stepName} firstStop={steps[1]?.name ?? ""} onSeek={onSeek} missing={run.missing} lit={lit} />))}
        {/* What Connie said when a run ended without handing a version over: a question, or why she stopped. */}
        {run.said && !run.running && messages.at(-1)?.by !== "claude" && <div className="whitespace-pre-wrap break-words text-[13.5px] leading-[1.5] text-ink">{run.said}</div>}
        {busy && (
          <div className="flex items-center gap-2 text-[12.5px] text-ink-2" role="status">
            {run.running || status !== "offline" ? <Loader2 className="size-3.5 shrink-0 animate-spin text-app-accent" /> : <span className="size-1.5 shrink-0 rounded-full bg-ink-3" />}
            {/* An activity line stays one line; why Connie stopped or can't start wraps, since its words are the fix. */}
            <span className={`min-w-0 flex-1 ${run.running ? "truncate" : "break-words"}`} title={busy}>{busy}</span>
            {run.error && !run.running && (
              <button type="button" onClick={() => void retryRun()} className="le-btn h-7 shrink-0 px-2.5 text-[12px]" title="Give Connie the same notes again">
                Send notes again
              </button>
            )}
            {run.running && (
              <button type="button" onClick={() => void stopRun()} className="le-btn h-7 shrink-0 px-2.5 text-[12px]" title="Stop Connie. Your notes stay saved.">
                <Square className="size-3" /> Stop
              </button>
            )}
          </div>
        )}
        <div ref={end} />
      </div>
      <div className="shrink-0 space-y-3 border-t border-app-hairline p-4">
        {n > 0 && (
          <div>
            <div className="mb-1 text-[12px] font-medium text-ink-2">{autoSend ? "Going to Connie in a moment" : `Comments · ${n}`}</div>
            <div className="max-h-48 space-y-0.5 overflow-y-auto">
              {drafts.map((c) => (
                <div key={c.id} data-key={`draft:${c.id}`} className={`group flex items-start gap-2 rounded-app px-1 py-1 text-[13px] leading-[1.45] hover:bg-black/[0.03] ${lit === `draft:${c.id}` ? LIT : ""}`}>
                  <button type="button" disabled={c.general} onClick={() => onSeek(c.frame)} className="w-9 shrink-0 text-left tabular-nums text-app-accent disabled:text-ink-3">
                    {c.general ? "All" : clock(c.frame / fps)}
                  </button>
                  <span className="min-w-0 flex-1 break-words">
                    <Where c={c} />
                    {c.text}
                  </span>
                  <button type="button" aria-label="Remove comment" onClick={() => write((all) => all.filter((x) => x.id !== c.id))} className="grid size-5 shrink-0 place-items-center rounded text-ink-3 opacity-0 hover:bg-black/[0.06] hover:text-ink group-hover:opacity-100">
                    <X className="size-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
        {action}
        <div className="flex items-end gap-2 rounded-[16px] border border-app-hairline bg-white py-1.5 pl-3 pr-1.5 focus-within:border-app-hairline-strong">
          <div className="min-w-0 flex-1">
            <textarea
              ref={input}
              value={text}
              rows={1}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation(); // Space and arrows belong to the text here, not the player
                if (e.key === "Escape") input.current?.blur();
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  if (e.metaKey || e.ctrlKey) void send(text.trim() ? { text: atFrame ? `At ${clock(frame / fps)}: ${text.trim()}` : text.trim() } : {}).then((ok) => ok && setText(""));
                  else add();
                }
              }}
              aria-label="Tell Connie what to change"
              placeholder="Tell Connie what to change"
              className="max-h-32 w-full resize-none bg-transparent py-1.5 text-[14px] leading-5 text-ink outline-none placeholder:text-ink-3 [field-sizing:content]"
            />
            <button type="button" onClick={() => setAtFrame((v) => !v)} className="mb-0.5 rounded-[6px] px-1 text-[11.5px] tabular-nums text-ink-3 hover:bg-black/[0.04] hover:text-ink-2" title="About this moment, or the whole cut">
              {atFrame ? `At ${clock(frame / fps)}` : "Whole cut"}
            </button>
          </div>
          <button type="button" aria-label="Send to Connie" title="Goes to Connie with any other comments from the last few seconds (Enter)" disabled={!text.trim()} onClick={add} className="mb-0.5 grid size-8 shrink-0 place-items-center rounded-full bg-app-primary text-white disabled:opacity-30">
            <ArrowUp className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
});
AgentPanel.displayName = "AgentPanel";
