// Client side of server/review.ts: shapes and calls for the review board and clip screen (the editor's side).
// The client's page lives in client/ and never imports this.
export type Seg = [number, number];
export type Version = {
  id: string;
  publicN: number | null;
  internalName: string;
  duration: number;
  segments: Seg[];
  render: string;
  preview: string | null;
  createdAt: string;
  approvedAt?: string;
  timeline?: string;
  timelineDiff: null | { changed: false } | { changed: true; segments: Seg[]; duration: number };
};
export type ClipStatus = "internal" | "approved" | "changes_requested" | "client_approved";
export type Comment = {
  id: string;
  clip: string;
  versionId: string;
  clipSeconds: number;
  endSeconds?: number;
  source: { file: string; seconds: number; segment: number } | null;
  text: string;
  author: { name: string; role: "editor" | "client" | "agent" };
  visibility: "public" | "internal";
  kind: "note" | "change_note" | "approval";
  parentId: string | null;
  number: number;
  resolved: boolean;
  near: string;
  origin: "local" | "outside" | "timeline";
  createdAt: string;
};
export type Clip = { key: string; rank: number; title: string; status: ClipStatus; sharedVersionId: string | null; versions: Version[]; comments: Comment[] };
export type Episode = { episode: string; dir: string; source: { file: string; fps: number }; clips: Clip[] };
export type OutsideClip = {
  key: string;
  rank: number;
  title: string;
  status: ClipStatus;
  version: { id: string; n: number; duration: number; media: string };
  comments: Pick<Comment, "id" | "clipSeconds" | "text" | "author" | "kind" | "parentId" | "number" | "createdAt">[];
};
export type Manifest = { episode: string; generatedAt: string; clips: OutsideClip[] };

const get = async <T>(url: string): Promise<T> => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(await r.text());
  return r.json();
};
const post = async <T>(url: string, body: unknown): Promise<T> => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text());
  return r.json();
};
const q = (ep: string) => `ep=${encodeURIComponent(ep)}`;

export const reviewApi = {
  episodes: () => get<{ name: string; dir: string; registered: boolean }[]>("/api/review/episodes"),
  register: (ep: string) => post<unknown>(`/api/review/register?${q(ep)}`, {}),
  episode: (ep: string) => get<Episode>(`/api/review/episode?${q(ep)}`),
  comment: (ep: string, c: { clip: string; versionId: string; clipSeconds: number; endSeconds?: number; text: string; visibility: "public" | "internal"; parentId?: string | null }) =>
    post<Comment>(`/api/review/comment?${q(ep)}`, c),
  resolve: (ep: string, id: string, resolved: boolean) => post<Comment>(`/api/review/resolve?${q(ep)}`, { id, resolved }),
  approve: (ep: string, clip: string, versionId: string) => post<Manifest>(`/api/review/approve?${q(ep)}`, { clip, versionId }),
  withdraw: (ep: string, clip: string) => post<Manifest>(`/api/review/withdraw?${q(ep)}`, { clip }),
  timeline: (ep: string, clip: string, versionId: string) => post<{ path: string }>(`/api/review/timeline?${q(ep)}`, { clip, versionId }),
};

export const mediaPath = (p: string) => `/media${p.split("/").map(encodeURIComponent).join("/")}`;
export const thumbUrl = (p: string, t = 3) => `/api/thumb?path=${encodeURIComponent(p)}&t=${t}`;
export { tc } from "../ui/format";
export const dur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};
export const STATUS: Record<ClipStatus, { label: string; cls: string }> = {
  internal: { label: "Internal", cls: "text-ink-2 border-app-hairline-strong" },
  approved: { label: "Shared", cls: "text-sky-600 border-sky-400/30 bg-sky-400/10" },
  changes_requested: { label: "Changes requested", cls: "text-amber-600 border-amber-400/30 bg-amber-400/10" },
  client_approved: { label: "Client approved", cls: "text-emerald-600 border-emerald-400/30 bg-emerald-400/10" },
};
