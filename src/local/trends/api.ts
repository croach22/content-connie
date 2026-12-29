// Client side of server/trends.ts: shapes and calls for the template shelf and the build screen.
export type Field = { flag: string; label: string; type: "text" | "number" | "choice"; default: string | number; choices?: string[]; min?: number; max?: number; step?: number; maxLength?: number };
export type Template = {
  id: string; name: string; aspect: string; accepts: ("photo" | "video")[]; min: number; max?: number; most?: number; best: string; blurb: string;
  credit: { handle: string; url: string }; song: string; fields: Field[]; editable?: boolean; subject?: boolean; ref: string | null;
};
export type Version = { id: string; file: string; createdAt: string; status: "rendering" | "ready" | "failed"; error?: string; options: Record<string, string | number>; media: string[] };
export type Note = { id: string; versionId: string; at: number; text: string; createdAt: string; resolved: boolean };
export type Build = {
  id: string; name: string; template: string; createdAt: string; media: string[]; subject: string | null; song: string | null; songStart: number;
  options: Record<string, string | number>; versions: Version[]; notes: Note[];
};
export type BuildCard = { id: string; name: string; template: string; createdAt: string; versions: number; openNotes: number; latest: string | null; rendering: boolean };
export type Overview = { dir: string; templates: Template[]; builds: BuildCard[] };
export type Scan = { photos: number; videos: number; usable: string[]; uses: number; audio: string[]; min: number; max: number | null; folders?: string[] };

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

export const trendsApi = {
  overview: () => get<Overview>("/api/trends"),
  build: (id: string) => get<Build | null>(`/api/trends/build?id=${encodeURIComponent(id)}`),
  scan: (folder: string, template: string) => get<Scan>(`/api/trends/scan?path=${encodeURIComponent(folder)}&template=${template}`),
  scanFavorites: (template: string) => get<Scan>(`/api/trends/scan?favorites=1&template=${template}`),
  create: (b: { template: string; name: string; folder?: string; favorites?: boolean; song?: string | null }) => post<Build>("/api/trends/new", b),
  update: (id: string, patch: Partial<Pick<Build, "name" | "media" | "subject" | "song" | "songStart" | "options">>) => post<Build>("/api/trends/update", { id, patch }),
  render: (id: string) => post<Build>("/api/trends/render", { id }),
  note: (id: string, n: { versionId: string; at: number; text: string }) => post<Build>("/api/trends/note", { id, ...n }),
  resolve: (id: string, noteId: string, resolved: boolean) => post<Build>("/api/trends/resolve", { id, noteId, resolved }),
  timeline: (id: string) => post<{ path: string }>("/api/trends/timeline", { id }),
  setRef: (template: string, file: string) => post<{ ref: string }>("/api/trends/ref", { template, file }),
};

export const mediaUrl = (p: string) => `/media${p.split("/").map(encodeURIComponent).join("/")}`;
export const thumbUrl = (p: string, t = 1) => `/api/thumb?path=${encodeURIComponent(p)}&t=${t.toFixed(2)}`;
export const tc = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${String(Math.floor((s % 1) * 10))}`;
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`;
};
export const openTrend = (id: string) => (location.href = `/?trend=${encodeURIComponent(id)}`);
