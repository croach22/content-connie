// Client review page. Everything it knows comes from the bundle (approved clips, captions, public notes);
// `api` is the only place that talks to a server, so the same page can later run hosted or as an Artifact.
{
  const api = {
    bundle: () => fetch("/api/review/outside/bundle", { cache: "no-store" }).then(ok),
    media: (ep, c) => `/api/review/outside/media?ep=${ep}&clip=${encodeURIComponent(c)}`,
    poster: (ep, c) => `/api/review/outside/poster?ep=${ep}&clip=${encodeURIComponent(c)}`,
    download: (ep, c) => `/api/review/outside/download?ep=${ep}&clip=${encodeURIComponent(c)}`,
    note: (ep, body) =>
      fetch("/api/review/outside/comment", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ep, ...body }) }).then(ok),
  };
  async function ok(r) {
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const tc = (s) => Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
  const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";
  const COLORS = ["#3d7fd6", "#c2558f", "#3f9d7a", "#c98a2e", "#8a63d2", "#d0603f"];
  const color = (n) => COLORS[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
  const ago = (iso) => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    return m < 1 ? "now" : m < 60 ? m + "m" : m < 1440 ? Math.round(m / 60) + "h" : Math.round(m / 1440) + "d";
  };
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "");
  const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  let data = null, ep = null, clip = null, replyTo = null, view = "clips";
  let mark = { in: null, out: null }, loop = null; // the stretch being marked for the next note, and the one being replayed
  const range = () => (mark.in != null && mark.out != null && mark.out > mark.in ? [mark.in, mark.out] : null);
  const span = (n) => tc(n.at) + (n.end != null ? "–" + tc(n.end) : "");
  let me = store.get("clip-review:name");
  const vid = $("vid");
  const dur = () => vid.duration || clip?.duration || 1;

  // ---------- render ----------
  function renderHeader() {
    $("logo").textContent = data.brand.initials;
    $("brand").textContent = data.brand.name;
    $("show").textContent = data.brand.show;
    $("me").innerHTML = me ? `<span>Signed in as</span><span class="av" style="background:${color(me)}">${esc(initials(me))}</span><strong>${esc(me)}</strong>` : "Add your name";
  }
  const toReview = (e) => e.clips.filter((c) => c.status !== "approved").length;
  function renderEpisodes() {
    $("eps").innerHTML = data.episodes
      .map((e) => {
        const left = toReview(e);
        return `<button class="ep${e === ep ? " on" : ""}" data-ep="${esc(e.id)}"><span class="m">EP ${String(e.number).padStart(2, "0")} · ${esc(day(e.shared))}</span><span class="t">${esc(e.title)}</span><span class="s"><i class="dot${left ? "" : " ok"}"></i>${left ? left + " to review" : "All approved"}</span></button>`;
      })
      .join("");
    $("eptitle").textContent = ep.title;
    $("epsub").textContent = `${ep.clips.length} clip${ep.clips.length === 1 ? "" : "s"} from episode ${ep.number}, captions burned in. Watch, leave notes on any moment, or mark a clip as good to post.`;
    $("nclips").textContent = ep.clips.length;
    $("ncaps").textContent = ep.clips.length;
  }
  const roots = (c) => c.notes.filter((n) => !n.parent && n.kind !== "approval");
  // One card for a clip, used by the episode strip and the All clips page: picture, version, length, status, notes.
  const STATUS = { review: ["acc", "Needs your review"], notes: ["warn", "Changes requested"], approved: ["ok", "Approved"] };
  const card = (e, c, on, showEp) => {
    const [cls, label] = STATUS[c.status] || STATUS.review;
    const n = roots(c).length;
    return `<button class="clip${on ? " on" : ""}" data-ep="${esc(e.id)}" data-clip="${esc(c.id)}"><div class="th"><img loading="lazy" src="${api.poster(e.id, c.id)}" alt=""><span class="v">V${c.version}</span><span class="d">${tc(c.duration)}</span></div><div class="b">${showEp ? `<span class="e">EP ${String(e.number).padStart(2, "0")}</span>` : ""}<h4>${esc(c.title)}</h4><div class="r"><span class="chip ${cls}">${label}</span>${n ? `<span class="nc">${n} note${n === 1 ? "" : "s"}</span>` : ""}</div></div></button>`;
  };
  function renderStrip() {
    $("strip").innerHTML = ep.clips.map((c) => card(ep, c, c === clip, false)).join("");
  }
  const GROUPS = [
    ["review", "Needs your review", "Watch each one, then leave notes or mark it as good to post.", "You're all caught up. New clips show up here as soon as they're ready."],
    ["notes", "Changes requested", "You asked for changes on these. The new version appears under Needs your review.", ""],
    ["approved", "Approved", "Good to post. Open a clip to download it.", ""],
  ];
  function renderHome() {
    const all = data.episodes.flatMap((e) => e.clips.map((c) => [e, c]));
    const left = all.filter(([, c]) => c.status === "review").length;
    $("homesub").innerHTML = `<i class="dot${left ? "" : " ok"}"></i>${left ? left + " to review" : "Nothing to review"}`;
    $("homeintro").textContent = `${all.length} clip${all.length === 1 ? "" : "s"} shared with you across ${data.episodes.length} episode${data.episodes.length === 1 ? "" : "s"}.`;
    $("groups").innerHTML = GROUPS.map(([key, title, sub, none]) => {
      const mine = all.filter(([, c]) => c.status === key);
      if (!mine.length && !none) return "";
      return `<section class="group"><h3>${title}<span>${mine.length}</span></h3><p>${mine.length ? sub : none}</p><div class="strip">${mine.map(([e, c]) => card(e, c, false, true)).join("")}</div></section>`;
    }).join("");
  }
  // The landing page lists every clip by what it needs; an episode link (#ep03) still opens that episode.
  function showHome(on) {
    if (on) { vid.pause(); if (location.hash) history.replaceState(null, "", location.pathname); }
    $("home").classList.toggle("hidden", !on);
    $("page").classList.toggle("hidden", on);
    $("gohome").classList.toggle("on", on);
    if (on) for (const b of document.querySelectorAll("#eps .ep")) b.classList.remove("on");
  }
  const atHome = () => !$("home").classList.contains("hidden");
  function renderNotes() {
    const rs = [...clip.notes].filter((n) => !n.parent).sort((a, b) => a.at - b.at || a.at_iso.localeCompare(b.at_iso));
    const kids = (id) => clip.notes.filter((n) => n.parent === id).sort((a, b) => a.at_iso.localeCompare(b.at_iso));
    const row = (n, reply) => {
      const approval = n.kind === "approval";
      return `<div class="n${reply ? " r" : ""}${approval ? " ok" : ""}" data-at="${n.at}"${!reply && n.end != null ? ` data-end="${n.end}"` : ""}><div class="who"><span class="av" style="background:${n.client ? color(n.by) : "var(--acc)"}">${esc(n.client ? initials(n.by) : data.brand.initials)}</span>${esc(n.by)}${reply || approval ? "" : ` <span class="tc">${span(n)}</span>`}<em>${ago(n.at_iso)}</em></div><p>${approval ? "✓ Approved this clip" : esc(n.text)}</p>${reply || approval ? "" : `<button class="reply" data-id="${esc(n.id)}" data-n="${n.n}">Reply</button>`}</div>`;
    };
    $("notes").innerHTML = rs.length ? rs.map((n) => row(n, false) + kids(n.id).map((k) => row(k, true)).join("")).join("") : `<div class="none">No notes on this clip yet.<br>Pause anywhere and write one below.</div>`;
    const count = roots(clip).length;
    $("ncount").textContent = `${count} on V${clip.version}`;
    let last = -99; // notes at the same moment fan out instead of hiding each other
    const w = $("scrub").clientWidth || 600;
    $("marks").innerHTML = [...roots(clip)].sort((a, b) => a.at - b.at)
      .map((n) => {
        const px = Math.min(1, n.at / dur()) * w;
        last = Math.max(px, last + 16);
        return [n, last - px];
      })
      .map(([n, s]) => `<span class="mk" style="left:calc(${Math.min(100, (n.at / dur()) * 100)}% + ${s}px);background:${n.client ? color(n.by) : "var(--acc)"}" title="${esc(n.by)} · ${span(n)}">${n.n}</span>`)
      .join("");
  }
  function renderApprove() {
    const done = clip.status === "approved";
    $("approve").className = "btn " + (done ? "good" : "primary");
    $("approve").textContent = done ? "✓ Approved" : "Looks good";
    $("approve").disabled = done;
  }
  function renderCaptions() {
    $("ctitle").textContent = clip.title;
    $("ccount").textContent = clip.captions.length + " captions";
    $("lines").innerHTML = clip.captions.map(([s, d, text]) => `<div class="ln" data-s="${s}" data-d="${d}"><span class="tc">${tc(s)}</span><p>${esc(text)}</p></div>`).join("");
  }
  function renderClip() {
    renderStrip(); renderNotes(); renderApprove(); renderCaptions(); tick();
  }

  function pickEpisode(e, keepClip) {
    ep = e;
    showHome(false);
    const want = keepClip && ep.clips.find((c) => c.id === keepClip);
    renderEpisodes();
    load(want || ep.clips.find((c) => c.status !== "approved") || ep.clips[0]);
    if (location.hash.slice(1) !== ep.id) history.replaceState(null, "", "#" + ep.id);
  }
  function load(c) {
    clip = c;
    cancelReply();
    clearRange();
    vid.src = api.media(ep.id, c.id);
    vid.poster = api.poster(ep.id, c.id);
    $("title").textContent = c.title;
    $("sub").textContent = `V${c.version} · ${tc(c.duration)}${c.shared ? " · shared " + day(c.shared) : ""}`;
    $("dl").href = api.download(ep.id, c.id);
    renderClip();
  }
  function tick() {
    let t = vid.currentTime || 0;
    if (loop && (t >= loop[1] || t < loop[0] - 0.25)) t = vid.currentTime = loop[0];
    const shown = loop || range();
    $("band").classList.toggle("hidden", !shown);
    if (shown) { $("band").style.left = (shown[0] / dur()) * 100 + "%"; $("band").style.width = ((shown[1] - shown[0]) / dur()) * 100 + "%"; }
    $("clearrange").classList.toggle("hidden", !range() || !!replyTo);
    $("fill").style.width = Math.min(100, (t / dur()) * 100) + "%";
    $("time").textContent = tc(t) + " / " + tc(dur());
    $("at").textContent = replyTo ? tc(replyTo.at) : range() ? tc(mark.in) + "–" + tc(mark.out) : mark.in != null ? tc(mark.in) + "–…" : tc(t);
    $("play").textContent = vid.paused ? "▶" : "❚❚";
    for (const el of document.querySelectorAll(".ln")) {
      const s = +el.dataset.s, d = +el.dataset.d;
      el.classList.toggle("on", t >= s && t < s + d);
    }
  }
  const seek = (s) => { vid.currentTime = Math.max(0, Math.min(dur() - 0.05, s)); tick(); };

  // ---------- refresh: new notes and clips land without a reload ----------
  async function refresh() {
    const wasHome = ep ? atHome() : null; // null on the first load
    const want = location.hash.slice(1);
    data = await api.bundle();
    renderHeader();
    const any = data.episodes.length > 0;
    $("empty").classList.toggle("hidden", any);
    $("gohome").classList.toggle("hidden", !any);
    if (!any) { $("page").classList.add("hidden"); $("home").classList.add("hidden"); return; }
    const e = data.episodes.find((x) => x.id === (ep?.id || want)) || data.episodes.at(-1);
    if (!ep || e.id !== ep.id) pickEpisode(e, clip?.id);
    else {
      ep = e;
      const same = ep.clips.find((c) => c.id === clip.id);
      renderEpisodes();
      if (!same) load(ep.clips[0]);
      else { clip = same; renderStrip(); renderNotes(); renderApprove(); }
    }
    renderHome();
    // Opens on All clips unless the link names an episode; after that, stays wherever the viewer is.
    if (wasHome === null ? !data.episodes.some((x) => x.id === want) : wasHome) showHome(true);
  }

  // ---------- name (stands in for the viewer's account until the page is hosted) ----------
  let afterName = null;
  function askName(then) {
    afterName = then;
    $("name").value = me;
    $("namebox").classList.remove("hidden");
    $("name").focus();
  }
  const needName = (fn) => (me ? fn() : askName(fn));
  $("nameform").onsubmit = (ev) => {
    ev.preventDefault();
    const n = $("name").value.trim();
    if (!n) return;
    me = n; store.set("clip-review:name", n);
    $("namebox").classList.add("hidden");
    renderHeader();
    const f = afterName; afterName = null; f && f();
  };
  $("namecancel").onclick = () => { $("namebox").classList.add("hidden"); afterName = null; };
  $("me").onclick = () => askName(null);

  // ---------- notes ----------
  function cancelReply() {
    replyTo = null;
    $("replying").classList.add("hidden");
    $("pin").classList.remove("hidden");
    $("text").placeholder = "Leave a note at this moment…";
  }
  $("cancelreply").onclick = () => { cancelReply(); tick(); };
  $("notes").onclick = (ev) => {
    const r = ev.target.closest(".reply");
    if (r) {
      replyTo = clip.notes.find((n) => n.id === r.dataset.id);
      $("replytext").textContent = `Replying to #${r.dataset.n}`;
      $("replying").classList.remove("hidden");
      $("pin").classList.add("hidden");
      $("text").placeholder = "Write a reply…";
      $("text").focus();
      return;
    }
    const n = ev.target.closest(".n");
    if (!n) return;
    loop = n.dataset.end ? [+n.dataset.at, +n.dataset.end] : null; // a range note replays just its stretch; Esc stops it
    seek(+n.dataset.at);
    if (loop) vid.play();
  };
  function clearRange() { mark = { in: null, out: null }; loop = null; }
  $("clearrange").onclick = () => { clearRange(); tick(); };
  $("text").onfocus = () => vid.pause();
  $("text").onkeydown = (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); $("compose").requestSubmit(); }
  };
  $("compose").onsubmit = (ev) => {
    ev.preventDefault();
    const text = $("text").value.trim();
    if (!text) return;
    needName(async () => {
      $("post").disabled = true; $("err").textContent = "";
      try {
        await api.note(ep.id, { clip: clip.id, clipSeconds: replyTo ? replyTo.at : range() ? mark.in : vid.currentTime || 0, endSeconds: replyTo || !range() ? undefined : mark.out, text, author: { name: me }, parentId: replyTo?.id ?? null });
        $("text").value = ""; cancelReply(); clearRange(); $("text").blur();
        await refresh();
      } catch (e) { $("err").textContent = e.message + ". Your note is still in the box."; }
      finally { $("post").disabled = false; }
    });
  };
  $("approve").onclick = () =>
    needName(async () => {
      $("approve").disabled = true;
      try { await api.note(ep.id, { clip: clip.id, clipSeconds: 0, text: "Looks good", kind: "approval", author: { name: me } }); await refresh(); }
      catch (e) { $("err").textContent = e.message; renderApprove(); }
    });

  // ---------- player, tabs, captions ----------
  vid.addEventListener("timeupdate", tick);
  vid.addEventListener("loadedmetadata", () => { renderNotes(); tick(); });
  vid.addEventListener("play", tick);
  vid.addEventListener("pause", tick);
  const toggle = () => (vid.paused ? vid.play() : vid.pause());
  $("play").onclick = toggle;
  vid.onclick = toggle;
  const fromX = (ev) => { const r = $("scrub").getBoundingClientRect(); seek(((ev.clientX - r.left) / r.width) * dur()); };
  $("scrub").addEventListener("pointerdown", (ev) => { fromX(ev); $("scrub").setPointerCapture(ev.pointerId); });
  $("scrub").addEventListener("pointermove", (ev) => { if (ev.buttons) fromX(ev); });
  $("scrub").addEventListener("keydown", (ev) => { if (ev.key === "ArrowRight") seek(vid.currentTime + 2); if (ev.key === "ArrowLeft") seek(vid.currentTime - 2); });
  $("strip").onclick = (ev) => { const b = ev.target.closest(".clip"); if (b) load(ep.clips.find((c) => c.id === b.dataset.clip)); };
  $("groups").onclick = (ev) => {
    const b = ev.target.closest(".clip");
    if (b) pickEpisode(data.episodes.find((e) => e.id === b.dataset.ep), b.dataset.clip);
  };
  $("gohome").onclick = () => showHome(true);
  $("eps").onclick = (ev) => { const b = ev.target.closest(".ep"); if (b) pickEpisode(data.episodes.find((e) => e.id === b.dataset.ep)); };
  $("lines").onclick = (ev) => { const l = ev.target.closest(".ln"); if (l) { seek(+l.dataset.s + 0.02); vid.play(); } };
  for (const t of document.querySelectorAll(".tab"))
    t.onclick = () => {
      view = t.dataset.v;
      for (const x of document.querySelectorAll(".tab")) x.classList.toggle("on", x === t);
      $("v-clips").classList.toggle("hidden", view !== "clips");
      $("v-captions").classList.toggle("hidden", view !== "captions");
      $(view === "clips" ? "slot-clips" : "slot-captions").prepend($("player")); // one player, moved between tabs
      renderNotes();
    };
  const srt = () =>
    clip.captions
      .map(([s, d, text], i) => {
        const f = (x) => { const ms = Math.round(x * 1000); return [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60].map((v) => String(v).padStart(2, "0")).join(":") + "," + String(ms % 1000).padStart(3, "0"); };
        return `${i + 1}\n${f(s)} --> ${f(s + d)}\n${text}\n`;
      })
      .join("\n");
  $("srt").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([srt()], { type: "text/plain" }));
    a.download = `Ep${String(ep.number).padStart(2, "0")} - ${clip.title.replace(/[^\w ,.'-]/g, "")}.srt`;
    a.click();
  };
  $("txt").onclick = async () => {
    try { await navigator.clipboard.writeText(clip.captions.map((c) => c[2]).join(" ")); $("txt").textContent = "Copied"; setTimeout(() => ($("txt").textContent = "Copy text"), 1500); } catch {}
  };
  // Review keys: Space/K play, J/L five seconds, arrows a frame (Shift ten), I/O mark a stretch, C or M write, Esc clear.
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && ev.target.id === "text") return ev.target.blur();
    if (/TEXTAREA|INPUT/.test(ev.target.tagName) || ev.metaKey || ev.ctrlKey || ev.altKey || atHome()) return;
    const k = ev.key.toLowerCase(), t = vid.currentTime || 0, frame = (ev.shiftKey ? 10 : 1) / 30;
    if (k === " " || k === "k") toggle();
    else if (k === "j") seek(t - 5);
    else if (k === "l") seek(t + 5);
    else if (k === "arrowleft" && ev.target.id !== "scrub") { vid.pause(); seek(t - frame); }
    else if (k === "arrowright" && ev.target.id !== "scrub") { vid.pause(); seek(t + frame); }
    else if (k === "i") { mark = { in: t, out: mark.out != null && mark.out > t ? mark.out : null }; tick(); }
    else if (k === "o") { mark = { in: mark.in != null && mark.in < t ? mark.in : null, out: t }; tick(); }
    else if (k === "c" || k === "m") $("text").focus();
    else if (k === "escape") { clearRange(); tick(); }
    else return;
    ev.preventDefault();
  });

  refresh().catch(() => { $("empty").textContent = "Couldn't load the clips. Try again in a moment."; $("empty").classList.remove("hidden"); $("page").classList.add("hidden"); });
  setInterval(() => { if (!document.hidden) refresh().catch(() => {}); }, 15000);
}
