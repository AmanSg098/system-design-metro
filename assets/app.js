/* System Design Metro — progressive enhancement for pre-rendered pages.
   Progress lives in localStorage only (no backend, no sign-in). */
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d = new Date()) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const SD = window.SD || { lines: [], modules: [] };
const PAGE = document.body.dataset.page, PID = document.body.dataset.id;

/* ---------- course index ---------- */
const MODS = SD.modules, LESSONS = [], LMAP = new Map(), MMAP = new Map();
MODS.forEach((m, mi) => {
  m.idx = mi; m.minutes = 0; MMAP.set(m.id, m);
  m.lessons.forEach((l, li) => { l.mod = m; l.li = li; l.gi = LESSONS.length; m.minutes += l.minutes; LESSONS.push(l); LMAP.set(l.id, l); });
});
const col = (m) => "var(--" + m.line + ")";

/* legacy #hash links from the first version of the site */
{
  const h = decodeURIComponent(location.hash.slice(1));
  const to = h === "progress" ? "/progress" : h === "home" ? "/" : LMAP.has(h) ? LMAP.get(h).url : h.startsWith("m-") && MMAP.has(h.slice(2)) ? MMAP.get(h.slice(2)).url : null;
  if (to && PAGE === "home") location.replace(to);
}

/* ---------- progress state ---------- */
const KEY = "sdc-progress-v1";
const blank = () => ({ v: 1, done: {}, seen: {}, quiz: {}, notes: {}, marks: {}, days: {}, last: null });
let S = blank(), storageOK = true;
try {
  const t = localStorage.getItem(KEY);
  if (t) S = Object.assign(blank(), JSON.parse(t));
  localStorage.setItem(KEY + "-test", "1"); localStorage.removeItem(KEY + "-test");
} catch (e) { storageOK = false; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { storageOK = false; } };
const touchDay = () => { const d = dayKey(); S.days[d] = (S.days[d] || 0) + 1; };
const isDone = (id) => !!S.done[id];
const modDone = (m) => m.lessons.filter((l) => isDone(l.id)).length;
const doneCount = () => LESSONS.filter((l) => isDone(l.id)).length;
function streak() { let n = 0; const d = new Date(); if (!S.days[dayKey(d)]) d.setDate(d.getDate() - 1); while (S.days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); } return n; }
function quizAvg(list = LESSONS) { const r = list.map((l) => S.quiz[l.id]).filter(Boolean); return r.length ? Math.round(100 * r.reduce((a, q) => a + q.best / q.total, 0) / r.length) : null; }
const minutesLeft = (list = LESSONS) => list.filter((l) => !isDone(l.id)).reduce((a, l) => a + l.minutes, 0);
const hrs = (min) => min >= 60 ? (Math.round(min / 6) / 10) + " h" : min + " min";
const nextLesson = (m) => (m ? m.lessons : LESSONS).find((l) => !isDone(l.id)) || null;
function currentLesson() {
  const last = S.last && LMAP.get(S.last);
  if (last && !isDone(last.id)) return last;
  if (last) return LESSONS.slice(last.gi + 1).find((l) => !isDone(l.id)) || nextLesson();
  return nextLesson();
}

/* ---------- UI helpers ---------- */
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); return; } catch (e) { /* fall back */ }
  const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; } ta.remove();
  toast(ok ? "Copied" : "Copy was blocked — select the text and copy it manually");
}
const dlg = $("#dlg");
function openDialog(html, bind) {
  dlg.innerHTML = html; if (bind) bind(dlg);
  $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
}
const dot = (m, full) => '<span class="dot' + (full ? " full" : "") + '" style="--c:' + col(m) + '"></span>';
const bar = (p, m) => '<div class="bar" style="--c:' + (m ? col(m) : "var(--ink)") + '"><i style="width:' + p + '%"></i></div>';
function storageBanner() {
  if (storageOK) return;
  const p = document.createElement("p"); p.className = "banner";
  p.textContent = "This browser is blocking local storage, so progress will not survive a reload. Use My progress → Export to keep a copy.";
  $("#main").prepend(p);
}

