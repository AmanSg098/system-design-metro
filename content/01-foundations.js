window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "foundations",
  order: 1,
  title: "Foundations",
  tagline: "The vocabulary, the building blocks and the arithmetic every system design starts from: requirements, estimation, performance and the life of a request.",
  lessons: [
    {
      id: "fnd-what-is-system-design",
      title: "What system design is (and how one server becomes millions of users)",
      minutes: 14,
      level: "Beginner",
      summary: "System design is choosing and connecting components under constraints; we evolve a single-server app into a sharded, cached, globally served system one bottleneck at a time.",
      body: `
<p>Writing a function that works is programming. Deciding <em>where</em> that function runs, what it talks to, how its data is stored, what happens when the machine it runs on dies, and how all of that behaves when ten thousand people call it at once — that is <strong>system design</strong>. It is the discipline of choosing components, connecting them, and making explicit trade-offs so that a system meets its requirements (functional and non-functional) at an acceptable cost.</p>
<p>Almost every production outage, surprise cloud bill and "we need to rewrite this" moment traces back to a design decision made without enough thought about load, failure or growth. That is why companies interview for it, and why it is worth learning properly even if you never sit an interview.</p>

<h3>The building blocks are few; the combinations are endless</h3>
<p>Large systems look intimidating, but they are assembled from a short list of components. Learn what each one is <em>for</em> and what it costs, and most architectures become readable.</p>
<table>
<thead><tr><th>Component</th><th>What it does</th><th>Typical trade-off</th><th>Covered in</th></tr></thead>
<tbody>
<tr><td>Client</td><td>Browser, mobile app or another service that initiates requests</td><td>You do not control it: old versions, flaky networks</td><td>Networking &amp; APIs</td></tr>
<tr><td>Server (app tier)</td><td>Runs business logic, speaks HTTP/gRPC</td><td>Stateful servers are easy to write, hard to scale</td><td>Scaling the web tier</td></tr>
<tr><td>Database</td><td>Durable source of truth for data</td><td>Consistency and query power vs. scale and latency</td><td>Databases &amp; storage</td></tr>
<tr><td>Cache</td><td>Keeps hot data in memory for fast reads</td><td>Speed vs. staleness and invalidation complexity</td><td>Caching</td></tr>
<tr><td>Queue / log</td><td>Decouples producers from consumers; absorbs bursts</td><td>Resilience vs. eventual (not immediate) processing</td><td>Messaging &amp; event-driven systems</td></tr>
<tr><td>CDN</td><td>Serves static and cacheable content from edge locations near users</td><td>Latency and offload vs. cache invalidation and cost</td><td>Scaling the web tier</td></tr>
<tr><td>Load balancer</td><td>Spreads requests across servers, removes dead ones</td><td>Another hop and another thing to make redundant</td><td>Scaling the web tier</td></tr>
</tbody>
</table>

<h3>Everything is a trade-off</h3>
<p>There is no "best" architecture, only architectures that fit a set of requirements. Adding a cache makes reads faster but introduces stale data. Replicating a database improves availability but makes writes slower or reads potentially out of date. Splitting into microservices lets teams deploy independently but turns function calls into network calls that can fail. A good designer can always answer two questions about any component they add: <strong>what problem does this solve</strong>, and <strong>what new problem does it create</strong>?</p>

<h3>Scaling from 1 user to millions, one bottleneck at a time</h3>
<p>The clearest way to see the building blocks in action is to grow a system. Imagine a photo-sharing web app. At each stage we fix the bottleneck that hurts most and accept a new set of trade-offs. Real companies (Instagram, Twitter, Shopify) followed recognisably similar paths.</p>

<h4>Stage 1: a single server</h4>
<pre class="diagram">
  ┌──────────┐   DNS lookup    ┌─────────┐
  │  Users   │ ──────────────▶ │   DNS   │
  └────┬─────┘                 └─────────┘
       │ HTTP
       ▼
  ┌──────────────────────────────┐
  │ One server                   │
  │  web app + database + files  │
  └──────────────────────────────┘
</pre>
<p class="caption">Stage 1: everything on one machine. Simple, cheap, and a single point of failure.</p>
<p>A single virtual machine with, say, 4 vCPUs and 16 GB RAM runs the web app, a PostgreSQL instance and stores uploaded images on local disk. This is the right design for a prototype: one thing to deploy, one thing to monitor. Its problems are that app and database fight over the same CPU and memory, and if the machine dies, everything is gone.</p>

<h4>Stage 2: separate the database</h4>
<p>Move the database to its own machine. Now each tier can be sized independently (databases want RAM and fast disks; app servers want CPU), and you can upgrade one without touching the other. This is the first appearance of <strong>tiers</strong>.</p>

<h4>Stage 3: a load balancer and several app servers</h4>
<p>When one app server cannot handle the traffic, you can buy a bigger one (<strong>vertical scaling</strong>) — which works surprisingly far but has a ceiling and no redundancy — or add more of them behind a load balancer (<strong>horizontal scaling</strong>). Users now hit the load balancer's address; it forwards each request to a healthy server. Losing one app server is no longer an outage.</p>

<h4>Stage 4: database replicas</h4>
<p>Most consumer apps are read-heavy (often 10:1 to 100:1 reads to writes). Add <strong>read replicas</strong>: one primary takes all writes and streams changes to replicas that serve reads. If the primary fails, a replica can be promoted. The new problem: <strong>replication lag</strong> — a user may post a photo and not see it on their next page load if that read hits a lagging replica.</p>

<h4>Stage 5: a cache</h4>
<p>Even replicas are slow compared to memory: a typical indexed database read takes about 1–5 ms over the network, while a Redis or Memcached lookup takes well under 1 ms. Put a cache in front of the database for hot data such as user profiles and feed pages. A 90% cache hit rate cuts database read load by 10x. The new problems: invalidation and stale data.</p>

<h4>Stage 6: a CDN for static content</h4>
<p>Images, video, JavaScript and CSS are the bulk of bytes served. Move them to object storage (such as S3) and serve them through a CDN whose edge servers sit close to users. A user in Sydney fetching an image from a Virginia data center pays roughly 200 ms of round trip; from a Sydney edge node, perhaps 10–20 ms.</p>

<h4>Stage 7: a stateless web tier</h4>
<p>If app servers keep session data in local memory, a user must keep hitting the same server ("sticky sessions"), which breaks when that server dies and makes autoscaling awkward. Move session state into a shared store (Redis, the database, or a signed token held by the client). Now any server can handle any request, and you can add or remove servers freely.</p>

<h4>Stage 8: sharding the database</h4>
<p>Eventually the primary database cannot absorb all <em>writes</em>, or the data no longer fits on one machine. Split the data into <strong>shards</strong> by a key (for example, <code>user_id</code>), each shard holding a subset of users with its own primary and replicas. This is powerful and painful: cross-shard queries and transactions become hard, and choosing a bad shard key creates hot spots.</p>

<pre class="diagram">
                    ┌─────────┐        ┌──────────────┐
   Users ──────────▶│   DNS   │        │ CDN edges    │◀── images,
     │              └─────────┘        │ (static)     │    JS, CSS
     │  dynamic requests               └──────▲───────┘
     ▼                                        │ origin
┌───────────────┐                     ┌───────┴──────┐
│ Load balancer │                     │ Object store │
└───────┬───────┘                     └──────────────┘
   ┌────┼──────────┐
   ▼    ▼          ▼
┌─────┐┌─────┐  ┌─────┐   stateless app servers
│ App ││ App │..│ App │──────────────┐
└──┬──┘└──┬──┘  └──┬──┘              ▼
   └──────┼────────┘           ┌───────────┐
          │  cache miss        │  Cache    │ sessions, hot data
          ▼                    └───────────┘
 ┌─────────────────┐ ┌─────────────────┐
 │ Shard 1 (users  │ │ Shard 2 (users  │  each: 1 primary
 │  A..M) P + R R  │ │  N..Z) P + R R  │  + read replicas
 └─────────────────┘ └─────────────────┘
</pre>
<p class="caption">Stage 8: CDN for static bytes, stateless app tier behind a load balancer, shared cache, sharded and replicated database.</p>
<p>Beyond this point the next steps are usually <strong>asynchronous processing</strong> (queues for thumbnailing, notifications and fan-out), <strong>multiple data centers or regions</strong> for disaster tolerance and lower global latency, and <strong>splitting the monolith into services</strong> along team boundaries. Each has its own module in this course.</p>

<div class="callout example">
<p><strong>Worked example:</strong> suppose our app has 2 million daily active users, each making about 50 requests a day. That is 100 million requests a day, or about 1,200 per second on average and perhaps 3,000–4,000 at peak. A single well-written app server handles a few hundred to a few thousand simple requests per second, so we need several servers behind a load balancer (stage 3). If 95% of requests are reads and the cache hit rate is 90%, the database sees about 3,500 × 0.95 × 0.1 ≈ 330 reads/s plus about 175 writes/s — comfortable for one primary with a replica or two. Sharding (stage 8) is not yet needed. Doing this arithmetic stops you from over-engineering.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not draw the stage-8 diagram in minute one. Start with the simplest design that satisfies the requirements, then say "this breaks at about N requests per second because of X, so next I would add Y." Showing <em>why</em> each component appears is the signal interviewers look for.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> premature distribution. A single PostgreSQL primary on modern hardware can handle tens of thousands of simple transactions per second and terabytes of data. Many teams shard or adopt microservices years before they need to and pay the complexity tax the whole time.</p>
</div>
`,
      takeaways: [
        "System design means choosing components, connecting them and stating the trade-offs explicitly against requirements.",
        "Clients, app servers, databases, caches, queues, CDNs and load balancers are the core building blocks; know what each solves and what it costs.",
        "Scale by removing the current bottleneck: separate the DB, add a load balancer, add replicas, cache, CDN, make the tier stateless, and only then shard.",
        "Every addition creates a new problem: replicas bring lag, caches bring staleness, shards bring cross-shard queries.",
        "Back-of-the-envelope numbers tell you which stage you actually need, which prevents over-engineering."
      ],
      quiz: [
        { q: "Why is making the web tier stateless important before autoscaling?", options: ["Stateless servers use less CPU", "Any server can then handle any request, so servers can be added or removed without losing sessions", "It removes the need for a load balancer", "It makes database queries faster"], answer: 1, explain: "With session state in a shared store or token, no request depends on a specific server. Stateless servers do not use less CPU, and you still need a load balancer to spread traffic." },
        { q: "An app is read-heavy and the primary database CPU is saturated by SELECT queries. Which step addresses this most directly?", options: ["Shard the database by user_id", "Add a CDN", "Add read replicas and a cache in front of the database", "Move to microservices"], answer: 2, explain: "Read load is relieved by replicas and caching. Sharding is mainly for write throughput or data size and adds much more complexity; a CDN helps static content, not database reads." },
        { q: "What new problem do read replicas introduce?", options: ["Replication lag can make users read stale data", "Writes can no longer be made", "Static files cannot be served", "Load balancers stop working"], answer: 0, explain: "Asynchronous replication means a replica may be behind the primary, so a read right after a write can miss it (the read-your-writes problem)." },
        { q: "Which statement about vertical scaling is most accurate?", options: ["It is never a good idea", "It removes single points of failure", "It requires sharding", "It is simple and often goes far, but has a hardware ceiling and no redundancy on its own"], answer: 3, explain: "Buying a bigger machine is often the cheapest first move. It does not add redundancy and eventually hits the largest available instance size." }
      ],
      reading: ["System Design Interview (Alex Xu), vol. 1, ch. 1: Scale from zero to millions of users", "Designing Data-Intensive Applications (Kleppmann), ch. 1: Reliable, Scalable, and Maintainable Applications"]
    },
    {
      id: "fnd-requirements",
      title: "Requirements: functional, non-functional, and turning vague asks into numbers",
      minutes: 13,
      level: "Beginner",
      summary: "How to separate what a system does from how well it must do it, ask the clarifying questions that matter, and pin non-functional requirements to numbers.",
      body: `
<p>"Design Instagram" is not a specification. It could mean a weekend MVP for a thousand users or a global platform for two billion. The architecture for those two is completely different, so the first job of any design — at work or in an interview — is to turn a vague ask into <strong>requirements</strong> precise enough to make decisions with. Teams that skip this step build the wrong thing very efficiently.</p>

<h3>Functional requirements describe what the system does</h3>
<p>Functional requirements are behaviours a user or another system can observe: "users can upload a photo", "followers see new posts in their feed", "an order can be cancelled within 30 minutes". They usually map to API endpoints or user stories, and they determine the <strong>data model</strong> and the <strong>APIs</strong>.</p>
<p>A useful format is "<em>actor</em> can <em>action</em> <em>object</em> [constraint]": "A user can follow another user; following is one-directional and does not require approval."</p>

<h3>Non-functional requirements describe how well it must do it</h3>
<p>Non-functional requirements (NFRs, sometimes called quality attributes or "-ilities") constrain the architecture far more than the features do. Two systems with identical features but different NFRs look nothing alike.</p>
<table>
<thead><tr><th>Quality</th><th>Question it answers</th><th>How to make it a number</th></tr></thead>
<tbody>
<tr><td>Scalability</td><td>How much load must it handle, and how will that grow?</td><td>DAU, peak QPS, data growth per year, e.g. "10x in 2 years"</td></tr>
<tr><td>Availability</td><td>What fraction of the time must it work?</td><td>SLO such as 99.9% (about 8.8 hours of downtime per year)</td></tr>
<tr><td>Latency</td><td>How fast must responses be?</td><td>Percentiles: "p99 feed load under 300 ms"</td></tr>
<tr><td>Consistency</td><td>Must every reader see the latest write?</td><td>"Strong for balances; eventual within 5 s for like counts"</td></tr>
<tr><td>Durability</td><td>Can we ever lose acknowledged data?</td><td>"Zero loss of uploaded photos"; RPO = 0 or RPO = 5 min</td></tr>
<tr><td>Cost</td><td>What may we spend?</td><td>Monthly budget, cost per user or per request</td></tr>
<tr><td>Security &amp; privacy</td><td>Who may see or change what? Which laws apply?</td><td>AuthN/AuthZ model, encryption, GDPR data residency</td></tr>
<tr><td>Maintainability</td><td>How easily can teams change and operate it?</td><td>Deploy frequency, team count, time to onboard</td></tr>
</tbody>
</table>
<p>NFRs pull against each other. Strong consistency across regions costs latency (see the CAP and PACELC lesson in <em>Distributed systems fundamentals</em>). Five nines of availability costs money and engineering time. Your job is to find out which ones matter most for <em>this</em> product and say so explicitly.</p>

<h3>Asking clarifying questions that change the design</h3>
<p>Good clarifying questions are the ones whose answers would change your architecture. "What colour is the button?" does not; "can a post be edited after publishing?" might (it affects caching and fan-out). A compact checklist:</p>
<ul>
<li><strong>Users and scale:</strong> who uses it, how many daily active users, how fast is it growing, where in the world are they?</li>
<li><strong>Core features:</strong> which 2–4 features are in scope for this design? Which can we explicitly skip?</li>
<li><strong>Read/write pattern:</strong> read-heavy or write-heavy? Are there bursts (a celebrity post, a ticket sale, Black Friday)?</li>
<li><strong>Data:</strong> how big is each item, how long do we keep it, can it be deleted?</li>
<li><strong>Latency and consistency:</strong> what must feel instant? Where is stale data acceptable and for how long?</li>
<li><strong>Availability and durability:</strong> what is the cost of an outage or of losing data?</li>
<li><strong>Constraints:</strong> existing tech stack, regulations, budget, team size, deadline.</li>
</ul>

<h3>Turning vague words into numbers</h3>
<p>Stakeholders speak in adjectives: "fast", "always up", "lots of users". Translate each into a number, propose one yourself if nobody gives you one, and write it down.</p>
<pre class="diagram">
 Vague ask              Clarify                Quantify
┌──────────────┐     ┌────────────────┐     ┌─────────────────────┐
│ "It must be  │ ──▶ │ Fast for whom? │ ──▶ │ p99 feed load       │
│  fast"       │     │ Which action?  │     │ under 300 ms        │
├──────────────┤     ├────────────────┤     ├─────────────────────┤
│ "Always up"  │ ──▶ │ Which feature? │ ──▶ │ Upload + feed:      │
│              │     │ Cost of outage?│     │ 99.95% monthly SLO  │
├──────────────┤     ├────────────────┤     ├─────────────────────┤
│ "Lots of     │ ──▶ │ DAU? Growth?   │ ──▶ │ 500M DAU, peak 3x   │
│  users"      │     │ Peak vs avg?   │     │ average, +30%/year  │
└──────────────┘     └────────────────┘     └─────────────────────┘
                                                      │
                                                      ▼
                                       estimates → design choices
</pre>
<p class="caption">Each adjective becomes a measurable target that later drives a specific design decision.</p>

<h3>Worked example: requirements for "design Instagram"</h3>
<div class="callout example">
<p><strong>Worked example:</strong> an interviewer says "Design Instagram." A strong candidate spends about five minutes producing something like the following.</p>
</div>
<h4>Functional (in scope)</h4>
<ol>
<li>A user can upload a photo with a caption.</li>
<li>A user can follow and unfollow other users.</li>
<li>A user can view a home feed of recent posts from people they follow, newest or ranked first.</li>
<li>A user can like and comment on a post.</li>
</ol>
<h4>Out of scope (said out loud)</h4>
<p>Stories, Reels/video, direct messages, search, ads, and the ranking model itself. "I'll design the feed so that a ranker can be plugged in, but I won't design the ML."</p>
<h4>Non-functional</h4>
<ul>
<li><strong>Scale:</strong> about 500 million DAU; 100 million photos uploaded per day; each user views the feed about 10 times a day. Read-heavy: roughly 50 feed views per upload.</li>
<li><strong>Latency:</strong> feed p99 under 300 ms server-side; photo display begins within about 1 s on a typical mobile connection.</li>
<li><strong>Availability:</strong> 99.95% for feed and upload. Prefer availability over consistency for the feed: a post appearing in followers' feeds a few seconds late is fine.</li>
<li><strong>Durability:</strong> an acknowledged upload must never be lost (store multiple copies, e.g. object storage with 11 nines of designed durability).</li>
<li><strong>Consistency:</strong> eventual for feeds and like counts; read-your-own-writes for a user's own posts (they must see their upload immediately).</li>
</ul>
<p>Every line above changes the design. "Read-heavy, eventual feed" points to precomputed feeds and heavy caching. "Never lose an upload" points to object storage and acknowledging only after a durable write. "Global users and images" points to a CDN. The full design is the <em>Photo-sharing</em> and <em>News feed</em> case studies.</p>
<p>Many teams capture this as a short written spec before any diagram:</p>
<pre><code data-lang="yaml"># requirements.yaml - photo sharing v1
functional:
  - upload_photo: {max_size_mb: 20, caption_chars: 2200}
  - follow_user: {directional: true, approval: false}
  - home_feed: {page_size: 20, order: "ranked, newest fallback"}
  - like_comment: {}
out_of_scope: [stories, video, dm, search, ads]
non_functional:
  dau: 500_000_000
  uploads_per_day: 100_000_000
  feed_latency_p99_ms: 300
  availability_slo: "99.95% monthly"
  feed_consistency: "eventual, under 10 s"
  own_posts: "read-your-writes"
  upload_durability: "no loss after 201 Created"
</code></pre>

<h3>Managing scope</h3>
<p>Scope is the most important lever you control. A 45-minute interview has time for one solid design of 2–4 core features, not ten shallow ones. At work, the same logic applies to a design doc or a quarter.</p>
<ul>
<li><strong>Prioritise by risk:</strong> pick the features that are architecturally hardest (the feed fan-out), not the easiest (editing a bio).</li>
<li><strong>Park, do not ignore:</strong> keep a visible "later" list. It shows you thought about it and lets you return if time allows.</li>
<li><strong>Design for extension:</strong> name the seam where an out-of-scope feature would plug in (a ranking service, a search indexer fed by events).</li>
<li><strong>Re-check when the scope changes:</strong> if the interviewer adds "and now video," revisit the NFRs: bandwidth and storage jump by orders of magnitude.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> if the interviewer says "you decide", do not freeze. Propose concrete numbers and assumptions ("I'll assume 500M DAU and 10 feed views per user per day — does that sound reasonable?"). Interviewers reward a candidate who drives decisions and states assumptions.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> listing NFRs as a generic chant ("scalable, available, reliable, fast") without numbers or priorities. Every system wants all of these; the signal is knowing which one wins when they conflict for this product, such as availability over consistency for a feed, but the reverse for a bank ledger.</p>
</div>
`,
      takeaways: [
        "Functional requirements define behaviour and drive APIs and data model; non-functional requirements define quality and drive architecture.",
        "Ask clarifying questions whose answers would change the design: scale, read/write mix, latency, consistency, durability and constraints.",
        "Translate every adjective into a number such as DAU, peak QPS, p99 latency or an availability SLO; propose numbers yourself if none are given.",
        "State which non-functional requirement wins when they conflict, for example availability over consistency for a social feed.",
        "Control scope explicitly: choose 2 to 4 core features, list what is out of scope, and name where it would plug in later."
      ],
      quiz: [
        { q: "Which of these is a non-functional requirement?", options: ["Users can comment on a photo", "Users can unfollow someone", "The home feed must load with p99 under 300 ms", "Users can upload a profile picture"], answer: 2, explain: "Latency targets describe how well the system works, not what it does. The other three are observable behaviours, i.e. functional requirements." },
        { q: "Which clarifying question is most likely to change the architecture of a social feed?", options: ["Is the dominant traffic reads of feeds, and are there celebrity accounts with millions of followers?", "Should timestamps show in 12- or 24-hour format?", "What font does the app use?", "Will the API return JSON or XML?"], answer: 0, explain: "The read/write ratio and follower skew decide between fan-out on write, fan-out on read or a hybrid. Formatting choices do not affect the architecture." },
        { q: "The interviewer says 'make it highly available'. What is the best response?", options: ["Promise 100% uptime", "Propose a concrete target such as 99.95% monthly for upload and feed, and ask whether that fits", "Ignore it and focus on features", "Say availability depends on the cloud provider"], answer: 1, explain: "A number makes the requirement testable and drives redundancy decisions. 100% is not achievable, and deferring to the provider ignores your own design's failure modes." },
        { q: "Why should out-of-scope features be stated out loud rather than silently skipped?", options: ["Interviewers deduct points for any skipped feature", "It allows you to design them later in full", "It is required by the functional requirements", "It shows awareness, sets expectations, and lets you name where they would plug in"], answer: 3, explain: "Explicit scoping demonstrates judgement and avoids the interviewer assuming you forgot. It is about communication, not about designing everything." }
      ],
      reading: ["System Design Interview (Alex Xu), vol. 1, ch. 3: A framework for system design interviews", "Software Requirements (Wiegers and Beatty), chapters on quality attributes", "Site Reliability Engineering (Google), ch. 4: Service Level Objectives"]
    },
    {
      id: "fnd-estimation",
      title: "Back-of-the-envelope estimation",
      minutes: 16,
      level: "Beginner",
      summary: "The reference numbers and formulas for estimating QPS, storage, bandwidth and cache size in minutes, with a full worked example for a Twitter-like service.",
      body: `
<p>Before you choose a database or decide whether you need sharding, you need to know roughly how big the problem is. Is it 50 requests per second or 500,000? 2 GB of data or 2 PB? These differ by four or five orders of magnitude, and the right architecture differs just as much. <strong>Back-of-the-envelope estimation</strong> is the skill of getting within a factor of two to ten of the true answer in a few minutes, using a small set of memorised numbers and simple arithmetic.</p>
<p>The goal is not precision. The goal is to find out which resource dominates (CPU, storage, bandwidth or memory) and whether a simple design survives.</p>

<h3>Powers of two and data sizes</h3>
<table>
<thead><tr><th>Power</th><th>Approx. value</th><th>Name</th><th>Byte unit</th></tr></thead>
<tbody>
<tr><td>2<sup>10</sup></td><td>1 thousand (10<sup>3</sup>)</td><td>Kilo</td><td>1 KB</td></tr>
<tr><td>2<sup>20</sup></td><td>1 million (10<sup>6</sup>)</td><td>Mega</td><td>1 MB</td></tr>
<tr><td>2<sup>30</sup></td><td>1 billion (10<sup>9</sup>)</td><td>Giga</td><td>1 GB</td></tr>
<tr><td>2<sup>40</sup></td><td>1 trillion (10<sup>12</sup>)</td><td>Tera</td><td>1 TB</td></tr>
<tr><td>2<sup>50</sup></td><td>1 quadrillion (10<sup>15</sup>)</td><td>Peta</td><td>1 PB</td></tr>
</tbody>
</table>
<p>Handy sizes: an ASCII character is 1 byte (in UTF-8, non-ASCII characters take 2–4); an int is 4 bytes; a long, timestamp or 64-bit ID is 8 bytes; a UUID is 16 bytes. A short text record with metadata is roughly 0.5–1 KB; a compressed phone photo is about 0.2–3 MB; a minute of 1080p video is very roughly 50–100 MB.</p>

<h3>Latency numbers every programmer should know</h3>
<p>These figures were popularised by Jeff Dean and Peter Norvig. Hardware has improved since, so treat them as orders of magnitude, not benchmarks. What matters is the ratios.</p>
<table>
<thead><tr><th>Operation</th><th>Approx. time</th><th>Intuition</th></tr></thead>
<tbody>
<tr><td>L1 cache reference</td><td>0.5 ns</td><td>Essentially free</td></tr>
<tr><td>Branch mispredict</td><td>5 ns</td><td></td></tr>
<tr><td>L2 cache reference</td><td>7 ns</td><td></td></tr>
<tr><td>Main memory reference</td><td>100 ns</td><td>200x L1</td></tr>
<tr><td>Compress 1 KB with a fast compressor</td><td>about 3–10 µs</td><td></td></tr>
<tr><td>Send 1 KB over a 1 Gbps network</td><td>10 µs</td><td></td></tr>
<tr><td>Random 4 KB read from SSD</td><td>about 20–150 µs</td><td>NVMe at the low end</td></tr>
<tr><td>Read 1 MB sequentially from memory</td><td>about 50–250 µs</td><td>250 µs is the classic figure; modern DRAM is faster</td></tr>
<tr><td>Round trip within a data center</td><td>500 µs</td><td>0.5 ms</td></tr>
<tr><td>Read 1 MB sequentially from SSD</td><td>about 0.2–2 ms</td><td>NVMe at the low end, SATA at the high end</td></tr>
<tr><td>HDD disk seek</td><td>10 ms</td><td>Why random IO on spinning disks hurts</td></tr>
<tr><td>Read 1 MB sequentially from HDD</td><td>about 5–20 ms</td><td>Older tables say 20–30 ms; modern drives stream about 200 MB/s</td></tr>
<tr><td>Packet round trip California → Netherlands → California</td><td>150 ms</td><td>Bounded by the speed of light in fibre</td></tr>
</tbody>
</table>
<p>Lessons from the table: a memory reference is thousands of times faster than a datacenter round trip; sequential reads beat random reads; avoid cross-continent round trips on the critical path; compress before sending over the network when bandwidth is the bottleneck.</p>

<h3>Availability nines</h3>
<table>
<thead><tr><th>Availability</th><th>Downtime per year</th><th>Per month (30 d)</th><th>Per day</th></tr></thead>
<tbody>
<tr><td>99% (two nines)</td><td>3.65 days</td><td>7.2 hours</td><td>14.4 min</td></tr>
<tr><td>99.9% (three nines)</td><td>8.76 hours</td><td>43.2 min</td><td>1.44 min</td></tr>
<tr><td>99.95%</td><td>4.38 hours</td><td>21.6 min</td><td>43 s</td></tr>
<tr><td>99.99% (four nines)</td><td>52.6 min</td><td>4.3 min</td><td>8.6 s</td></tr>
<tr><td>99.999% (five nines)</td><td>5.26 min</td><td>26 s</td><td>0.86 s</td></tr>
</tbody>
</table>
<p>Components in series multiply: two services each at 99.9% give 0.999 × 0.999 ≈ 99.8%. Redundant components in parallel help: two independent replicas each at 99% give 1 − 0.01<sup>2</sup> = 99.99% (if failures really are independent, which they often are not). The <em>Reliability &amp; operations</em> module covers SLOs in depth.</p>

<h3>Shortcuts that make mental arithmetic easy</h3>
<ul>
<li><strong>1 day = 86,400 s ≈ 10<sup>5</sup> s.</strong> This overstates the divisor by about 16%, so results come out about 14% low — well within estimation error.</li>
<li>1 month ≈ 2.5 × 10<sup>6</sup> s; 1 year ≈ 3 × 10<sup>7</sup> s.</li>
<li>1 million requests/day ≈ 12 per second. 1 billion/day ≈ 12,000 per second.</li>
<li>Work in powers of ten: 300M × 2 KB = 3 × 10<sup>8</sup> × 2 × 10<sup>3</sup> = 6 × 10<sup>11</sup> bytes = 600 GB.</li>
<li>1 Gbps ≈ 125 MB/s. Network speeds are quoted in <em>bits</em>, storage in <em>bytes</em>.</li>
</ul>

<h3>The core formulas</h3>
<pre class="diagram">
 DAU × actions/user/day ──▶ requests/day ──÷10^5──▶ avg QPS
                                                       │ × peak
                                                       ▼   factor
                                                   peak QPS ──▶ servers
                                                       │
                                              × payload size
                                                       ▼
                                                  bandwidth

 writes/day × bytes/item ──▶ storage/day × 365 × years × replicas
                                                       ▼
                                                 total storage

 daily read bytes × hot fraction (e.g. 20%) ──▶ cache memory
</pre>
<p class="caption">The estimation pipeline: traffic first, then storage, bandwidth and cache, each derived from a few inputs.</p>
<ul>
<li><strong>Average QPS</strong> = DAU × requests per user per day ÷ 86,400.</li>
<li><strong>Peak QPS</strong> = average × peak factor. Daily peaks are commonly 2–3x average; events (sales, sports finals, New Year) can be 10x or more.</li>
<li><strong>Storage</strong> = new items per day × size per item × retention days × replication factor (often 3), plus room for indexes.</li>
<li><strong>Bandwidth</strong> = QPS × average payload size, separately for ingress (uploads) and egress (downloads).</li>
<li><strong>Cache memory</strong> = the working set. A common heuristic is the 80/20 rule: cache the hottest 20% of a day's read data.</li>
<li><strong>Servers</strong> = peak QPS ÷ sustainable QPS per server, plus headroom (aim to run at 50–70% utilisation).</li>
</ul>

<h3>Worked example: a Twitter-like service</h3>
<div class="callout example">
<p><strong>Worked example:</strong> assumptions — 300M DAU; each user posts 2 tweets a day and loads their home timeline 20 times a day; each load shows 20 tweets; 10% of tweets carry one image averaging 500 KB; a tweet record with metadata is about 1 KB; keep data 5 years; replication factor 3.</p>
</div>
<h4>Traffic</h4>
<ul>
<li>Writes: 300M × 2 = 600M tweets/day ÷ 10<sup>5</sup> ≈ <strong>6,000 tweets/s</strong> average; with a 3x peak factor, about <strong>18,000/s</strong>.</li>
<li>Timeline reads: 300M × 20 = 6B loads/day ÷ 10<sup>5</sup> ≈ <strong>60,000 QPS</strong> average, about <strong>180,000 QPS</strong> at peak. Read:write ≈ 10:1 by request, and 200:1 by tweets touched (each load shows 20).</li>
</ul>
<h4>Storage</h4>
<ul>
<li>Text: 600M × 1 KB = 600 GB/day ≈ 220 TB/year ≈ 1.1 PB over 5 years; × 3 replicas ≈ <strong>3.3 PB</strong>.</li>
<li>Media: 60M images/day × 500 KB = 30 TB/day ≈ 11 PB/year ≈ <strong>55 PB over 5 years</strong> before replication. Media dominates storage by more than 10x, so it belongs in object storage, not the database.</li>
</ul>
<h4>Bandwidth</h4>
<ul>
<li>Media ingress: 30 TB/day ÷ 10<sup>5</sup> s = 300 MB/s ≈ 2.4 Gbps.</li>
<li>Timeline egress (text): 6B loads × 20 tweets × 1 KB = 120 TB/day ≈ 1.2 GB/s ≈ 10 Gbps.</li>
<li>Media egress: if each load displays about 2 images (10% of 20), 6B × 2 × 500 KB = 6 PB/day ≈ 60 GB/s ≈ 480 Gbps. This is why media is served from a CDN with resized thumbnails.</li>
</ul>
<h4>Cache and servers</h4>
<ul>
<li>Precomputed timelines: 300M users × 200 tweet IDs × 8 bytes ≈ 480 GB. Hot tweet bodies: 20% of today's 600 GB ≈ 120 GB. Total about 600 GB — roughly 10 cache nodes with 64 GB usable each, or 20–30 with replication.</li>
<li>App servers: 180,000 peak QPS ÷ about 1,000 QPS per server ≈ 180 servers, so plan for about 250–300 with headroom.</li>
</ul>
<p>Conclusions that drive the design: reads dominate, so precompute timelines and cache aggressively; media dominates bytes, so use object storage and a CDN; 18,000 writes/s of small records will need a partitioned store over five years. The <em>News feed</em> case study builds this out.</p>

<pre><code data-lang="python"># Quick estimator: keep assumptions explicit and in one place
DAY = 86_400
dau, posts, loads, per_load = 300e6, 2, 20, 20
rec_kb, media_frac, media_kb = 1, 0.10, 500
years, replicas, peak = 5, 3, 3

write_qps = dau * posts / DAY
read_qps = dau * loads / DAY
text_tb_day = dau * posts * rec_kb / 1e9
media_tb_day = dau * posts * media_frac * media_kb / 1e9

print(f"writes {write_qps:,.0f}/s avg, {write_qps*peak:,.0f}/s peak")
print(f"reads  {read_qps:,.0f}/s avg, {read_qps*peak:,.0f}/s peak")
print(f"text  {text_tb_day*365*years*replicas/1e3:.1f} PB total")
print(f"media {media_tb_day*365*years/1e3:.0f} PB before replication")
</code></pre>

<h3>Common mistakes</h3>
<ul>
<li><strong>Bits vs bytes.</strong> A 10 Gbps link moves about 1.25 GB/s, not 10 GB/s.</li>
<li><strong>Forgetting peak.</strong> Systems are sized for peak, not average.</li>
<li><strong>Forgetting replication, indexes and metadata.</strong> Real storage is often 3–5x the raw payload.</li>
<li><strong>MAU vs DAU confusion.</strong> DAU is often 20–60% of MAU.</li>
<li><strong>False precision.</strong> "69,444.4 QPS" wastes time; "about 70k" is the answer.</li>
<li><strong>Not drawing a conclusion.</strong> Every number should end in a sentence: "so one database primary is enough" or "so we must shard."</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> say your assumptions aloud, round aggressively, write results on the board, and spend no more than about five minutes here. Then use the numbers: "180k QPS of reads tells me we need a cache layer; 55 PB of media tells me object storage plus CDN."</p>
</div>
`,
      takeaways: [
        "Estimation exists to find which resource dominates and whether a simple design survives, not to be precise.",
        "Memorise ratios: memory is about 100 ns, a datacenter round trip about 0.5 ms, an intercontinental round trip about 150 ms.",
        "Use 1 day as roughly 10 to the 5 seconds; 1 million requests per day is about 12 per second.",
        "Size for peak QPS and include replication, indexes and metadata in storage figures.",
        "Each availability nine cuts allowed downtime by 10x: 99.9% is about 8.8 hours a year, 99.99% about 53 minutes.",
        "Always finish an estimate with the design conclusion it implies."
      ],
      quiz: [
        { q: "A service has 50M DAU, each making 40 requests a day. Roughly what is the average QPS?", options: ["About 2,000", "About 20,000", "About 200,000", "About 2 million"], answer: 1, explain: "50M x 40 = 2 billion requests a day; divided by about 100,000 seconds gives about 20,000 QPS. Getting 2,000 or 200,000 means an order-of-magnitude slip." },
        { q: "Which is closest to the round-trip time between California and Europe?", options: ["0.5 ms", "5 ms", "1 second", "150 ms"], answer: 3, explain: "About 150 ms, bounded by the speed of light in fibre. 0.5 ms is a round trip within one data center." },
        { q: "Two services in series are each 99.9% available. What is the combined availability, assuming independent failures?", options: ["About 99.8%", "99.9%", "99.99%", "99.95%"], answer: 0, explain: "Serial dependencies multiply: 0.999 x 0.999 is about 0.998. Redundancy in parallel increases availability; chaining decreases it." },
        { q: "A link is rated at 10 Gbps. About how many gigabytes per second can it carry?", options: ["10 GB/s", "80 GB/s", "1.25 GB/s", "0.1 GB/s"], answer: 2, explain: "Divide bits by 8: 10 Gbps is about 1.25 GB/s. Confusing bits and bytes is one of the most common estimation errors." },
        { q: "In the Twitter-like example, what was the most important design conclusion from the storage estimate?", options: ["Text tweets need a tape archive", "Media dominates storage by over 10x, so it belongs in object storage behind a CDN", "Everything fits on a single database", "Caching is unnecessary"], answer: 1, explain: "About 55 PB of media vs about 1 PB of text means images must live in object storage served via a CDN, not in the primary database." }
      ],
      reading: ["System Design Interview (Alex Xu), vol. 1, ch. 2: Back-of-the-envelope estimation", "Jeff Dean, 'Designs, Lessons and Advice from Building Large Distributed Systems' (LADIS 2009 keynote)", "Site Reliability Engineering (Google), ch. 3: Embracing Risk"]
    },
    {
      id: "fnd-performance-scalability",
      title: "Performance and scalability: latency, throughput, percentiles and queues",
      minutes: 16,
      level: "Intermediate",
      summary: "Latency vs throughput, why averages lie and p99 matters, tail-latency amplification under fan-out, Little's law, Amdahl's law, and why systems fall over near full utilisation.",
      body: `
<p>"The site is slow" can mean every request takes 2 seconds, or that 1 in 100 takes 10 seconds, or that it was fine until 9 a.m. and then collapsed. Each has a different cause and a different fix. This lesson gives you the vocabulary and the few laws that explain how systems behave under load, so you can reason about performance with numbers instead of guesses.</p>

<h3>Latency and throughput are different things</h3>
<ul>
<li><strong>Latency</strong> is how long one operation takes from the caller's point of view (e.g. 120 ms per request). It includes waiting in queues, not just doing work. Strictly, <em>response time</em> is what the client sees; <em>latency</em> sometimes means only the time spent waiting to be handled, but most engineers use the terms interchangeably.</li>
<li><strong>Throughput</strong> is how many operations complete per unit time (e.g. 5,000 requests/s or 400 MB/s).</li>
</ul>
<p>They are related but not inverses. A highway analogy: latency is how long your drive takes; throughput is cars per hour past a point. Adding lanes raises throughput without making any one car faster. Batching raises throughput (fewer round trips, better disk usage) but can raise latency for each item, because items wait for the batch to fill. Kafka producers, database group commit and TCP's Nagle algorithm all make this trade.</p>

<h3>Performance vs scalability</h3>
<p>A system has a <strong>performance</strong> problem if it is slow for a single user. It has a <strong>scalability</strong> problem if it is fast for one user but slow (or failing) under heavy load. A scalable system is one where adding resources yields a roughly proportional increase in capacity. Fixing an N+1 query is a performance fix; making the app tier stateless so you can add servers is a scalability fix. You usually need both.</p>

<h3>Percentiles: why averages lie</h3>
<p>Latency distributions are skewed: most requests are fast, a few are very slow (garbage collection pauses, cache misses, a lock, a retransmitted packet). The mean hides this. Use <strong>percentiles</strong>:</p>
<ul>
<li><strong>p50 (median):</strong> half of requests are faster than this. The "typical" experience.</li>
<li><strong>p95 / p99:</strong> 95% / 99% are faster. The experience of your unlucky users, and often your heaviest users (more data, more items in the cart).</li>
<li><strong>p99.9 and max:</strong> the tail. Matters at scale and for fan-out.</li>
</ul>
<p>Example: 1,000 requests where 990 take 50 ms and 10 take 3,000 ms. The mean is about 80 ms, which looks healthy. The p99 is 50 ms or 3,000 ms depending on exactly where the boundary falls, and p99.5 is clearly 3 s. Amazon has long set internal SLOs on p99.9 precisely because its most valuable customers tended to have the slowest requests.</p>
<p>Percentiles cannot be averaged across servers: the average of ten servers' p99s is not the fleet p99. Aggregate histograms (for example HDR histograms or Prometheus histogram buckets) and compute percentiles from the merged data.</p>

<h3>Tail latency amplification under fan-out</h3>
<p>Modern requests fan out: a search query hits 100 index shards; a page render calls 30 microservices. The response is only as fast as the <em>slowest</em> call. If each backend is slow (above its p99) 1% of the time independently, the probability that a request touching N backends sees at least one slow call is:</p>
<p><code>P(slow) = 1 − 0.99^N</code></p>
<table>
<thead><tr><th>Backends touched (N)</th><th>Chance at least one is above its p99</th></tr></thead>
<tbody>
<tr><td>1</td><td>1%</td></tr>
<tr><td>10</td><td>about 10%</td></tr>
<tr><td>100</td><td>about 63%</td></tr>
<tr><td>1,000</td><td>about 99.996%</td></tr>
</tbody>
</table>
<p>So with 100-way fan-out, most user requests (about 63%) are slower than a single backend's p99: the backend's tail becomes the user's typical experience. This is the core point of Dean and Barroso's paper "The Tail at Scale". Mitigations: <strong>hedged requests</strong> (send a duplicate to another replica if the first has not answered by the p95 time), <strong>tied requests</strong>, reducing fan-out, timeouts with partial results, and attacking tail causes (GC tuning, avoiding head-of-line blocking).</p>

<h3>Little's law: concurrency = arrival rate × time in system</h3>
<p>For any stable system, <strong>L = λ × W</strong>: the average number of items in the system (L) equals the arrival rate (λ) times the average time each spends inside (W). It holds regardless of distribution, which makes it extremely practical.</p>
<div class="callout example">
<p><strong>Worked example:</strong> an API receives 2,000 requests/s and each takes 250 ms on average. L = 2,000 × 0.25 = <strong>500 requests in flight</strong>. With thread-per-request servers allowing 100 concurrent requests each, you need at least 5 servers, more for headroom. Each request makes two database queries of about 4 ms: 4,000 queries/s × 0.004 s = 16 connections busy on average, so a pool of about 30–40 across the fleet covers bursts. If the database slows to 40 ms per query, the same traffic needs 160 connections; pools exhaust and requests queue — this is how a slow dependency becomes an outage upstream.</p>
</div>

<h3>Queueing intuition: latency explodes near 100% utilisation</h3>
<p>When work arrives randomly, queues form even if average capacity exceeds demand. For the simplest queueing model (M/M/1: random arrivals, one server), average time in system is <code>W = S / (1 − ρ)</code>, where S is the service time and ρ is utilisation.</p>
<pre class="diagram">
 latency (multiples of service time S)
  20x │                                        ● ┆
      │                                          ┆
  10x │                                      ●   ┆
      │                                    ●     ┆
   5x │                                  ●       ┆
      │                             ●            ┆
   2x │                      ●                   ┆
   1x │  ●       ●     ●                         ┆
      └──┬───┬───┬───┬───┬───┬───┬───┬───┬───┬──
         0  10  20  30  40  50  60  70  80  90 100
                     utilisation ρ (%)
   ρ=50% → 2x   ρ=80% → 5x   ρ=90% → 10x   ρ=95% → 20x
</pre>
<p class="caption">Latency stays flat at low load, then rises steeply: the last 20% of utilisation costs far more than the first 80%.</p>
<p>With a 10 ms service time: at 50% utilisation average latency is 20 ms; at 90% it is 100 ms; at 95% it is 200 ms. Practical consequences: run CPU-bound services at about 50–70% average utilisation; expect a small traffic increase near saturation to cause a disproportionate latency spike; bound queues and shed load rather than letting them grow without limit (see the resilience lesson in <em>Architecture &amp; resilience patterns</em>).</p>

<h3>Amdahl's law: the serial part caps your speedup</h3>
<p>If a fraction p of the work can be parallelised across N workers, the speedup is <code>1 / ((1 − p) + p / N)</code>. With p = 95%, even infinite workers give at most 20x. In distributed systems, the "serial part" is anything everyone must pass through: a single primary database, a global lock, a leader, one hot partition. Scalability work is largely the hunt for and removal of these serial sections. (Gunther's Universal Scalability Law extends this with a coordination cost that can make throughput actually <em>decrease</em> as you add nodes.)</p>

<pre><code data-lang="python"># Three laws in a few lines
def fanout_slow(n, p_slow=0.01):      # tail amplification
    return 1 - (1 - p_slow) ** n

def littles_L(rate_per_s, latency_s):  # in-flight requests
    return rate_per_s * latency_s

def mm1_latency(service_s, util):      # M/M/1 time in system
    return service_s / (1 - util)

print(round(fanout_slow(100), 2))      # 0.63
print(littles_L(2000, 0.25))           # 500.0
print(round(mm1_latency(0.010, 0.9), 3))  # 0.1 s
</code></pre>

<h3>Finding the bottleneck</h3>
<p>A system's throughput is set by its most constrained resource. Optimising anything else does nothing. A systematic approach:</p>
<ol>
<li><strong>Measure end to end</strong> with distributed tracing: which span dominates p99?</li>
<li><strong>Apply the USE method</strong> (Brendan Gregg) per resource: Utilisation, Saturation (queue length, waiting), Errors — for CPU, memory, disk, network, connection pools and thread pools.</li>
<li><strong>Load test</strong> by increasing traffic until latency bends upward; the first resource to saturate is the bottleneck.</li>
<li><strong>Fix, then re-measure:</strong> the bottleneck moves. Removing a CPU limit often exposes the database next.</li>
</ol>
<table>
<thead><tr><th>Symptom</th><th>Likely bottleneck</th><th>Typical fix</th></tr></thead>
<tbody>
<tr><td>App CPU near 100%, DB idle</td><td>App compute</td><td>Profile hot paths; add servers</td></tr>
<tr><td>App CPU low, latency high, pool waits</td><td>Downstream dependency or pool size</td><td>Cache, index, tune pool, async</td></tr>
<tr><td>DB CPU high on reads</td><td>Read load</td><td>Indexes, replicas, cache</td></tr>
<tr><td>DB IO or lock waits on writes</td><td>Write path, hot rows</td><td>Batch, partition, shard, redesign hot keys</td></tr>
<tr><td>High p99, normal p50</td><td>Tail causes</td><td>GC tuning, hedging, timeouts</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> state latency targets as percentiles ("p99 under 200 ms"), and when you add fan-out, mention tail amplification and a mitigation such as hedged requests or timeouts with partial results. Using Little's law to size a connection pool or worker fleet is an easy way to show depth.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> load testing with a closed loop (each client waits for a response before sending the next) hides queueing, because the test slows down when the system slows down. Real users arrive independently. This "coordinated omission" problem makes many benchmarks look far better than production.</p>
</div>
`,
      takeaways: [
        "Latency is time per operation; throughput is operations per unit time; batching usually trades the first for the second.",
        "Report latency as percentiles; averages hide the slow tail, and percentiles must be computed from merged histograms, not averaged.",
        "Fan-out amplifies tails: with 100 backends each slow 1% of the time, about 63% of requests hit at least one slow call.",
        "Little's law (L = arrival rate x time in system) sizes thread pools, connection pools and fleets.",
        "Queueing latency grows like 1/(1 - utilisation), so keep headroom and bound queues instead of running near 100%.",
        "Throughput is set by the single most constrained resource; measure, fix it, and expect the bottleneck to move."
      ],
      quiz: [
        { q: "A service handles 4,000 requests/s with an average time in system of 50 ms. By Little's law, how many requests are in flight on average?", options: ["80", "200", "800", "20"], answer: 1, explain: "L = 4,000 x 0.05 = 200. Getting 80 or 800 usually comes from a unit slip between milliseconds and seconds." },
        { q: "A request fans out to 50 backends, each independently exceeding its p99 latency 1% of the time. Roughly how often does the request see at least one slow backend?", options: ["About 1%", "About 5%", "About 99%", "About 40%"], answer: 3, explain: "1 - 0.99^50 is about 0.39. Fan-out makes a backend's tail a common user experience." },
        { q: "Using the M/M/1 approximation, a server with a 10 ms service time moves from 80% to 95% utilisation. What happens to average latency?", options: ["It quadruples, from about 50 ms to about 200 ms", "It rises by about 15%", "It stays at 10 ms", "It halves"], answer: 0, explain: "W = S/(1 - utilisation): 10/0.2 = 50 ms and 10/0.05 = 200 ms. Latency grows non-linearly near saturation." },
        { q: "Why is the mean latency of 10 servers' p99 values not the fleet-wide p99?", options: ["It always overstates the p99", "Servers report in different units", "Percentiles are not linear; you must merge the underlying distributions (histograms) first", "Only p50 can be averaged"], answer: 2, explain: "Percentiles of a combined distribution depend on the full distributions and traffic weights. Averaging p50s is also wrong for the same reason." }
      ],
      reading: ["Jeffrey Dean and Luiz Andre Barroso, 'The Tail at Scale' (Communications of the ACM, 2013)", "Designing Data-Intensive Applications (Kleppmann), ch. 1: Describing Performance", "Systems Performance (Brendan Gregg), ch. 2: Methodologies (USE method)"]
    },
    {
      id: "fnd-request-anatomy",
      title: "Anatomy of a request: what happens when you type a URL and press Enter",
      minutes: 15,
      level: "Beginner",
      summary: "An end-to-end walk through DNS, TCP, TLS, CDN, load balancer, app server, cache, database and browser rendering, with a latency budget and a map to the module that covers each hop.",
      body: `
<p>"What happens when you type a URL into the browser and press Enter?" is a classic interview question because it touches every layer of a web system. It is also the best mental map for this course: each hop a request makes is a place where latency is added, where failures happen, and where a design decision lives. Follow one request to <code>https://shop.example.com/products/42</code> from keyboard to pixels.</p>

<pre class="diagram">
 Browser                                                 Module
 ───────                                                 ──────
 1 URL parse, HSTS, browser cache / service worker
 2 DNS: browser → OS → recursive resolver → root
        → .com TLD → authoritative (GeoDNS)            Networking
 3 TCP handshake (SYN, SYN-ACK, ACK)                   Networking
 4 TLS 1.3 handshake, certificate check                Security
      │
      ▼
 ┌─────────────┐ hit                                   Scaling
 │ 5 CDN edge  │──────▶ cached response to browser     (CDN)
 └──────┬──────┘
        │ miss / dynamic
        ▼
 ┌──────────────────┐                                  Scaling
 │ 6 Load balancer /│  TLS termination, WAF,           Security
 │   API gateway    │  auth, rate limit                Architecture
 └──────┬───────────┘
        ▼
 ┌──────────────────┐   ┌──────────┐                   Scaling
 │ 7 App server     │──▶│ 8 Cache  │                   Caching
 └──────┬───────────┘   └──────────┘
        │ miss                ┌──────────┐
        ├────────────────────▶│ 9 DB     │             Databases
        │ async event         └──────────┘
        └──────────────────▶ queue → workers           Messaging
 10 Response: status, headers, compressed body
 11 Browser: parse HTML → DOM/CSSOM → JS → layout → paint
</pre>
<p class="caption">The life of an HTTPS request, with the course module that covers each hop.</p>

<h3>1. The browser checks what it already knows</h3>
<p>The browser parses the URL into scheme (<code>https</code>), host (<code>shop.example.com</code>), path and query. If the domain is on the HSTS preload list, or previously sent a <code>Strict-Transport-Security</code> header, the browser upgrades the request to HTTPS itself and never sends plain HTTP. Then it checks local caches: a service worker might answer offline; the HTTP cache might hold a fresh copy (governed by <code>Cache-Control</code> headers), in which case no network request happens at all. The fastest request is the one you never send.</p>

<h3>2. DNS turns the name into an IP address</h3>
<p>The browser asks its own DNS cache, then the operating system's, then a <strong>recursive resolver</strong> (your ISP's, or a public one such as 8.8.8.8 or 1.1.1.1). On a cold miss the resolver walks the hierarchy: a <strong>root server</strong> points to the <code>.com</code> <strong>TLD servers</strong>, which point to example.com's <strong>authoritative name servers</strong>, which return the record. Each answer carries a TTL that controls how long it may be cached. A cached lookup costs about 0 ms; a cold one can cost 20–100+ ms.</p>
<p>DNS is also a traffic-steering tool. Authoritative servers using <strong>GeoDNS</strong> or latency-based routing can return the address of the nearest CDN edge or region, and failover records can remove an unhealthy region. Low TTLs (30–60 s) make failover fast but increase lookup traffic. See the DNS lesson in <em>Networking &amp; APIs</em>.</p>

<h3>3. TCP opens a reliable connection</h3>
<p>The three-way handshake (SYN, SYN-ACK, ACK) costs one round trip before any data flows. Across an ocean at 75 ms RTT, that is 75 ms of pure waiting. This is why connection reuse (HTTP keep-alive, HTTP/2 multiplexing, connection pools between services) matters so much, and why HTTP/3 runs over <strong>QUIC</strong> on UDP, combining transport and encryption setup into a single round trip.</p>

<h3>4. TLS establishes encryption and identity</h3>
<p>TLS 1.3 needs one round trip for a new session (TLS 1.2 needed two), and supports 0-RTT resumption for returning clients, with replay caveats. The server presents a <strong>certificate</strong> chained to a trusted certificate authority; the browser verifies the chain and that the certificate covers <code>shop.example.com</code>. Key exchange (typically ECDHE) gives forward secrecy. The <em>Security</em> module covers this in detail.</p>

<h3>5. The CDN edge answers what it can</h3>
<p>Thanks to DNS (or anycast routing), the connection actually terminated at a nearby <strong>CDN edge</strong>, perhaps 10 ms away instead of 75 ms. If the response is cacheable and present (images, scripts, even whole product pages with short TTLs), the edge returns it immediately. On a miss or for dynamic content, the edge forwards the request to the origin over a <strong>pre-warmed, long-lived connection</strong>, so the user's expensive TCP and TLS handshakes happen only on the short hop. CDNs also absorb DDoS traffic and can run a web application firewall.</p>

<h3>6. The load balancer and gateway pick a healthy server</h3>
<p>At the origin, a <strong>load balancer</strong> receives the request. A layer-4 balancer routes by IP and port; a layer-7 balancer understands HTTP and can route by path or header, terminate TLS, and retry. It only sends traffic to instances passing health checks. Often an <strong>API gateway</strong> sits here too, handling authentication, rate limiting and request routing to the right backend service. See <em>Scaling the web tier</em> and the rate-limiting lesson in <em>Architecture &amp; resilience patterns</em>.</p>

<h3>7–9. The application, the cache and the database</h3>
<p>The app server (ideally stateless) routes <code>GET /products/42</code> to a handler, validates the session token, then looks for the product in a <strong>cache</strong> such as Redis (about 0.5 ms within a data center). On a miss it queries the <strong>database</strong>: the query planner uses an index on <code>id</code>, the page is probably in the buffer pool (memory), and the row returns in a few milliseconds. The handler writes the result back to the cache with a TTL. Side effects that need not block the user, such as recording a "product viewed" analytics event, are published to a <strong>queue</strong> and handled asynchronously by workers.</p>
<pre><code data-lang="http">GET /products/42 HTTP/2
Host: shop.example.com
Accept-Encoding: br, gzip
Cookie: session=eyJhbGciOi...

HTTP/2 200
Content-Type: text/html; charset=utf-8
Content-Encoding: br
Cache-Control: public, max-age=60, stale-while-revalidate=300
ETag: "p42-v17"
</code></pre>

<h3>10. The response travels back</h3>
<p>The server serialises HTML or JSON, compresses it (Brotli or gzip often shrink text by 70–90%), and sets headers that control caching downstream: <code>Cache-Control</code> tells the CDN and browser how long to keep it; <code>ETag</code> lets them revalidate cheaply with a 304 Not Modified. The CDN may store the response for the next user.</p>

<h3>11. The browser renders</h3>
<p>The browser parses HTML into the DOM and CSS into the CSSOM, discovers subresources (CSS, JS, images, fonts) and fetches them — over the same HTTP/2 or HTTP/3 connection, mostly from the CDN. JavaScript runs, layout computes geometry, and paint draws pixels. Render-blocking CSS and synchronous scripts delay first paint, which is why front-end performance work focuses on the critical rendering path. A page with 80 subresources is 80 more requests, so caching headers and CDNs matter as much as the backend.</p>

<h3>A latency budget, with and without an edge</h3>
<div class="callout example">
<p><strong>Worked example:</strong> a user in London requests a dynamic page from an origin in Virginia, about 75 ms RTT away. Server processing (cache miss plus DB) takes 40 ms.</p>
</div>
<table>
<thead><tr><th>Step</th><th>Direct to origin</th><th>Via edge 10 ms away</th></tr></thead>
<tbody>
<tr><td>DNS (cold)</td><td>about 30 ms</td><td>about 30 ms</td></tr>
<tr><td>TCP handshake</td><td>75 ms</td><td>10 ms</td></tr>
<tr><td>TLS 1.3 handshake</td><td>75 ms</td><td>10 ms</td></tr>
<tr><td>Request to origin and back</td><td>75 ms</td><td>10 + 75 ms (warm edge-to-origin connection)</td></tr>
<tr><td>Server work</td><td>40 ms</td><td>40 ms</td></tr>
<tr><td><strong>Time to first byte</strong></td><td><strong>about 295 ms</strong></td><td><strong>about 175 ms</strong></td></tr>
<tr><td>If the edge has it cached</td><td>n/a</td><td>about 60 ms (DNS + 3 short RTTs)</td></tr>
</tbody>
</table>
<p>The lesson: for a far-away user, round trips cost more than the server's work. Reducing round trips (connection reuse, TLS 1.3, HTTP/3) and moving work closer (CDN, multi-region) often beats optimising code.</p>

<h3>Where each hop is covered</h3>
<table>
<thead><tr><th>Hop</th><th>Key questions</th><th>Module</th></tr></thead>
<tbody>
<tr><td>DNS, TCP, HTTP, QUIC</td><td>How many round trips? Which protocol?</td><td>Networking &amp; APIs</td></tr>
<tr><td>TLS, auth tokens, WAF</td><td>Who is calling and can they do this?</td><td>Security</td></tr>
<tr><td>CDN, load balancer, gateway, multi-region</td><td>How is traffic spread and kept close to users?</td><td>Scaling the web tier</td></tr>
<tr><td>Cache</td><td>What can be served from memory, and how stale may it be?</td><td>Caching</td></tr>
<tr><td>Database</td><td>How is data modelled, indexed, replicated and partitioned?</td><td>Databases &amp; storage</td></tr>
<tr><td>Queue and workers</td><td>What can happen asynchronously?</td><td>Messaging &amp; event-driven systems</td></tr>
<tr><td>Timeouts, retries, failures at any hop</td><td>What happens when a hop is slow or down?</td><td>Architecture &amp; resilience; Reliability &amp; operations</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> tailor depth to the role. For a backend role, move quickly through the browser and spend time on load balancing, caching, the database and failure handling at each hop. Mentioning concrete costs ("TCP plus TLS 1.3 is two round trips before the first request byte") signals real understanding.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> forgetting that every hop can fail. DNS can return a stale address after a failover, a load balancer can route to a server that passes health checks but cannot reach the database, and a cache outage can stampede the database. Good designs set timeouts and fallbacks per hop.</p>
</div>
`,
      takeaways: [
        "A web request passes through browser caches, DNS, TCP, TLS, a CDN edge, a load balancer or gateway, app servers, caches and databases, then back to the browser renderer.",
        "Each round trip costs real time: TCP plus TLS 1.3 adds two round trips before the first request byte; HTTP/3 over QUIC reduces this.",
        "DNS with TTLs and GeoDNS or anycast is both a lookup and a traffic-steering and failover tool.",
        "CDN edges cut latency by terminating connections near users and reusing warm connections to the origin, even for uncacheable content.",
        "For distant users, round trips often dominate server time, so reducing hops and moving work closer usually beats code optimisation.",
        "Every hop is a failure point that needs timeouts, health checks and fallbacks."
      ],
      quiz: [
        { q: "With TLS 1.3 over TCP, how many network round trips occur before the client can send the first HTTP request bytes on a fresh connection?", options: ["Zero", "Two: one for TCP and one for TLS", "Three", "Four"], answer: 1, explain: "TCP's handshake takes one RTT and a new TLS 1.3 handshake takes one more. TLS 1.2 needed two, giving three in total." },
        { q: "Why does a CDN reduce latency even for dynamic, uncacheable pages?", options: ["It runs the database at the edge", "It compresses the database", "Expensive TCP and TLS handshakes happen over the short user-to-edge hop, and the edge reuses warm connections to the origin", "It skips DNS"], answer: 2, explain: "Handshake round trips are paid on the short hop, and the long hop uses persistent connections. The database stays at the origin." },
        { q: "What controls how long a DNS answer may be cached by resolvers?", options: ["The record's TTL", "The browser's Cache-Control header", "The TLS certificate expiry", "The load balancer health check interval"], answer: 0, explain: "Each DNS record carries a TTL. Cache-Control governs HTTP caching, not DNS." },
        { q: "A London user hits a Virginia origin 75 ms away. Which change most reduces time to first byte for a dynamic page?", options: ["Making the 40 ms handler 10% faster", "Increasing the DNS TTL from 60 s to 300 s on the second request", "Adding more database replicas in Virginia", "Terminating connections at a nearby edge and using warm edge-to-origin connections"], answer: 3, explain: "It removes about two 75 ms round trips. Shaving 4 ms from the handler barely matters, and more replicas do not change network round trips." }
      ],
      reading: ["High Performance Browser Networking (Ilya Grigorik), chapters on TCP, TLS and HTTP/2", "Computer Networking: A Top-Down Approach (Kurose and Ross), ch. 2: Application Layer"]
    }
  ]
});
