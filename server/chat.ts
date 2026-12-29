// Home's chat box: each message runs Connie as headless Claude Code on this Mac's own login (`claude -p`), one turn
// at a time, follow-ups resuming the same session. No API key: whoever is signed in to Claude Code here pays as usual.
// The thread lives in ~/.connie/chat.json; the page polls it while a turn streams in.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, claudeCheck, runClaude, type Running } from "./claude-run";
import { DENIED, grantFolder } from "./config";
import * as filing from "./filing";
import { USER_DIR, readJson, writeJson } from "./settings";

type Msg = { id: string; by: "you" | "connie"; text: string; at: string; footage?: string; error?: string };
type Thread = { session: string | null; messages: Msg[] };

let thread: Thread = readJson<Thread>("chat", { session: null, messages: [] });
let running: (Running & { reply: Msg }) | null = null;
const save = () => writeJson("chat", thread);

export const chatBusy = () => !!running;
export const chatState = () => ({
  available: claudeCheck().state !== "missing",
  claude: claudeCheck(),
  root: ROOT,
  messages: running ? thread.messages.map((m) => (m.id === running!.reply.id ? { ...m, text: running!.text() } : m)) : thread.messages,
  running: !!running,
  activity: running?.turn.activity ?? null,
});

// A path typed into the message: the longest run after a "/" or "~/" that is a folder on disk (names hold spaces).
export const folderIn = (text: string) => {
  for (const m of text.matchAll(/(?:^|\s)(~?\/[^\n"'`]+)/g)) {
    let s = m[1].trim();
    while (s) {
      // As typed first (names can end in ")"), then without a sentence's closing punctuation.
      for (const c of [s, s.replace(/[.,;:!?]+$/, ""), s.replace(/[.,;:!?)]+$/, "")]) {
        const p = c.startsWith("~/") ? path.join(os.homedir(), c.slice(2)) : c;
        if (c && fs.existsSync(p) && fs.statSync(p).isDirectory()) return p.replace(/(.)\/+$/, "$1");
      }
      const cut = s.lastIndexOf(" ");
      s = cut > 0 ? s.slice(0, cut) : "";
    }
  }
  return null;
};

const SYSTEM = (port: number) =>
  [
    "You are Connie, the video editor on this Mac. The person is typing in Connie's Home screen",
    `(the app at http://127.0.0.1:${port}), not a terminal: answer in short plain sentences, no code, flags or file formats unless they ask.`,
    `The editor checkout is ${ROOT}. Its skills are ${ROOT}/skill/connie-batch, connie-video and connie-editor (a SKILL.md each):`,
    `read the one that fits before any editing work and follow it. Projects and their state are in ${USER_DIR} (projects.json).`,
    "Footage is read-only: never move, rename or change a camera file.",
  ].join(" ");

export const sendChat = (text: string, port: number, picked?: string | null) => {
  if (running) throw new Error("Connie is still answering. Wait for this reply, or stop it.");
  const claude = claudeCheck();
  if (claude.state !== "ok") throw new Error(claude.say!);
  const footage = picked ?? folderIn(text);
  let prompt = text.trim();
  if (footage) {
    if (!grantFolder(footage)) throw new Error(DENIED);
    const id = filing.projectForFolder(footage) ?? filing.createProject({ name: path.basename(footage), folder: footage });
    prompt = `${prompt || "Here is footage for a new project."}\n\nFootage folder: ${footage}\nEditor project: ${path.basename(footage)} (id ${id}), already made in the app.`;
  }
  if (!prompt) throw new Error("Type a message first");
  const now = new Date().toISOString();
  thread.messages.push({ id: `m${Date.now()}`, by: "you", text: text.trim(), at: now, ...(footage ? { footage } : {}) });
  const reply: Msg = { id: `m${Date.now() + 1}`, by: "connie", text: "", at: now };
  thread.messages.push(reply);
  save();
  const run = runClaude({ prompt, system: SYSTEM(port), cwd: ROOT, resume: thread.session }, (turn) => {
    reply.text = run.text() || reply.text;
    if (turn.stopped) reply.error = "Stopped.";
    else if (turn.error && !reply.text) reply.error = turn.error;
    if (turn.session) thread.session = turn.session;
    running = null;
    save();
  });
  running = Object.assign(run, { reply });
  return chatState();
};

export const stopChat = () => {
  running?.stop();
};
// A fresh conversation: the old thread is set aside in chat-<time>.json, never deleted.
export const newChat = () => {
  if (running) throw new Error("Stop Connie's reply first");
  if (thread.messages.length) writeJson(`chat-${Date.now()}`, thread);
  thread = { session: null, messages: [] };
  save();
};
