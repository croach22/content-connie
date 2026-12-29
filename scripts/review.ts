// CLI over server/review.ts for Claude sessions: register an episode, list comments for an agent to read,
// pull outside comments in (from the Artifact) and approve. Same files as the page; the page picks changes up on reload.
import fs from "node:fs";
import path from "node:path";
import * as review from "../server/review";

const [cmd, epArg, ...rest] = process.argv.slice(2);
const ep = epArg && !epArg.includes("/") ? path.join(review.episodesRoot(), epArg) : epArg;
const out = (v: unknown) => console.log(JSON.stringify(v, null, 2));

const main = async () => {
  switch (cmd) {
    case "episodes":
      return out(review.listEpisodes());
    case "register":
      return out((await review.register(ep)).clips.map((c) => `${c.key}: ${c.versions.map((v) => v.id).join(", ")}`));
    case "status":
      return out(review.view(ep).clips.map((c) => ({ key: c.key, status: c.status, shared: c.sharedVersionId, versions: c.versions.map((v) => `${v.id}${v.publicN ? ` (V${v.publicN})` : ""}`), comments: c.comments.length })));
    // Everything an agent needs to draft a proposal: each comment with its version, clip and source time, and nearby words.
    case "comments": {
      const clip = rest[0];
      return out(review.view(ep).clips.filter((c) => !clip || c.key === clip).flatMap((c) => c.comments));
    }
    case "approve":
      return out(review.approve(ep, rest[0], rest[1]));
    case "withdraw":
      return out(review.withdraw(ep, rest[0]));
    case "manifest":
      return out(review.manifest(ep));
    // Exactly what the client page receives, for checking nothing internal is in it.
    case "bundle":
      return out(review.clientBundle());
    case "title":
      return out(review.setTitle(ep, rest.join(" ")));
    case "timeline":
      return out(await review.importTimeline(ep, rest[0], rest[1]));
    // Pull: a JSON array of {remoteId, clip, clipSeconds, text, author:{name}, parentId?, kind?, createdAt?}.
    case "import": {
      const items = JSON.parse(fs.readFileSync(rest[0], "utf8")) as review.NewComment[];
      return out(items.map((n) => review.addOutsideComment(ep, n)).map((c) => `${c.clip} #${c.number} ${c.author.name}: ${c.text.slice(0, 60)}`));
    }
    default:
      console.log(`npm run review -- <command> <ep03|episode dir> [...]
  episodes                         list clip episodes
  register <ep>                    add the episode, or new drafts for re-rendered clips
  status <ep>                      clips, statuses, versions, comment counts
  comments <ep> [clip]             every comment with version, clip/source time and nearby words
  approve <ep> <clip> <version>    share that version (numbers it V1, V2…)
  withdraw <ep> <clip>             stop sharing the clip
  manifest <ep>                    approved versions and public comments
  bundle                           exactly what the client page receives (all episodes)
  title <ep> <title…>              the episode title the client sees
  timeline <ep> <clip> <version>   build the editable timeline for a version
  import <ep> <comments.json>      pull outside comments in (deduped by remoteId)`);
  }
};
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
