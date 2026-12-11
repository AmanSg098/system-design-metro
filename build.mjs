// Static site generator for System Design Metro.
// Reads content/*.js and writes a fully pre-rendered, SEO-friendly site to dist/.
// Usage: node build.mjs        (no dependencies)
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, "dist");
const SITE = (process.env.SITE_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL ? "https://" + process.env.VERCEL_PROJECT_PRODUCTION_URL : "https://system-design-metro.vercel.app")).replace(/\/+$/, "");
const BRAND = "System Design Metro";
const REPO = "https://github.com/AmanSg098/system-design-metro";
const PUBLISHED = "2026-12-10";
// Optional search-engine ownership tags, set as Vercel environment variables.
const VERIFY = [["google-site-verification", process.env.GOOGLE_SITE_VERIFICATION], ["msvalidate.01", process.env.BING_SITE_VERIFICATION]]
  .filter(([, v]) => v).map(([n, v]) => `\n<meta name="${n}" content="${String(v).replace(/[^A-Za-z0-9_\-=]/g, "")}">`).join("");
const pad = (n) => String(n).padStart(2, "0");
const now = new Date();
const TODAY = now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());

/* ---------- slugs (keep stable: they are public URLs) ---------- */
const MOD_SLUG = { foundations: "foundations", networking: "networking", scaling: "scaling", databases: "databases",
  caching: "caching", distributed: "distributed-systems", messaging: "messaging", architecture: "architecture",
  reliability: "reliability", security: "security", data: "data-processing", "cases-web": "case-studies-web",
  "cases-realtime": "case-studies-realtime", "cases-infra": "case-studies-infrastructure", interview: "interview" };
