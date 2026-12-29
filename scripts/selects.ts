// CLI for selects (server/selects.ts); works on the files directly, no server needed.
// Don't run a scan here while the home page's Scan is running: that would be two ffmpeg jobs at once.
import fs from "node:fs";
import path from "node:path";
import { pickSources, propose, readSelects, scan, updateSelect } from "../server/selects";

const USAGE = `npm run selects -- scan "<footage folder>" [--only C0062-C0099,C0111] [--force]
npm run selects -- propose "<footage folder>" tags.json
npm run selects -- set "<footage folder>" <id> [--status approved|denied|candidate] [--in 41.2] [--out 47] [--peak 44]
npm run selects -- list "<footage folder>" [--status approved] [--theme kitchen]`;

const [cmd, folder, ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
if (!cmd || !folder) throw new Error(USAGE);
const root = path.resolve(folder);

if (cmd === "scan") {
  const rels = pickSources(root, flag("only"));
  console.log(`scanning ${rels.length} source(s) in ${root}`);
  await scan(root, rels, rest.includes("--force"), console.log);
} else if (cmd === "propose") {
  const raw = JSON.parse(fs.readFileSync(path.resolve(rest[0]), "utf8"));
  console.log(JSON.stringify(propose(root, Array.isArray(raw) ? raw : raw.selects), null, 2));
} else if (cmd === "set") {
  const patch: Record<string, unknown> = {};
  for (const k of ["in", "out", "peak"]) if (flag(k) != null) patch[k] = Number(flag(k));
  if (flag("status")) patch.status = flag("status");
  console.log(JSON.stringify(updateSelect(root, rest[0], patch), null, 2));
} else if (cmd === "list") {
  const st = flag("status");
  const theme = flag("theme");
  for (const s of readSelects(root).selects.filter((s) => (!st || s.status === st) && (!theme || s.themes.includes(theme))))
    console.log(`${s.id}  ${s.status.padEnd(9)} ${s.source} ${s.in}-${s.out}  ${s.shot}  ${s.desc}`);
} else throw new Error(USAGE);
