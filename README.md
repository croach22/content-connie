# Connie

A video editing app that runs on your own Mac, built to be driven by Claude as well as by hand.
Connie is the agent: you hand it raw footage, it cuts, and you steer each step and approve it.
No sign-in, no uploads, no cloud. Projects are JSON files next to your footage: Claude edits the
JSON, the open page reloads, and you watch, tweak and leave notes.

What's in it:

- **Projects:** the home screen. A project holds clips, a clip holds versions, and each opens in a
  timeline editor running on local files, with captions, text, transcript editing, Premiere
  XML and MP4 export.
- **Inspiration:** templates that cut your own photos and clips to a song's beat in the style of a
  trending reel.
- **Assets:** footage and B-roll as folders, with each shoot's selects inside its folder.
- **Client review:** versions, frame-pinned comments and a client page for clip episodes, opened from
  the episode's card on the home screen.
- **Settings:** the folders the app is allowed to open.

## Install

You need a Mac with [Homebrew](https://brew.sh) (it installs Apple's command-line tools on the way), then
`brew install node ffmpeg python`. For Connie you also need [Claude Code](https://claude.com/claude-code),
installed and signed in.

Clone onto the Mac's own disk (your home folder is fine), not an external drive: on an exFAT drive the clone
breaks. Your footage can stay on any drive.

```bash
git clone <this repo> content-connie && cd content-connie
```

```bash
./setup.sh
```

```bash
./start.sh
```

Open http://127.0.0.1:4800. The app only opens folders listed under **Settings → Folders**. A project's
footage folder is added there when the project is made. To browse anything else in the Library, such as a
drive of B-roll, add it there yourself.

`./setup.sh` also installs this repo's Claude Code skills into `~/.claude/skills/`, replacing what was there:
**connie-video** (one video, steered round by round), **connie-batch** (several videos from one shoot, planned in
chat) and **connie-editor** (install, start and drive the app). They run the cutting tools in this checkout's
`tools/`. Run it again after every pull. Change the skills here, never in `~/.claude/skills/`.

**Client packs.** A client's format and look live outside the editor, in a pack: a folder with `pack.json`, a
`README.md` (what a cut holds, how it's chosen), `look/<tool>.json` (only what differs from the tools' neutral
defaults), a `glossary.json` of names, and whatever assets its look uses (a meme bank, fonts, music). The tools take
it as `--pack <folder>`; without one they cut with plain defaults. Packs that ship in this checkout's `packs/`
folder are added to Settings by `./setup.sh`.

For a new video, make a project on the home screen with the footage folder, press **Copy message** on
its page and paste it into a Claude Code session, naming the client's pack if it isn't obvious. Connie proposes hooks, cuts the A-roll and it shows up in the project, ready to
open in **Director**. Keep that Claude session open: it's the one that makes the changes. After you approve the
A-roll, Connie reframes it, adds captions, then graphics and sounds, and stops after each for your Approve. Needs
macOS 14 or newer.

**Director** is where you steer. Play the cut, click the picture, a line of the transcript or the strip under
the player to leave a comment. It goes to Connie by itself, with any others left in the same few seconds as one
round, and if no Claude Code session is waiting on that video the editor starts Connie for it (on this Mac's Claude
Code login, writing only in that shoot's work folders). While she works the panel says what she is doing, with
**Stop**. The panel on the right shows the
four steps (A-roll, Reframe, Captions, Graphics & sounds) and Connie's replies. The approve button says what
happens next (**Approve cut, start reframing**); approving the cut asks once more, because every later step is
built on it. **Manual** stops at every step; **Auto** turns the first button into **Approve cut, finish the
rest**, and Connie builds the remaining steps without stopping. Once the last step is approved the panel is just
the chat, for any later changes. **Editor** is the full timeline for the same cut.

## Safety

The server listens on 127.0.0.1 only, answers only pages served from this machine, never opens
hidden folders or `~/Library`, and only opens paths inside the folders in Settings. Don't expose
the port or tunnel it: it is a file server for those folders.

## Templates

`templates/catalog.json` lists the templates; the scripts are in `templates/year-in-pictures/`.
A build is a folder in your Template builds folder (Settings; default `~/Movies/Connie Trends`):

```jsonc
// <Trends folder>/<build>/build.json
{
  "id": "my-2026", "name": "My 2026", "template": "zoomin",
  "media": ["/path/a.jpg", "/path/b.jpg"],      // order is the cut order; the first opens the reel
  "song": "/path/song.m4a", "songStart": 9.55,   // null = silent
  "options": { "--text": "sides", "--left": "my 2026" },   // the template's controls
  "versions": [{ "id": "v01", "file": ".../my-2026-v01.mp4", "status": "ready" }],
  "notes": [{ "id": "n1", "versionId": "v01", "at": 4.5, "text": "cut lands late", "resolved": false }]
}
```

- **Inspiration → Templates:** the shelf (hover a card to play the original, once you've added it) and **Use this template** → pick a folder → **Create and render**.
- **Build screen** (`?trend=<id>`): original and yours on one transport (Space, ← → one frame,
  ¼ speed), **M** pins a note, the template's controls on the right, every version along the bottom.
- **Edit as timeline** (cross-cut for now): the template's cuts become a `.editor.json` in the build
  folder. Moves the editor can't draw yet (stepped zooms, insets, flashes, cut-outs) keep those
  templates render-only.
- The original reels are never shipped. Save one yourself and **Add the clip** copies it to
  `<Trends folder>/References/<template>.mp4`.

```bash
npm run trends -- templates
npm run trends -- notes <build>               # what an agent reads
npm run trends -- set <build> --cut-beats 2
npm run trends -- render <build>              # server must be running
```

## Home and editor

- **Menu:** Projects, Inspiration, Assets, Settings (brand guide inside).
- **Project → clips → versions** is a record in `~/.connie/projects.json` pointing at timelines
  wherever they are. Renaming, moving, combining or hiding in the app changes the record, never a file.
  A one-clip project opens straight into its video. Timelines usually live in a `Connie/` folder beside
  the footage they cut, e.g. `Shoot day 1/Connie/interview.editor.json`.
- **Filing is automatic:** opening a timeline, or `director hand-over`, files it. A hand-over from inside an
  empty project's footage folder lands in that project, whatever name it was given. `<clip>.v2` and
  `<clip>-v2` are versions of `<clip>`; `-reframe`, `-captions` and `-memes` are steps of the
  version they finish, and the version opens at its furthest step; `-hooks` is a hidden working file.
- **Steps:** after the A-roll is approved, Reframe, Captions and Graphics & sounds (one `-memes` file, each
  sound its own audio item) are each a version Connie hands over with `--stop` and `--parent`; comments
  revise that step, approving it asks for the next,
  and an earlier stop that changes marks the later ones for a rebuild (`server/polish.ts`).
- The MP4 beside a timeline is that version's export; its frame is the thumbnail.

```bash
npm run projects -- list
npm run projects -- file "<x.editor.json>" --project "Shoot day 1" --clip "First video" --client "…"
npm run projects -- scan "<footage folder>/Connie" --project "Shoot day 1"
```
- **Editor:** the timeline editor with its left rail, plus **Export MP4**. Preview plays a 540p
  proxy when one exists (`POST /api/proxy?path=<file>` builds it); exports use originals.
  Tracks are V1..Vn and A1..An, each named by what it holds (Captions, Graphics, A-roll, Voice, Effects);
  V1 closes gaps (magnetic).
  - **Media:** two scopes. *Project* browses and searches the footage folder around `Connie/`
    (filenames, folder names, and spoken phrases, which jump to the moment they're said).
    *Library* covers the B-roll folders listed in `~/.connie/library.json` (subfolders
    included) plus the ledgers in the B-roll ledgers folder from Settings. A click adds the clip
    at the playhead; a ledger clip brings its clean range.
  - **Captions / Text:** Captions are generated from the local transcripts. Saved
    styles go to `~/.connie/brand-guide.json`.
  - **Transcript:** edit-by-text over V1. It reads `<folder>/edit/transcripts/<stem>.json`
    (what video-use writes); a file without one gets a
    **Transcribe** button that runs local Whisper (2 threads, one job at a time) into `.cache/`.
  - **Comments:** review notes pinned to a frame. **M** pauses and opens the box at the playhead;
    pins on the ruler jump to their note. Saved in `state.comments` with the V1 source file and
    second under the playhead; render and Premiere XML ignore them.
  - **Files:** browse anywhere on disk; hover a file → **Add** puts it at the playhead.
- Media is referenced where it is. Nothing is copied, moved or renamed.

Cached data (filmstrips, waveforms, proxies, probes, the render bundle) lives in `.cache/`. It
is safe to delete. Heavy work runs one job at a time under `nice -n 19`, with ffmpeg capped at
2 threads. Sprites and waveforms run first, then proxies, then exports. The pill in the header
shows what is running and what is waiting; it is hidden when the server is idle.

## Command line

```bash
npm run import-draft -- /path/to/draft.json        # → /path/to/draft.editor.json
npm run export-xml -- projects/x.editor.json       # → projects/x.xml
npm run render -- projects/x.editor.json           # → projects/x.mp4 at -14 LUFS (server must be running)
npm run typecheck
```

## The project file

```jsonc
{
  "version": 1,
  "name": "interview-v1",
  "state": {
    "fps": 29.97, "compositionWidth": 1440, "compositionHeight": 1080,
    "tracks": [                         // NLE order: V1..Vn, then A1..An
      { "id": "track-a", "name": "V1", "type": "video", "label": "A-roll", "items": ["v-1", "v-2"] },
      { "id": "track-b", "name": "V2", "type": "video", "label": "B-roll", "items": ["v-3"] },
      { "id": "track-c", "name": "A1", "type": "audio", "label": "Music", "items": ["a-1"], "muted": false }
    ],
    "assets": { "C0061": { "id": "C0061", "type": "video", "path": "/Volumes/My Drive/.../C0061.mov", "durationInSeconds": 312.4, "width": 3840, "height": 2160, "hasAudioTrack": true } },
    "items":  { "v-1": { "type": "video", "assetId": "C0061", "from": 0, "durationInFrames": 97, "videoStartFromInSeconds": 314.68, "...": "..." } },
    "deletedAssets": []
  }
}
```

**Tracks**
- `name` is positional and rewritten on every save. V1 is the bottom video track; A1 is the
  first audio track.
- `label` is free text.
- In the editor, V1 is the magnetic A-roll row (clips close up when one is removed) and V2+ are
  overlays. A higher V track draws on top.

**Time**
- Time is in **frames** at `state.fps`: `from` (timeline start) and `durationInFrames`.
- The only exceptions are the source in-points, which are in seconds: `videoStartFromInSeconds`
  and `audioStartFromInSeconds`.

**Assets**
- Each asset needs an absolute `path`.
- Playback URLs, filmstrips and waveforms are derived from that path on load and stripped on
  save. Don't write them.

**Item fields worth knowing**

| Field | Meaning |
|---|---|
| `left`, `top`, `width`, `height` | Placement in composition pixels. To cover-fit a 3840×2160 source into 1440×1080: scale = max(1440/3840, 1080/2160), then centre it. A zoom multiplies the size. |
| `decibelAdjustment` | Clip gain in dB; `-60` means silent. A video clip carries its own audio. |
| `audioFadeInDurationInSeconds`, `audioFadeOutDurationInSeconds` | Audio fades (the importer uses 0.03 s at every cut). |
| `fadeInDurationInSeconds`, `fadeOutDurationInSeconds` | Picture fades. |
| `grade` | Video only: `{ contrast, saturation, brightness }` as CSS filter multipliers. |
| `opacity`, `rotation`, `cropLeft`/`Top`/`Right`/`Bottom`, `playbackRate` | Standard item geometry and speed. |

**Captions**
- A captions item points at a `caption` asset whose `captions` array holds the words:
  `{ text, startMs, endMs, timestampMs, confidence }`.
- Every word after the first starts with a space.
- Style lives on the item: `fontFamily` (a Google font), `fontStyle.weight`, `color`,
  `textTransform`, `bodyMode`, `captionScale`, `shadow*`.

## Selects

A select is a moment in a source file: path, in, out, peak, tags and a status (candidate, approved
or denied). Each shoot keeps its selects in `<footage folder>/Connie/selects.json`; nothing is cut or
copied. Contact sheets for tagging go to `Connie/selects/sheets/`.

1. **Scan** (code): probe each clip, read the Sony `M01.XML` (slow motion, HLG), then grab one frame
   every 2 s (4 s on slow motion) by single seeks with hardware decode, tiled into labelled sheets.
2. **Tag** (Claude): read the sheets and write a JSON array of moments (`source`, `in`, `out`, `peak`,
   `shot`, `themes`, `desc`, `rating`, `fits43`, `host_in_shot`, `notes`, optional `key`/`altOf`).
3. **Propose** (code): validate and merge as candidates. Earlier Claude candidates for the same clips
   are replaced; anything you have touched is kept.
4. **Review** (you): Assets → the shoot → Selects. A card opens a player that loops the select off the drive.
   Keys: A approve, D deny, ← → move, I / O set in / out at the playhead, P peak, Space play.

```bash
npm run selects -- scan "<footage folder>" [--only C0062-C0099,C0111] [--force]
npm run selects -- propose "<footage folder>" tags.json
npm run selects -- set "<footage folder>" <id> --status approved [--in 41.2 --out 47]
npm run selects -- list "<footage folder>" [--status approved] [--theme kitchen]
```
The CLI works on the files directly; the page picks up its changes within 5 s. Don't run a CLI scan
and the page's Scan button at the same time.

## Review

Client review for clip episodes: folders named `epNN` inside the Review episodes folder from Settings. Reads `project/` (clips.json,
words/, compositions/, renders/) and writes only `epNN/Connie/`: `review.json` (clips, versions,
statuses), `comments.json`, `versions/<clip>/<v>/` (frozen cut, words, caption pages),
`timelines/` and `outbox/manifest.json`.

- **The episode's card on the home screen** (`?board=<ep>`): the episode's clips with status. **Add epNN to review** registers it; a
  re-render shows up as a new draft version when registered again.
- **Clip screen** (`?review=<ep>&clip=<key>`): the rendered MP4 with comment markers; comments are
  **Internal** (default) or **Public**. **Approve to share** numbers the version (V1, V2…) and puts it
  in the outbox; **Withdraw** takes it out. **Timeline** opens an editable `.editor.json` of that
  version (picture and dialogue per segment from the source, caption pages, music bed). If the
  timeline's cut differs from the render, **Copy re-cut prompt** hands the new segments to a Claude
  session. The editor's Render MP4 is never the deliverable.
- **Client page** (`/client/`, files in `client/`): what the client sees, a separate front end
  with an episode rail, Clips (player, time-pinned notes, **Looks good**, Download) and Captions
  (lines, .srt). It only calls `/api/review/outside/*`, and its data is one allowlisted bundle:
  approved versions, caption lines and public notes. No paths, cuts, transcripts, internal notes or
  anything about how clips are made. Your public notes show under the brand name.
- Port 4800 must never be exposed: `/media` and Vite serve any file. Hosting means `client/` plus the
  bundle somewhere else, and only when you decide to share it.

Every comment stores clip, version, clip seconds, source file + seconds + segment, and the words
±10 s around the pin, so an agent can draft a change from it.

```bash
npm run review -- register ep03
npm run review -- status ep03
npm run review -- comments ep03 [clip]          # what an agent reads
npm run review -- approve ep03 <clip> <version>
npm run review -- title ep03 Claude SEO         # the episode title the client sees
npm run review -- bundle                        # exactly what the client page receives
npm run review -- import ep03 pulled.json      # outside comments pulled from the Artifact
```

## How Claude edits a project

1. Read the `.editor.json` and edit `state` directly: move `from`, trim `durationInFrames`, change
   gain, add items and assets. Keep ids unique, and list every item id in exactly one track's
   `items`.
2. Save the file. An open editor reloads within a second ("Reloaded from disk"); the reload can
   be undone in the editor.
3. Last writer wins: the editor autosaves after each change in the UI, so don't edit the same
   project by hand while someone is dragging clips in it.

## Not supported (yet)

- The importer skips draft white flashes; the editor has no flash item.
- The XML export carries cuts, track layout, scale/position and volume. It drops captions,
  text, grades and fades (anything drawn in React).
- Not built in: cloud transcription and auto-captions, voiceover recording, cloud render.
  Transcripts come from local Whisper; renders run on this Mac.