const LESSON_SLUG = {
  "fnd-what-is-system-design": "what-is-system-design", "fnd-requirements": "functional-and-non-functional-requirements",
  "fnd-estimation": "back-of-the-envelope-estimation", "fnd-performance-scalability": "latency-throughput-percentiles",
  "fnd-request-anatomy": "what-happens-when-you-type-a-url",
  "net-tcp-udp": "tcp-vs-udp", "net-dns": "how-dns-works", "net-http": "http-1-2-3-and-tls", "net-realtime": "websockets-sse-long-polling",
  "net-rest": "rest-api-design", "net-rpc-graphql": "grpc-vs-graphql-vs-rest",
  "scl-vertical-horizontal": "vertical-vs-horizontal-scaling", "scl-load-balancing": "load-balancing",
  "scl-proxies-gateway": "reverse-proxy-and-api-gateway", "scl-cdn": "cdn-content-delivery-network",
  "scl-autoscaling": "autoscaling-and-capacity-planning", "scl-multi-region": "multi-region-architecture",
  "db-sql-vs-nosql": "sql-vs-nosql", "db-data-modeling": "data-modeling-normalization", "db-acid-transactions": "acid-transactions-isolation-levels",
  "db-indexing": "database-indexing", "db-storage-engines": "b-tree-vs-lsm-tree", "db-replication": "database-replication",
  "db-partitioning": "database-sharding-partitioning", "db-consistent-hashing": "consistent-hashing", "db-nosql-types": "nosql-database-types",
  "db-object-storage": "object-storage-s3",
  "cch-fundamentals": "caching-fundamentals", "cch-strategies": "caching-strategies", "cch-eviction": "cache-eviction-policies-lru-lfu",
  "cch-invalidation-pitfalls": "cache-invalidation-stampede", "cch-redis-memcached": "redis-vs-memcached",
  "dst-cap-pacelc": "cap-theorem-pacelc", "dst-consistency-models": "consistency-models", "dst-time-clocks": "lamport-vector-clocks",
  "dst-consensus": "raft-paxos-consensus", "dst-quorums": "quorum-reads-writes", "dst-distributed-transactions": "two-phase-commit-distributed-transactions",
  "dst-failure-modes": "failure-detection-split-brain", "dst-idempotency-delivery": "idempotency-exactly-once",
  "msg-queues-basics": "message-queues", "msg-kafka": "kafka-explained", "msg-patterns": "messaging-patterns",
  "msg-event-driven": "event-driven-architecture", "msg-event-sourcing-cqrs": "event-sourcing-cqrs", "msg-outbox-cdc": "transactional-outbox-cdc",
  "msg-saga": "saga-pattern",
  "arc-monolith-microservices": "monolith-vs-microservices", "arc-service-discovery-mesh": "service-discovery-service-mesh",
  "arc-rate-limiting": "rate-limiter-design", "arc-resilience": "circuit-breaker-retries-timeouts",
  "arc-concurrency-locking": "distributed-locks-concurrency-control", "arc-compute-platforms": "containers-kubernetes-serverless",
  "arc-migration-patterns": "strangler-fig-migration-patterns",
  "rel-availability-slos": "availability-sla-slo-sli", "rel-redundancy-failover": "redundancy-and-failover",
  "rel-disaster-recovery": "disaster-recovery-rpo-rto", "rel-observability": "observability-logs-metrics-traces",
  "rel-deployment": "blue-green-canary-deployments", "rel-incidents-chaos": "incident-response-chaos-engineering",
  "sec-authn-authz": "authentication-authorization-oauth-jwt", "sec-encryption": "encryption-hashing-secrets",
  "sec-api-security": "api-security-owasp", "sec-ddos-abuse": "ddos-protection-bot-mitigation", "sec-privacy-multitenancy": "privacy-gdpr-multi-tenancy",
  "dat-batch-stream": "batch-vs-stream-processing", "dat-warehouse-lake": "data-warehouse-vs-data-lake",
  "dat-search": "full-text-search-inverted-index", "dat-probabilistic": "bloom-filter-hyperloglog-count-min-sketch",
  "dat-geospatial": "geohash-quadtree-proximity-search", "dat-merkle-sync": "merkle-trees-checksums", "dat-unique-ids": "unique-id-generation-snowflake",
  "cs-url-shortener": "design-url-shortener", "cs-photo-sharing": "design-instagram", "cs-news-feed": "design-news-feed",
  "cs-typeahead": "design-typeahead-autocomplete", "cs-web-crawler": "design-web-crawler", "cs-notification-system": "design-notification-system",
  "cs-chat": "design-chat-app-whatsapp", "cs-video-streaming": "design-youtube-netflix", "cs-ride-hailing": "design-uber-ride-hailing",
  "cs-collab-editor": "design-google-docs", "cs-leaderboard": "design-leaderboard", "cs-file-sync": "design-dropbox-google-drive",
  "cs-payment-system": "design-payment-system", "cs-ticket-booking": "design-ticketmaster-booking", "cs-kv-store": "design-key-value-store",
  "cs-job-scheduler": "design-distributed-job-scheduler", "cs-metrics-monitoring": "design-metrics-monitoring-system",
  "cs-ad-click-aggregation": "design-ad-click-aggregator",
  "int-framework": "system-design-interview-framework", "int-tradeoffs-cheatsheet": "system-design-tradeoffs-cheat-sheet",
  "int-signals-mistakes": "system-design-interview-mistakes" };
const LINE = { foundations: "red", networking: "red", scaling: "red", databases: "red", caching: "red",
  distributed: "blue", messaging: "blue", architecture: "blue", reliability: "green", security: "green", data: "green",
  "cases-web": "amber", "cases-realtime": "amber", "cases-infra": "amber", interview: "black" };
const LINES = [{ c: "red", name: "Core line" }, { c: "blue", name: "Distributed line" }, { c: "green", name: "Production line" },
  { c: "amber", name: "Case-study line" }, { c: "black", name: "Interview terminus" }];
const SHORT = { foundations: "Foundations", networking: "Networking & APIs", scaling: "Scaling", databases: "Databases",
  caching: "Caching", distributed: "Distributed systems", messaging: "Messaging", architecture: "Architecture",
  reliability: "Reliability", security: "Security", data: "Data processing", "cases-web": "Web products",
  "cases-realtime": "Real-time & media", "cases-infra": "Money & infra", interview: "Interview" };

