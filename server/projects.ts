// Project files on disk: atomic writes, a watcher that reports outside edits, and a recent list.
// The watcher follows the directory, not the file, so editors that save by rename are still seen.
import fs from "node:fs";
import path from "node:path";
import { serializeProject, type ProjectFile } from "../src/local/project-format";
import { CACHE_DIR } from "./media";

export const readProject = (p: string) => fs.readFileSync(p, "utf8");

export const writeProject = (p: string, file: ProjectFile) => {
  const text = serializeProject(file);
  if (fs.existsSync(p) && fs.readFileSync(p, "utf8") === text) {
    return { text, mtime: fs.statSync(p).mtimeMs };
  }
  const tmp = `${p}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, p);
  return { text, mtime: fs.statSync(p).mtimeMs };
};

export const watchFile = (p: string, onText: (text: string) => void) => {
  let last = fs.existsSync(p) ? fs.readFileSync(p, "utf8") : "";
  let timer: NodeJS.Timeout | null = null;
  const check = () => {
    timer = null;
    try {
      const text = fs.readFileSync(p, "utf8");
      if (text !== last) {
        last = text;
        onText(text);
      }
    } catch {
      // Mid-rename: the next event will catch it.
    }
  };
  const watcher = fs.watch(path.dirname(p), (_event, name) => {
    if (name && name !== path.basename(p)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(check, 120);
  });
  return () => {
    watcher.close();
    if (timer) clearTimeout(timer);
  };
};

const RECENT = path.join(CACHE_DIR, "recent.json");
export const recentProjects = (): string[] => {
  try {
    return (JSON.parse(fs.readFileSync(RECENT, "utf8")) as string[]).filter((p) => fs.existsSync(p));
  } catch {
    return [];
  }
};
export const rememberProject = (p: string) => {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(RECENT, JSON.stringify([p, ...recentProjects().filter((x) => x !== p)].slice(0, 20)));
};
