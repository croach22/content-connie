// CLI: npm run render -- <project.editor.json> [out.mp4]
// Needs the editor server running (./start.sh): the render reads media through it.
import path from "node:path";
import { renderProject } from "../server/export";

const [project, out] = process.argv.slice(2);
if (!project) throw new Error("usage: npm run render -- <project.editor.json> [out.mp4]");
let last = "";
const result = await renderProject(path.resolve(project), (stage, p) => {
  const line = `${stage} ${Math.round(p * 100)}%`;
  if (line !== last) process.stdout.write(`\r${(last = line)}   `);
}, out && path.resolve(out));
console.log("\n" + JSON.stringify(result));