/* ---------- helpers ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const text = (h) => String(h || "").replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
const slugify = (s) => text(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const clip = (s, n) => { s = String(s).replace(/\s+/g, " ").trim(); if (s.length <= n) return s; const c = s.slice(0, n - 1); return c.slice(0, c.lastIndexOf(" ")).replace(/[,;:.\s]+$/, "") + "…"; };
const jsonld = (o) => '<script type="application/ld+json">' + JSON.stringify(o).replace(/</g, "\\u003c") + "</script>";
const hash = (buf) => crypto.createHash("sha1").update(buf).digest("hex").slice(0, 10);
const write = (rel, data) => { const f = path.join(OUT, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
function gitDate(rel) {
  try { const d = execSync("git log -1 --format=%cs -- " + JSON.stringify(rel), { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); return d || TODAY; }
  catch { return TODAY; }
}

/* ---------- load content ---------- */
const ctx = { window: {} };
const files = fs.readdirSync(path.join(ROOT, "content")).filter((f) => /^\d+.*\.js$/.test(f)).sort();
const fileOf = {};
for (const f of files) {
  const before = (ctx.window.SD_MODULES || []).length;
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "content", f), "utf8"), ctx, { filename: f });
  for (const m of ctx.window.SD_MODULES.slice(before)) fileOf[m.id] = "content/" + f;
}
const byId = new Map();
for (const m of ctx.window.SD_MODULES) {
  if (byId.has(m.id)) byId.get(m.id).lessons.push(...m.lessons); else byId.set(m.id, { ...m, lessons: [...m.lessons] });
}
const MODS = [...byId.values()].sort((a, b) => a.order - b.order);
const LESSONS = [];
for (const [mi, m] of MODS.entries()) {
  m.idx = mi; m.slug = MOD_SLUG[m.id] || slugify(m.title); m.url = "/" + m.slug; m.line = LINE[m.id] || "black";
  m.short = SHORT[m.id] || m.title; m.minutes = 0; m.updated = gitDate(fileOf[m.id]);
  for (const [li, l] of m.lessons.entries()) {
    l.mod = m; l.li = li; l.gi = LESSONS.length; l.slug = LESSON_SLUG[l.id] || slugify(l.title);
    l.url = m.url + "/" + l.slug; m.minutes += l.minutes || 0; LESSONS.push(l);
  }
}
const totalMin = LESSONS.reduce((a, l) => a + l.minutes, 0);
const caseCount = LESSONS.filter((l) => l.id.startsWith("cs-")).length;
const urls = new Set();
for (const u of [...MODS.map((m) => m.url), ...LESSONS.map((l) => l.url)]) { if (urls.has(u)) throw new Error("duplicate url " + u); urls.add(u); }

/* ---------- body transforms ---------- */
const linkNames = [];
for (const m of MODS) for (const n of new Set([m.title, m.short, m.short + " module", m.title + " module"])) linkNames.push([n.toLowerCase(), m.url]);
function transformBody(l) {
  let b = l.body;
  b = b.replace(/<(\/?)h3>/g, "<$1h2>").replace(/<(\/?)h4>/g, "<$1h3>");
  const seen = new Set(); const toc = [];
  b = b.replace(/<h2>([\s\S]*?)<\/h2>/g, (_, inner) => {
    let id = slugify(inner) || "section"; let k = 2; while (seen.has(id)) id = slugify(inner) + "-" + k++;
    seen.add(id); toc.push({ id, t: text(inner) });
    return '<h2 id="' + id + '">' + inner + "</h2>";
  });
  b = b.replace(/<table>/g, '<div class="scroll"><table>').replace(/<\/table>/g, "</table></div>");
  b = b.replace(/<pre><code(?: data-lang="([a-z0-9+#-]+)")?>([\s\S]*?)<\/code><\/pre>/g, (_, lang, code) =>
    '<div class="codewrap">' + (lang ? '<span class="lang">' + lang + "</span>" : "") + "<pre><code" + (lang ? ' data-lang="' + lang + '"' : "") + ">" + code + "</code></pre></div>");
  // link module names that lessons cite in italics, e.g. <em>Caching</em>
  b = b.replace(/<em>([^<]{3,60})<\/em>/g, (all, inner) => {
    const t = text(inner).toLowerCase().replace(/^the /, "");
    const hit = linkNames.find(([n]) => n === t);
    return hit && hit[1] !== l.mod.url ? '<em><a href="' + hit[1] + '">' + inner + "</a></em>" : all;
  });
  return { body: b, toc };
}

