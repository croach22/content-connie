// Connie as headless Claude Code on this Mac's own login (`claude -p`, stream-json): no API key, whoever is signed
// in to Claude Code here pays as usual. Home's chat (chat.ts) and the editor's automatic rounds (connie-runs.ts)
// both start runs here, so they share one permission mode and the same live activity line.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

// Claude Code: the newest copy on this Mac (an old npm install can come first on PATH), and whether it can run Connie:
// it takes the flags runClaude passes and someone is signed in. Home, Settings, setup --check and a failed run all say
// the same three things; a state other than ok is checked again after 30 s, so signing in needs no restart.
export type ClaudeState = "missing" | "update" | "signin" | "ok";
export type ClaudeCheck = { bin: string | null; version: string | null; state: ClaudeState; say: string | null };
export const CLAUDE_SAY: Record<Exclude<ClaudeState, "ok">, string> = {
  missing: "Claude Code isn't installed on this Mac",
  update: "Update Claude Code: in Terminal, run claude update",
  signin: "Sign in to Claude Code: in Terminal, run claude, then type /login",
};
// A server started from inside a Claude session must not hand that session's variables to Connie's own run.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE(CODE$|_)/.test(k)));
const ask = (bin: string, args: string[]) => {
  try {
    return execFileSync(bin, args, { encoding: "utf8", timeout: 20000, env: cleanEnv(), stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return "";
  }
};
const parts = (v: string) => (v.match(/\d+(\.\d+)*/)?.[0] ?? "0").split(".").map(Number);
const newer = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return false;
};
let checked: { at: number; value: ClaudeCheck } | null = null;
export const forgetClaudeCheck = () => void (checked = null);
export const claudeCheck = (): ClaudeCheck => {
  if (checked && Date.now() - checked.at < (checked.value.state === "ok" ? 300000 : 30000)) return checked.value;
  const dirs = [path.join(os.homedir(), ".local/bin"), ...(process.env.PATH ?? "").split(":"), "/opt/homebrew/bin", "/usr/local/bin"];
  const seen = new Set<string>();
  let best: { bin: string; version: string } | null = null;
  for (const dir of dirs) {
    const p = dir && path.join(dir, "claude");
    if (!p || !fs.existsSync(p)) continue;
    const real = fs.realpathSync(p);
    if (seen.has(real)) continue;
    seen.add(real);
    const version = ask(p, ["--version"]).trim().split(/\s/)[0] ?? "";
    if (!best || newer(parts(version), parts(best.version))) best = { bin: p, version };
  }
  let value: ClaudeCheck;
  if (!best) value = { bin: null, version: null, state: "missing", say: CLAUDE_SAY.missing };
  else if (!ask(best.bin, ["--help"]).includes("--permission-prompts")) value = { ...best, state: "update", say: CLAUDE_SAY.update };
  else {
    let signedIn = false;
    try {
      signedIn = JSON.parse(ask(best.bin, ["auth", "status"]) || "{}").loggedIn === true;
    } catch {}
    value = signedIn ? { ...best, state: "ok", say: null } : { ...best, state: "signin", say: CLAUDE_SAY.signin };
  }
  checked = { at: Date.now(), value };
  return value;
};
export const claudeBin = () => claudeCheck().bin;
// A run that failed because Claude Code is too old or nobody is signed in says so in the same words as Home.
const plainError = (e: string) =>
  /permission-(mode|prompts)|unknown option|is invalid\. Allowed choices/i.test(e) ? CLAUDE_SAY.update : /not logged in|please run \/login|invalid api key|oauth token/i.test(e) ? CLAUDE_SAY.signin : null;

// What the agent line says while a tool runs.
const doing = (name: string, input: Record<string, unknown>) => {
  const file = typeof input.file_path === "string" ? path.basename(input.file_path) : null;
  if (name === "Read") return file ? `Reading ${file}` : "Reading";
  if (name === "Write" || name === "Edit") return file ? `Writing ${file}` : "Writing";
  if (name === "Bash") return typeof input.description === "string" && input.description ? String(input.description) : "Running a command";
  if (name === "Glob" || name === "Grep") return "Looking through files";
  if (name === "Skill") return `Opening the ${String(input.skill ?? "")} skill`;
  if (name === "Agent" || name === "Task") return typeof input.description === "string" && input.description ? String(input.description) : "Starting a helper";
  return `Using ${name}`;
};

// result: Claude Code reported how the turn ended. A process that exits non-zero without one crashed, whatever it said.
export type Turn = { done: string[]; live: string; activity: string; session: string | null; error?: string; cost?: number; stopped?: boolean; code?: number | null; result?: boolean };
// nice: the priority the whole run starts at. A sandboxed run can't lower its own, so its `nice -n 19` steps need this.
type Opts = { prompt: string; system: string; cwd: string; resume?: string | null; addDirs?: string[]; settings?: object; env?: Record<string, string>; nice?: number };

export const runClaude = (o: Opts, onClose: (t: Turn) => void) => {
  const check = claudeCheck();
  if (check.state !== "ok") throw new Error(check.say!);
  const bin = check.bin!;
  const args = ["-p", o.prompt, "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--permission-mode", "auto", "--permission-prompts", "none", "--strict-mcp-config", // no MCP servers: the skills need none, and each one slows every turn
    "--append-system-prompt", o.system,
    ...(o.addDirs ?? []).flatMap((d) => ["--add-dir", d]),
    ...(o.settings ? ["--settings", JSON.stringify(o.settings)] : []),
    ...(o.resume ? ["--resume", o.resume] : [])];
  const env = { ...cleanEnv(), ...o.env };
  const child = o.nice ? spawn("/usr/bin/nice", ["-n", String(o.nice), bin, ...args], { cwd: o.cwd, env, stdio: ["ignore", "pipe", "pipe"] }) : spawn(bin, args, { cwd: o.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
  const turn: Turn = { done: [], live: "", activity: "Thinking", session: o.resume ?? null };
  let buf = "";
  let err = "";
  child.stdout!.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) take(turn, line);
    }
  });
  child.stderr!.on("data", (d) => (err = (err + d).slice(-2000)));
  child.on("close", (code) => {
    if (buf.trim()) take(turn, buf.trim());
    turn.code = code;
    if (!turn.stopped && code !== 0 && !turn.error && !turn.result) turn.error = err.trim().split("\n").at(-1) || `Claude Code stopped (exit ${code})`;
    const plain = turn.error && plainError(`${turn.error}\n${err}`);
    if (plain) {
      turn.error = plain;
      forgetClaudeCheck();
    }
    onClose(turn);
  });
  child.on("error", (e) => (turn.error = e.message));
  return {
    turn,
    text: () => [...turn.done, turn.live].filter(Boolean).join("\n\n"),
    stop: () => {
      turn.stopped = true;
      child.kill("SIGTERM");
    },
  };
};
export type Running = ReturnType<typeof runClaude>;

