---
name: connie-batch
description: Make several videos from one shoot, chat first. The user drops footage (a film day of scripts, a podcast episode, or selects) and a brief or script doc if there is one. Connie reads it, shows a one-line-per-video plan in chat, and after the user approves it, starts one build agent per video. The editor is where the user watches the built cuts; answers come there or in chat. Use when a client's footage holds more than one video and their pack allows batches ("here's the film day", "clip this episode", "make videos from these selects"). One video steered round by round with a director is connie-video.
---

# Connie: batches, chat first

**Chat is where the work is decided; the editor is where it is reviewed.** The user kicks off in chat, approves the plan
in chat, and then reviews finished cuts in the editor. Nothing is cut before the plan is approved.

- **Taste comes from the client's pack**, never from this file: the script format, pacing (`look/compile.json`,
  `look/pauses.json`), the look (`look/*.json`), and the pack README's notes. Read the README every time.
- **Scripts and commands:** `E="{{EDITOR}}"` is the editor checkout (setup.sh writes its path there; if that isn't a
  path, E is the folder holding `tools/` and `start.sh`). The tools are in `$E/tools/` (ingest, compile, pauses,
  verify, reframe, captions, memes). The batch commands are the editor's `npx tsx scripts/director.ts`.
  Run Python as `PY="$E/.venv/bin/python"`, called as `"$PY" -I` (zsh never splits a `$PY` that holds a flag), heavy steps under `OMP_NUM_THREADS=2 nice -n 19`.
- **Where things stand.** A new or resumed chat starts with `npx tsx scripts/director.ts status` (every video; or one
  version's path): the latest version of each, its step and pack, and what the user said that nobody has answered.
  Build on the latest version it names; never write over a version that was handed over.
- **Answer where they asked.** A request made in chat is answered in chat, and one line of it goes to that video's
  page (`director hand-over "<its latest version>" --message "…"`, no new version), so the editor matches. Never end
  a turn silently on a `wait`: say in chat what was handed over and that you are waiting.
- **Every report ends with its link.** `moments` prints the plan's link in the app as its last line, and `cut` and
  `hand-over` print each version's, on the port the app last started on. The plan, each first cut, each later version
  and each stop: check the link answers (`curl -s -o /dev/null --max-time 3 "<link>"` succeeds), then end your chat
  message with it (`Open it in the editor: <link>`; one per video when it covers several). If it doesn't answer, the
  app isn't running: say so, give the link anyway, and offer to start it (`cd "$E" && ./start.sh` in the background).
  Don't open a browser unless they ask, and never press play.
- **Talking formats are linear.** Keep the order it was said in (or the script's order), cut fluff, retakes and
  false starts, never reorder lines, never lift a hook from later in the take. Reorder only when the pack's format
  says so and the user asked.
- **Write only in the job's `edit/` and `Connie/`** (beside the footage), and tell every build agent the same. Never
  make a link (`ln`, `ln -s`) or send output (`>`, `>>`, `tee`, `cp`, `mv`) to a path outside them, and never write
  under `/opt`, `/usr`, `~/.claude` or the editor checkout (`$E`): a write through a link once overwrote the system
  Python. If a path stops a tool, stop and say so; don't work around it.

## 1. Kick-off (chat)
The user gives a footage folder and, if there is one, a brief or script doc. Footage is never moved or renamed; all
work goes in `edit/` and `Connie/` beside it. Make the editor project for the folder: `cd "$E" && npm run -s projects --
new "<footage folder>" --pack "<pack>"` prints its id (the project the folder already has, else a new one), which every
batch command takes.

## 2. Ingest (code)
`"$PY" -I "$E/tools/ingest.py" "<footage>"` gives `edit/transcripts/`, `edit/audio/` and `edit/interview.md`.
The cut plays the camera's own sound. Don't run a voice clean-up.

Then `"$PY" -I "$E/tools/frames.py" "<footage>"`: one frame per clip, as it will play, on sheets in
`edit/frames/`. Look at every sheet once per shoot, before the plan:
- **A clip standing the wrong way up.** Ingest and frames.py both name clips whose rotation flag differs from the rest
  of the shoot. A sideways one gets a lossless upright copy (`ffmpeg -display_rotation 0 -i <clip> -map 0:v -map 0:a
  -c copy edit/upright/<clip>.MP4`), and the plan's sources point at the copy.
- **Colour grading: not yet.** A pack may carry one standard grade; compile puts it only on clips shot in the profile it is for; don't set,
  change or ask for a grade per shoot. If the user asks about colour grading, say: "I'm not able to do that yet, but you can probably use your Claude harness to apply a basic colour grade
  or adjustment to the full set of footage from this batch."

## 3. The plan (cheap: no cuts yet)
Read all of `interview.md` and the brief. Decide what the footage is, in one line:
- **film-day:** several scripts read to camera. Match each script to its takes by its talking points.
- **podcast:** one long recording. Each video is one stretch (a question and its answer, a story).
- **selects:** many short clips for planned videos.

Then write `edit/plan.json`, one entry per video:
`{"n", "title", "why", "points": [talking points], "length": <seconds>, "ref": {"paper_edit": "edit/paper-edits/<video>.md"}, "sources": [{"file", "from", "to"}]}`.
Each source `file` is the clip's **full path**: a relative one is looked up from wherever the command runs and is refused as missing.
`moments` refuses any other key. Keep n stable across rounds: every later step finds a video by its number, and a
different video gets a new n.
- `sources` is every take that covers the video (a film day: the usable takes of each line; a podcast: the range).
- `why` holds what the user needs to judge it: the best take and why, anything **missing or flubbed on tape** (a
  point never said cleanly), and a rough length: spoken words ÷ the client's pace (the pack README; 2.7 words a second
  if it says none). Put the same length in `length`.
- **The look checklist, every video:** the checks the pack README lists per video (e.g. a light shirt that needs a
  heavier caption edge), run on one frame per clip with the same questions for each, so videos of one batch match.
  None listed, nothing to set. Every tool reads `edit/look/<video>/<tool>.json` over the pack's (`<video>` = the paper edit's stem). Put the files'
  paths in that video's `ref` (`"look": [...]`) so the claim shows them.