/* ---------- metro map (home) ---------- */
function wrap2(s, max) {
  if (s.length <= max) return [s];
  const w = s.split(" "); let best = [s], bd = 1e9;
  for (let i = 1; i < w.length; i++) { const a = w.slice(0, i).join(" "), b = w.slice(i).join(" "), d = Math.max(a.length, b.length); if (d < bd) { bd = d; best = [a, b]; } }
  return best;
}
function drawMap() {
  const box = $("#map"); if (!box) return;
  const W = box.clientWidth, n = MODS.length; if (!W || !n) return;
  const cur = currentLesson(), curMod = cur ? cur.mod : null, pts = []; let H, segs = "", st = "";
  const horiz = W >= 560;
  if (horiz) {
    const cols = W >= 880 ? 5 : 3, mx = 128, top = 66, rh = 136, dx = (W - 2 * mx) / (cols - 1);
    MODS.forEach((m, i) => { const r = Math.floor(i / cols), c = i % cols, cc = r % 2 ? cols - 1 - c : c; pts.push({ x: mx + cc * dx, y: top + r * rh, r, m }); });
    H = top + (Math.ceil(n / cols) - 1) * rh + 96;
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i]; let d;
      if (a.r === b.r) d = "M" + a.x + "," + a.y + " H" + b.x;
      else { const dir = a.r % 2 ? -1 : 1, sw = dir > 0 ? 1 : 0;
        d = "M" + a.x + "," + a.y + " H" + (a.x + dir * 78) + " A40,40 0 0 " + sw + " " + (a.x + dir * 118) + "," + (a.y + 40) + " V" + (b.y - 40) + " A40,40 0 0 " + sw + " " + (a.x + dir * 78) + "," + b.y + " H" + b.x; }
      segs += '<path d="' + d + '" stroke="' + col(b.m) + '"/>';
    }
    segs = '<path d="M' + (pts[0].x - 56) + "," + pts[0].y + " H" + pts[0].x + '" stroke="' + col(pts[0].m) + '"/>' + segs;
  } else {
    const x = 34, top = 34, gap = 64;
    MODS.forEach((m, i) => pts.push({ x, y: top + i * gap, m }));
    H = top + (n - 1) * gap + 34;
    for (let i = 1; i < n; i++) segs += '<path d="M' + x + "," + pts[i - 1].y + " V" + pts[i].y + '" stroke="' + col(pts[i].m) + '"/>';
  }
  for (const p of pts) {
    const m = p.m, done = modDone(m), tot = m.lessons.length, frac = tot ? done / tot : 0, c = col(m);
    let mark = "";
    if (frac >= 1) mark = '<circle cx="' + p.x + '" cy="' + p.y + '" r="13" fill="' + c + '"/><path d="M' + (p.x - 5.5) + "," + p.y + ' l4,4 l7.5,-8" fill="none" stroke="var(--bg)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
    else if (frac > 0) { const ang = 2 * Math.PI * frac, r = 7, ex = p.x + r * Math.sin(ang), ey = p.y - r * Math.cos(ang);
      mark = '<path d="M' + p.x + "," + p.y + " L" + p.x + "," + (p.y - r) + " A" + r + "," + r + " 0 " + (frac > 0.5 ? 1 : 0) + " 1 " + ex.toFixed(2) + "," + ey.toFixed(2) + ' Z" fill="' + c + '"/>'; }
    const sub = frac >= 1 ? "Completed" : done + " of " + tot + " lessons";
    const lines = wrap2(m.short, horiz ? 14 : 40); let txt = "";
    if (horiz) {
      lines.forEach((t, k) => { txt += '<text x="' + p.x + '" y="' + (p.y + 36 + k * 18) + '" text-anchor="middle">' + esc(t) + "</text>"; });
      txt += '<text class="sub" x="' + p.x + '" y="' + (p.y + 36 + lines.length * 18) + '" text-anchor="middle">' + esc(sub) + "</text>";
    } else txt = '<text x="' + (p.x + 28) + '" y="' + (p.y - 2) + '">' + esc(lines[0]) + '</text><text class="sub" x="' + (p.x + 28) + '" y="' + (p.y + 16) + '">' + esc(sub) + "</text>";
    let here = "";
    if (m === curMod) {
      const label = doneCount() ? "You are here" : "Start here", style = ' style="fill:var(--bg);stroke:none;font-size:12.5px;font-weight:700"';
      here = horiz ? '<rect x="' + (p.x - 48) + '" y="' + (p.y - 48) + '" width="96" height="24" rx="12" fill="var(--ink)"/><text x="' + p.x + '" y="' + (p.y - 31.5) + '" text-anchor="middle"' + style + ">" + label + "</text>"
        : '<rect x="' + (W - 104) + '" y="' + (p.y - 12) + '" width="96" height="24" rx="12" fill="var(--ink)"/><text x="' + (W - 56) + '" y="' + (p.y + 4.5) + '" text-anchor="middle"' + style + ">" + label + "</text>";
    }
    st += '<a class="st" href="' + m.url + '" aria-label="' + esc(m.title + ", " + sub) + '"><circle class="ring" cx="' + p.x + '" cy="' + p.y + '" r="13" fill="var(--bg)" stroke="' + c + '" stroke-width="6"/>' + mark + txt + here + "</a>";
  }
  box.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Course map: modules as stations on a metro line"><g fill="none" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">' + segs + "</g>" + st + "</svg>";
}

