/* System Design Course — static app. Progress lives in localStorage only. */
{
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d = new Date()) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const app = $("#app");

/* ---------- course data ---------- */
const LINE = { foundations: "red", networking: "red", scaling: "red", databases: "red", caching: "red",
  distributed: "blue", messaging: "blue", architecture: "blue", reliability: "green", security: "green", data: "green",
  "cases-web": "amber", "cases-realtime": "amber", "cases-infra": "amber", interview: "black" };
const LINES = [
  { c: "red", name: "Core line" }, { c: "blue", name: "Distributed line" }, { c: "green", name: "Production line" },
  { c: "amber", name: "Case-study line" }, { c: "black", name: "Interview terminus" }];
const SHORT = { foundations: "Foundations", networking: "Networking & APIs", scaling: "Scaling", databases: "Databases",
  caching: "Caching", distributed: "Distributed systems", messaging: "Messaging", architecture: "Architecture",
  reliability: "Reliability", security: "Security", data: "Data processing", "cases-web": "Web products",
  "cases-realtime": "Real-time & media", "cases-infra": "Money & infra", interview: "Interview" };

const byId = new Map();
for (const m of window.SD_MODULES || []) {
  if (!m || !Array.isArray(m.lessons)) continue;
  if (byId.has(m.id)) byId.get(m.id).lessons.push(...m.lessons);
  else byId.set(m.id, { ...m, lessons: [...m.lessons] });
}
const MODS = [...byId.values()].sort((a, b) => a.order - b.order);
const LESSONS = [];
const LMAP = new Map();
MODS.forEach((m, mi) => {
  m.idx = mi;
  m.line = LINE[m.id] || LINES[Math.min(4, Math.floor(mi / 3))].c;
  m.minutes = 0;
  m.lessons.forEach((l, li) => {
    l.mod = m; l.li = li; l.gi = LESSONS.length; m.minutes += l.minutes || 0;
    LESSONS.push(l); LMAP.set(l.id, l);
  });
});
const strip = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ");
for (const l of LESSONS) {
  l._t = (l.title || "").toLowerCase();
  l._s = ((l.summary || "") + " " + (l.takeaways || []).join(" ")).toLowerCase();
  l._b = strip(l.body).toLowerCase();
}
const col = (m) => "var(--" + m.line + ")";

/* ---------- progress state ---------- */
const KEY = "sdc-progress-v1";
const blank = () => ({ v: 1, done: {}, seen: {}, quiz: {}, notes: {}, marks: {}, days: {}, last: null });
let S = blank();
let storageOK = true;
try {
  const t = localStorage.getItem(KEY);
  if (t) S = Object.assign(blank(), JSON.parse(t));
  localStorage.setItem(KEY + "-test", "1"); localStorage.removeItem(KEY + "-test");
} catch (e) { storageOK = false; }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch (e) { storageOK = false; }
}
const touchDay = () => { const d = dayKey(); S.days[d] = (S.days[d] || 0) + 1; };
const isDone = (id) => !!S.done[id];
const modDone = (m) => m.lessons.filter((l) => isDone(l.id)).length;
const doneCount = () => LESSONS.filter((l) => isDone(l.id)).length;
function streak() {
  let n = 0; const d = new Date();
  if (!S.days[dayKey(d)]) d.setDate(d.getDate() - 1);
  while (S.days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function quizAvg(list = LESSONS) {
  const r = list.map((l) => S.quiz[l.id]).filter(Boolean);
  if (!r.length) return null;
  return Math.round(100 * r.reduce((a, q) => a + q.best / q.total, 0) / r.length);
}
const minutesLeft = (list = LESSONS) => list.filter((l) => !isDone(l.id)).reduce((a, l) => a + (l.minutes || 0), 0);
const hrs = (min) => min >= 60 ? (Math.round(min / 6) / 10) + " h" : min + " min";
const nextLesson = (m) => (m ? m.lessons : LESSONS).find((l) => !isDone(l.id)) || null;
function currentLesson() {
  const last = S.last && LMAP.get(S.last);
  if (last && !isDone(last.id)) return last;
  if (last) return LESSONS.slice(last.gi + 1).find((l) => !isDone(l.id)) || nextLesson();
  return nextLesson();
}

/* ---------- small UI helpers ---------- */
let toastT;
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast("Copied"); return; } catch (e) { /* fall through */ }
  const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove(); toast(ok ? "Copied" : "Copy was blocked — select the text and copy it manually");
}
const dlg = $("#dlg");
function openDialog(html, bind) {
  dlg.innerHTML = html;
  if (bind) bind(dlg);
  $$("[data-close]", dlg).forEach((b) => b.addEventListener("click", () => dlg.close()));
  try { dlg.showModal(); } catch (e) { dlg.setAttribute("open", ""); }
}
const dot = (m, full) => '<span class="dot' + (full ? " full" : "") + '" style="--c:' + col(m) + '"></span>';
const bar = (p, m) => '<div class="bar" style="--c:' + (m ? col(m) : "var(--ink)") + '"><i style="width:' + p + '%"></i></div>';
const banner = () => storageOK ? "" : '<p class="banner">This browser is blocking local storage, so progress will not survive a reload. Use My progress → Export to keep a copy.</p>';

