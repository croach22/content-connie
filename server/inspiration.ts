// Reels saved as references in ~/.connie/inspiration.json: a project made from one shows its title.
import fs from "node:fs";
import { readJson } from "./settings";

export type Reel = { id: string; file: string; title: string; url: string | null; note: string; addedAt: string };
const read = () => readJson<{ reels: Reel[] }>("inspiration", { reels: [] }).reels;

export const reels = () => read().map((r) => ({ ...r, missing: !fs.existsSync(r.file) }));
