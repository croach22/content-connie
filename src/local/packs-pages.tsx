// The left menu's pack pages (Workflows, Sounds): read-only views over
// /api/packs (server/packs.ts): a pack is changed in its own folder, never from here.
import { Package } from "lucide-react";
import React, { useEffect, useState } from "react";
import type { packs as packsFn, standard as standardFn } from "../../server/packs";
import { go, mediaUrl, plural } from "./projects/api";
import { EmptyState } from "./ui/empty-state";

type Pack = ReturnType<typeof packsFn>[number];
type Standard = ReturnType<typeof standardFn>;
type Wf = NonNullable<Pack["workflow"]["value"]>;
const CARD = "rounded-[16px] border border-app-hairline bg-white";

const usePacksAnd = () => {
  const [got, setGot] = useState<{ packs: Pack[]; standard: Standard } | null>(null);
  useEffect(() => {
    void fetch("/api/packs")
      .then((r) => r.json())
      .then(setGot);
  }, []);
  return got;
};
const usePacks = () => usePacksAnd()?.packs ?? null;

const Title: React.FC<{ title: string; sub?: string }> = ({ title, sub }) => (
  <div className="mb-6">
    <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{title}</h1>
    {sub && <p className="mt-1 max-w-[640px] text-[13px] leading-[1.5] text-ink-2">{sub}</p>}
  </div>
);

const NoPacks: React.FC = () => (
  <EmptyState
    icon={Package}
    title="No packs yet"
    text="A pack holds one account's look, sounds and way of working. Add its folder in Settings to see it here."
    action={{ label: "Open Settings", onClick: () => go("/?home=settings") }}
  />
);

const PackHead: React.FC<{ p: Pack; children?: React.ReactNode }> = ({ p, children }) => (
  <div className="flex items-start gap-3 px-5 pb-3 pt-4">
    <div className="min-w-0 flex-1">
      <h2 className="text-[15px] font-semibold text-ink">{p.client ?? p.id}</h2>
      <div className="mt-0.5 truncate text-[12px] text-ink-3" title={p.dir}>
        {p.projects.length ? plural(p.projects.length, "project") : "No projects use it yet"}
      </div>
    </div>
    {children}
  </div>
);

const Pages: React.FC<{
  title: string;
  sub: string;
  render: (p: Pack) => React.ReactNode;
  after?: React.ReactNode;
  wide?: boolean;
}> = ({ title, sub, render, after, wide }) => {
  const packs = usePacks();
  return (
    <section className={`w-full ${wide ? "max-w-[1180px]" : "max-w-[860px]"} space-y-5 pb-10`}>
      <Title title={title} sub={sub} />
      {!packs && <div className="le-skeleton h-40 w-full" />}
      {packs?.length === 0 && <NoPacks />}
      {packs?.map((p) => (
        <section key={p.dir} className={CARD}>
          {render(p)}
        </section>
      ))}
      {after}
    </section>
  );
};

// ---- Workflows: the design prototype's page as it is (proto.css), one card per pack: name, the pack and who it's
// built for, from → to, then a filmstrip of the steps with who approves each. A pack's look/workflow.json gives
// the words, stills and approvers; a pack without them gets its steps worded from its settings, with no stills.
const FROM: Record<string, string> = { moments: "A long recording", scripts: "A film day's takes and scripts", videos: "Selects from many clips" };
const NAME: Record<string, string> = { moments: "Clips from a long recording", scripts: "Scripts matched to their takes", videos: "Videos planned from many clips" };
type Cap = { font?: string; weight?: string; max_words?: number };
type Step = { name: string; line: string; approver?: string; still?: string | null; sound?: boolean };
const stepsOf = (w: Wf, cap?: Cap, noPack?: boolean): Step[] => [
  ...(w.videos === "many"
    ? w.batch.map((b) =>
        b === "moments"
          ? { name: "Pick the moments", line: "Connie proposes the videos to make from the footage." }
          : { name: "Cut them all", line: "Each proposed video gets its A-roll cut, a few at a time." },
      )
    : []),
  { name: "A-roll", line: "The spoken cut: the best takes in order, stumbles and repeats gone." },
  ...w.stops.map((s) =>
    s.id === "reframe"
      ? { name: s.name, line: "Framed for the video's shape around the people in it." }
      : s.id === "captions"
        ? { name: s.name, line: cap?.font ? `Word by word in ${cap.font}${cap.max_words ? `, up to ${plural(cap.max_words, "word")} a page` : ""}.` : "Word by word in the account's caption look." }
        : { name: "Graphics, B-roll & sounds", line: noPack ? "Pictures, B-roll and sounds Connie picks for the cut." : "Laid on the cut from the pack's look and bank." },
  ),
  w.finish === "batch" ? { name: "Finish all at once", line: "Every video is finished together, with a redo for any one." } : { name: "Finish", line: "Each video is approved and exported on its own." },
];