/* ---------- metro map ---------- */
function wrap2(s, max) {
  if (s.length <= max) return [s];
  const w = s.split(" "); let best = [s], bd = 1e9;
  for (let i = 1; i < w.length; i++) {
    const a = w.slice(0, i).join(" "), b = w.slice(i).join(" "), d = Math.max(a.length, b.length);
    if (d < bd) { bd = d; best = [a, b]; }
  }
  return best;
}
function drawMap() {
  const box = $("#map"); if (!box) return;
  const W = box.clientWidth, n = MODS.length; if (!W || !n) return;
  const cur = currentLesson(); const curMod = cur ? cur.mod : null;
  const pts = []; let H, segs = "", st = "";
  const horiz = W >= 560;
  if (horiz) {
    const cols = W >= 880 ? 5 : 3, mx = 128, top = 66, rh = 136;
    const dx = (W - 2 * mx) / (cols - 1);
    MODS.forEach((m, i) => { const r = Math.floor(i / cols), c = i % cols, cc = r % 2 ? cols - 1 - c : c; pts.push({ x: mx + cc * dx, y: top + r * rh, r, m }); });
    H = top + (Math.ceil(n / cols) - 1) * rh + 96;
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i];
      let d;
      if (a.r === b.r) d = "M" + a.x + "," + a.y + " H" + b.x;
      else {
        const dir = a.r % 2 ? -1 : 1, sw = dir > 0 ? 1 : 0;
        d = "M" + a.x + "," + a.y + " H" + (a.x + dir * 78) + " A40,40 0 0 " + sw + " " + (a.x + dir * 118) + "," + (a.y + 40) +
          " V" + (b.y - 40) + " A40,40 0 0 " + sw + " " + (a.x + dir * 78) + "," + b.y + " H" + b.x;
      }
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
    if (frac >= 1) mark = '<circle cx="' + p.x + '" cy="' + p.y + '" r="13" fill="' + c + '"/><path d="M' + (p.x - 5.5) + "," + p.y + " l4,4 l7.5,-8" + '" fill="none" stroke="var(--bg)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>';
    else if (frac > 0) {
      const ang = 2 * Math.PI * frac, r = 7, ex = p.x + r * Math.sin(ang), ey = p.y - r * Math.cos(ang);
      mark = '<path d="M' + p.x + "," + p.y + " L" + p.x + "," + (p.y - r) + " A" + r + "," + r + " 0 " + (frac > 0.5 ? 1 : 0) + " 1 " + ex.toFixed(2) + "," + ey.toFixed(2) + ' Z" fill="' + c + '"/>';
    }
    const sub = frac >= 1 ? "Completed" : done + " of " + tot + " lessons";
    const lines = wrap2(SHORT[m.id] || m.title, horiz ? 14 : 40);
    let txt = "";
    if (horiz) {
      lines.forEach((t, k) => { txt += '<text x="' + p.x + '" y="' + (p.y + 36 + k * 18) + '" text-anchor="middle">' + esc(t) + "</text>"; });
      txt += '<text class="sub" x="' + p.x + '" y="' + (p.y + 36 + lines.length * 18) + '" text-anchor="middle">' + esc(sub) + "</text>";
    } else {
      txt = '<text x="' + (p.x + 28) + '" y="' + (p.y - 2) + '">' + esc(lines[0]) + '</text><text class="sub" x="' + (p.x + 28) + '" y="' + (p.y + 16) + '">' + esc(sub) + "</text>";
    }
    let here = "";
    if (m === curMod) {
      const label = doneCount() ? "You are here" : "Start here";
      if (horiz) here = '<rect x="' + (p.x - 48) + '" y="' + (p.y - 48) + '" width="96" height="24" rx="12" fill="var(--ink)"/><text x="' + p.x + '" y="' + (p.y - 31.5) + '" text-anchor="middle" style="fill:var(--bg);stroke:none;font-size:12.5px;font-weight:700">' + label + "</text>";
      else here = '<rect x="' + (W - 104) + '" y="' + (p.y - 12) + '" width="96" height="24" rx="12" fill="var(--ink)"/><text x="' + (W - 56) + '" y="' + (p.y + 4.5) + '" text-anchor="middle" style="fill:var(--bg);stroke:none;font-size:12.5px;font-weight:700">' + label + "</text>";
    }
    st += '<a class="st" href="#m-' + esc(m.id) + '" aria-label="' + esc(m.title + ", " + sub) + '"><circle class="ring" cx="' + p.x + '" cy="' + p.y + '" r="13" fill="var(--bg)" stroke="' + c + '" stroke-width="6"/>' + mark + txt + here + "</a>";
  }
  box.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Course map: modules as stations on a metro line"><g fill="none" stroke-width="9" stroke-linecap="round" stroke-linejoin="round">' + segs + "</g>" + st + "</svg>";
}
let mapRO = null;

