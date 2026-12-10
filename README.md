# System Design Course

A free, complete system design course as a static website: 15 modules, 93 lessons (including 18 full
case studies, about 25 hours of reading), each with diagrams, worked examples, code, key takeaways and a quiz.

- **No backend, no database, no sign-in.** Progress (completed lessons, quiz scores, notes, bookmarks,
  daily activity) is stored in the reader's own browser via `localStorage`.
- Readers can **export/import** their progress as a code or JSON file from *My progress* to move between devices.
- Works offline: just open `index.html` in a browser (no server needed).

## Run locally

```bash
open index.html            # macOS — or double-click it
# or serve it
python3 -m http.server 8080   # then visit http://localhost:8080
```

## Publish for anyone to read (all free, all static)

- **GitHub Pages:** push this folder to a repo → Settings → Pages → deploy from branch `main` / root.
- **Netlify:** drag-and-drop this folder at app.netlify.com/drop.
- **Vercel:** `npx vercel deploy` from this folder (framework: "Other", no build command).
- **Cloudflare Pages:** create a project, upload the folder, no build command.

## Structure

```
index.html            app shell (loads content files, then assets/app.js)
assets/style.css      styles (light + dark)
assets/app.js         router, map, lessons, quizzes, notes, search, progress
content/NN-*.js       one file per module: window.SD_MODULES.push({...})
tools/CONTENT_SPEC.md how lesson content is written
tools/OUTLINE.md      the full course outline
tools/validate.js     content validator: node tools/validate.js content/*.js
```

## Adding or editing lessons

Edit the module's file in `content/` following `tools/CONTENT_SPEC.md`, then run
`node tools/validate.js content/*.js`. Keep lesson `id`s stable: progress is keyed by them.
To add a module, create a new `content/NN-name.js` and add a `<script>` tag for it in `index.html`.
