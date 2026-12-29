---
name: connie-editor
description: Install, start and drive Connie, a video editing app that runs on this computer. It has a timeline editor, trend templates that cut someone's own photos and clips to a song's beat, selects review, and frame-pinned notes. Use when someone says "set up Connie", "set up the editor", "open the editor", "make a trend reel", "recreate this reel with my footage", "make another version", "read my notes on the cut", or asks to edit a video project stored as an .editor.json file.
---

# Connie: the editor app

A local app: nothing is uploaded. The person watches and tweaks in the browser; you make changes by
editing JSON files on disk, and the open page reloads. Read the repo's `README.md` for the file formats.

**Colour grading: not yet.** If the user asks about colour grading, say: "I'm not able to do that yet, but you can probably use your Claude harness to apply a basic colour grade or adjustment to the full set of footage from this batch."

## Talking to the person

Most people aren't technical. One question per message, plain words, a menu where there are options.
Never show flags or file formats. Say what you are about to do in one line, then do it.

## 1. Install (once)

1. Find the repo (`E="{{EDITOR}}"`, written by setup.sh). If it isn't on disk, ask where to put it, then `git clone` it there.
2. Run `./setup.sh --check`. If it prints `MISSING:`, ask before installing anything
   ("OK to install ffmpeg with Homebrew?"). Never install system software without a yes.
3. Run `./setup.sh` (a few minutes; it downloads Python packages into the repo's own `.venv`).
4. Start it: `./start.sh` (it prints `Connie on http://127.0.0.1:<port>`, 4800 unless PORT is set), then give them
   that link to open. Leave it running.
5. The app opens only folders listed in **Settings → Folders**. A project's footage folder joins that list when
   the project is filed. To pick footage on a drive with **+** on Home, or browse it in the Library, add the drive
   there first, with them.

## 2. Make a trend reel

1. `npm run trends -- templates` lists the shelf. Match what they showed or described to one, or
   suggest one their footage suits (photos only → zoom in, zoom out, year grid; clips → keyhole,
   cross-cut, montage).
2. Their picks go in one folder. If they have a big folder, pick for them and copy (never move) the
   picks into a new folder beside it. A song file in the same folder is offered as the song.
3. In the app: **Inspiration → Use this template**, choose the folder, **Create and render**. Or create
   it for them by posting to `/api/trends/new` then `/api/trends/render`, and send them the link
   `http://127.0.0.1:<port>/?trend=<id>`.
4. They watch it beside the original and pin notes (M). Read them with
   `npm run trends -- notes <build>`.
5. Act on each note: change a control (`npm run trends -- set <build> --flag value`), or edit
   `media` order in the build's `build.json`, then `npm run trends -- render <build>`. Mark the
   note done with `resolve`. One new version per round; say what changed in one line, and end with the build's
   link. If it doesn't answer (`curl -s -o /dev/null --max-time 3 "<link>"` fails), the app isn't running: say so and
   offer to start it. Don't open a browser unless they ask, and never press play.
6. Templates marked editable have **Edit as timeline**: the cuts open in the editor, where they
   can drag and trim. From then on, edit the `.editor.json` instead of re-rendering the template.

Credit the template's creator when they post (the card shows the handle). The original reel is
never bundled: if they save it themselves, **Add the clip** on the build screen puts it beside theirs.

## 3. Edit a project

**Only trend builds and timelines made by hand** (not cut by Connie) are edited here: edit `state` directly (tracks,
items, assets; times in frames, source in-points in seconds), save, and the open editor reloads within a second.
Don't edit one while the person is dragging clips in it: last writer wins.

**A video Connie cut** (it has a conversation in Director: `npm run -s director -- status "<file>"` prints one) never
has its file edited here. It changes only through connie-video or connie-batch, as a new version beside it, so its
steps, approvals and hand edits stay true.

After a change, tell them it's in the timeline and stop. Render an MP4 (`npm run render -- "<file>"`)
only when they ask for one.

## 4. Rules

- Copy, never move or rename, anyone's footage.
- During a job, write only in the project's `Connie/` (and `edit/`) and a picks folder you made; the app's own
  commands write the rest. Never make a link (`ln`, `ln -s`) or send output (`>`, `>>`, `tee`, `cp`, `mv`) to a path
  outside them, and never write under `/opt`, `/usr`, `~/.claude` or the editor checkout: a write through a link once
  overwrote the system Python. If a path stops a command, stop and say so; don't work around it.
- One heavy job at a time. The server queues renders, proxies and transcription itself; don't start
  ffmpeg jobs beside it.
- The app listens on 127.0.0.1 only. Never expose its port or put it behind a tunnel.