/* ---------- views ---------- */
function renderHome() {
  const done = doneCount(), total = LESSONS.length, pct = total ? Math.round(100 * done / total) : 0;
  const qa = quizAvg(), cur = currentLesson(), totalMin = LESSONS.reduce((a, l) => a + (l.minutes || 0), 0);
  const cases = MODS.filter((m) => m.id.startsWith("cases-")).reduce((a, m) => a + m.lessons.length, 0);
  app.innerHTML = banner() +
    '<section class="hero"><div><h1>System design, from the first request to planet scale</h1>' +
    '<p class="lede">' + MODS.length + " modules, " + total + " lessons and " + cases + " full case studies, about " + Math.round(totalMin / 60) +
    " hours of reading. Every lesson has diagrams, worked examples and a quiz. Ride the line from foundations to the interview; your progress stays in this browser.</p></div>" +
    '<div class="stats">' +
    '<div class="stat"><b>' + pct + '%</b><span>complete</span></div>' +
    '<div class="stat"><b>' + done + " / " + total + '</b><span>lessons done</span></div>' +
    '<div class="stat"><b>' + (qa == null ? "–" : qa + "%") + '</b><span>quiz average</span></div>' +
    '<div class="stat"><b>' + streak() + '</b><span>day streak</span></div></div></section>' +
    '<div class="map" id="map"></div>' +
    '<div class="legend">' + LINES.map((L) => '<span><i style="background:var(--' + L.c + ')"></i>' + L.name + "</span>").join("") + "</div>" +
    (cur ? '<div class="continue"><p><small>' + (done ? "Continue where you left off" : "Start at the beginning") + " · " + esc(cur.mod.title) + '</small><strong>' + esc(cur.title) + "</strong></p>" +
      '<a class="btn primary" href="#' + esc(cur.id) + '">' + (done || S.seen[cur.id] ? "Continue" : "Start the course") + "</a></div>"
      : '<div class="continue"><p><strong>You have finished every lesson.</strong><small>Revisit quizzes below 70% from My progress.</small></p><a class="btn" href="#progress">My progress</a></div>') +
    "<h2>All modules</h2><div class=\"grid\">" + MODS.map((m) => {
      const d = modDone(m), t = m.lessons.length;
      return '<a class="card" href="#m-' + esc(m.id) + '"><div class="hd">' + dot(m, d === t) + "<h3>" + esc(m.title) + "</h3></div><p>" + esc(m.tagline) + "</p>" +
        bar(t ? Math.round(100 * d / t) : 0, m) + '<div class="meta"><span>' + d + " of " + t + " lessons</span><span>" + hrs(m.minutes) + "</span></div></a>";
    }).join("") + "</div>";
  const box = $("#map");
  mapRO = new ResizeObserver(drawMap); mapRO.observe(box);
  drawMap();
}