/* ---------- assets ---------- */
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const courseData = {
  lines: LINES,
  modules: MODS.map((m) => ({ id: m.id, url: m.url, title: m.title, short: m.short, tagline: m.tagline, line: m.line,
    lessons: m.lessons.map((l) => ({ id: l.id, url: l.url, title: l.title, summary: l.summary, minutes: l.minutes, level: l.level,
      q: (l.quiz || []).length, k: [...text((l.body.match(/<h3>[\s\S]*?<\/h3>/g) || []).join(" | ")).split(" | "), ...(l.takeaways || [])].join(" ").toLowerCase() })) })),
};
const assets = {};
const addAsset = (name, buf) => { write("assets/" + name, buf); assets[name] = "/assets/" + name + "?v=" + hash(buf); };
addAsset("course-data.js", "window.SD=" + JSON.stringify(courseData) + ";");
addAsset("style.css", fs.readFileSync(path.join(ROOT, "assets/style.css")));
addAsset("app.js", fs.readFileSync(path.join(ROOT, "assets/app.js")));
for (const f of ["favicon.svg", "og.png"]) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));

/* ---------- page shell ---------- */
const ORG = { "@type": "Organization", name: BRAND, url: SITE + "/", sameAs: [REPO] };
const COURSE_REF = { "@type": "Course", name: BRAND + ": free system design course", url: SITE + "/" };
function page({ title, description, url, type = "website", page: kind, id = "", body, ld = [], robots = "index,follow", extraHead = "" }) {
  const canon = SITE + (url === "/" ? "/" : url);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${esc(canon)}">
<meta name="theme-color" content="#121417">${VERIFY}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:type" content="${type}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(canon)}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${SITE}/og.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;500;600;700;800&display=swap">
<link rel="stylesheet" href="${assets["style.css"]}">
<script>window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };</script>
<script defer src="/_vercel/insights/script.js"></script>
${extraHead}${ld.map(jsonld).join("\n")}
</head>
<body data-page="${kind}"${id ? ` data-id="${esc(id)}"` : ""}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-in">
    <button class="menu-btn" id="menuBtn" aria-label="Open lesson list" hidden>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 5h14M3 10h14M3 15h14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button>
    <a class="brand" href="/" aria-label="${BRAND}, home">
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true"><path class="ln" d="M4 22 L11 15 H19 L26 8" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><circle class="stn" cx="11" cy="15" r="4" stroke-width="2.5"/><circle class="stn" cx="19" cy="15" r="4" stroke-width="2.5"/></svg>
      <span>${BRAND}</span>
    </a>
    <nav class="nav" aria-label="Main">
      <a href="/"${kind === "home" ? ' aria-current="page"' : ""}>Course map</a>
      <a href="/progress"${kind === "progress" ? ' aria-current="page"' : ""}>My progress</a>
    </nav>
    <div class="search" role="search">
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M11 11l4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
      <input id="q" type="search" placeholder="Search lessons  ( / )" autocomplete="off" aria-label="Search lessons" aria-controls="results">
      <div class="results" id="results" hidden></div>
    </div>
  </div>
</header>
<main id="main">
${body}
</main>
<footer><div>
  <p><strong>${BRAND}</strong> is a free, open system design course: ${LESSONS.length} lessons, ${caseCount} case studies, no sign-in. Your progress, quiz scores, notes and bookmarks are saved only in this browser.</p>
  <p><a href="/">Course map</a> · <a href="/progress">My progress</a> · <a href="${REPO}">Source on GitHub</a> · <a href="${REPO}/blob/main/CORRECTIONS.md">Corrections log</a> · Found a mistake? <a href="${REPO}/issues">Report it</a></p>
