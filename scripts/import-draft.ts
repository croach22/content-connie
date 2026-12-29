// CLI: npm run import-draft -- <draft.json> [out.editor.json]
// Writes a project file next to the draft (never over it). Same code path as the home screen.
import path from "node:path";
import { importDraftFile } from "../server/import-draft";

const [draft, out] = process.argv.slice(2);
if (!draft) throw new Error("usage: npm run import-draft -- <draft.json> [out.editor.json]");
console.log(await importDraftFile(path.resolve(draft), out && path.resolve(out)));