function renderModule(m) {
  const d = modDone(m), t = m.lessons.length, nx = nextLesson(m);
  app.innerHTML = banner() + '<section class="mhead"><div class="tag">' + dot(m, d === t) + " Module " + (m.idx + 1) + " of " + MODS.length + " · " + LINES.find((L) => L.c === m.line).name + "</div>" +
    "<h1>" + esc(m.title) + '</h1><p class="lede">' + esc(m.tagline) + "</p>" +
    '<div style="max-width:520px;margin-top:18px">' + bar(t ? Math.round(100 * d / t) : 0, m) + '<p class="saved" style="margin:8px 0 0">' + d + " of " + t + " lessons done · " + hrs(minutesLeft(m.lessons)) + " left" + (quizAvg(m.lessons) == null ? "" : " · quiz average " + quizAvg(m.lessons) + "%") + "</p></div>" +
    '<div class="tools" style="margin-top:18px">' + (nx ? '<a class="btn primary" href="#' + esc(nx.id) + '">' + (d ? "Continue: " : "Start: ") + esc(nx.title) + "</a>" : '<span class="btn done">Module complete</span>') +
    (m.idx + 1 < MODS.length ? '<a class="btn" href="#m-' + esc(MODS[m.idx + 1].id) + '">Next module</a>' : "") + "</div></section>" +
    '<ol class="mlist" style="--c:' + col(m) + '">' + m.lessons.map((l) => {
      const q = S.quiz[l.id];
      return '<li><span class="s' + (isDone(l.id) ? " full" : "") + '"></span><a href="#' + esc(l.id) + '"><b>' + esc(l.title) + "</b><small>" + esc(l.summary) + '</small><span class="mm"><span>' + esc(l.level) + "</span><span>" + l.minutes + " min</span>" +
        (q ? "<span>Quiz " + q.best + "/" + q.total + "</span>" : "") + (isDone(l.id) ? "<span>Done</span>" : S.seen[l.id] ? "<span>Started</span>" : "") + "</span></a></li>";
    }).join("") + "</ol>";
}

function sideHTML(l) {
  const m = l.mod;
  return '<aside class="side" id="side" aria-label="Lessons in this module"><h4>Module ' + (m.idx + 1) + '</h4><a class="mod-t" href="#m-' + esc(m.id) + '">' + esc(m.title) + "</a>" +
    '<ol class="stops" style="--c:' + col(m) + '">' + m.lessons.map((x) => '<li><span class="s' + (isDone(x.id) ? " full" : "") + '"></span><a href="#' + esc(x.id) + '"' + (x === l ? ' aria-current="page"' : "") + ">" + esc(x.title) + "</a></li>").join("") + "</ol>" +
    '<div class="others"><h4>Other modules</h4>' + MODS.filter((o) => o !== m).map((o) => '<a href="#m-' + esc(o.id) + '">' + dot(o, modDone(o) === o.lessons.length) + esc(o.title) + "</a>").join("") + "</div></aside>";
}