/* ---------- page enhancers ---------- */
function statsHTML(extra) {
  const done = doneCount(), total = LESSONS.length, qa = quizAvg();
  return '<div class="stat"><b>' + (total ? Math.round(100 * done / total) : 0) + '%</b><span>complete</span></div><div class="stat"><b>' + done + " / " + total + '</b><span>lessons done</span></div>' +
    '<div class="stat"><b>' + (qa == null ? "–" : qa + "%") + '</b><span>quiz average</span></div>' + (extra || "") + '<div class="stat"><b>' + streak() + '</b><span>day streak</span></div>';
}
function paintStops(root = document) {
  $$("li[data-id]", root).forEach((li) => { const s = $(".s", li); if (s) s.classList.toggle("full", isDone(li.dataset.id)); li.classList.toggle("done", isDone(li.dataset.id)); });
  $$("[data-mod] > .dot, a[data-mod] .dot", root).forEach((d) => { const m = MMAP.get(d.closest("[data-mod]").dataset.mod); if (m) d.classList.toggle("full", modDone(m) === m.lessons.length); });
}

function enhanceHome() {
  $("#stats").innerHTML = statsHTML();
  const cur = currentLesson(), done = doneCount(), c = $("#continue");
  if (cur) c.innerHTML = '<p><small>' + (done ? "Continue where you left off" : "Start at the beginning") + " · " + esc(cur.mod.title) + "</small><strong>" + esc(cur.title) + '</strong></p><a class="btn primary" href="' + cur.url + '">' + (done || S.seen[cur.id] ? "Continue" : "Start the course") + "</a>";
  else c.innerHTML = '<p><strong>You have finished every lesson.</strong><small>Revisit quizzes below 70% from My progress.</small></p><a class="btn" href="/progress">My progress</a>';
  $$(".card[data-mod]").forEach((card) => {
    const m = MMAP.get(card.dataset.mod); if (!m) return; const d = modDone(m), t = m.lessons.length;
    $(".bar i", card).style.width = Math.round(100 * d / t) + "%"; $(".mcount", card).textContent = d + " of " + t + " lessons";
  });
  paintStops();
  const mapRO = new ResizeObserver(drawMap); mapRO.observe($("#map")); drawMap();
}

function enhanceModule() {
  const m = MMAP.get(PID); if (!m) return;
  const d = modDone(m), t = m.lessons.length, nx = nextLesson(m), qa = quizAvg(m.lessons);
  $(".mprog .bar i").style.width = Math.round(100 * d / t) + "%";
  $("#mstat").textContent = d + " of " + t + " lessons done · " + hrs(minutesLeft(m.lessons)) + " left" + (qa == null ? "" : " · quiz average " + qa + "%");
  const go = $("#mgo");
  if (nx) { go.href = nx.url; go.textContent = (d ? "Continue: " : "Start: ") + nx.title; } else { go.textContent = "Module complete — review it"; go.className = "btn done"; }
  paintStops();
  $$(".mlist li[data-id]").forEach((li) => { const q = S.quiz[li.dataset.id], st = $(".st", li); if (st) st.textContent = isDone(li.dataset.id) ? "Done" : q ? "Quiz " + q.best + "/" + q.total : S.seen[li.dataset.id] ? "Started" : ""; });
}

