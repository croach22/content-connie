// CLI over server/trends.ts for Claude sessions: list templates and builds, read a build's open
// notes, change its options or media, and render. Same files as the page; render needs the server running.
import * as trends from "../server/trends";

const [cmd, id, ...rest] = process.argv.slice(2);
const out = (v: unknown) => console.log(JSON.stringify(v, null, 2));
const PORT = Number(process.env.PORT || 4800);

const main = async () => {
  switch (cmd) {
    case "templates":
      return out(trends.templates().map((t) => ({ id: t.id, name: t.name, needs: t.best, editable: Boolean(t.editable), fields: t.fields.map((f) => `${f.flag} (${f.default})`) })));
    case "builds":
      return out(trends.overview().builds);
    case "show":
      return out(trends.readBuild(id));
    // What an agent reads before making the next version: open notes with the version and second they pin to.
    case "notes":
      return out(trends.readBuild(id).notes.filter((n) => !n.resolved));
    case "set": {
      const b = trends.readBuild(id);
      const options = { ...b.options };
      for (let i = 0; i < rest.length; i += 2) options[rest[i]] = /^-?\d+(\.\d+)?$/.test(rest[i + 1]) ? Number(rest[i + 1]) : rest[i + 1];
      return out(trends.updateBuild(id, { options }).options);
    }
    case "resolve":
      return out(trends.resolveNote(id, rest[0], true).notes);
    // Goes through the running server so the render uses its one job queue.
    case "render": {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/trends/render`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      if (!r.ok) throw new Error(await r.text());
      return out(((await r.json()) as trends.Build).versions.slice(-1));
    }
    default:
      console.log(`npm run trends -- <command>
  templates                     the template shelf, with each template's controls
  builds                        your builds
  show <build>                  the whole build.json
  notes <build>                 open notes, pinned to a version and second
  set <build> --flag value ...  change template controls (e.g. --cut-beats 2)
  resolve <build> <note id>     mark a note done
  render <build>                render a new version (server must be running)`);
  }
};
main().catch((e) => (console.error((e as Error).message), process.exit(1)));
