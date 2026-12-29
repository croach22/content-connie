// User data that outlives any one project, kept in ~/.connie (server/places.ts): the brand guide (saved caption
// and text styles) and settings such as the B-roll library folders Search covers.
import fs from "node:fs";
import path from "node:path";
import { userDir } from "./places";

export const USER_DIR = userDir();

const file = (name: string) => path.join(USER_DIR, `${name}.json`);

export const readJson = <T>(name: string, fallback: T): T => {
  try {
    return JSON.parse(fs.readFileSync(file(name), "utf8")) as T;
  } catch {
    return fallback;
  }
};

// The server, Connie's scripts and parallel build agents all change the same files: one at a time, or the last
// write drops the others' changes. A lock left by a killed process is taken over after 10 s.
export const withFileLock = <T>(name: string, fn: () => T): T => {
  fs.mkdirSync(USER_DIR, { recursive: true });
  const lock = file(name) + ".lock";
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let i = 0; ; i++) {
    try {
      fs.closeSync(fs.openSync(lock, "wx"));
      break;
    } catch {
      const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > 10000) fs.rmSync(lock, { force: true });
      else if (i > 400) throw new Error(`${lock} is held; try again`);
      else Atomics.wait(nap, 0, 0, 25);
    }
  }
  try {
    return fn();
  } finally {
    fs.rmSync(lock, { force: true });
  }
};
export const writeJson = (name: string, value: unknown) => {
  fs.mkdirSync(USER_DIR, { recursive: true });
  fs.writeFileSync(file(name) + ".tmp", JSON.stringify(value, null, 2));
  fs.renameSync(file(name) + ".tmp", file(name));
};
