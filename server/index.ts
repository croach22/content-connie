// The whole app on one port: Vite (the editor UI) in middleware mode, original media with range
// requests, a folder browser, derived media (sprites, waveforms, proxies), the project file with
// a change stream for live reload, draft import, and render/XML export. Listens on 127.0.0.1 only.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream";
import { createServer as createVite } from "vite";
import { MEDIA_EXT, MIME, activity, enqueue, ensureProxy, listJobs, ensureTrickplay, ensureWaveform, probe, proxyPath, proxyStatus, trickplayTile } from "./media";
import { readProject, writeProject, watchFile, rememberProject } from "./projects";
import { importDraftFile } from "./import-draft";
import { activeExport, exportStatus, renderLook, startExport } from "./export";
import { ensureThumb, queueTranscript, searchLedger, transcriptStatus } from "./library";
import { readJson, writeJson } from "./settings";
import { CLOUD, DENIED, allRoots, allowed, cloudSynced, config, saveConfig } from "./config";
import { pickSources, readSelects, propose, scan, selectsView, updateSelect } from "./selects";
import { WORK, workDir } from "./places";
import * as review from "./review";
import * as trends from "./trends";
import * as director from "./director";
import * as connieRuns from "./connie-runs";
import * as filing from "./filing";
import * as batch from "./batch";
import * as chat from "./chat";
import * as inspiration from "./inspiration";
import { timelineFacts, timelineThumb } from "./timeline-thumb";
import { browse, footageRootFor, libraryFolders, search, setLibraryFolders, walk } from "./catalog";
import { packs, standard } from "./packs";
import { emptyProject, serializeProject } from "../src/local/project-format";
import { GOOGLE_FONTS_DATABASE } from "../src/components/nle-editor/editor/data/google-fonts";

const PORT = Number(process.env.PORT || 4800);
const ROOT = path.resolve(import.meta.dirname, "..");

type Req = http.IncomingMessage;
type Res = http.ServerResponse;

// Each video card's length and first spoken line, keyed by the cut's file; a file that can't be read has none.
// A batch's cards, and its run: what Connie is doing on the plan or its videos, or why she stopped.
const withCards = (v: ReturnType<typeof batch.batchView>, id: string) => {
  if (!v) return v;
  const files = [...v.batch.cuts.map((c) => c.project), ...(v.finishing?.videos.map((x) => x.project) ?? [])].filter((f): f is string => !!f);
  const cards: Record<string, { seconds: number; hook: string | null }> = {};
  for (const f of files) {
    try {
      const { seconds, hook } = timelineFacts(f);
      cards[f] = { seconds, hook };
    } catch {
      /* not written yet */
    }
  }
  const run = connieRuns.stateForBatch(id);
  // A note an editor run read is being worked on only while that run is going.
  const status = v.status === "working" && !run.running && v.messages.at(-1)?.readAuto ? "offline" : v.status;
  return { ...v, status, cards, run };
};

const json = (res: Res, body: unknown, status = 200) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};
const fail = (res: Res, status: number, msg: string) => {
  res.writeHead(status, { "Content-Type": "text/plain" });
  res.end(msg);
};
const readBody = (req: Req) =>
  new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });

const isFile = (p: string) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

// The player drops most range requests half-read; pipeline closes the file then, where pipe() would leak it.
const stream = (res: Res, file: fs.ReadStream) => pipeline(file, res, () => {});

// Range-request file server, same approach as remotion-drafts' media-server.mjs.
const sendFile = (req: Req, res: Res, file: string, type?: string) => {
  const size = fs.statSync(file).size;
  const contentType = type ?? MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (m) {
    const start = m[1] ? Number(m[1]) : size - Number(m[2]);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    res.writeHead(206, { "Content-Type": contentType, "Accept-Ranges": "bytes", "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": end - start + 1 });
    if (req.method === "HEAD") return res.end();
    stream(res, fs.createReadStream(file, { start, end }));
  } else {
    res.writeHead(200, { "Content-Type": contentType, "Accept-Ranges": "bytes", "Content-Length": size });
    if (req.method === "HEAD") return res.end();
    stream(res, fs.createReadStream(file));
  }
};

