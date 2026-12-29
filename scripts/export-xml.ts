// CLI: npm run export-xml -- <project.editor.json> [out.xml]
// Premiere/FCP7 XML pointing at the original media files.
import fs from "node:fs";
import path from "node:path";
import { projectToXml } from "../server/export-xml";
import type { ProjectFile } from "../src/local/project-format";

const [project, out] = process.argv.slice(2);
if (!project) throw new Error("usage: npm run export-xml -- <project.editor.json> [out.xml]");
const file = JSON.parse(fs.readFileSync(project, "utf8")) as ProjectFile;
const target = path.resolve(out ?? project.replace(/(\.editor)?\.json$/, "") + ".xml");
fs.writeFileSync(target, await projectToXml(file));
console.log(target);