function renderLesson(l) {
  const m = l.mod, prev = LESSONS[l.gi - 1], next = LESSONS[l.gi + 1];
  S.seen[l.id] = S.seen[l.id] || Date.now(); S.last = l.id; save();
  const quiz = l.quiz || [];
  app.innerHTML = banner() + '<div class="with-side">' + sideHTML(l) +
    '<article class="lesson"><div class="crumb"><a href="#m-' + esc(m.id) + '">' + dot(m, false) + " " + esc(m.title) + "</a><span>Lesson " + (l.li + 1) + " of " + m.lessons.length + "</span></div>" +
    "<h1>" + esc(l.title) + "</h1>" +
    '<div class="lmeta"><span class="pill">' + esc(l.level) + "</span><span>" + l.minutes + " min read</span><span>" + quiz.length + ' quiz questions</span><span class="sp"><button class="btn small" id="markBtn" aria-pressed="' + !!S.marks[l.id] + '"></button></span></div>' +
    '<p class="summary">' + esc(l.summary) + "</p>" +
    '<nav class="toc" id="toc" aria-label="On this page"></nav>' +
    '<div class="prose" id="prose">' + l.body + "</div>" +
    '<section class="box"><h3>Key takeaways</h3><ul>' + (l.takeaways || []).map((t) => "<li>" + esc(t) + "</li>").join("") + "</ul>" +
    (l.reading && l.reading.length ? '<p class="reading"><strong>Further reading:</strong> ' + l.reading.map(esc).join(" · ") + "</p>" : "") + "</section>" +
    (quiz.length ? '<section class="box quiz" id="quiz"><h3>Check your understanding</h3><form id="qform"></form></section>' : "") +
    '<section class="box notesbox"><h3>Your notes</h3><label class="saved" for="notes">Private to this browser. Saved as you type.</label><textarea class="notes" id="notes" placeholder="What clicked, what to revisit, how you would explain it in an interview…"></textarea><div class="saved" id="notesSaved"></div></section>' +
    '<div class="finish"><span class="saved" id="finishNote"></span><button class="btn" id="doneBtn"></button></div>' +
    '<nav class="pager" aria-label="Lesson navigation">' +
    (prev ? '<a href="#' + esc(prev.id) + '"><small>Previous' + (prev.mod !== m ? " · " + esc(prev.mod.title) : "") + "</small><b>" + esc(prev.title) + "</b></a>" : "<span></span>") +
    (next ? '<a class="nx" href="#' + esc(next.id) + '"><small>Next' + (next.mod !== m ? " · " + esc(next.mod.title) : "") + "</small><b>" + esc(next.title) + "</b></a>" : "") +
    "</nav></article></div>";

  // enhance prose
  const prose = $("#prose");
  $$("table", prose).forEach((t) => { if (!t.parentElement.classList.contains("scroll")) { const w = document.createElement("div"); w.className = "scroll"; t.replaceWith(w); w.appendChild(t); } });
  $$("pre", prose).forEach((p) => {
    const code = $("code", p); if (!code || p.classList.contains("diagram")) return;
    const w = document.createElement("div"); w.className = "codewrap"; p.replaceWith(w); w.appendChild(p);
    const lang = code.getAttribute("data-lang");
    if (lang) { const s = document.createElement("span"); s.className = "lang"; s.textContent = lang; w.prepend(s); }
    const b = document.createElement("button"); b.className = "btn small copy"; b.type = "button"; b.textContent = "Copy";
    b.addEventListener("click", () => copyText(code.textContent)); w.appendChild(b);
  });
  const heads = $$("h3", prose);
  const toc = $("#toc");
  if (heads.length > 2) {
    toc.innerHTML = heads.map((h, i) => '<button type="button" data-i="' + i + '">' + esc(h.textContent) + "</button>").join("");
    toc.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) heads[+b.dataset.i].scrollIntoView({ behavior: "smooth", block: "start" }); });
  } else toc.remove();

  // bookmark
  const mb = $("#markBtn");
  const paintMark = () => { const on = !!S.marks[l.id]; mb.textContent = on ? "Bookmarked" : "Bookmark"; mb.setAttribute("aria-pressed", on); mb.classList.toggle("primary", on); };
  mb.addEventListener("click", () => { if (S.marks[l.id]) delete S.marks[l.id]; else S.marks[l.id] = Date.now(); save(); paintMark(); toast(S.marks[l.id] ? "Bookmarked" : "Bookmark removed"); });
  paintMark();

  // notes
  const ta = $("#notes"), ns = $("#notesSaved"); ta.value = S.notes[l.id] || ""; let nt;
  ta.addEventListener("input", () => {
    clearTimeout(nt); ns.textContent = "Saving…";
    nt = setTimeout(() => { const v = ta.value; if (v.trim()) S.notes[l.id] = v; else delete S.notes[l.id]; save(); const d = new Date(); ns.textContent = storageOK ? "Saved " + pad(d.getHours()) + ":" + pad(d.getMinutes()) : "Not saved — storage is blocked"; }, 400);
  });

  // completion
  const db = $("#doneBtn"), fn = $("#finishNote");
  const paintDone = () => {
    const on = isDone(l.id);
    db.textContent = on ? "Completed — mark as not done" : "Mark lesson complete";
    db.className = "btn " + (on ? "done" : "primary");
    fn.textContent = on ? "Completed on " + S.done[l.id] : doneCount() + " of " + LESSONS.length + " lessons done";
  };
  db.addEventListener("click", () => {
    if (isDone(l.id)) { delete S.done[l.id]; save(); paintDone(); refreshSide(l); return; }
    S.done[l.id] = dayKey(); touchDay(); save(); paintDone(); refreshSide(l);
    toast(modDone(m) === m.lessons.length ? "Module complete: " + m.title : "Lesson complete · " + doneCount() + " of " + LESSONS.length);
  });
  paintDone();
  if (quiz.length) renderQuiz(l);
}
function refreshSide(l) {
  const side = $("#side"); if (!side) return;
  const open = document.body.classList.contains("drawer");
  side.outerHTML = sideHTML(l);
  if (open) document.body.classList.add("drawer");
}