// One line of the stream: the session id, text as it streams, finished text, tools, and the result with its cost.
const take = (turn: Turn, line: string) => {
  let e: { type?: string; subtype?: string; session_id?: string; total_cost_usd?: number; event?: { type?: string; delta?: { type?: string; text?: string } }; message?: { content?: { type: string; text?: string; name?: string; input?: Record<string, unknown> }[] }; is_error?: boolean; result?: string };
  try {
    e = JSON.parse(line);
  } catch {
    return;
  }
  if (e.session_id) turn.session = e.session_id;
  if (e.type === "stream_event" && e.event?.type === "content_block_delta" && e.event.delta?.type === "text_delta") {
    turn.live += e.event.delta.text ?? "";
    turn.activity = "Writing";
  } else if (e.type === "assistant") {
    for (const b of e.message?.content ?? []) {
      if (b.type === "text" && b.text?.trim()) turn.done.push(b.text.trim());
      if (b.type === "tool_use") turn.activity = doing(b.name ?? "", b.input ?? {});
    }
    turn.live = "";
  } else if (e.type === "result") {
    turn.result = true;
    if (typeof e.total_cost_usd === "number") turn.cost = e.total_cost_usd;
    if (e.is_error) turn.error = e.result || e.subtype || "Claude Code stopped";
    else if (!turn.done.length && e.result) turn.done.push(e.result.trim());
  }
};
