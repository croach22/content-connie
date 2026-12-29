// Regression snapshot: what the editor reports for its projects, as one JSON document: Home cards, each project,
// the version menu and director view of every timeline, and `director polish`. A change must leave it unchanged.
//   CONNIE_HOME=<frozen copy> npx tsx scripts/snapshot.ts [--project <id>] [extra.editor.json …] > snapshot.json
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { threads, view } from "../server/director";
import { around, cards, project } from "../server/filing";
import { USER_DIR } from "../server/settings";

const main = async () => {
  const args = process.argv.slice(2);
  const only = args.includes("--project") ? args[args.indexOf("--project") + 1] : null;
  const extra = args.filter((a, i) => a !== "--project" && args[i - 1] !== "--project");
  const all: { id: string; clips: { versions: { file: string; stages: string[] }[] }[] }[] = JSON.parse(fs.readFileSync(path.join(USER_DIR, "projects.json"), "utf8")).projects;
  const projects = only ? all.filter((p) => p.id === only) : all;
  const files = [...new Set([...projects.flatMap((p) => p.clips.flatMap((c) => c.versions.flatMap((v) => [v.file, ...v.stages]))), ...extra.map((f) => path.resolve(f))])].filter((f) => fs.existsSync(f));
  // `polish` opens a conversation for a file that has none, so it runs only where one exists.
  const known = threads();
  const polish = (f: string) => (known.some((t) => t.projects.includes(f)) ? execFileSync("npx", ["tsx", path.join(import.meta.dirname, "director.ts"), "polish", f], { encoding: "utf8" }) : null);
  const out = {
    cards: only ? null : await cards(),
    projects: await Promise.all(projects.map((p) => project(p.id))),
    files: await Promise.all(files.map(async (f) => ({ file: f, around: await around(f), director: view(f), polish: polish(f) }))),
  };
  process.stdout.write(`${JSON.stringify(out, null, 1)}\n`);
};
void main();