function renderQuiz(l) {
  const form = $("#qform"), quiz = l.quiz;
  const prev = S.quiz[l.id];
  let picks = prev && prev.picks && prev.picks.length === quiz.length ? prev.picks.slice() : quiz.map(() => null);
  let checked = !!(prev && prev.picks);
  const draw = () => {
    form.innerHTML = quiz.map((q, i) => '<div class="q"><fieldset><legend>' + (i + 1) + ". " + esc(q.q) + "</legend>" +
      q.options.map((o, k) => {
        let cls = "opt";
        if (checked) { if (k === q.answer) cls += " right"; else if (picks[i] === k) cls += " wrong"; }
        return '<label class="' + cls + '"><input type="radio" name="q' + i + '" value="' + k + '"' + (picks[i] === k ? " checked" : "") + (checked ? " disabled" : "") + "><span>" + esc(o) + "</span></label>";
      }).join("") +
      (checked ? '<p class="explain">' + (picks[i] === q.answer ? '<b class="ok">Correct.</b> ' : '<b class="no">Not quite.</b> ') + esc(q.explain) + "</p>" : "") +
      "</fieldset></div>").join("") +
      '<div class="qfoot">' + (checked ? '<button type="button" class="btn" id="retry">Try again</button>' : '<button type="submit" class="btn primary">Check answers</button>') +
      '<span class="score" id="qscore">' + (checked ? score() + " of " + quiz.length + " correct" + (S.quiz[l.id] ? " · best " + S.quiz[l.id].best + "/" + quiz.length : "") : "") + "</span></div>";
    const r = $("#retry", form);
    if (r) r.addEventListener("click", () => { checked = false; picks = quiz.map(() => null); draw(); });
  };
  const score = () => picks.reduce((a, p, i) => a + (p === quiz[i].answer ? 1 : 0), 0);
  form.addEventListener("change", (e) => { const m = /^q(\d+)$/.exec(e.target.name || ""); if (m) picks[+m[1]] = +e.target.value; });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const missing = picks.findIndex((p) => p === null);
    if (missing >= 0) { $("#qscore").textContent = "Answer question " + (missing + 1) + " first."; return; }
    checked = true;
    const sc = score(), old = S.quiz[l.id];
    S.quiz[l.id] = { best: Math.max(sc, old ? old.best : 0), last: sc, total: quiz.length, picks: picks.slice(), at: dayKey() };
    touchDay(); save(); draw();
    toast(sc === quiz.length ? "Perfect score" : sc + " of " + quiz.length + " correct");
  });
  draw();
}