const listDir = (dir: string) => {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => !e.name.startsWith("."));
  const dirs = entries.filter((e) => e.isDirectory()).map((e) => ({ name: e.name, path: path.join(dir, e.name), type: "dir" as const }));
  const files = entries
    .filter((e) => e.isFile() && (MEDIA_EXT.has(path.extname(e.name).toLowerCase()) || e.name.endsWith(".json")))
    .map((e) => {
      const p = path.join(dir, e.name);
      let size = 0;
      try {
        size = fs.statSync(p).size;
      } catch {}
      return { name: e.name, path: p, type: e.name.endsWith(".json") ? ("json" as const) : ("media" as const), size };
    });
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true });
  return { dir, parent: path.dirname(dir) === dir ? null : path.dirname(dir), entries: [...dirs.sort(byName), ...files.sort(byName)] };
};

const api = async (req: Req, res: Res, url: URL): Promise<boolean> => {
  const p = url.searchParams.get("path") ?? "";
  const route = url.pathname;

  // Only this machine's own pages may talk to the server: a foreign Host is DNS rebinding, a foreign Origin is another site.
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/;
  if (!local.test(req.headers.host ?? "") || (req.headers.origin && !local.test(req.headers.origin.replace(/^http:\/\//, "")))) return fail(res, 403, "forbidden"), true;
  if (p && !allowed(p)) return fail(res, 403, DENIED), true;

  // The renderer's page is served from another localhost port and fetches media from here.
  // Local origins only: a wildcard would let any website read files off this disk.
  const origin = req.headers.origin;
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Expose-Headers", "Content-Range, Accept-Ranges, Content-Length");
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "Access-Control-Allow-Methods": "GET, HEAD", "Access-Control-Allow-Headers": "Range" });
      res.end();
      return true;
    }
  }

  if (route.startsWith("/media/")) {
    const file = path.normalize(decodeURIComponent(route.slice("/media".length)));
    if (!allowed(file) || !(path.extname(file).toLowerCase() in MIME)) return fail(res, 403, DENIED), true;
    if (!isFile(file)) return fail(res, 404, "not found"), true;
    sendFile(req, res, file);
    return true;
  }
  // The client page (client/): a separate front end that only calls /api/review/outside/*.
  if (route === "/client") return res.writeHead(302, { Location: "/client/" }), res.end(), true;
  if (route.startsWith("/client/")) {
    const dir = path.join(ROOT, "client");
    const file = path.join(dir, path.normalize(decodeURIComponent(route.slice("/client/".length)) || "index.html"));
    if (!file.startsWith(dir + path.sep) || !isFile(file)) return fail(res, 404, "not found"), true;
    const type = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" }[path.extname(file)];
    res.setHeader("Cache-Control", "no-store");
    sendFile(req, res, file, type);
    return true;
  }
  if (!route.startsWith("/api/")) return false;

  // Font metadata the editor loads text and captions with (the /api/fonts/[name] route).
  if (route.startsWith("/api/fonts/")) {
    const name = decodeURIComponent(route.slice("/api/fonts/".length));
    const entry = GOOGLE_FONTS_DATABASE.find((f) => f.fontFamily === name);
    entry ? json(res, entry) : fail(res, 404, "Font not found");
    return true;
  }

  // Client review of clip episodes (server/review.ts). /api/review/outside/* is all the outside page may use.
  if (route.startsWith("/api/review/")) {
    try {
      const body = req.method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};
      const ep = url.searchParams.get("ep") ?? body.ep ?? "";
      const clip = url.searchParams.get("clip") ?? "";
      switch (route) {
        case "/api/review/episodes": return json(res, review.listEpisodes()), true;
        case "/api/review/register": return json(res, await review.register(ep)), true;
        case "/api/review/episode": return json(res, review.view(ep)), true;
        case "/api/review/comment": return json(res, review.addComment(ep, body)), true;
        case "/api/review/resolve": return json(res, review.setResolved(ep, body.id, Boolean(body.resolved))), true;
        case "/api/review/approve": return json(res, review.approve(ep, body.clip, body.versionId)), true;
        case "/api/review/withdraw": return json(res, review.withdraw(ep, body.clip)), true;
        case "/api/review/timeline": return json(res, { path: await review.importTimeline(ep, body.clip, body.versionId) }), true;
      }
      // The client page's routes. Episodes by name only, answers built from allowlists, errors kept vague.
      if (route.startsWith("/api/review/outside/")) {
        if (route !== "/api/review/outside/bundle" && !/^ep\d+$/.test(ep)) return fail(res, 404, "not found"), true;
        try {
          switch (route) {
            case "/api/review/outside/bundle": return json(res, review.clientBundle()), true;
            case "/api/review/outside/comment": {
              const c = review.addOutsideComment(ep, body);
              return json(res, { ok: true, id: c.id }), true;
            }
            case "/api/review/outside/media": {
              const file = await review.sharedMedia(ep, clip);
              if (!file || !isFile(file)) return fail(res, 404, "not found"), true;
              sendFile(req, res, file, "video/mp4");
              return true;
            }
            case "/api/review/outside/poster": {
              const file = await review.sharedPoster(ep, clip);
              if (!file) return fail(res, 404, "not found"), true;
              sendFile(req, res, file, "image/jpeg");
              return true;
            }
            case "/api/review/outside/download": {
              const d = await review.sharedDownload(ep, clip);
              if (!d) return fail(res, 404, "not found"), true;
              res.setHeader("Content-Disposition", `attachment; filename="${d.name}"`);
              sendFile(req, res, d.file, "video/mp4");
              return true;
            }
          }
        } catch (e) {
          console.error(route, e);
          const msg = (e as Error).message;
          return fail(res, 400, ["Name required", "Empty comment", "That clip isn't shared"].includes(msg) ? msg : "Couldn't do that"), true;
        }
      }
      return fail(res, 404, "unknown review route"), true;
    } catch (e) {
      return fail(res, 400, (e as Error).message), true;
    }
  }

  // Trends: the template shelf, builds, their versions and notes (server/trends.ts).
  if (route.startsWith("/api/trends")) {
    try {
      const body = req.method === "POST" ? JSON.parse((await readBody(req)) || "{}") : {};
      const id = url.searchParams.get("id") ?? body.id ?? "";
      const ok = (...paths: (string | null | undefined)[]) => paths.every((x) => !x || allowed(x));
      switch (route) {
        case "/api/trends": return json(res, trends.overview()), true;
        case "/api/trends/build": return json(res, trends.listBuilds().find((b) => b.id === id) ?? null), true;
        case "/api/trends/scan": return json(res, url.searchParams.get("favorites") ? trends.scanFavorites(url.searchParams.get("template") ?? "") : trends.scanFolder(p, url.searchParams.get("template") ?? "")), true;
        case "/api/trends/new":
          if (!ok(body.folder, body.song)) return fail(res, 403, DENIED), true;
          return json(res, trends.createBuild(body)), true;
        case "/api/trends/update":
          if (!ok(body.patch?.song, body.patch?.subject, ...(body.patch?.media ?? []))) return fail(res, 403, DENIED), true;
          return json(res, trends.updateBuild(id, body.patch)), true;
        case "/api/trends/render": return json(res, trends.render(id)), true;
        case "/api/trends/note": return json(res, trends.addNote(id, body)), true;
        case "/api/trends/resolve": return json(res, trends.resolveNote(id, body.noteId, Boolean(body.resolved))), true;
        case "/api/trends/timeline": {
          const out = await trends.toTimeline(id);
          rememberProject(out);
          return json(res, { path: out }), true;
        }
        case "/api/trends/ref":
          if (!ok(body.file)) return fail(res, 403, DENIED), true;
          return json(res, { ref: trends.setRef(body.template, body.file) }), true;
      }
      return fail(res, 404, "unknown trends route"), true;
    } catch (e) {
      return fail(res, 400, (e as Error).message), true;
    }
  }

  switch (route) {
    case "/api/fs/list": {
      const dir = p || allRoots().find((r) => fs.existsSync(r)) || os.homedir();
      try {
        json(res, listDir(dir));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/fs/places":
      // Shortcuts are the folders Settings lists, plus mounted drives inside any of them.
      json(res, {
        places: config().roots.filter((r) => fs.existsSync(r)).flatMap((r) =>
          r === "/Volumes" ? fs.readdirSync(r).filter((v) => allowed(path.join(r, v))).map((v) => ({ name: v, path: path.join(r, v) })) : [{ name: path.basename(r), path: r }],
        ),
      });
      return true;
    // Settings: machine-specific folders (server/config.ts). `missing` marks paths that aren't there right now.
    case "/api/config": {
      let c: ReturnType<typeof config>;
      try {
        c = req.method === "PUT" ? saveConfig(JSON.parse(await readBody(req))) : config();
      } catch (e) {
        return fail(res, 400, (e as Error).message), true;
      }
      const paths = [...c.roots, ...(c.packs ?? []), c.reviewRoot, c.musicDir, c.sfxDir, c.picturesDir, c.brandDir, c.ledgerDir, c.python].filter(Boolean) as string[];
      json(res, { config: c, missing: paths.filter((x) => !fs.existsSync(x)), home: os.homedir() });
      return true;
    }
    case "/api/probe":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      json(res, await probe(p));
      return true;
    case "/api/trickplay/index.m3u8":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      sendFile(req, res, await ensureTrickplay(p), "application/vnd.apple.mpegurl");
      return true;
    case "/api/trickplay/tile": {
      const tile = trickplayTile(p, url.searchParams.get("name") ?? "");
      if (!isFile(tile)) return fail(res, 404, "not found"), true;
      res.setHeader("Cache-Control", "max-age=31536000");
      sendFile(req, res, tile, "image/jpeg");
      return true;
    }
    case "/api/waveform":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      sendFile(req, res, await ensureWaveform(p), "application/octet-stream");
      return true;
    case "/api/proxy":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      if (req.method === "POST") void ensureProxy(p).catch((e) => console.error("proxy failed", p, e.message));
      json(res, { status: proxyStatus(p) });
      return true;
    case "/api/proxy/file":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      // No proxy yet: play the original, so proxy mode never shows a black frame.
      if (proxyStatus(p) !== "ready") {
        res.writeHead(302, { Location: `/media${p.split("/").map(encodeURIComponent).join("/")}` });
        res.end();
        return true;
      }
      sendFile(req, res, proxyPath(p), "video/mp4");
      return true;
    case "/api/transcript":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      json(res, req.method === "POST" ? queueTranscript(p) : transcriptStatus(p));
      return true;
    case "/api/search":
      json(res, searchLedger(url.searchParams.get("q") ?? ""));
      return true;
    case "/api/thumb": {
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      res.setHeader("Cache-Control", "max-age=31536000");
      const frame = await ensureThumb(p, Number(url.searchParams.get("t") ?? 0), undefined, () => res.destroyed).catch((e) => {
        if (!res.destroyed) throw e;
        return null;
      });
      if (frame) sendFile(req, res, frame, "image/jpeg");
      return true;
    }
    // Installed packs, read-only (server/packs.ts).
    case "/api/packs":
      json(res, { packs: packs(), standard: standard() });
      return true;
    // Saved caption and text styles. The client owns the shape; the server only stores it.
    case "/api/brand-guide":
      if (req.method === "PUT") {
        writeJson("brand-guide", JSON.parse(await readBody(req)));
        json(res, { ok: true });
      } else json(res, readJson("brand-guide", { captionStyles: [], textStyles: [] }));
      return true;
    // Media tab. `project` is the open project file; its scope is the footage folder around it.
    case "/api/catalog/browse":
    case "/api/catalog/search": {
      const asked = url.searchParams.get("scope");
      const scope = asked === "library" || asked === "all" ? asked : "project";
      const projects = () => filing.projectFolders().map((f) => f.folder).filter((f) => allowed(f) && fs.existsSync(f));
      const roots = scope === "library" ? libraryFolders() : scope === "all" ? [...new Set([...libraryFolders(), ...projects()])] : [footageRootFor(url.searchParams.get("project") ?? "")];
      try {
        json(res, route.endsWith("search") ? await search(scope, roots, url.searchParams.get("q") ?? "") : { roots, ...(await browse(roots, url.searchParams.get("dir") || undefined)) });
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    // One Library shelf's files, for the editor's Graphics, Sounds and Brand tools.
    case "/api/catalog/shelf": {
      const c = config();
      const dirs = { pictures: [c.picturesDir], sfx: [c.sfxDir], music: [c.musicDir], brand: [c.brandDir], sounds: [c.sfxDir, c.musicDir] }[url.searchParams.get("kind") ?? ""];
      if (!dirs) return fail(res, 400, "kind is pictures, sfx, music, sounds or brand"), true;
      const set = dirs.filter((d): d is string => !!d && fs.existsSync(d));
      json(res, { set: set.length > 0, roots: set, files: (await Promise.all(set.map(walk))).flat() });
      return true;
    }
    case "/api/library":
      if (req.method === "PUT") {
        const folders = (JSON.parse(await readBody(req)) as { folders: string[] }).folders;
        if (folders.some((f) => !libraryFolders().includes(f) && cloudSynced(f))) return fail(res, 400, CLOUD), true;
        setLibraryFolders(folders);
      }
      json(res, { folders: libraryFolders() });
      return true;
    // What the server is busy with, for the header's activity pill.
    case "/api/jobs": {
      const { current, since, queued } = listJobs();
      const describe = (key: string) => {
        const [kind, ...rest] = key.split(":");
        const target = rest.join(":");
        if (kind === "export") {
          const st = exportStatus(target);
          return { kind, label: target.startsWith("mp4") ? "Rendering MP4" : "Writing Premiere XML", file: "", progress: st?.progress ?? 0, stage: st?.stage };
        }
        // Shown to people who don't edit: no internal terms (filmstrip, waveform, proxy).
        const label = { sprites: "Loading assets", waveform: "Loading assets", proxy: "Preparing playback", whisper: "Transcribing", selects: "Scanning for selects", trend: "Rendering trend" }[kind] ?? kind;
        return { kind, label, file: path.basename(target) };
      };
      json(res, {
        current: current ? { ...describe(current), since } : null,
        queued: queued.map(describe),
        background: [...activity.entries()].map(([kind, count]) => ({ kind, count, label: kind === "thumbs" ? "Loading assets" : "Reading folders" })),
      });
      return true;
    }

    case "/api/project":
      if (req.method === "PUT") {
        const body = JSON.parse(await readBody(req));
        json(res, writeProject(p, body));
      } else {
        if (!isFile(p)) return fail(res, 404, "project not found"), true;
        rememberProject(p);
        // Filing is bookkeeping: a project must still open if its record can't be written.
        try {
          filing.fileTimeline(p);
        } catch (e) {
          console.error("filing failed", (e as Error).message);
        }
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(readProject(p));
      }
      return true;
    case "/api/project/events": {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      res.write(": connected\n\n");
      const stop = watchFile(p, (text) => res.write(`data: ${JSON.stringify({ text })}\n\n`));
      const ping = setInterval(() => res.write(": ping\n\n"), 25000);
      req.on("close", () => (stop(), clearInterval(ping)));
      return true;
    }
    // Director mode (server/director.ts): the chat with the Claude session that is cutting this project.
    case "/api/director/events": {
      if (!p) return fail(res, 400, "path required"), true;
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
      let last = "";
      const push = () => {
        try {
          const next = JSON.stringify(connieRuns.withRun(p, director.view(p)));
          if (next !== last) res.write(`data: ${(last = next)}\n\n`);
        } catch (e) {
          console.error("director events:", (e as Error).message); // a timer's throw would end the server
        }
      };
      push();
      const tick = setInterval(push, 1000);
      req.on("close", () => clearInterval(tick));
      return true;
    }
    case "/api/director/send": {
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      if (!isFile(p)) return fail(res, 404, "project not found"), true;
      const body = JSON.parse(await readBody(req));
      try {
        const v = director.send(p, body);
        connieRuns.kick(p);
        json(res, connieRuns.withRun(p, v));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/director/retry":
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      connieRuns.retry(p);
      json(res, connieRuns.withRun(p, director.view(p)));
      return true;
    case "/api/director/stop":
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      connieRuns.stop(p);
      json(res, connieRuns.withRun(p, director.view(p)));
      return true;
    // A many-video project's batch stops (server/batch.ts): its moments, and which cut answers each.
    case "/api/batch":
      json(res, withCards(batch.batchView(url.searchParams.get("id") ?? ""), url.searchParams.get("id") ?? ""));
      return true;
    case "/api/batch/send": {
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      const body = JSON.parse(await readBody(req));
      try {
        if (!batch.batchView(String(body.id ?? ""))) return fail(res, 404, "not a many-video project"), true;
        if (body.approveCut) batch.approveCut(String(body.id), String(body.approveCut));
        else if (body.startStops) batch.startStops(String(body.id));
        else if (body.retry != null) await batch.retryMoment(String(body.id), Number(body.retry));
        else if (body.retryRun) {
          connieRuns.retry(null, String(body.id));
          return json(res, withCards(batch.batchView(String(body.id)), String(body.id))), true;
        }
        else batch.answerMoments(String(body.id), body);
        connieRuns.kick(null, String(body.id));
        json(res, withCards(batch.batchView(String(body.id)), String(body.id)));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    // Projects → clips → versions (server/filing.ts). Edits change the record only, never a timeline.
    case "/api/projects":
      json(res, { cards: await filing.cards() });
      return true;
    case "/api/projects/one":
      json(res, await filing.project(url.searchParams.get("id") ?? ""));
      return true;
    case "/api/projects/around":
      json(res, await filing.around(p));
      return true;
    // Home's chat with Connie (server/chat.ts): the thread, a new message, stop, a fresh conversation.
    case "/api/chat":
      json(res, chat.chatState());
      return true;
    case "/api/chat/send": {
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      const body = JSON.parse(await readBody(req));
      try {
        json(res, chat.sendChat(String(body.text ?? ""), PORT, body.folder ? String(body.folder) : null));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/chat/stop":
      chat.stopChat();
      json(res, chat.chatState());
      return true;
    case "/api/chat/new":
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      try {
        chat.newChat();
        json(res, chat.chatState());
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    case "/api/projects/folders":
      json(res, { folders: filing.projectFolders().filter((f) => allowed(f.folder) && fs.existsSync(f.folder)) });
      return true;
    case "/api/projects/create":
    case "/api/projects/edit": {
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
      const body = JSON.parse(await readBody(req));
      if (body.folder && cloudSynced(body.folder)) return fail(res, 400, CLOUD), true;
      if (body.folder && !allowed(body.folder)) return fail(res, 403, DENIED), true;
      try {
        json(res, route.endsWith("create") ? { id: filing.createProject(body) } : (filing.edit(body), { ok: true }));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/timeline/thumb": {
      if (!isFile(p) || !p.endsWith(".editor.json")) return fail(res, 404, "not found"), true;
      // `look`: the frame as it plays at that stop (captions, titles), not only the camera picture under it.
      const picture = (url.searchParams.get("look") ? await renderLook(p).catch((e) => (console.error("look still failed", e.message), null)) : null) ?? (await timelineThumb(p, () => res.destroyed).catch(() => null));
      if (res.destroyed) return true;
      if (!picture) return fail(res, 404, "nothing to picture"), true;
      res.setHeader("Cache-Control", "max-age=300");
      sendFile(req, res, picture, "image/jpeg");
      return true;
    }
    // Saved reference reels: a project made from one shows its title.
    case "/api/inspiration":
      return json(res, { reels: inspiration.reels() }), true;
    // Selects: moments kept in <footage root>/Connie/selects.json (server/selects.ts).
    // How many moments a folder has picked; null when it isn't a shoot, so Assets shows no Selects folder.
    case "/api/selects/count": {
      const shoot = fs.existsSync(workDir(p)) || filing.projectFolders().some((f) => f.folder === p);
      json(res, { count: shoot ? readSelects(p).selects.length : null });
      return true;
    }
    case "/api/selects":
      if (!p || !fs.existsSync(p)) return fail(res, 404, "folder not found"), true;
      json(res, selectsView(p));
      return true;
    case "/api/selects/update": {
      const body = JSON.parse(await readBody(req)) as { folder: string; id: string; patch: Record<string, unknown> };
      if (!allowed(body.folder)) return fail(res, 403, DENIED), true;
      try {
        json(res, updateSelect(body.folder, body.id, body.patch));
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/selects/propose": {
      const body = JSON.parse(await readBody(req)) as { folder: string; tags: Parameters<typeof propose>[1] };
      if (!allowed(body.folder)) return fail(res, 403, DENIED), true;
      json(res, propose(body.folder, body.tags));
      return true;
    }
    case "/api/selects/scan": {
      const body = JSON.parse(await readBody(req)) as { folder: string; only?: string; force?: boolean };
      if (!allowed(body.folder)) return fail(res, 403, DENIED), true;
      const rels = pickSources(body.folder, body.only);
      void enqueue(`selects:${body.folder}`, 5, () => scan(body.folder, rels, body.force)).catch((e) => console.error("selects scan failed", e.message));
      json(res, { queued: rels.length });
      return true;
    }
    case "/api/projects/new": {
      const body = JSON.parse(await readBody(req)) as { path: string; name?: string; width?: number; height?: number; fps?: number; project?: string; clip?: string };
      // A new timeline goes in the work folder the shoot already has.
      if (path.basename(path.dirname(body.path)) === WORK) body.path = path.join(workDir(path.dirname(path.dirname(body.path))), path.basename(body.path));
      if (!allowed(body.path)) return fail(res, 403, DENIED), true;
      if (fs.existsSync(body.path)) return fail(res, 409, "file exists"), true;
      fs.mkdirSync(path.dirname(body.path), { recursive: true });
      const name = body.name ?? path.basename(body.path).replace(/\.json$/, "");
      fs.writeFileSync(body.path, serializeProject(emptyProject(name, body.width, body.height, body.fps)));
      rememberProject(body.path);
      filing.fileTimeline(body.path, { project: body.project, clip: body.clip });
      json(res, { path: body.path });
      return true;
    }
    case "/api/import-draft": {
      const body = JSON.parse(await readBody(req)) as { draft: string; out?: string };
      if (!allowed(body.draft) || (body.out && !allowed(body.out))) return fail(res, 403, DENIED), true;
      try {
        const out = await importDraftFile(body.draft, body.out);
        rememberProject(out);
        json(res, { path: out });
      } catch (e) {
        fail(res, 400, (e as Error).message);
      }
      return true;
    }
    case "/api/export":
      if (req.method === "GET") {
        if (!allowed(p)) return fail(res, 403, DENIED), true;
        return json(res, { id: activeExport(p) }), true;
      }
      if (req.method !== "POST") return fail(res, 405, "POST only"), true;
{
        const body = JSON.parse(await readBody(req)) as Parameters<typeof startExport>[0];
        if (!allowed(body.project)) return fail(res, 403, DENIED), true;
        json(res, startExport(body));
      }
      return true;
    case "/api/export/download":
      if (!isFile(p)) return fail(res, 404, "not found"), true;
      res.setHeader("Content-Disposition", `attachment; filename="${path.basename(p)}"`);
      sendFile(req, res, p);
      return true;
  }
  if (route.startsWith("/api/export/")) {
    const status = exportStatus(decodeURIComponent(route.slice("/api/export/".length)));
    status ? json(res, status) : fail(res, 404, "not found");
    return true;
  }
  return fail(res, 404, "unknown route"), true;
};

const vite = await createVite({ root: ROOT, server: { middlewareMode: true, hmr: { port: PORT + 1, host: "127.0.0.1" } }, appType: "spa" });

http
  .createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
    try {
      if (await api(req, res, url)) return;
    } catch (e) {
      console.error(req.url, e);
      if (!res.headersSent) fail(res, 500, (e as Error).message);
      return;
    }
    vite.middlewares(req, res);
  })
  .listen(PORT, "127.0.0.1", () => {
    // scripts/director.ts prints links to this port, even when it runs without PORT set.
    writeJson("server", { port: PORT });
    console.log(`Connie on http://127.0.0.1:${PORT}`);
    connieRuns.startSweep();
  });