</div></footer>
<dialog id="dlg"></dialog>
<div class="toast" id="toast" role="status" hidden></div>
<script src="${assets["course-data.js"]}" defer></script>
<script src="${assets["app.js"]}" defer></script>
</body>
</html>
`;
}
const dot = (m, cls = "") => `<span class="dot ${cls}" style="--c:var(--${m.line})"></span>`;
const crumbLD = (items) => ({ "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([name, url], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + url })) });

/* ---------- home ---------- */
{
  const faqs = [
    ["Is this system design course really free?", `Yes. Every lesson, case study and quiz is free to read with no account, paywall or trial. The source is open on GitHub.`],
    ["Do I need to sign up to track progress?", `No. Completed lessons, quiz scores, notes and bookmarks are stored in your own browser. Use My progress → Export to move them to another device.`],
    ["How long does the course take?", `About ${Math.round(totalMin / 60)} hours of reading across ${MODS.length} modules. Most people finish it in three to six weeks at an hour a day; the case studies are the best place to slow down.`],
    ["Is it good preparation for system design interviews?", `Yes. It covers the concepts interviewers expect (scaling, databases, caching, consistency, messaging), ${caseCount} full case studies written the way you would present them in an interview, and a playbook with a time-boxed framework, a trade-offs cheat sheet and common mistakes.`],
    ["What should I know before starting?", `Basic programming and a rough idea of how web apps talk to databases. The Foundations and Networking modules fill in the rest from first principles.`],
  ];
  const body = `
<section class="hero">
  <div>
    <h1>A free system design course, from the first request to planet scale</h1>
    <p class="lede">${MODS.length} modules, ${LESSONS.length} lessons and ${caseCount} full case studies, about ${Math.round(totalMin / 60)} hours of reading. Every lesson has diagrams, worked examples and a quiz. Ride the line from foundations to the interview; your progress stays in this browser.</p>
  </div>
  <div class="stats" id="stats">
    <div class="stat"><b>0%</b><span>complete</span></div>
    <div class="stat"><b>0 / ${LESSONS.length}</b><span>lessons done</span></div>
    <div class="stat"><b>–</b><span>quiz average</span></div>
    <div class="stat"><b>0</b><span>day streak</span></div>
  </div>
</section>
<div class="map" id="map" aria-label="Course map"></div>
<div class="legend">${LINES.map((L) => `<span><i style="background:var(--${L.c})"></i>${L.name}</span>`).join("")}</div>
<div class="continue" id="continue"><p><small>Start at the beginning · ${esc(MODS[0].title)}</small><strong>${esc(LESSONS[0].title)}</strong></p><a class="btn primary" href="${LESSONS[0].url}">Start the course</a></div>
<h2>Every module and lesson</h2>
<div class="grid">
${MODS.map((m) => `<section class="card" data-mod="${m.id}">
  <div class="hd">${dot(m)}<h3><a href="${m.url}">${esc(m.title)}</a></h3></div>
  <p>${esc(m.tagline)}</p>
  <ol class="mini" style="--c:var(--${m.line})">${m.lessons.map((l) => `<li data-id="${l.id}"><a href="${l.url}">${esc(l.title)}</a></li>`).join("")}</ol>
  <div class="bar" style="--c:var(--${m.line})"><i style="width:0%"></i></div>
  <div class="meta"><span class="mcount">${m.lessons.length} lessons</span><span>${m.minutes >= 60 ? Math.round(m.minutes / 6) / 10 + " h" : m.minutes + " min"}</span></div>
</section>`).join("\n")}
</div>
<section class="about">
  <div>
    <h2>What you will learn</h2>
    <p>System design is how you turn a product idea into software that stays fast, correct and affordable as it grows from one server to millions of users. This course teaches it the way senior engineers actually reason about it: requirements first, numbers second, then building blocks and the trade-offs between them.</p>
    <ul>
      <li><strong>The building blocks:</strong> DNS, HTTP, load balancers, CDNs, SQL and NoSQL databases, indexes, replication, sharding, consistent hashing, caches and message queues.</li>
      <li><strong>Distributed systems you can reason about:</strong> CAP and PACELC, consistency models, clocks, Raft consensus, quorums, idempotency and exactly-once processing.</li>
      <li><strong>Running it in production:</strong> rate limiting, circuit breakers, observability, SLOs, deployments, disaster recovery and security.</li>
      <li><strong>${caseCount} complete case studies:</strong> URL shortener, news feed, chat, YouTube, Uber, Google Docs, Dropbox, payments, ticket booking, a key-value store and more, each with estimates, APIs, data models and deep dives.</li>
    </ul>
  </div>
  <div>
    <h2>Questions</h2>
    ${faqs.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join("\n    ")}
  </div>
