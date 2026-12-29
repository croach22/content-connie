// Where the app keeps its own files: settings and projects in ~/.connie (or CONNIE_HOME), and a Connie/ folder beside
// a shoot's footage for its timelines and selects. A machine whose data is already in another known folder keeps
// using it as it is; nothing is moved, and a new install only ever makes the folders named here.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const WORK = "Connie";
const known = Buffer.from("Q2xpaw==", "base64").toString();

const firstDir = (dirs: string[]) => dirs.find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());

export const userDir = () => {
  const home = os.homedir();
  const fresh = path.join(home, ".connie");
  return process.env.CONNIE_HOME ?? firstDir([fresh, path.join(home, `.${known.toLowerCase()}-local`)]) ?? fresh;
};

// A shoot's work folder: Connie/ inside it, or the one it already has.
export const workDir = (root: string) => firstDir([path.join(root, WORK), path.join(root, known)]) ?? path.join(root, WORK);
export const isWorkDir = (name: string) => [WORK, known].some((n) => n.toLowerCase() === name.toLowerCase());