function enhanceLesson() {
  const l = LMAP.get(PID); if (!l) return; const m = l.mod;
  S.seen[l.id] = S.seen[l.id] || Date.now(); S.last = l.id; save();
  paintStops();
  $("#menuBtn").hidden = false;
  $$(".codewrap").forEach((w) => { const code = $("code", w); const b = document.createElement("button"); b.className = "btn small copy"; b.type = "button"; b.textContent = "Copy"; b.addEventListener("click", () => copyText(code.textContent)); w.appendChild(b); });
  // bookmark
  const mb = $("#markBtn"); mb.hidden = false;
  const paintMark = () => { const on = !!S.marks[l.id]; mb.textContent = on ? "Bookmarked" : "Bookmark"; mb.setAttribute("aria-pressed", on); mb.classList.toggle("primary", on); };
  mb.addEventListener("click", () => { if (S.marks[l.id]) delete S.marks[l.id]; else S.marks[l.id] = Date.now(); save(); paintMark(); toast(S.marks[l.id] ? "Bookmarked" : "Bookmark removed"); });
  paintMark();
  // notes
  const nb = $(".notesbox"); nb.hidden = false;
  const ta = $("#notes"), ns = $("#notesSaved"); ta.value = S.notes[l.id] || ""; let nt;
  ta.addEventListener("input", () => { clearTimeout(nt); ns.textContent = "Saving…";
    nt = setTimeout(() => { const v = ta.value; if (v.trim()) S.notes[l.id] = v; else delete S.notes[l.id]; save(); const d = new Date(); ns.textContent = storageOK ? "Saved " + pad(d.getHours()) + ":" + pad(d.getMinutes()) : "Not saved — storage is blocked"; }, 400); });
  // completion
  $(".finish").hidden = false;
  const db = $("#doneBtn"), fn = $("#finishNote");
  const paintDone = () => { const on = isDone(l.id); db.textContent = on ? "Completed — mark as not done" : "Mark lesson complete"; db.className = "btn " + (on ? "done" : "primary");
    fn.textContent = on ? "Completed on " + S.done[l.id] : doneCount() + " of " + LESSONS.length + " lessons done"; };
  db.addEventListener("click", () => {
    if (isDone(l.id)) delete S.done[l.id]; else { S.done[l.id] = dayKey(); touchDay(); }
    save(); paintDone(); paintStops();
    if (isDone(l.id)) toast(modDone(m) === m.lessons.length ? "Module complete: " + m.title : "Lesson complete · " + doneCount() + " of " + LESSONS.length);
  });
  paintDone();
  // quiz
  const qd = $("#qdata"), form = $("#qform");
  if (qd && form) enhanceQuiz(l, form, JSON.parse(qd.textContent));
}

function enhanceQuiz(l, form, keys) {
  const qs = $$(".q", form).map((q) => ({ legend: $("legend", q).textContent, opts: $$(".opt span", q).map((s) => s.textContent) }));
  const prev = S.quiz[l.id];
  let picks = prev && prev.picks && prev.picks.length === qs.length ? prev.picks.slice() : qs.map(() => null);
  let checked = !!(prev && prev.picks && prev.picks.length === qs.length);
  const score = () => picks.reduce((a, p, i) => a + (p === keys[i].a ? 1 : 0), 0);
  const draw = () => {
    form.innerHTML = qs.map((q, i) => '<div class="q"><fieldset><legend>' + esc(q.legend) + "</legend>" + q.opts.map((o, k) => {
      let cls = "opt"; if (checked) { if (k === keys[i].a) cls += " right"; else if (picks[i] === k) cls += " wrong"; }
      return '<label class="' + cls + '"><input type="radio" name="q' + i + '" value="' + k + '"' + (picks[i] === k ? " checked" : "") + (checked ? " disabled" : "") + "><span>" + esc(o) + "</span></label>";
    }).join("") + (checked ? '<p class="explain">' + (picks[i] === keys[i].a ? '<b class="ok">Correct.</b> ' : '<b class="no">Not quite.</b> ') + esc(keys[i].e) + "</p>" : "") + "</fieldset></div>").join("") +
      '<div class="qfoot">' + (checked ? '<button type="button" class="btn" id="retry">Try again</button>' : '<button type="submit" class="btn primary">Check answers</button>') +
      '<span class="score" id="qscore">' + (checked ? score() + " of " + qs.length + " correct" + (S.quiz[l.id] ? " · best " + S.quiz[l.id].best + "/" + qs.length : "") : "") + "</span></div>";
    const r = $("#retry", form); if (r) r.addEventListener("click", () => { checked = false; picks = qs.map(() => null); draw(); });
  };
  form.addEventListener("change", (e) => { const mm = /^q(\d+)$/.exec(e.target.name || ""); if (mm) picks[+mm[1]] = +e.target.value; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const missing = picks.findIndex((p) => p === null);
    if (missing >= 0) { $("#qscore").textContent = "Answer question " + (missing + 1) + " first."; return; }
    checked = true; const sc = score(), old = S.quiz[l.id];
    S.quiz[l.id] = { best: Math.max(sc, old ? old.best : 0), last: sc, total: qs.length, picks: picks.slice(), at: dayKey() };
    touchDay(); save(); draw(); toast(sc === qs.length ? "Perfect score" : sc + " of " + qs.length + " correct");
  });
  draw();
}