</section>`;
  const ld = [
    { "@context": "https://schema.org", "@type": "WebSite", name: BRAND, url: SITE + "/", description: "A free, complete system design course." },
    { "@context": "https://schema.org", "@type": "Course", name: BRAND + ": free system design course",
      description: `A free, complete system design course: ${LESSONS.length} lessons across ${MODS.length} modules covering scalability, databases, caching, distributed systems, messaging, reliability, security and ${caseCount} full system design interview case studies.`,
      url: SITE + "/", provider: ORG, inLanguage: "en", isAccessibleForFree: true, educationalLevel: "Beginner to advanced",
      teaches: ["System design", "Scalability", "Distributed systems", "Database design", "Caching", "System design interviews"],
      offers: { "@type": "Offer", category: "Free", price: 0, priceCurrency: "USD" },
      hasCourseInstance: { "@type": "CourseInstance", courseMode: "Online", courseWorkload: "PT" + Math.round(totalMin / 60) + "H" },
      syllabusSections: MODS.map((m) => ({ "@type": "Syllabus", name: m.title, description: m.tagline, timeRequired: "PT" + m.minutes + "M" })) },
    { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: faqs.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })) },
  ];
  write("index.html", page({ title: "Free System Design Course: " + LESSONS.length + " Lessons & " + caseCount + " Case Studies | " + BRAND,
    description: `Learn system design free: ${LESSONS.length} lessons with diagrams, worked examples and quizzes, plus ${caseCount} interview case studies. No sign-in; track progress in your browser.`,
    url: "/", page: "home", body, ld }));
}

/* ---------- module pages ---------- */
for (const m of MODS) {
  const body = `
<section class="mhead">
  <nav class="crumb" aria-label="Breadcrumb"><a href="/">Course</a><span aria-hidden="true">›</span><span>Module ${m.idx + 1} of ${MODS.length}</span></nav>
  <div class="tag">${dot(m)} ${esc(LINES.find((L) => L.c === m.line).name)}</div>
  <h1>${esc(m.title)}</h1>
  <p class="lede">${esc(m.tagline)}</p>
  <div class="mprog">
    <div class="bar" style="--c:var(--${m.line})"><i style="width:0%"></i></div>
    <p class="saved" id="mstat">${m.lessons.length} lessons · about ${m.minutes >= 60 ? Math.round(m.minutes / 6) / 10 + " hours" : m.minutes + " minutes"}</p>
  </div>
  <div class="tools"><a class="btn primary" id="mgo" href="${m.lessons[0].url}">Start: ${esc(m.lessons[0].title)}</a>${m.idx + 1 < MODS.length ? `<a class="btn" href="${MODS[m.idx + 1].url}">Next module</a>` : ""}</div>
