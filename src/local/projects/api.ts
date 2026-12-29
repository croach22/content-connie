// Browser side of projects → clips → versions (server/filing.ts).
import type { Card, ClipView, EditOp, ProjectView, VersionView } from "../../../server/filing";
import type { Reel } from "../../../server/inspiration";

export type { Card, ClipView, EditOp, ProjectView, VersionView };
export type SavedReel = Reel & { missing: boolean };

const enc = encodeURIComponent;
const ask = async (url: string, body?: unknown) => {
  const res = await fetch(url, body === undefined ? undefined : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
};

export const projectsApi = {
  cards: (): Promise<Card[]> => ask("/api/projects").then((j) => j.cards),
  one: (id: string): Promise<ProjectView | null> => ask(`/api/projects/one?id=${enc(id)}`),
  around: (file: string): Promise<{ project: ProjectView; clip: string | null } | null> => ask(`/api/projects/around?path=${enc(file)}`),
  folders: (): Promise<{ folder: string; project: string; client: string | null }[]> => ask("/api/projects/folders").then((j) => j.folders),
  create: (p: { name: string; client?: string; folder?: string | null }): Promise<{ id: string }> => ask("/api/projects/create", p),
  edit: (e: EditOp): Promise<unknown> => ask("/api/projects/edit", e),
  newTimeline: (t: { path: string; name: string; width: number; height: number; fps: number; project: string; clip: string }): Promise<{ path: string }> => ask("/api/projects/new", t),
  importDraft: (draft: string): Promise<{ path: string }> => ask("/api/import-draft", { draft }),
  reels: (): Promise<SavedReel[]> => ask("/api/inspiration").then((j) => j.reels),
};

export const timelineUrl = (file: string) => `/?project=${enc(file)}`;
export const projectUrl = (id: string) => `/?p=${enc(id)}`;
export const mediaUrl = (p: string) => `/media${p.split("/").map(enc).join("/")}`;
export const fileThumb = (p: string, t = 2) => `/api/thumb?path=${enc(p)}&t=${t.toFixed(2)}`;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// Moves between home screens without reloading the page; the shell in app.tsx listens for popstate.
export const go = (url: string) => {
  history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
};