function renderProgress() {
  const app = $("#app"); const done = doneCount(), total = LESSONS.length;
  const marks = Object.keys(S.marks).filter((id) => LMAP.has(id)).sort((a, b) => S.marks[b] - S.marks[a]);
  const notes = Object.keys(S.notes).filter((id) => LMAP.has(id));
  const weak = Object.keys(S.quiz).filter((id) => LMAP.has(id) && S.quiz[id].best / S.quiz[id].total < 0.7);
  const end = new Date(), start = new Date(end); start.setDate(end.getDate() - (25 * 7 + end.getDay()));
  let cells = "";
  for (let d = new Date(start), i = 0; d <= end; d.setDate(d.getDate() + 1), i++) {
    const n = S.days[dayKey(d)] || 0, lv = n === 0 ? "" : n < 3 ? "l1" : n < 6 ? "l2" : "l3";
    cells += '<i class="' + lv + (i < 13 * 7 ? " old" : "") + '" title="' + dayKey(d) + ": " + n + ' activities"></i>';
  }
  const li = (id, sub) => { const l = LMAP.get(id); return '<li><a href="' + l.url + '">' + esc(l.title) + "</a><small>" + esc(sub) + "</small></li>"; };
  app.innerHTML = '<section class="mhead"><h1>Your progress</h1><p class="lede">Saved only in this browser — nothing is sent anywhere. Export it to back it up or move it to another device.</p></section>' +
    '<div class="stats" style="max-width:860px">' + statsHTML('<div class="stat"><b>' + hrs(minutesLeft()) + '</b><span>reading left</span></div>') + "</div>" +
    '<h2>Activity</h2><div class="heat" aria-label="Activity over the last 26 weeks">' + cells + "</div>" +
    '<h2>By module</h2><div class="scroll"><table class="ptable"><thead><tr><th>Module</th><th class="hide-s">Progress</th><th class="n">Done</th><th class="n">Quiz avg</th><th class="n hide-s">Left</th></tr></thead><tbody>' +
    MODS.map((m) => { const d = modDone(m), t = m.lessons.length, q = quizAvg(m.lessons);
      return '<tr><td><a href="' + m.url + '">' + esc(m.title) + '</a></td><td class="hide-s" style="width:30%">' + bar(Math.round(100 * d / t), m) + '</td><td class="n">' + d + "/" + t + '</td><td class="n">' + (q == null ? "–" : q + "%") + '</td><td class="n hide-s">' + hrs(minutesLeft(m.lessons)) + "</td></tr>"; }).join("") +
    "</tbody></table></div>" +
    '<div class="two"><section><h2>Bookmarks</h2>' + (marks.length ? '<ul class="list">' + marks.map((id) => li(id, LMAP.get(id).mod.title)).join("") + "</ul>" : '<p class="empty">No bookmarks yet. Use the Bookmark button at the top of any lesson.</p>') + "</section>" +
    "<section><h2>Quizzes to retake</h2>" + (weak.length ? '<ul class="list">' + weak.map((id) => li(id, "Best " + S.quiz[id].best + " of " + S.quiz[id].total)).join("") + "</ul>" : '<p class="empty">Nothing below 70%. Quizzes you score under 70% on will show up here.</p>') + "</section></div>" +
    "<h2>Notes</h2>" + (notes.length ? '<ul class="list">' + notes.map((id) => { const t = S.notes[id]; return li(id, t.length > 160 ? t.slice(0, 160) + "…" : t); }).join("") + "</ul>" : '<p class="empty">No notes yet. Every lesson has a notes box under its quiz.</p>') +
    '<h2>Back up or move your progress</h2><p class="lede" style="margin-top:0">There is no account, so your progress belongs to this browser. Export gives you a code you can import anywhere.</p>' +
    '<div class="tools"><button class="btn primary" id="exp">Export progress</button><button class="btn" id="imp">Import progress</button><button class="btn" id="rst">Reset everything</button></div>';
  $("#exp").addEventListener("click", exportDlg);
  $("#imp").addEventListener("click", importDlg);
  $("#rst").addEventListener("click", () => openDialog('<h3>Reset all progress?</h3><p>This clears completed lessons, quiz scores, notes and bookmarks in this browser. Export first if you might want them back.</p><div class="row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="yes">Reset</button></div>',
    (d) => $("#yes", d).addEventListener("click", () => { S = blank(); save(); d.close(); renderProgress(); toast("Progress reset"); })));
}
function exportDlg() {
  const json = JSON.stringify(S);
  openDialog('<h3>Export progress</h3><p>Copy this code and keep it somewhere safe, or paste it into Import on another device.</p><textarea readonly id="expT"></textarea><div class="row"><button class="btn" data-close>Close</button><button class="btn" id="dl">Download file</button><button class="btn primary" id="cp">Copy</button></div>', (d) => {
    $("#expT", d).value = json;
    $("#cp", d).addEventListener("click", () => copyText(json));
    $("#dl", d).addEventListener("click", () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json], { type: "application/json" })); a.download = "system-design-progress-" + dayKey() + ".json"; document.body.appendChild(a); a.click(); a.remove(); });
  });
}
function importDlg() {
  openDialog('<h3>Import progress</h3><p>Paste an exported code, or choose an exported file. This replaces the progress in this browser.</p><textarea id="impT" placeholder="Paste your exported progress here"></textarea><p><input type="file" id="impF" accept=".json,application/json"></p><p class="err" id="impE"></p><div class="row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Import</button></div>', (d) => {
    $("#impF", d).addEventListener("change", (e) => { const f = e.target.files[0]; if (f) f.text().then((t) => { $("#impT", d).value = t; }); });
    $("#go", d).addEventListener("click", () => {
      try { const o = JSON.parse($("#impT", d).value); if (!o || typeof o !== "object" || o.v !== 1 || typeof o.done !== "object") throw new Error("bad");
        S = Object.assign(blank(), o); save(); d.close(); renderProgress(); toast("Progress imported"); }
      catch (e) { $("#impE", d).textContent = "That does not look like an exported progress code."; }
    });
  });
}

