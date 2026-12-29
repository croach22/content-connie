// Polish: the stops after an approved A-roll, each one a version the director reviews. The record is the
// hand-overs in the conversation: which stop a version is, and the version of the stop before it is built on.
import type { Message } from "./director";

// Graphics and sounds are one stop: the -memes file holds both, each sound its own audio item.
// `noun` and `start` word the Approve button ("Approve cut, start reframing"), so the labels follow this list.
export const FIRST_STEP = { id: "aroll", name: "A-roll", noun: "cut" } as const;
// Every stop a pack can list. `STOPS` is the default chain, every project's when its pack lists none.
export const STOP_DEFS = [
  { id: "reframe", name: "Reframe", noun: "framing", start: "start reframing" },
  { id: "captions", name: "Captions", noun: "captions", start: "add captions" },
  { id: "memes", name: "Graphics & sounds", noun: "graphics", start: "add graphics" },
] as const;
export type StopDef = (typeof STOP_DEFS)[number];
export type Stop = StopDef["id"];
export const STOPS: readonly StopDef[] = STOP_DEFS;
// print: the version's fingerprint at hand-over; parentPrint: its parent's when it was built on it. now / parentNow:
// the same files as they are now, filled in when the conversation is read.
export type HandedOver = { path: string; at: string; stop?: Stop; parent?: string; print?: string; parentPrint?: string; now?: string; parentNow?: string };

// `stale`: the stop before it has a newer version, or the version it was built on changed since (redone in place or
// edited by hand), so this one is rebuilt when that one is approved.
export type StopView = { id: Stop; name: string; project: string | null; parent: string | null; approved: boolean; stale: boolean };
// aroll: the cut the stops are built on, the latest version handed over without a stop.
export type Polish = { aroll: string | null; started: boolean; stops: StopView[]; here: Stop | null; next: Stop | null; building: Stop | null; finished: boolean; done: boolean };

export const isStop = (s: unknown, stops: readonly StopDef[] = STOPS): s is Stop => stops.some((x) => x.id === s);
export const stopName = (id: Stop) => STOP_DEFS.find((s) => s.id === id)!.name;

export const polishOf = (handed: HandedOver[], messages: Message[], project: string, chain: readonly StopDef[] = STOPS): Polish => {
  // A new A-roll starts Polish over: every stop was built on the old one.
  const since = handed.findLastIndex((h) => !h.stop);
  const latest = new Map<Stop, HandedOver>();
  for (const h of handed.slice(since + 1)) if (h.stop) latest.set(h.stop, h);
  const aroll = handed[since]?.path;

  const stops: StopView[] = [];
  for (const { id, name } of chain) {
    const h = latest.get(id);
    const before = stops.at(-1);
    const verdict = h && messages.filter((m) => m.by === "director" && m.project === h.path && m.at >= h.at).at(-1);
    // An approval holds for the file as it was approved: edited by hand since, it is asked for again.
    const held = !!verdict?.approved && !(verdict.print && h?.now && verdict.print !== h.now);
    stops.push({
      id,
      name,
      project: h?.path ?? null,
      parent: h?.parent ?? null,
      approved: held,
      stale: !!h && ((!!before && (before.stale || h.parent !== before.project)) || (!!h.parentPrint && !!h.parentNow && h.parentNow !== h.parentPrint)),
    });
  }
  const here = handed.findLast((h) => h.path === project)?.stop ?? null;
  const i = here ? stops.findIndex((s) => s.id === here) : -1;
  const next = here ? (stops[i + 1]?.id ?? null) : chain[0].id;

  // What the director last asked for, until a hand-over answers it.
  const last = messages.at(-1);
  let building: Stop | null = null;
  if (last?.by === "director") {
    if (last.polish) building = chain[0].id;
    else if (last.stop && last.approved) {
      const after = stops[stops.findIndex((s) => s.id === last.stop) + 1];
      if (after && (!after.project || after.stale)) building = after.id;
    } else if (last.stop && last.edits?.length) building = last.stop;
  }
  const started = latest.size > 0 || messages.some((m) => m.polish && m.project === aroll);
  const finished = stops.every((s) => s.project && !s.stale) && stops.at(-1)!.approved;
  // Done once the last step was approved on this A-roll; later edits hand over new versions but ask nothing.
  // The editor panel goes chat-only on the same rule.
  const arollAt = handed[since]?.at ?? "";
  // A stop gone stale (a caption fixed after graphics were built) is rebuilt first, so the final carries it.
  const done = (finished || messages.some((m) => m.by === "director" && m.approved && m.stop === chain.at(-1)!.id && m.at > arollAt)) && !stops.some((s) => s.stale);
  return { aroll: aroll ?? null, started, stops, here, next, building, finished, done };
};
