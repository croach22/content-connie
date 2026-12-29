// The four steps of a video (A-roll, then the Polish stops) read from the Director conversation, so the
// stepper, Approve and the home cards agree. Each step is its own file; A-roll runs in rounds until approved.
import type { Message } from "../../../server/director";
import { FIRST_STEP, STOP_DEFS, type Polish, type Stop } from "../../../server/polish";

export type StepId = "aroll" | Stop;
export type Step = {
  id: StepId;
  name: string;
  noun: string; // what is approved: "cut", "framing"
  start?: string; // what beginning this step does: "start reframing"
  project: string | null;
  approved: boolean;
  stale: boolean;
  building: boolean;
};

export const versionName = (p: string) => p.split("/").pop()!.replace(/\.editor\.json$/, "");

export const stepsOf = (messages: Message[], polish: Polish, path: string): { steps: Step[]; here: StepId } => {
  // A stop redone under a new name leaves its older file in the messages; it is still that stop, not the cut.
  const aroll = polish.aroll ?? (polish.here ? null : path);
  const verdict = messages.filter((m) => m.by === "director" && m.project === aroll && !m.stop).at(-1);
  const last = messages.at(-1);
  const arollBuilding = !!last && last.by === "director" && last.project === aroll && !last.approved && !last.polish && !!(last.edits?.length || last.text);
  const steps: Step[] = [
    // Edited by hand after the first stop was built on it, the cut is approved again to rebuild that stop.
    { ...FIRST_STEP, project: aroll, approved: (!!verdict?.approved || polish.started) && !(polish.stops[0]?.stale && polish.stops[0].parent === aroll), stale: false, building: arollBuilding },
    ...polish.stops.map((s) => {
      const def = STOP_DEFS.find((d) => d.id === s.id)!;
      return { id: s.id, name: s.name, noun: def.noun, start: def.start, project: s.project, approved: s.approved, stale: s.stale, building: polish.building === s.id };
    }),
  ];
  return { steps, here: polish.here ?? "aroll" };
};

// Whose move it is, in the words the panel and the home screen use.
export const waitingLine = (steps: Step[], status: "waiting" | "working" | "offline"): string | null => {
  const busy = steps.find((s) => s.building);
  if (busy) return status === "offline" ? `Sent to Connie · ${busy.name}` : `Connie is working on ${busy.name}`;
  return null;
};