const WorkflowCard: React.FC<{ p: Pack; standard?: boolean }> = ({ p, standard }) => {
  const w = p.workflow.value;
  const pack = p.name ?? p.client ?? p.id;
  if (!w)
    return (
      <div className="wfc">
        <div className="wfc-h">
          <div>
            <h2>{pack}</h2>
            <span className="wfc-k text-amber-700">Couldn't read this pack's workflow: {p.workflow.error}</span>
          </div>
        </div>
      </div>
    );
  // The standard steps all stop for your approve (Auto in the panel skips them).
  const steps: Step[] = w.steps ?? stepsOf(w, p.captions.value as Cap | undefined, standard).map((s) => (standard ? { ...s, approver: "you" } : s));
  const ar = !w.shape ? "16/9" : w.shape === "9:16" ? "3/4" : w.shape.replace(":", "/");
  const from = w.from ?? (w.videos === "many" ? FROM[w.unit] : "Your footage");
  const to = w.to ?? (w.videos === "many" ? `Several videos, ${w.finish === "batch" ? "finished together" : "each finished on its own"}` : "One finished video");
  const dot = (who: string) => (who === "you" ? "var(--accent)" : (w.approvers[who] ?? p.accent ?? "var(--text-2)"));
  return (
    <div className="wfc">
      <div className="wfc-h">
        <div>
          <h2>{standard ? "The standard steps" : (w.name ?? (w.videos === "many" ? NAME[w.unit] : "One video per project"))}</h2>
          <span className="wfc-k">
            {standard ? "Every project without a pack" : `From the ${pack} pack${w.for ? ` · ${w.for}` : ""}`}
            {!standard && !p.workflow.own && " · the default workflow"}
          </span>
        </div>
        <span className="fill" />
        <div className="wfc-io">
          <span>{from}</span>
          <i>→</i>
          <span>{to}</span>
        </div>
      </div>
      <div className="wfc-line" style={{ gridTemplateColumns: `repeat(${steps.length},minmax(0,1fr))` }}>
        {steps.map((s, i) => {
          const auto = !s.approver || s.approver === "auto";
          return (
            <div key={i} className={`wst ${auto ? "auto" : "stop"}`}>
              {s.still && (
                <div className={`fr ${s.sound ? "snd" : ""}`} style={{ aspectRatio: ar, backgroundImage: `url("${mediaUrl(s.still)}")` }}>
                  {s.sound && w.wave && <span className="wv" style={{ backgroundImage: `url("${mediaUrl(w.wave)}")` }} />}
                </div>
              )}
              <div className="wst-n">
                <span>{i + 1}</span>
                {s.name}
              </div>
              <div className="wst-d">{s.line}</div>
              {s.approver && (
                <div className="wst-g">
                  {auto ? <i /> : <i style={{ background: dot(s.approver) }} />}
                  {auto ? "Runs on its own" : s.approver === "you" ? "You approve" : `${s.approver} approves`}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {!w.steps && (
        <div className="wst-g" style={{ marginTop: 16, color: "var(--text-2)" }}>
          <i style={{ background: "var(--accent)" }} />
          The client reviews each draft in the editor or in chat with Connie: notes, approve or redo.
        </div>
      )}
    </div>
  );
};
export const WorkflowsSection: React.FC = () => {
  const got = usePacksAnd();
  const packs = got?.packs;
  // With no pack, the steps every project gets, drawn like a pack's (no stills), above the line on adding one.
  const std = got?.standard;
  const asPack = std && ({ dir: "", id: "standard", name: null, client: null, accent: null, workflow: { ...std.workflow, own: false }, captions: std.captions } as unknown as Pack);
  return (
    <div className="proto w-full">
      <div className="page-head">
        <h1>Workflows</h1>
        <span className="sub">How each kind of video gets made, and who says yes. They come with your packs.</span>
        <span className="fill" />
      </div>
      {!packs && <div className="le-skeleton h-40 w-full" />}
      {packs?.length === 0 && asPack && <WorkflowCard p={asPack} standard />}
      {packs?.length === 0 && <NoPacks />}
      {packs?.map((p) => <WorkflowCard key={p.dir} p={p} />)}
    </div>
  );
};

// ---- Sounds: every audio file in a pack, with the role the graphics step gives it.
const SoundsCard: React.FC<{ p: Pack }> = ({ p }) => {
  const groups = [...new Set(p.sounds.map((s) => s.group))];
  return (
    <>
      <PackHead p={p}>
        <span className="text-[12px] text-ink-3">{plural(p.sounds.length, "sound")}</span>
      </PackHead>
      {p.sounds.length === 0 ? (
        <div className="px-5 pb-5 text-[12px] text-ink-3">This pack has no sounds of its own.</div>
      ) : (
        <div className="space-y-4 px-5 pb-5">
          {groups.map((g) => (
            <div key={g}>
              <h3 className="mb-1.5 text-[12px] font-semibold capitalize text-ink-2">{g}</h3>
              <div className="divide-y divide-app-hairline overflow-hidden rounded-[12px] border border-app-hairline">
                {p.sounds
                  .filter((s) => s.group === g)
                  .map((s) => (
                    <div key={s.file} className="flex min-h-10 items-center gap-3 px-3 py-1.5">
                      <span className="min-w-0 flex-1 truncate text-[13px] text-ink" title={s.file}>
                        {s.name}
                      </span>
                      {s.role && <span className="rounded-[6px] bg-black/[0.05] px-1.5 py-0.5 text-[11px] text-ink-2">{s.role}</span>}
                      {s.tags.length > 0 && <span className="max-w-[220px] truncate text-[11px] text-ink-3">{s.tags.join(", ")}</span>}
                      <audio controls preload="none" src={mediaUrl(s.file)} className="h-8 w-[220px] shrink-0" />
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
};
export const SoundsSection: React.FC = () => (
  <Pages title="Sounds" sub="Each pack's sound effects, music and meme-bank clips with sound. A role says where the graphics step uses it." render={(p) => <SoundsCard p={p} />} />
);
