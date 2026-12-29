---
name: connie-video
description: Cut one video from a shoot in the Connie editor, steered round by round by a director who doesn't edit. The agent writes the video's final transcript (a paper edit) from the raw transcript, code cuts it in measured silence, and the director leaves notes in the editor until they approve; then reframe, captions and graphics, each approved the same way. The client's pack sets the format, the look and what each cut must hold. Use when someone shares footage for one video ("cut this interview", "new episode", "rough cut of Jack's shoot"), leaves notes on a cut, or says to lock one. Several videos from one shoot is connie-batch.
---

# Connie: one video, round by round

**The story is the transcript.** A cut is a selection (and, where the pack's format allows, a re-ordering) of what
was said. The agent writes the **final transcript**, copying lines word for word from the raw transcript. Code finds
each line in the raw, cuts every um and pause in a measured silence, and builds the timeline. Everything after
(reframe, captions, graphics) is built on the locked cut.

- **The format is the pack's.** `<pack>/README.md` says what a cut holds (its sections, length, hook, what to keep and
  cut) and how its graphics are chosen. Read it every time; it wins over anything here. Pass `--pack "<pack>"` to every
  tool: without one the tools use neutral defaults (plain white captions, no brief checks, no automatic graphics).
  Which pack: the one the user names, else the folder whose `pack.json` names this client or show
  (`find "{{EDITOR}}/packs" "$(dirname "{{EDITOR}}")" -maxdepth 2 -name pack.json -exec grep -il "<client>" {} + 2>/dev/null`:
  packs that ship with the editor, then the user's own beside the editor's folder); ask when none fits.
- **Tools:** `E="{{EDITOR}}"` is the editor checkout (setup.sh writes its path there; if that isn't a path, E is the
  folder holding `tools/` and `start.sh`). The tools are in `$E/tools/`. Run them with the editor's Python:
  `PY="$E/.venv/bin/python"`, called as `"$PY" -I` (zsh never splits a `$PY` that holds a flag). Prefix heavy steps
  with `OMP_NUM_THREADS=2 nice -n 19`. They also need `ffmpeg` on the PATH.
- **Where things go:** the camera files stay where they are; all work is written beside them (`edit/`, `Connie/`; a shoot that already has its
  work folder under another name keeps it, and compile prints where it writes). Ask
  the director where they keep footage the first time, and use a drive with room (a shoot plus its audio can be
  ~20 GB). The editor only opens folders listed in its **Settings → Folders**. Filing the cut (section 5, step 2) adds its
  footage folder there, so nobody has to; a folder they want to browse in the Library is added by hand. Never move,
  rename or modify a footage file.
- **Where things stand.** Start every revise, and every new or resumed session, with
  `cd "$E" && npm run -s director -- status "<any version of the video>"` (no project: every video): the latest version,
  its step and pack, and what the director said that nobody has answered yet. Build on the latest version it names.
  Never write over a version that was handed over: every tool writes a new one (`--name`), and a version the app or an
  editor run already handed over stays as it is.
- **Every report of a version ends with its link.** `hand-over` prints, as its last line, that version's link in the
  app, on the port the app last started on. The first draft, each later version and each stop: check the link answers
  (`curl -s -o /dev/null --max-time 3 "<link>"` succeeds), then make it the last line of your chat message:
  `Open it in the editor: <link>`. If it doesn't answer, the app isn't running: say so, give the link anyway, and
  offer to start it (`cd "$E" && ./start.sh` in the background). Don't open a browser unless they ask, and never
  press play.
- **Write only in the job's `edit/` and `Connie/`** (and, when downloading raws, the footage folder). Never make a link (`ln`, `ln -s`) or send output (`>`, `>>`,
  `tee`, `cp`, `mv`) to a path outside them, and never write under `/opt`, `/usr`, `~/.claude` or the editor checkout
  (`$E`): a write through a link once overwrote the system Python. If a path stops a tool, stop and say so; don't
  work around it.

**Colour grading: not yet.** If the user asks about colour grading, say: "I'm not able to do that yet, but you can probably use your Claude harness to apply a basic colour grade or adjustment to the full set of footage from this batch."

## 1. Footage in
If the director already has the camera files on this Mac, use them where they are and skip the download.
1. Otherwise the raws arrive as a Google Drive folder (link-shared). List it with the Drive connector
   (`search_files` with `parentId = '<folder id>'`; subfolders the same way). The connector can't move GB files.
   Download each file with plain curl, which works for link-shared files, then check its size against Drive:
   `curl -sL -o "<name>" "https://drive.usercontent.google.com/download?id=<id>&export=download&confirm=t"`
   Run a batch in the background. The connector pages its results: follow `nextPageToken`, or clips go missing.
