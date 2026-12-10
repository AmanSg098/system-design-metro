#!/usr/bin/env node
// Validates course content files. Usage: node tools/validate.js content/*.js
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ALLOWED = new Set("h3 h4 p ul ol li strong em code br hr sub sup a table thead tbody tr th td pre div span".split(" "));
const VOID = new Set(["br", "hr"]);
const LEVELS = new Set(["Beginner", "Intermediate", "Advanced"]);
const files = process.argv.slice(2);
if (!files.length) { console.error("usage: node validate.js <file.js>..."); process.exit(2); }

let errors = 0, warnings = 0;
const seen = new Map();
const err = (f, m) => { errors++; console.log("ERROR " + f + ": " + m); };
const warn = (f, m) => { warnings++; console.log("WARN  " + f + ": " + m); };
const words = (html) => html.replace(/<pre[\s\S]*?<\/pre>/g, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;

for (const file of files) {
  const f = path.basename(file);
  const src = fs.readFileSync(file, "utf8");
  if (src.includes("${")) err(f, "source contains '${' (template interpolation is not allowed)");
  const ctx = { window: {} };
  try { vm.runInNewContext(src, ctx, { filename: f }); }
  catch (e) { err(f, "does not execute: " + e.message); continue; }
  const mods = ctx.window.SD_MODULES;
  if (!Array.isArray(mods) || !mods.length) { err(f, "no module pushed to window.SD_MODULES"); continue; }
  for (const m of mods) {
    for (const k of ["id", "title", "tagline"]) if (typeof m[k] !== "string" || !m[k]) err(f, "module missing " + k);
    if (typeof m.order !== "number") err(f, "module missing numeric order");
    if (!Array.isArray(m.lessons) || !m.lessons.length) { err(f, "module " + m.id + " has no lessons"); continue; }
    let total = 0;
    for (const l of m.lessons) {
      const where = f + " › " + (l.id || "?");
      if (!/^[a-z0-9-]+$/.test(l.id || "")) err(where, "bad lesson id");
      if (seen.has(l.id)) err(where, "duplicate lesson id (also in " + seen.get(l.id) + ")"); else seen.set(l.id, f);
      for (const k of ["title", "summary", "body"]) if (typeof l[k] !== "string" || !l[k].trim()) err(where, "missing " + k);
      if (typeof l.minutes !== "number" || l.minutes < 3) err(where, "minutes must be a number >= 3");
      if (!LEVELS.has(l.level)) err(where, "level must be Beginner|Intermediate|Advanced");
      if (!Array.isArray(l.takeaways) || l.takeaways.length < 3) err(where, "needs >= 3 takeaways");
      if (!Array.isArray(l.quiz) || l.quiz.length < 3) err(where, "needs >= 3 quiz questions");
      (l.quiz || []).forEach((q, i) => {
        if (!q.q || !Array.isArray(q.options) || q.options.length < 3) err(where, "quiz " + (i + 1) + " malformed");
        else if (!(Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.options.length)) err(where, "quiz " + (i + 1) + " answer index out of range");
        if (!q.explain) err(where, "quiz " + (i + 1) + " missing explain");
      });
      const plain = [l.summary, ...(l.takeaways || []), ...(l.quiz || []).flatMap((q) => [q.q, q.explain, ...(q.options || [])])];
      if (plain.some((s) => /<\/?[a-z][^>]*>|&[a-z]+;/i.test(String(s)))) err(where, "HTML or entities found in a plain-text field");
      const body = l.body || "";
      if (body.includes("`")) err(where, "body contains a backtick");
      // tag check
      const stack = [];
      const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>/g; let mt;
      while ((mt = re.exec(body))) {
        const [, close, name0] = mt; const name = name0.toLowerCase();
        if (!ALLOWED.has(name)) { err(where, "disallowed or unescaped tag <" + name0 + "> near: " + body.slice(Math.max(0, mt.index - 40), mt.index + 40).replace(/\n/g, " ")); continue; }
        if (VOID.has(name)) continue;
        if (!close) stack.push(name);
        else { const top = stack.pop(); if (top !== name) { err(where, "mismatched </" + name + "> (expected </" + top + ">)"); break; } }
      }
      if (stack.length) err(where, "unclosed tags: " + stack.join(","));
      if (/<\s|<[0-9=]/.test(body.replace(/<\/?[a-zA-Z][^>]*>/g, ""))) warn(where, "raw '<' character found — escape as &lt;");
      if (/&(?![a-zA-Z]+;|#[0-9]+;|#x[0-9a-fA-F]+;)/.test(body)) warn(where, "raw '&' — escape as &amp;");
      const w = words(body); total += w;
      const isCase = l.id.startsWith("cs-");
      const min = isCase ? 1700 : 850;
      if (w < min) warn(where, "body is short: " + w + " words (target " + (isCase ? "1800-2800" : "900-1600") + ")");
      if (!/<pre class="diagram">/.test(body)) warn(where, "no diagram");
      if (!/<h3>/.test(body)) warn(where, "no h3 headings");
      console.log("  " + l.id.padEnd(34) + String(w).padStart(5) + " words  " + l.quiz.length + " quiz");
    }
    console.log("module " + m.id + ": " + m.lessons.length + " lessons, " + total + " words");
  }
}
console.log(errors ? "FAILED: " + errors + " error(s), " + warnings + " warning(s)" : "OK (" + warnings + " warning(s))");
process.exit(errors ? 1 : 0);