- **Shared files before builds**, once, by the planner (build agents never write them):
  - names and terms every video of the client will say → the pack's `glossary.json` (`display` + `aliases`), e.g.
    linktw.in ("Link Twin"), Leila ("Layla"), Julian Dorey ("Dory"); possessives need their own entry;
  - a mishearing in one video only → `edit/caption-fixes/<video>.json` (`{"tweet car sales": "tweet carousels"}`);
    `edit/caption-fixes.json` is for the whole folder;
  - with the pack's `names_per_video`, each video's names pass writes `edit/names/<video>.json`, so videos cut from one
    folder never rewrite each other's names.
- **Transcript lines per video:** `"$PY" -I "$E/tools/lines.py" edit/interview.md "<clip>:<from>-<to>" …` prints only the lines
  inside that video's takes. They go in its brief, so no build agent reads the whole transcript.

Send it: `director moments <projectId> --kind film-day|podcast|selects --why "<the one line>" --file edit/plan.json
--brief "<doc>" --pack "<pack>" --message "<one line>"`.

Then print the plan with `director batch <id> --plan`, paste its output into chat as it is (never write the plan by
hand), end with the link `moments` printed, and stop. Name anything in the brief that isn't on tape in the same
message.

## 4. Approval (chat, or the editor's proposal screen)
Write the user's chat answer down before acting on it, so the editor and the log agree:
- a yes: `director approve <id> all|1,2,3 [--message "<their words>"]`;
- changes ("drop 4", "use the second take for 2"): `director notes <id> --message "<their words>" --note "4: …"`, then
  a new `plan.json` and `director moments` for the next round.

Only the user's yes starts builds: their words in chat, or **Approve** on the proposal screen, which reaches you
through `director wait --batch <id>` (run it in the background).

## 5. Build: one agent per approved video
Start one build agent per approved video, at most as many as `director batch <id> --status` shows free ("n of m build slots in use"; the app's
Settings → Videos built at once, 2 by default). Each gets the brief in section 7 and nothing else. Each one starts with
`director claim <id> --agent <name> --moment <n>`: the claim prints the video's why, points, length, ref and sources,
and for a redo the last cut and the director's note. A claim refused for a full slot means wait, never retry in a loop; one refused as not in the approved plan means
stop and tell the user.
Each one:
1. writes `edit/paper-edits/<video>.md` from the plan's takes, linear, best take of each line;
2. compiles with the pack (`compile.py "<paper edit>" --pack "<pack>"`); the report's Brief checklist and Flags are read.
   A "tight in-point/out-point" flag means a line starts or ends mid-phrase, where words run together: move that
   line's edge to the word the flag suggests (or join the two lines) and compile again; keep a tight cut only when no
   word works, and name it in the hand-over;