/* ---------- search ---------- */
const qi = $("#q"), res = $("#results");
let hits = [], sel = 0;
for (const l of LESSONS) { l._t = l.title.toLowerCase(); l._s = (l.summary + " " + l.mod.title).toLowerCase(); }
function search(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean); if (!terms.length) return [];
  const out = [];
  for (const l of LESSONS) {
    let sc = 0, ok = true;
    for (const t of terms) { const a = l._t.includes(t) ? 12 : 0, b = l._s.includes(t) ? 4 : 0, c = l.k.includes(t) ? 2 : 0; if (!a && !b && !c) { ok = false; break; } sc += a + b + c; }
    if (ok) out.push({ l, sc });
  }
  return out.sort((x, y) => y.sc - x.sc).slice(0, 30);
}
function showResults() {
  const q = qi.value.trim(); if (!q) { res.hidden = true; return; }
  hits = search(q); sel = 0;
  res.innerHTML = hits.length ? hits.map((h, i) => '<a href="' + h.l.url + '" class="' + (i === 0 ? "on" : "") + '"><b>' + esc(h.l.title) + "</b><small>" + esc(h.l.mod.title) + " · " + esc(h.l.summary) + "</small></a>").join("") : '<div class="none">No lessons match “' + esc(q) + "”.</div>";
  res.hidden = false;
}
qi.addEventListener("input", showResults);
qi.addEventListener("focus", () => { if (qi.value.trim()) showResults(); });
qi.addEventListener("keydown", (e) => {
  const links = $$("a", res);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!links.length) return; sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length; links.forEach((a, i) => a.classList.toggle("on", i === sel)); links[sel].scrollIntoView({ block: "nearest" }); }
  else if (e.key === "Enter") { if (hits[sel]) location.href = hits[sel].l.url; }
  else if (e.key === "Escape") { res.hidden = true; qi.blur(); }
});
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) res.hidden = true;
  if (document.body.classList.contains("drawer") && !e.target.closest("#side") && !e.target.closest("#menuBtn")) document.body.classList.remove("drawer");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); qi.focus(); }
  if (e.key === "Escape") document.body.classList.remove("drawer");
});
$("#menuBtn").addEventListener("click", () => document.body.classList.toggle("drawer"));

/* ---------- boot ---------- */
storageBanner();
if (PAGE === "home") enhanceHome();
else if (PAGE === "module") enhanceModule();
else if (PAGE === "lesson") enhanceLesson();
else if (PAGE === "progress") renderProgress();
paintStops();
}
