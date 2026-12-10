# Content spec — System Design Course

The course is a static website (no backend). Every module lives in one plain-JS file in
`content/`, loaded with a classic `<script src>` tag (no ES modules, no imports, no build step).

## File shape

```js
window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "caching",            // module id, kebab-case, given to you in your brief
  order: 5,                 // given to you in your brief
  title: "Caching",
  tagline: "One sentence on what this module teaches.",
  lessons: [
    {
      id: "cch-fundamentals",       // lesson id given in your brief; globally unique, [a-z0-9-]
      title: "Caching fundamentals",
      minutes: 14,                  // honest reading time (about 200 words/min + time for diagrams)
      level: "Beginner",            // "Beginner" | "Intermediate" | "Advanced"
      summary: "One sentence shown in lists and search results.",
      body: `...HTML (rules below)...`,
      takeaways: ["4 to 6 short, specific sentences"],
      quiz: [
        { q: "Question text (plain text)", options: ["A", "B", "C", "D"], answer: 1,
          explain: "Why the right answer is right and the tempting wrong one is wrong." }
      ],
      reading: ["Optional: book chapters / papers by name, NO URLs, e.g. 'Designing Data-Intensive Applications, ch. 6'"]
    }
  ]
});
```

## Writing `body` (template literal) — hard rules, the validator enforces most of them

1. **Never** put a backtick character (`) anywhere inside a body. Use `<code>…</code>` for inline code.
   If a code example would need a JS template string, write it with quotes and `+` instead.
2. **Never** write `${` inside a body.
3. **Backslashes**: avoid them. If unavoidable (regex, Windows path) write `\\` in the source.
4. Inside `<pre>` blocks, escape HTML: `<` → `&lt;`, `>` → `&gt;`, `&` → `&amp;`. Same in normal text
   (e.g. write `p99 &lt; 200 ms`). Any `<word` that is not an allowed tag fails validation.
5. `q`, `options`, `explain`, `takeaways`, `summary` are PLAIN TEXT (no HTML, no entities) — the app escapes them.

### Allowed HTML in body

- `<h3>` section headings, `<h4>` sub-headings (never h1/h2). Headings state their point when possible.
- `<p>`, `<ul>`, `<ol>`, `<li>`, `<strong>`, `<em>`, `<code>`, `<br>`, `<hr>`, `<sub>`, `<sup>`
- `<a href="https://...">` only for very stable canonical URLs you are certain of; prefer none.
- Tables: `<table><thead><tr><th>…</th></tr></thead><tbody><tr><td>…</td></tr></tbody></table>`
  (the app wraps tables for horizontal scroll). Keep 2–5 columns.
- Diagrams: `<pre class="diagram">` with ASCII / box-drawing art (┌ ─ ┐ │ └ ┘ ├ ┤ ▶ ▼ → etc.).
  Keep lines ≤ 72 characters wide. Escape `<` and `>` as entities (use `→ ← ▶ ◀ ▼ ▲` for arrows instead).
  Add a one-line `<p class="caption">…</p>` right after each diagram.
- Code: `<pre><code data-lang="python">…escaped code…</code></pre>`. Languages: python, java, go,
  javascript, sql, bash, yaml, json, text, http, lua. Keep examples short (≤ 40 lines), runnable-looking,
  idiomatic, and commented where it helps.
- Callouts: `<div class="callout tip">`, `<div class="callout warn">`, `<div class="callout info">`,
  `<div class="callout example">` containing `<p>` / `<ul>`. Start with `<p><strong>Label:</strong> …`
  e.g. "Interview tip:", "Pitfall:", "Real world:", "Worked example:".

Allowed tag names, exhaustively: h3 h4 p ul ol li strong em code br hr sub sup a table thead tbody tr th td pre div span.

## What a lesson must contain

- Opening paragraph: the problem this concept solves and why it matters in real systems.
- Core concepts explained precisely, with correct terminology (as in DDIA, Alex Xu, etc.).
- **At least one concrete worked example** with real numbers or a real company scenario.
- At least one diagram (`<pre class="diagram">`) when there is any structure/flow to show.
- Code or config snippet where it genuinely helps (algorithms, API shapes, SQL, Redis commands…).
- A trade-offs table or comparison where there are alternatives.
- A callout with interview tips and/or common pitfalls.
- Length: concept lessons 900–1600 words of body text; case studies 1800–2800 words.
- 4–6 takeaways; 3–5 quiz questions (4 options each, answers spread across positions, plausible distractors).
- Accurate. No invented statistics presented as fact; use "about"/"roughly" for ballpark figures and
  well-known public numbers only.

## Case-study lessons follow this skeleton (h3 headings)

1. Requirements (functional, non-functional, out of scope)
2. Capacity estimation (show the arithmetic)
3. API design (endpoints/messages with request and response shapes)
4. Data model (tables/keys, which DB and why)
5. High-level design (diagram + walk-through of the main flows)
6. Deep dives (2–4 of the hard parts, with alternatives and the choice made)
7. Bottlenecks, failure modes and trade-offs
8. Extensions / follow-up questions an interviewer might ask

## Validate before you finish

```bash
node /Users/rentalplaza/system-design-course/tools/validate.cjs /Users/rentalplaza/system-design-course/content/<your-file>.js
```
Fix every ERROR and re-run until it prints `OK`. Warnings about length should also be addressed.
