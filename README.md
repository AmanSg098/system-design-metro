# System Design Metro

**A free, complete system design course.** 15 modules, 93 lessons and 18 full case studies (about 25 hours of
reading), each lesson with diagrams, worked examples, code, key takeaways and a quiz.

- **Free forever, no sign-in, no database.** Progress (completed lessons, quiz scores, notes, bookmarks, daily
  streak) is stored in the reader's own browser via `localStorage`, with export/import to move between devices.
- **Search-engine friendly.** Every lesson is a real, pre-rendered HTML page with its own URL
  (e.g. `/databases/consistent-hashing`), title, description, canonical link, Open Graph tags and
  structured data (Course, TechArticle, BreadcrumbList, Quiz, FAQ). A `sitemap.xml` and `robots.txt` are generated.
- **Fact-checked.** Every module was reviewed against primary sources (RFCs, official docs, papers). See
  [CORRECTIONS.md](CORRECTIONS.md). Found a mistake? Open an issue.

## Develop

```bash
npm run validate   # check content files
npm run dev        # build to dist/ and serve at http://localhost:8080 (clean URLs like Vercel)
npm run build      # build only
```

No dependencies; Node 18+.

## Deploy (Vercel)

Import the repo on vercel.com/new. `vercel.json` already sets the build command (`node build.mjs`), the
output directory (`dist`) and clean URLs, so no settings are needed. Every push to `main` redeploys.

The build reads the production domain from Vercel automatically (`VERCEL_PROJECT_PRODUCTION_URL`) for
canonical URLs and the sitemap. To force a domain (for example a custom one), set `SITE_URL=https://your.domain`.

### Getting found on Google

1. Add the site in **Google Search Console** (search.google.com/search-console) as a URL-prefix property.
   Choose "HTML tag" verification, copy the `content` value, add it in Vercel → Settings → Environment
   Variables as `GOOGLE_SITE_VERIFICATION`, redeploy, then click Verify. (Bing: `BING_SITE_VERIFICATION`.)
2. In Search Console → Sitemaps, submit `sitemap.xml`. Use URL Inspection → Request indexing for the home page.
3. A custom domain (e.g. `systemdesignmetro.com`) ranks and is remembered better than a `*.vercel.app` subdomain.
4. Links from other sites are what move rankings most: share it on Reddit (r/cscareerquestions, r/learnprogramming,
   r/ExperiencedDevs), Hacker News (Show HN), LinkedIn, dev.to, and add it to "awesome system design" lists on GitHub.

## Structure

```
build.mjs             static site generator: content → dist/ (pages, sitemap, robots, structured data)
assets/style.css      styles (light + dark)
assets/app.js         progress tracking, quizzes, notes, bookmarks, search, course map
content/NN-*.js       one file per module: window.SD_MODULES.push({...})
tools/CONTENT_SPEC.md how lesson content is written
tools/OUTLINE.md      the full course outline
tools/validate.cjs    content validator
tools/serve.mjs       local preview server
```

## Editing lessons

Edit the module's file in `content/` following `tools/CONTENT_SPEC.md`, then run `npm run validate`.
Keep lesson `id`s and the slugs in `build.mjs` stable: progress is keyed by ids and public URLs by slugs.