function renderProgress() {
  const done = doneCount(), total = LESSONS.length, qa = quizAvg();
  const marks = Object.keys(S.marks).filter((id) => LMAP.has(id)).sort((a, b) => S.marks[b] - S.marks[a]);
  const notes = Object.keys(S.notes).filter((id) => LMAP.has(id));
  const weak = Object.keys(S.quiz).filter((id) => LMAP.has(id) && S.quiz[id].best / S.quiz[id].total < 0.7);
  // 26-week activity grid ending today
  const end = new Date(); const start = new Date(end); start.setDate(end.getDate() - (25 * 7 + end.getDay()));
  let cells = "";
  for (let d = new Date(start), i = 0; d <= end; d.setDate(d.getDate() + 1), i++) {
    const n = S.days[dayKey(d)] || 0, lv = n === 0 ? "" : n < 3 ? "l1" : n < 6 ? "l2" : "l3";
    cells += '<i class="' + lv + (i < 13 * 7 ? " old" : "") + '" title="' + dayKey(d) + ": " + n + ' activities"></i>';
  }
  app.innerHTML = banner() + '<section class="mhead"><h1>Your progress</h1><p class="lede">Saved only in this browser — nothing is sent anywhere. Export it to back it up or move it to another device.</p></section>' +
    '<div class="stats" style="max-width:820px"><div class="stat"><b>' + (total ? Math.round(100 * done / total) : 0) + '%</b><span>complete</span></div>' +
    '<div class="stat"><b>' + done + " / " + total + '</b><span>lessons done</span></div><div class="stat"><b>' + (qa == null ? "–" : qa + "%") + '</b><span>quiz average</span></div>' +
    '<div class="stat"><b>' + hrs(minutesLeft()) + '</b><span>reading left</span></div><div class="stat"><b>' + streak() + '</b><span>day streak</span></div></div>' +
    '<h2>Activity</h2><div class="heat" aria-label="Activity over the last 26 weeks">' + cells + "</div>" +
    '<h2>By module</h2><div class="scroll"><table class="ptable"><thead><tr><th>Module</th><th class="hide-s">Progress</th><th class="n">Done</th><th class="n">Quiz avg</th><th class="n hide-s">Left</th></tr></thead><tbody>' +
    MODS.map((m) => { const d = modDone(m), t = m.lessons.length, q = quizAvg(m.lessons);
      return '<tr><td><a href="#m-' + esc(m.id) + '">' + esc(m.title) + '</a></td><td class="hide-s" style="width:30%">' + bar(t ? Math.round(100 * d / t) : 0, m) + '</td><td class="n">' + d + "/" + t + '</td><td class="n">' + (q == null ? "–" : q + "%") + '</td><td class="n hide-s">' + hrs(minutesLeft(m.lessons)) + "</td></tr>"; }).join("") +
    "</tbody></table></div>" +
    '<div class="two"><section><h2>Bookmarks</h2>' + (marks.length ? '<ul class="list">' + marks.map((id) => { const l = LMAP.get(id); return '<li><a href="#' + esc(id) + '">' + esc(l.title) + "</a><small>" + esc(l.mod.title) + "</small></li>"; }).join("") + "</ul>" : '<p class="empty">No bookmarks yet. Use the Bookmark button at the top of any lesson.</p>') + "</section>" +
    "<section><h2>Quizzes to retake</h2>" + (weak.length ? '<ul class="list">' + weak.map((id) => { const l = LMAP.get(id), q = S.quiz[id]; return '<li><a href="#' + esc(id) + '">' + esc(l.title) + "</a><small>Best " + q.best + " of " + q.total + "</small></li>"; }).join("") + "</ul>" : '<p class="empty">Nothing below 70%. Quizzes you score under 70% on will show up here.</p>') + "</section></div>" +
    "<h2>Notes</h2>" + (notes.length ? '<ul class="list">' + notes.map((id) => { const l = LMAP.get(id); const t = S.notes[id]; return '<li><a href="#' + esc(id) + '">' + esc(l.title) + "</a><small>" + esc(t.length > 160 ? t.slice(0, 160) + "…" : t) + "</small></li>"; }).join("") + "</ul>" : '<p class="empty">No notes yet. Every lesson has a notes box under its quiz.</p>') +
    '<h2>Back up or move your progress</h2><p class="lede" style="margin-top:0">There is no account, so your progress belongs to this browser. Export gives you a code you can import anywhere.</p>' +
    '<div class="tools"><button class="btn primary" id="exp">Export progress</button><button class="btn" id="imp">Import progress</button><button class="btn" id="rst">Reset everything</button></div>';
  $("#exp").addEventListener("click", exportDlg);
  $("#imp").addEventListener("click", importDlg);
  $("#rst").addEventListener("click", () => openDialog('<h3>Reset all progress?</h3><p>This clears completed lessons, quiz scores, notes and bookmarks in this browser. Export first if you might want them back.</p><div class="row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="yes">Reset</button></div>',
    (d) => $("#yes", d).addEventListener("click", () => { S = blank(); save(); d.close(); renderProgress(); toast("Progress reset"); })));
}
function exportDlg() {
  const json = JSON.stringify(S);
  const top = (() => { try { return window.self === window.top; } catch (e) { return false; } })();
  openDialog('<h3>Export progress</h3><p>Copy this code and keep it somewhere safe, or paste it into Import on another device.</p><textarea readonly id="expT"></textarea><div class="row"><button class="btn" data-close>Close</button>' +
    (top ? '<button class="btn" id="dl">Download file</button>' : "") + '<button class="btn primary" id="cp">Copy</button></div>', (d) => {
    $("#expT", d).value = json;
    $("#cp", d).addEventListener("click", () => copyText(json));
    const dl = $("#dl", d);
    if (dl) dl.addEventListener("click", () => {
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = "system-design-progress-" + dayKey() + ".json"; document.body.appendChild(a); a.click(); a.remove();
    });
  });
}
function importDlg() {
  openDialog('<h3>Import progress</h3><p>Paste an exported code, or choose an exported file. This replaces the progress in this browser.</p><textarea id="impT" placeholder="Paste your exported progress here"></textarea>' +
    '<p><input type="file" id="impF" accept=".json,application/json"></p><p class="err" id="impE"></p><div class="row"><button class="btn" data-close>Cancel</button><button class="btn primary" id="go">Import</button></div>', (d) => {
    $("#impF", d).addEventListener("change", (e) => { const f = e.target.files[0]; if (f) f.text().then((t) => { $("#impT", d).value = t; }); });
    $("#go", d).addEventListener("click", () => {
      try {
        const o = JSON.parse($("#impT", d).value);
        if (!o || typeof o !== "object" || o.v !== 1 || typeof o.done !== "object") throw new Error("bad");
        S = Object.assign(blank(), o); save(); d.close(); renderProgress(); toast("Progress imported");
      } catch (e) { $("#impE", d).textContent = "That does not look like an exported progress code."; }
    });
  });
}