3. closes pauses (`pauses.py "<A-roll>" --pack "<pack>"`): its edge scan must show 0 new cuts with sound at the edge;
4. hears it back (`verify.py`); a word lost or added next to a cut is fixed and compiled again;
5. writes no caption or graphics plan when the pack's `look/workflow.json` lists `stops`: those are built after the
   cut is approved (section 6). Only a pack with no stops gets its `edit/<video>.caption-plan.json` and
   `edit/<video>.graphics-plan.json` here;
6. hands over: `director cut "<footage>/Connie/<video>-tight.editor.json" --batch <id> --moment <n> --message "…"`
   with runtime, takes used, what was cut and why, and the edge scan, plus captions' `names: GLOSSARY ONLY …` line
   word for word when it prints one. One that can't finish runs
   `director fail <id> --moment <n> --reason "…"`.

Show progress in chat with `director batch <id> --status`. When all are back, report per video: length, edge scan,
words against the script, talking points missing, tokens used, every hand fix an agent made, and its link
as its `cut` printed it.

## 6. Review (editor or chat)
The user watches the cuts in the editor and approves or leaves notes there, or answers in chat. A chat answer on a cut
is written down before acting on it, on that cut: `director say "<cut>.editor.json" --message "<their words>"` (a note:
the video becomes a redo) or `--approve`. An approval said in chat is recorded the same way at every step, on the
version being approved (the cut, or a stop's version), so the editor shows it. One message often covers several videos ("the nerves one…, the second
one…"): split it by video, file each part on its own cut, and start redos only on videos it names. When a reference
could mean two videos, or none in this batch, ask one short question and start nothing for it. A note on video n means a new claim on the same n by a new
agent with the same brief; the claim gives it the note and the last cut, and `ref` the paper edit to revise. One new
version per round, handed over with `director cut … --moment n`.
**Hand edits:** when the round or the claim says `CHANGED BY HAND since hand-over`, the director edited that cut in
the editor. The redo is built FROM that file (pauses.py, drop.py: they read the cut as its A-roll track plays), never
by compiling the paper edit over it. If the note truly needs a recompile, ask first, naming the hand edits it undoes.
**A redo keeps the paper edit's stem.** Look, names, caption fixes and plans are keyed on it, so version N goes to
`edit/paper-edits/vN/<video>.md` with `name: <video>-vN` in its header (round N of the whole day: `rN/<video>.md`); its
outputs are `Connie/<video>-vN*.editor.json`. Write only that paper edit; the plans are shared with earlier versions.
The tools refuse a stem like `<video>-v2` that would lose the video's look.
A note on an approved cut that has no captions or B-roll yet reopens it the same way: one new version, claimed by a new
agent.
**A change to a video that already has captions or B-roll** (at a later step, or finished) never goes back to a redo
and `cut`: that would rebuild it from the paper edit and lose every step on it. Write the note on its latest version
(`director say "<latest version>" --message "<their words>"`), then make the change on that version with the
finished-video tools of connie-video §6: pauses.py, drop.py, finish.py (caption words, one B-roll shot, back to an
earlier version), each with a new `--name`. Hand it over with `director hand-over "<new version>" --continues
"<latest version>" --message "…"` and no `--stop`: it keeps the video's step. Anything with no tool yet: ask, and make
no version.
**Don't render an MP4 after a change:** update the timeline and let them play it in the editor; an MP4 only when
they ask.
After the cuts are approved, the pack's `finish` runs the stops (reframe, captions, graphics) per video or as one batch.
Each stop is handed over on the video's own conversation, built on the version before it:
`director hand-over "<footage>/Connie/<video>-<stop>.editor.json" --continues "<the version before>" --stop <stop>
--parent "<the version before>" --message "…"` (the first stop's parent is the approved cut, never a `-LOCKED` copy).
Whoever builds the graphics stop gets the pack README's B-roll and Sound rules in its brief: selects only, no sounds
where the pack has none; memes.py refuses a file outside the pack's selects and a banned sound cue.
`director batch <id> --status` shows each video's stop, and "finished"
once its last stop is approved. A fresh chat finds its batch with `director batch --list`.

## 7. A build agent's brief (all it gets)
Every turn an agent takes re-reads its whole context, so the brief is self-contained and its commands print only what
the agent acts on. Never send it to read tool source, the pack README, examples or the full transcript.
- **Where and how:** the batch id, n, the editor, pack and footage paths, and its first and last commands written out:
  the `director claim` and `director cut` lines of section 5.
- **The video:** n, title, its talking points, what the plan said is missing or flubbed, and its takes' transcript
  lines from `lines.py`, pasted in.
- **His taste:** the pack README's notes on cutting, in a few lines (linear, best take, what to cut, pace).
- **The paper edit's format, pasted in as below** (and one-line examples of the two plans only when the agent writes them):
  ```
  # <Title> — v1
  guest: <who is talking>
  name: <video>
  footage: <full path to the footage folder>

  ## P1 — <the point, in a few words>
  <clip> 00:05.7 | <the words, copied exactly from the transcript lines>

  ## CUT — P2 <a point left out>
  - <its words> — why
  ```
  **A beat is one thought, and it can be part of a sentence.** One `## P<n> — …` heading per beat, in the order said;
  the director's notes name beats by number, so a video is never one beat. Cut inside sentences when that is where
  the fluff is: a false start, a point made twice, an aside, a wind-up before the real line. What must hold is the
  story across the video, not whole sentences. A take kept end to end with nothing cut is a draft nobody edited.
  `## CUT` sections are notes compile skips. `guest:` is the person on camera (the pack's client). A line is
  `<clip> <mm:ss.s> | <words>`: the clip as the transcript names it, the time of its first word, the words exactly as
  transcribed (mishearings included: they are how the line is found). **A line is one kept stretch**: it starts where
  you come in and ends where you go out, however many transcript lines that covers. Every line break is a cut, so
  break a line only where words are dropped or the take changes, never just because the transcript did. Never stitch
  words from two places into one line.
- **One check command:** `bash "$E/tools/check.sh" "<paper edit>" --pack "<pack>"` (it runs the editor's own Python; compile's Flags,
  pauses' runtime and edge scan, verify's match and "next to a cut" lines), re-run after each fix. A verify flag is
  cleared only by hearing that stretch alone: `"$PY" -I "$E/tools/hear.py" "<cut>.cut.wav" <from> <to>`; a stop's build (reframe, captions, graphics) gets that
  stop's one command instead, printing only misses and warnings. The bar for done: 0 edge-scan fails, 0 new cuts
  with sound, no tight flag left that a nearby word could fix; no word lost or added next to a cut; every talking point present or named as missing. Agents' shell is
  zsh, which doesn't word-split `$VAR`: write the python prefix out in full, or wrap the command in `bash -c '…'`.
- **Limits:** write only its own paper edit, plans and outputs; never touch footage, other videos, the pack, shared
  files (`names.json`, `caption-fixes.json`) or the code; no sound played, no paid APIs, no messages to anyone; heavy
  steps under nice.
- **A cut with no silence to make it in:** move the edge to the nearest word the flag suggests, or a word or two
  either side, and check again. Only when no nearby edge is clean do the words go back, named in the hand-over as
  "kept: no clean cut at <words>". Two tries per cut, then move on.
- **Hand fixes:** if a tool can't place a cut cleanly, the agent pins that edge in its paper edit: `{in m:ss.s}` or
  `{out m:ss.s}` (the clip's own time) at the end of the line, then re-runs check.sh. Compile and pauses keep a pinned
  edge, a pin on sound is flagged, and the paper edit keeps matching the cut. A word the transcript lost (Whisper heard
  one "when we" where two were said) is reached the same way: quote the words it has and pin the edge. Only a split
  inside a line can't be pinned: then edit both `-tight` files; check.sh keeps a `-tight` changed after the paper
  edit and checks it as it is. List every hand fix (where, from what, to what, why) in the report and hand-over.
- **What to return:** the hand-over message, the table row (length, edge scan, words vs script), the link
  `cut` printed, and anything it was unsure of.