</section>
<ol class="mlist" style="--c:var(--${m.line})">
${m.lessons.map((l) => `<li data-id="${l.id}"><span class="s"></span><a href="${l.url}"><h2>${esc(l.title)}</h2><small>${esc(l.summary)}</small><span class="mm"><span>${esc(l.level)}</span><span>${l.minutes} min</span><span>${(l.quiz || []).length} quiz questions</span><span class="st"></span></span></a></li>`).join("\n")}
</ol>`;
  const ld = [crumbLD([["Course", "/"], [m.title, m.url]]),
    { "@context": "https://schema.org", "@type": "ItemList", name: m.title, description: m.tagline,
      itemListElement: m.lessons.map((l, i) => ({ "@type": "ListItem", position: i + 1, name: l.title, url: SITE + l.url })) }];
  const t = m.title + " – System Design Course";
  write(m.slug + ".html", page({ title: t.length + BRAND.length + 3 <= 70 ? t + " | " + BRAND : t, description: clip(m.tagline + ` ${m.lessons.length} free lessons with diagrams, examples and quizzes.`, 158),
    url: m.url, page: "module", id: m.id, body, ld }));
}

/* ---------- lesson pages ---------- */
for (const l of LESSONS) {
  const m = l.mod, prev = LESSONS[l.gi - 1], next = LESSONS[l.gi + 1];
  const { body: html, toc } = transformBody(l);
  const quiz = l.quiz || [];
  const updated = m.updated;
  const side = `<aside class="side" id="side" aria-label="Lessons in ${esc(m.title)}">
  <p class="side-h">Module ${m.idx + 1}</p><a class="mod-t" href="${m.url}">${esc(m.title)}</a>
  <ol class="stops" style="--c:var(--${m.line})">${m.lessons.map((x) => `<li data-id="${x.id}"><span class="s"></span><a href="${x.url}"${x === l ? ' aria-current="page"' : ""}>${esc(x.title)}</a></li>`).join("")}</ol>
  <div class="others"><p class="side-h">Other modules</p>${MODS.filter((o) => o !== m).map((o) => `<a href="${o.url}" data-mod="${o.id}">${dot(o)}${esc(o.title)}</a>`).join("")}</div>
</aside>`;
  const quizHTML = quiz.length ? `<section class="box quiz" id="quiz"><h2>Check your understanding</h2><form id="qform">${quiz.map((q, i) => `<div class="q"><fieldset><legend>${i + 1}. ${esc(q.q)}</legend>${q.options.map((o, k) => `<label class="opt"><input type="radio" name="q${i}" value="${k}"><span>${esc(o)}</span></label>`).join("")}</fieldset></div>`).join("")}<div class="qfoot"><button type="submit" class="btn primary">Check answers</button><span class="score" id="qscore"></span></div></form></section>` : "";
  const body = `
<div class="with-side">
${side}
<article class="lesson">
  <nav class="crumb" aria-label="Breadcrumb"><a href="/">Course</a><span aria-hidden="true">›</span><a href="${m.url}">${dot(m)} ${esc(m.title)}</a><span aria-hidden="true">›</span><span>Lesson ${l.li + 1} of ${m.lessons.length}</span></nav>
  <h1>${esc(l.title)}</h1>
  <div class="lmeta"><span class="pill">${esc(l.level)}</span><span>${l.minutes} min read</span><span>${quiz.length} quiz questions</span><span>Updated <time datetime="${updated}">${updated}</time></span><span class="sp"><button class="btn small" id="markBtn" type="button" hidden>Bookmark</button></span></div>
  <p class="summary">${esc(l.summary)}</p>
  ${toc.length > 2 ? `<nav class="toc" aria-label="On this page">${toc.map((t) => `<a href="#${t.id}">${esc(t.t)}</a>`).join("")}</nav>` : ""}
  <div class="prose" id="prose">