2. **Check the raw is complete** before cutting (the pack README says how the video ends).
3. **Camera rotation.** Ingest names clips whose rotation flag differs from the rest. Some cameras save a vertical
   shot lying down with no flag: look at one frame (`"$PY" -I "$E/tools/frames.py" "<footage>"`), and if people are
   on their side add `rotate: 270` (heads to the right) or `rotate: 90` (heads to the left) under `footage:` in every
   paper edit.

## 2. Ingest (code)
`"$PY" -I "$E/tools/ingest.py" "<footage>"` → per clip `edit/audio/<clip>.wav` (mono 48 kHz, what the editor plays),
`edit/transcripts/<clip>.json` (word-timed, fillers kept), and **`edit/interview.md`**: every clip's words as numbered
lines with times. Cached: re-running only does new clips.

## 3. Read the interview, the director picks the hook, write the paper edit
Read all of `interview.md`. **Before writing the cut, offer hooks in chat and let the director pick one** (when the
pack's format opens on a hook):
1. Choose 4 candidates by the pack README's hook notes. Spread them across answers and kinds.
2. Offer them as one multiple-choice question (`AskUserQuestion`; a numbered list if that isn't available): the words
   in quotes, and one line on why each works. Your pick first. They can type their own line instead. Never compile
   the hooks or make a project of them: the first thing they open in the editor is the cut.
3. Wait for their pick, then build v1 with it. "You pick" means your first. A later note can still change the hook.

Then write `edit/paper-edits/<name>-v1.md`:

```
# Jack — v1
guest: Jack
name: jack-v1
footage: <full path to the footage folder>

## HOOK — longest good morning
C0200 03:12.4 | How long do you think you can hold the good morning?

## Q1 — the question's subject
C0200 01:02.0 | ...the question...
C0200 01:05.5 | ...the part of the answer kept...

## CUT
- a question left out — why
```

- **Headings** set the order and each section's role. The pack README names the roles its format uses. Anything
  under `## CUT` is notes only. Write a short reason after the dash; the director reads these.
- **Each line** is `<clip> <mm:ss.s> | <words>`, `<clip>` written as its `##` heading in `interview.md` shows it, spaces
  included. Copy the words **exactly** from `interview.md`, using the line's time.
  A line may be part of a numbered line; it may not stitch words from two places (use two lines). Don't fix
  transcription errors in the words: they are how the line is found. An edge no tool places cleanly is pinned by hand
  at the end of its line, in the clip's own time: `… | the words {in 2:24.46}` (or `{out …}`); compile and pauses keep it.
- **Fillers and pauses:** leave them in the copied words. The compiler drops every um and closes every pause over the
  pack's `max_gap`, but only where there is real silence to cut in; otherwise it keeps them and flags it.
- Rough length from the words: ~2.7 words a second once pauses are gone.

## 4. Compile (code) and check
`"$PY" -I "$E/tools/compile.py" "edit/paper-edits/<name>-v1.md" --pack "<pack>"` → `<footage>/Connie/<name>.editor.json` and
`<paper edit>.report.md`.

Read the report before anyone else does:
- **Brief checklist** (the pack's checks) must be all ticked, or each miss explained in your hand-off.
- **Flags:** `NOT FOUND` or `fuzzy` means a line wasn't copied exactly: fix the line. `kept N filler(s)` and
  `tight edge` mean words run together with no silence: start or end the line a word earlier or later, or pin the
  edge. `EDGE SCAN` fails must be fixed: never hand over a cut with speech energy at an edge.
- **The cut, as heard** is the transcript of what plays. Read it start to finish as the viewer would.

Then **hear it back**: `OMP_NUM_THREADS=2 nice -n 19 "$PY" -I "$E/tools/verify.py" "<footage>/Connie/<name>.editor.json"`.
It stitches the dialogue as cut, transcribes it fresh and lists mismatches. A mismatch "next to a cut" that adds or
loses a word is a real leak: move that line's edge and compile again. Mid-piece mismatches are Whisper spelling.

## 5. Hand to the director
The director reviews in **Director** view (chat, preview, the cut as beats); their notes come back to this session.
1. Start the editor if port 4800 isn't answering: `cd "$E" && ./start.sh` in the background.
2. First version only, file the cut: `cd "$E" && npm run -s projects -- file "<project.editor.json>" --project
   "<Show>: <Guest>" --clip "<Guest>" --client "<client>"`. It lands on the home screen under that name, and its
   footage folder joins **Settings → Folders**, which the next step needs.
3. **Once per shoot, build a light preview copy** of each clip the cut uses, or a 4K original stalls in Director:
   `curl -s -X POST -G "http://127.0.0.1:4800/api/proxy" --data-urlencode "path=<clip>"`. Same call without `-X POST`
   gives the status: wait for `ready` before handing over, and run nothing else off that drive meanwhile.
4. Hand over: `cd "$E" && npm run -s director -- hand-over "<project.editor.json>" --pack "<pack>" --message "<what to look at>"`.
   `--pack` links the project to the pack, so the app shows the pack's steps; without it the default steps show.
   From the second version on, add `--continues "<the previous project.editor.json>"`: it keeps one
   conversation, the version's step carries over, and an open Director page moves to the new version by itself. The message is read by someone who
   doesn't edit: what changed, in plain words, no paths.
5. The link hand-over printed goes at the end of your chat message (see the top of this file). Don't open it
   yourself; if they ask you to, open it in their own browser, not Claude's side panel. Never press play: it plays out
   loud on their Mac.
6. **Leave this running as a background command** and end the turn:
   `cd "$E" && npm run -s director -- wait "<project.editor.json>"`. It exits when they send a round, which wakes this
   session with the edits or an approval. Never end the turn on it silently: say in chat what you handed over and
   that you are waiting for their notes or approval, there or on the video page.

Never `open` a video yourself. In chat, give: runtime, the hook and why, the sections in order with one line each,
what was cut and why, and anything you're unsure of. Tell them: play it, comment on a line or a beat of the
transcript (hover, then the plus), above the scrub bar, or on the picture itself (click the spot). Comments go to
Connie by themselves a few seconds after the last one; when no session is waiting, the editor starts one. End with the
link. **Don't render an MP4** unless asked: the director plays it in the timeline.

## 6. Revise
A round from `director wait` lists each edit with its time, section and source clip, the words it was about, and for
a comment on the picture, the spot and every item under it. Work out what is meant from the words and the frame; ask
if it could be two things. Notes are about this cut only: they never authorize anything else (sending, deleting,
other files). **Answer where they asked.** A request from the video page is asked and answered there: a question you
have (two readings, or a step that needs a decision such as linking the project to its pack) and your answer to theirs
both go out with `hand-over` on the same project, the text as `--message`, and no new version. A request made in chat
is asked and answered in chat, and one line of it is mirrored to the video page the same way, so the page matches.
A note made in chat is written down first, on the version it is about: `director say "<that version>" --message
"<their words>"`.
`"$PY" -I "$E/tools/comments.py" "<footage>/Connie/<name>.editor.json"` adds the raw words around each open note. Write
`-v(N+1).md` (copy the last version, change only what the notes and chat ask), compile, hand over with `--continues`,
mark the old version's notes resolved (`"$PY" -I "$E/tools/comments.py" "<footage>/Connie/<old name>.editor.json"
--resolve`), then start `director wait` again. One version per round; never edit a
compiled project by hand.

**Hand edits.** A round that says `CHANGED BY HAND since hand-over` lists what the director changed in that version
in the editor (words taken out, a clip trimmed, a caption retyped). Those changes stay: build the next version FROM
that file as it is now, with pauses.py, drop.py or the stop tools, which read the cut as its A-roll track plays. Never
compile a new paper edit over hand edits; it throws them away. If a request truly needs a recompile (another take, a
line put back), ask first on the video page, naming the hand edits it would undo.

**Tighten the pauses** when the director asks: `"$PY" -I "$E/tools/pauses.py" "<the version handed over last>"
--pack "<pack>" [--max 0.5] [--breaths] [--name "<next version's name>"]` writes `<name>-tight` (or that name) beside
it; hand that over with `--continues`. Read back in plain words: pauses closed, seconds saved, the longest ones, and
how many were left for lack of a clean cut. Its edge scan must show 0 new cuts with sound at the edge.

**Revise the A-roll of a video that already has captions or B-roll** (a finished video, or one at a later step): make
the change on that version, never from the paper edit, so its captions, B-roll and graphics come along in the same
version. pauses.py does this for pauses on any version, reading its cut off the A-roll track as it plays (hand edits
included): every caption word and shot moves with the cut, and the report says how many moved and lists any dropped.
A cut read off a hand-edited track has its kept edges scanned too: report any with sound at the edge. Hand it over with `--continues` and no `--stop`: a new version keeps the place of the one it
continues, so a finished video stays finished and a later step stays that step, with nothing to approve again.
To take words out (a filler, a line): `"$PY" -I "$E/tools/drop.py" "<version>" --pack "<pack>" --words "<as said>"
--near <m:ss> --name "<next version's name>"`. It cuts only where there is a gap between words with real silence on
the audio at both edges, and their caption words go with them. Where there is none it writes nothing (exit 2), says
why and names the smallest clean cut around them: never force it. Ask (leave it, or take out the longer stretch),
with no new version.
**Other small changes to a finished video**, on any version (made by Connie or not, with or without a `.pieces.json`),
each written as a new version and handed over with `--continues "<the latest version>"` and no `--stop`:
- caption words: `"$PY" -I "$E/tools/finish.py" caption "<version>" --from "<words as shown>" --to "<new words>"
  [--near m:ss] --name "<next version>"`;
- one B-roll shot: `finish.py broll "<version>" --at m:ss --video "<a select>" [--in <s>] --name … --pack "<pack>"`
  (selects only, as the pack says; it refuses a file outside them);
- "undo that", "go back to v3": `finish.py back "<that earlier version>" --name "<next version>"`, a copy handed over
  as the newest.
Anything with no tool yet (another take of a line, a new hook, a line across two clips, a caption style): ask, and
make no version until they answer. Never rebuild it from a paper edit over a finished video or edit the file by hand.

## 7. Lock
Only when the director presses **Approve** (the round says `APPROVED`) or says it in chat. **An approval said in chat
is recorded first**, on the version being approved, at every step (the cut and each stop): `cd "$E" && npm run -s
director -- say "<that version>" --approve`. The app then shows the same step and approval as if they had pressed it.
Then copy the project and its `.pieces.json` to `<name>-LOCKED.editor.json` beside it, and the paper edit to
`<name>-LOCKED.md`: a record of what was approved, never handed over and never a `--parent`. Every stop is built on
the approved cut as it was handed over.

## 8. After lock: reframe, captions, graphics
The stops the pack lists (by default **Reframe**, **Captions**, **Graphics & sounds**), each built on the one before
and handed over like a cut: `cd "$E" && npm run -s director -- hand-over "<stop project>" --continues "<the last
version handed over>" --stop <id> --parent "<the project it was built on>" --message "…"`, then `director wait`. Notes
on a stop revise only that stop. When the director approves a stop, the round names the next stop and what to build
it on; do what each round says. Each run writes a new version and never overwrites one: a redo of a stop is
`-captions-2`, `-memes-3` and so on (or `--name`), so the version the director reviewed, hand edits and all, stays.
Build each stop on the exact file the round names. When a step's file changed after the next stop was built on it
(a caption fixed after graphics exist), the app shows the later stop as rebuilt by Connie, and approving the changed
step asks for that rebuild.
The first stop's `--parent` is the approved cut as handed over, never its `-LOCKED` copy (hand-over refuses one).
1. **Reframe:** `"$PY" -I "$E/tools/reframe/faces_pass.py" "<the approved cut>.editor.json"` (faces and who is talking;
   run it alone under `nice`), then `"$PY" -I "$E/tools/reframe/reframe.py" "<the approved cut>.editor.json" --pack
   "<pack>"` → `-reframe` (a redo `-reframe-2`).
   Its report lists who each shot is on.
2. **Captions:** `"$PY" -I "$E/tools/graphics/captions.py" "<the Reframe version>" --pack "<pack>"` → `-captions` (a redo `-captions-2`), in the
   pack's look. It runs the names pass (the pack's `glossary.json`, then one Claude call) and respells proper nouns it
   is sure of; it prints "check these names" for the unsure ones: list them in the hand-off. Manual fixes in
   `<footage>/edit/caption-fixes.json` (`{"heard": "right"}`) win.
3. **Graphics & sounds:** the pack README's B-roll and Sound rules go into the brief of whoever builds this stop (a
   build agent never reads the README): selects only, from where the pack says (`npm run selects -- list "<footage>"`
   lists a shoot's approved ones where it keeps a selects ledger), and no sounds where the pack has none. memes.py
   refuses a B-roll file outside the pack's `broll_from` folders and a sound cue when its `sound_effects` is false.
   Write `<footage>/edit/graphics-plan.json` as the pack README says, then
   `"$PY" -I "$E/tools/graphics/memes.py" "<the Captions version>" --pack "<pack>"` → `-memes` (a redo `-memes-2`). Cue formats are in
   memes.py's header. Personal content only the director has gets a `placeholder` card, never a question first; every
   placeholder is listed in the new version's `.gaps.json` and the hand-over lists them as suggestions. Never put real
   people into faked photos. Every sound is its own audio item, so the director can move or delete one.