/* ---------- search ---------- */
const qi = $("#q"), res = $("#results");
let hits = [], sel = 0;
function search(q) {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const out = [];
  for (const l of LESSONS) {
    let sc = 0, ok = true;
    for (const t of terms) {
      const a = l._t.includes(t) ? 12 : 0, b = l._s.includes(t) ? 4 : 0, c = l._b.includes(t) ? 1 + Math.min(4, l._b.split(t).length - 2) : 0;
      if (!a && !b && !c) { ok = false; break; }
      sc += a + b + c;
    }
    if (ok) out.push({ l, sc });
  }
  return out.sort((x, y) => y.sc - x.sc).slice(0, 30);
}
function showResults() {
  const q = qi.value.trim();
  if (!q) { res.hidden = true; return; }
  hits = search(q); sel = 0;
  res.innerHTML = hits.length ? hits.map((h, i) => '<a href="#' + esc(h.l.id) + '" class="' + (i === 0 ? "on" : "") + '"><b>' + esc(h.l.title) + "</b><small>" + esc(h.l.mod.title) + " · " + esc(h.l.summary) + "</small></a>").join("") : '<div class="none">No lessons match “' + esc(q) + "”.</div>";
  res.hidden = false;
}
function closeResults() { res.hidden = true; }
qi.addEventListener("input", showResults);
qi.addEventListener("focus", () => { if (qi.value.trim()) showResults(); });
qi.addEventListener("keydown", (e) => {
  const links = $$("a", res);
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault(); if (!links.length) return;
    sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
    links.forEach((a, i) => a.classList.toggle("on", i === sel)); links[sel].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") { if (hits[sel]) { location.hash = hits[sel].l.id; qi.blur(); closeResults(); } }
  else if (e.key === "Escape") { closeResults(); qi.blur(); }
});
res.addEventListener("click", () => { closeResults(); qi.value = ""; });
document.addEventListener("click", (e) => {
  if (!e.target.closest(".search")) closeResults();
  if (document.body.classList.contains("drawer") && !e.target.closest("#side") && !e.target.closest("#menuBtn")) document.body.classList.remove("drawer");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); qi.focus(); }
  if (e.key === "Escape") document.body.classList.remove("drawer");
});
$("#menuBtn").addEventListener("click", () => document.body.classList.toggle("drawer"));

/* ---------- router ---------- */
function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (mapRO) { mapRO.disconnect(); mapRO = null; }
  document.body.classList.remove("drawer"); closeResults();
  let page = "home";
  if (!MODS.length) { app.innerHTML = '<p class="loading">The course content did not load. Make sure the content folder sits next to index.html.</p>'; return; }
  if (h === "progress") { page = "progress"; renderProgress(); document.title = "My progress · System design course"; }
  else if (h.startsWith("m-") && byId.has(h.slice(2))) { const m = byId.get(h.slice(2)); renderModule(m); document.title = m.title + " · System design course"; }
  else if (LMAP.has(h)) { page = "lesson"; const l = LMAP.get(h); renderLesson(l); document.title = l.title + " · System design course"; }
  else { renderHome(); document.title = "System design course"; }
  $("#menuBtn").hidden = page !== "lesson";
  $("#navMap").toggleAttribute("aria-current", page === "home"); if (page === "home") $("#navMap").setAttribute("aria-current", "page");
  $("#navProgress").toggleAttribute("aria-current", page === "progress"); if (page === "progress") $("#navProgress").setAttribute("aria-current", "page");
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);
route();
}