${html}
  </div>
  <section class="box"><h2>Key takeaways</h2><ul>${(l.takeaways || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>${l.reading && l.reading.length ? `<p class="reading"><strong>Further reading:</strong> ${l.reading.map(esc).join(" · ")}</p>` : ""}</section>
  ${quizHTML}
  <section class="box notesbox" hidden><h2>Your notes</h2><label class="saved" for="notes">Private to this browser. Saved as you type.</label><textarea class="notes" id="notes" placeholder="What clicked, what to revisit, how you would explain it in an interview…"></textarea><div class="saved" id="notesSaved"></div></section>
  <div class="finish" hidden><span class="saved" id="finishNote"></span><button class="btn primary" id="doneBtn" type="button">Mark lesson complete</button></div>
  <nav class="pager" aria-label="Lesson navigation">
    ${prev ? `<a href="${prev.url}" rel="prev"><small>Previous${prev.mod !== m ? " · " + esc(prev.mod.title) : ""}</small><b>${esc(prev.title)}</b></a>` : "<span></span>"}
    ${next ? `<a class="nx" href="${next.url}" rel="next"><small>Next${next.mod !== m ? " · " + esc(next.mod.title) : ""}</small><b>${esc(next.title)}</b></a>` : ""}
  </nav>
</article>
</div>
${quiz.length ? `<script type="application/json" id="qdata">${JSON.stringify(quiz.map((q) => ({ a: q.answer, e: q.explain }))).replace(/</g, "\\u003c")}</script>` : ""}`;
  const isCase = l.id.startsWith("cs-");
  const base = isCase ? l.title + " – System Design Interview" : l.title + " – System Design";
  const title = base.length + BRAND.length + 3 <= 70 ? base + " | " + BRAND : base;
  const ld = [crumbLD([["Course", "/"], [m.title, m.url], [l.title, l.url]]),
    { "@context": "https://schema.org", "@type": ["TechArticle", "LearningResource"], headline: l.title, name: l.title, description: l.summary,
      url: SITE + l.url, mainEntityOfPage: SITE + l.url, image: SITE + "/og.png", inLanguage: "en", isAccessibleForFree: true,
      datePublished: PUBLISHED, dateModified: updated > PUBLISHED ? updated : PUBLISHED, author: ORG, publisher: ORG,
      educationalLevel: l.level, learningResourceType: isCase ? "Case study" : "Lesson", timeRequired: "PT" + l.minutes + "M",
      wordCount: text(l.body).split(" ").length, isPartOf: COURSE_REF, keywords: [m.title, "system design", ...toc.slice(0, 6).map((t) => t.t)].join(", ") }];
  if (quiz.length) ld.push({ "@context": "https://schema.org", "@type": "Quiz", name: l.title + " quiz", about: l.title, educationalLevel: l.level,
    hasPart: quiz.map((q) => ({ "@type": "Question", eduQuestionType: "Multiple choice", name: q.q, text: q.q,
      suggestedAnswer: q.options.filter((_, k) => k !== q.answer).map((o) => ({ "@type": "Answer", text: o })),
      acceptedAnswer: { "@type": "Answer", text: q.options[q.answer], answerExplanation: { "@type": "Comment", text: q.explain } } })) });
  write(l.url.slice(1) + ".html", page({ title, description: clip(l.summary, 158), url: l.url, type: "article", page: "lesson", id: l.id, body, ld,
    extraHead: `<meta property="article:published_time" content="${PUBLISHED}">\n<meta property="article:modified_time" content="${updated > PUBLISHED ? updated : PUBLISHED}">\n` }));
}

/* ---------- progress, 404, robots, sitemap ---------- */
write("progress.html", page({ title: "My progress | " + BRAND, description: "Your lessons, quiz scores, notes and bookmarks, saved in this browser.",
  url: "/progress", page: "progress", robots: "noindex,follow", body: '<div id="app"><p class="loading">Loading your progress…</p></div>' }));
write("404.html", page({ title: "Page not found | " + BRAND, description: "This page is not on the line.", url: "/404", page: "404", robots: "noindex",
  body: `<section class="mhead"><h1>Wrong stop.</h1><p class="lede">This page isn't on the line. Try the search above, or head back to the course map.</p><div class="tools"><a class="btn primary" href="/">Course map</a></div></section>` }));
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /progress\n\nSitemap: ${SITE}/sitemap.xml\n`);
const sm = [["/", TODAY], ...MODS.map((m) => [m.url, m.updated]), ...LESSONS.map((l) => [l.url, l.mod.updated])];
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sm.map(([u, d]) => `  <url><loc>${SITE}${u}</loc><lastmod>${d}</lastmod></url>`).join("\n")}\n</urlset>\n`);
// Legacy hash links from the first version (#lesson-id) are redirected client-side by app.js.
console.log(`Built ${LESSONS.length} lessons, ${MODS.length} modules → dist/ (site: ${SITE})`);
