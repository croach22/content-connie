// Claude's side of the home screen. Only the record changes; timelines and footage are never touched.
//   file <timeline> [--project "…"] [--clip "…"] [--client "…"] [--pack <folder>] [--finished]
//        put a timeline in a project, as a version of a clip; --pack sets the project's pack, --finished marks a
//        video delivered before the app kept its steps (it shows as done)
//   scan <folder> [--project "…"] [--client "…"]                 file every timeline in a folder
//   new <footage folder> [--pack <folder>] [--project "…"] [--client "…"]   the project for that footage (the one it
//        already has, else a new one); prints its id, which the batch commands take
//   list                                                       projects, clips and versions
import fs from "node:fs";
import path from "node:path";
import { cards, createProject, fileFolder, fileTimeline, project, projectForFolder, setPack } from "../server/filing";
import { isPack } from "../server/pack";

const [cmd, target, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const full = path.resolve(target ?? "");
const pack = flag("pack") && path.resolve(flag("pack")!);
if (pack && !isPack(pack)) {
  console.error(`--pack ${pack}: no pack.json there`);
  process.exit(1);
}
const hints = { project: flag("project"), clip: flag("clip"), client: flag("client"), pack: pack || undefined, finished: rest.includes("--finished") };
if (cmd !== "list" && (!target || !fs.existsSync(full))) {
  console.error("Usage: projects file <timeline> | scan <folder> | new <footage folder> | list");
  process.exit(1);
}
if (cmd === "new") {
  if (!fs.statSync(full).isDirectory()) {
    console.error(`${full} is not a folder`);
    process.exit(1);
  }
  const had = projectForFolder(full);
  const id = had ?? createProject({ name: hints.project ?? path.basename(full), client: hints.client, folder: full });
  if (pack) setPack(id, pack);
  console.log(id);
  console.error(had ? `That footage already has a project: ${id}` : `New project ${id}`);
} else if (cmd === "file") console.log(fileTimeline(full, hints) ? "Filed." : "Not filed: trend builds and review episodes keep their own records.");
else if (cmd === "scan") console.log(`${fileFolder(full, hints)} timelines looked at.`);
else
  for (const c of await cards()) {
    console.log(`${c.name}${c.client ? ` (${c.client})` : ""}${c.missing ? " [drive not connected]" : ""}${c.problem ? ` [${c.problem}]` : ""}`);
    const p = c.kind === "project" ? await project(c.id) : null;
    for (const clip of p?.clips ?? []) console.log(`  ${clip.name}: ${clip.versions.map((v) => v.label).join(", ")}`);
  }
