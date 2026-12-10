window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "interview",
  order: 15,
  title: "The interview playbook",
  tagline: "A repeatable framework, a trade-offs cheat sheet and an honest look at what interviewers evaluate, so you can turn the rest of the course into a strong 45-minute performance.",
  lessons: [
    {
      id: "int-framework",
      title: "A framework for the 45 to 60 minute design interview",
      minutes: 14,
      level: "Intermediate",
      summary: "A four-step structure (requirements, estimates, high-level design, deep dives) plus a wrap-up, with a minute-by-minute budget, what to say at each step, a sample transcript and a checklist.",
      body: `
<p>A system design interview is an open-ended conversation with a clock. Most candidates who do badly do not lack knowledge; they lose control of time. They spend 25 minutes on requirements, or draw boxes for 40 minutes without ever going deep, or dive into database internals before anyone agreed what the system does. A <strong>framework</strong> fixes this. It is not a script; it is a default plan that keeps you moving and guarantees the interviewer sees each of the things they need to grade.</p>

<h3>The shape of a good interview</h3>
<pre class="diagram">
 ┌───────────────┐   ┌────────────┐   ┌───────────────────┐
 │ 1 Clarify     │──▶│ 2 Estimate │──▶│ 3 API, data model │
 │ requirements  │   │ (rough)    │   │ + high-level      │
 │ and scope     │   │            │   │ design            │
 └───────────────┘   └────────────┘   └─────────┬─────────┘
                                                ▼
                    ┌────────────┐    ┌───────────────────┐
                    │ 5 Wrap up  │◀───│ 4 Deep dives and  │
                    │ summary,   │    │ trade-offs,       │
                    │ next steps │    │ failure modes     │
                    └────────────┘    └───────────────────┘
      Breadth first (steps 1-3), then depth (step 4).
</pre>
<p class="caption">Four steps plus a wrap-up: agree on the problem, size it, sketch the whole system, then go deep where it matters.</p>

<h3>Time budget</h3>
<table>
<thead><tr><th>Step</th><th>45-min interview</th><th>60-min interview</th><th>Output on the board</th></tr></thead>
<tbody>
<tr><td>0. Intros</td><td>2–3 min</td><td>2–3 min</td><td>Nothing</td></tr>
<tr><td>1. Requirements and scope</td><td>5 min</td><td>5–7 min</td><td>Functional list, NFRs with numbers, out of scope</td></tr>
<tr><td>2. Estimation</td><td>3–5 min</td><td>5 min</td><td>QPS, peak, storage, bandwidth; one-line conclusions</td></tr>
<tr><td>3. API, data model, high-level design</td><td>10–12 min</td><td>12–15 min</td><td>Endpoints, key tables, box-and-arrow diagram</td></tr>
<tr><td>4. Deep dives and trade-offs</td><td>15 min</td><td>20–22 min</td><td>Detail on 2–3 components; alternatives compared</td></tr>
<tr><td>5. Wrap-up</td><td>2–3 min</td><td>3–5 min</td><td>Summary, bottlenecks, future work</td></tr>
<tr><td>Questions for them</td><td>2 min</td><td>3 min</td><td></td></tr>
</tbody>
</table>
<p>Glance at the clock at the end of each step. If you are at minute 20 with no high-level diagram, cut estimation short and draw.</p>

<h3>Step 1: clarify requirements and scope</h3>
<p>Restate the problem, then ask questions whose answers change the design (see <em>Requirements</em> in the Foundations module). Write down 3–5 functional requirements, the key non-functional ones with numbers, and an explicit out-of-scope list.</p>
<ul>
<li>"Who are the users and roughly how many daily actives?"</li>
<li>"Which features are most important for this session? I'd propose A, B and C, and leave D and E out."</li>
<li>"Is this read-heavy or write-heavy? Any big spikes?"</li>
<li>"Where can we accept stale data, and where must it be strongly consistent?"</li>
</ul>

<h3>Step 2: estimate</h3>
<p>Do quick arithmetic for QPS (average and peak), storage over a few years, bandwidth, and maybe cache size (see <em>Back-of-the-envelope estimation</em>). Then <strong>say what the numbers mean</strong>: "About 100k peak reads per second means a cache tier; 50 writes per second means a single primary database is fine for writes." Some interviewers say "skip estimation" — then skip it gracefully and use rough numbers later when they matter.</p>

<h3>Step 3: API, data model and high-level design</h3>
<p>Define the core API: a handful of endpoints with request and response shapes. This forces precision about what the system does.</p>
<pre><code data-lang="http">POST /v1/urls            {"long_url": "...", "custom_alias": null}
  → 201 {"short_url": "https://sho.rt/aZ3k9Q", "expires_at": null}
GET  /{code}             → 302 Location: https://original.example/...
GET  /v1/urls/{code}/stats → 200 {"clicks": 1832, "by_day": [...]}
</code></pre>
<p>Then the data model: the main entities, their keys, the access patterns, and which kind of store fits (SQL vs key-value vs wide-column) and why. Then draw the high-level diagram: clients, load balancer, services, caches, databases, queues, object store, CDN. Walk through the two or three main flows end to end ("a write goes here, then here; a read goes here"). Keep it simple and correct first; it is fine to say "this is a single database for now, I'll revisit when we discuss scale."</p>

<h3>Step 4: deep dives and trade-offs</h3>
<p>This is where levels are separated. Pick 2–3 of the hardest parts — usually the ones the estimates flagged — and go deep. Let the interviewer steer if they want, but propose candidates yourself: "The interesting parts are generating unique short codes without collisions, and handling 100k redirects per second. Which would you like first?"</p>
<p>For each deep dive: state the problem, give two or three options, compare them on the requirements that matter, choose one, and name its weakness. Cover failure modes: what happens when this cache, node, region or dependency dies? How do you detect it and recover?</p>

<h3>Step 5: wrap up</h3>
<p>Summarise the design in 30 seconds, name the main bottleneck and the next thing you would build or change at 10x scale, and mention operational concerns (monitoring, alerting, rollout). Ending on a clear summary leaves a much stronger impression than running out of time mid-sentence.</p>

<h3>A short sample transcript</h3>
<div class="callout example">
<p><strong>Worked example:</strong> the opening minutes of "Design a URL shortener".</p>
<ul>
<li><strong>Candidate:</strong> "Before designing, let me confirm scope. The core features I'd propose: create a short URL from a long one, redirect a short URL to the original, and optionally custom aliases and expiry. Analytics beyond a click count I'd leave out unless you want it. Does that match?"</li>
<li><strong>Interviewer:</strong> "Yes, include a basic click count."</li>
<li><strong>Candidate:</strong> "What scale should I target? I'll assume 100 million new URLs a month and a read-to-write ratio of about 100 to 1."</li>
<li><strong>Interviewer:</strong> "Sounds reasonable."</li>
<li><strong>Candidate:</strong> "Then writes are 100M divided by about 2.5 million seconds, roughly 40 per second, and redirects about 4,000 per second, maybe 10,000 at peak. Over 5 years that's 6 billion URLs at about 500 bytes each, so around 3 TB. So writes are easy, reads are cache-friendly, and storage fits a single well-provisioned database or a simple key-value store. The hard parts will be generating unique codes and keeping redirect latency low. Let me sketch the API..."</li>
</ul>
</div>
<p>Notice the moves: proposes scope rather than asking open questions, states assumptions and checks them, does arithmetic aloud, and immediately draws conclusions that shape the design. The full design is in the <em>URL shortener</em> case study.</p>

<h3>What to say when you are stuck in a step</h3>
<ul>
<li><strong>Too many options:</strong> "There are two reasonable approaches here; let me pick X because of requirement Y, and note Z as the alternative."</li>
<li><strong>The interviewer is silent:</strong> narrate. Silence is fine while drawing, but say what you are drawing and why.</li>
<li><strong>The interviewer redirects you:</strong> follow. A redirect is a hint about what they want to grade, not a criticism.</li>
</ul>

<h3>Checklist</h3>
<ul>
<li>Restated the problem and agreed on 3–5 core features and what is out of scope.</li>
<li>Non-functional requirements have numbers (DAU, latency percentile, availability, consistency needs).</li>
<li>Estimated QPS, peak, storage and bandwidth, and stated what each implies.</li>
<li>Defined the core API and the data model with access patterns.</li>
<li>Drew a high-level diagram and walked through the main read and write flows.</li>
<li>Went deep on 2–3 hard components with alternatives and a justified choice.</li>
<li>Discussed failure modes, bottlenecks and how to scale 10x.</li>
<li>Summarised and left time for questions.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> write a small agenda in the corner of the board (Reqs, Estimates, API, Data, HLD, Deep dives) and tick items off. It shows structure, keeps you on time, and gives the interviewer a map of where you are.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> treating the framework as a rigid script. If the interviewer says "assume the requirements, go straight to how you'd scale writes," do that. The framework is the default path, not a reason to ignore the person in front of you.</p>
</div>
`,
      takeaways: [
        "Use a default structure: clarify requirements, estimate, API and data model with a high-level design, deep dives, then wrap up.",
        "Go breadth first and then depth: a complete simple design beats a detailed fragment.",
        "Budget time explicitly; in a 45-minute interview, aim to have a high-level diagram by about minute 20 to 25.",
        "Turn every estimate into a design conclusion and every deep dive into options, a choice and its weakness.",
        "Drive the conversation by proposing scope and assumptions, but follow the interviewer when they redirect."
      ],
      quiz: [
        { q: "It is minute 22 of a 45-minute interview and you are still refining requirements and estimates. What should you do?", options: ["Finish the estimates precisely, since numbers matter", "Ask the interviewer for more time", "Wrap up the current step quickly and draw the high-level design", "Skip straight to the wrap-up"], answer: 2, explain: "You need a complete high-level design to leave time for deep dives. Precise estimates are not valuable, and skipping to wrap-up leaves no design to evaluate." },
        { q: "What is the best way to start a deep dive?", options: ["State the problem, give two or three options, compare them against the requirements, choose one and name its weakness", "Name the most popular technology for that component", "Describe the internals of your favourite database", "Wait for the interviewer to explain the problem"], answer: 0, explain: "Comparing options against requirements and naming the chosen option's weakness shows judgement. Naming technologies alone shows recall, not reasoning." },
        { q: "Why define the API before drawing the architecture?", options: ["Interviewers only grade APIs", "APIs determine the cloud provider", "It is required by REST", "It forces precision about what the system does and which flows the design must support"], answer: 3, explain: "A few endpoints with request and response shapes pin down behaviour and reveal the main read and write paths the diagram must serve." },
        { q: "The interviewer says 'skip the estimates'. What is the best response?", options: ["Insist on doing them anyway", "Move on, and bring in rough numbers later only where they change a decision", "Never mention scale again", "Ask why they want to skip them"], answer: 1, explain: "Follow the interviewer's lead, but numbers remain useful to justify specific choices such as caching or sharding." }
      ],
      reading: ["System Design Interview (Alex Xu), vol. 1, ch. 3: A framework for system design interviews", "System Design Interview (Alex Xu and Sahn Lam), vol. 2, worked chapters as practice material"]
    },
    {
      id: "int-tradeoffs-cheatsheet",
      title: "The trade-offs cheat sheet",
      minutes: 17,
      level: "Intermediate",
      summary: "Side-by-side comparisons of the decisions that come up in almost every design, an 'if you hear X, consider Y' table, and the numbers worth memorising.",
      body: `
<p>Most system design decisions are variations on a dozen recurring trade-offs. Interviewers are not looking for the "right" answer to each; they want to hear you name the alternatives, tie the choice to a requirement, and admit the cost. This lesson compresses the rest of the course into tables you can review the night before an interview, with pointers to the lessons that explain each one in depth.</p>

<h3>How to state a trade-off</h3>
<p>Use one sentence shape: <strong>"Option X gives us A at the cost of B. Because our requirement is C, I'll choose X, and mitigate B with D."</strong> For example: "Fan-out on write gives fast feed reads at the cost of expensive writes for celebrities. Because feeds are read 50 times more often than posts are written, I'll fan out on write, and handle accounts with millions of followers by merging their posts at read time."</p>

<h3>SQL vs NoSQL</h3>
<table>
<thead><tr><th></th><th>Relational (PostgreSQL, MySQL)</th><th>NoSQL (DynamoDB, Cassandra, MongoDB)</th></tr></thead>
<tbody>
<tr><td>Data shape</td><td>Structured, relations, joins</td><td>Key-value, document, wide-column; denormalised</td></tr>
<tr><td>Transactions</td><td>Multi-row ACID is standard</td><td>Often single-item or limited; varies by product</td></tr>
<tr><td>Scaling writes</td><td>Vertical, then manual or managed sharding</td><td>Horizontal partitioning built in</td></tr>
<tr><td>Queries</td><td>Flexible ad hoc SQL</td><td>Designed around known access patterns</td></tr>
<tr><td>Choose when</td><td>Money, inventory, relations, unclear query needs</td><td>Huge scale, simple key access, flexible schema</td></tr>
</tbody>
</table>
<p>Default to a relational database unless a specific requirement rules it out. See <em>SQL vs NoSQL</em> in <em>Databases &amp; storage</em>.</p>

<h3>Cache strategies</h3>
<table>
<thead><tr><th>Strategy</th><th>How it works</th><th>Good for</th><th>Risk</th></tr></thead>
<tbody>
<tr><td>Cache-aside</td><td>App reads cache; on miss reads DB and fills cache</td><td>General read-heavy workloads</td><td>Stale data; stampede on hot key expiry</td></tr>
<tr><td>Read-through</td><td>Cache library loads from DB on miss</td><td>Simpler app code</td><td>Same as cache-aside</td></tr>
<tr><td>Write-through</td><td>Write to cache and DB synchronously</td><td>Read-after-write freshness</td><td>Slower writes; caches unread data</td></tr>
<tr><td>Write-behind</td><td>Write to cache, flush to DB asynchronously</td><td>Very high write rates, counters</td><td>Data loss if cache dies before flush</td></tr>
<tr><td>Write-around</td><td>Write to DB only; cache fills on read</td><td>Data rarely re-read soon after writing</td><td>First read after write is a miss</td></tr>
</tbody>
</table>

<h3>Sync vs async; push vs pull</h3>
<table>
<thead><tr><th>Choice</th><th>Pros</th><th>Cons</th><th>Use when</th></tr></thead>
<tbody>
<tr><td>Synchronous call</td><td>Simple, immediate result, easy errors</td><td>Caller waits; failures cascade; coupling</td><td>User needs the answer now (checkout total)</td></tr>
<tr><td>Async via queue</td><td>Absorbs bursts, decouples, retries</td><td>Eventual results, harder debugging, duplicates</td><td>Emails, thumbnails, fan-out, analytics</td></tr>
<tr><td>Fan-out on write (push)</td><td>Fast reads from precomputed feed</td><td>Huge write amplification for celebrities</td><td>Most users, read-heavy feeds</td></tr>
<tr><td>Fan-out on read (pull)</td><td>Cheap writes, always fresh</td><td>Slow reads that merge many sources</td><td>Celebrity accounts, inactive users</td></tr>
</tbody>
</table>
<pre class="diagram">
 Fan-out on WRITE (push)            Fan-out on READ (pull)
 ┌──────┐ post                      ┌──────┐ post
 │Author│──────┐                    │Author│─────▶ author's posts
 └──────┘      ▼                    └──────┘           ▲ ▲ ▲
         ┌───────────┐                                 │ │ │
         │ fan-out   │                     ┌───────────┴─┴─┴──┐
         │ workers   │                     │ feed service     │
         └─┬───┬───┬─┘                     │ merges N authors │
           ▼   ▼   ▼                       └────────┬─────────┘
       feed  feed  feed  (one per                   ▼
       cache cache cache  follower)           reader's feed
           ▲
     reader: 1 cheap read             reader: N reads, then merge
</pre>
<p class="caption">Push pays at write time for every follower; pull pays at read time for every followee. Large systems use a hybrid.</p>

<h3>Consistency vs availability; strong vs eventual</h3>
<table>
<thead><tr><th></th><th>Strong consistency (linearizable)</th><th>Eventual consistency</th></tr></thead>
<tbody>
<tr><td>Guarantee</td><td>Every read sees the latest committed write</td><td>Replicas converge if writes stop</td></tr>
<tr><td>Cost</td><td>Coordination: higher latency; unavailable to the minority side of a partition</td><td>Stale reads, conflicts to resolve</td></tr>
<tr><td>Examples</td><td>Balances, inventory counts, locks, unique usernames</td><td>Likes, view counts, feeds, recommendations</td></tr>
</tbody>
</table>
<p>CAP says that during a network partition you must choose consistency or availability; PACELC adds that even without partitions you trade latency for consistency. Middle grounds such as read-your-writes, monotonic reads and causal consistency often satisfy users at lower cost. See <em>Distributed systems fundamentals</em>.</p>

<h3>Batch vs stream; polling vs push to the client</h3>
<table>
<thead><tr><th>Choice</th><th>Latency</th><th>Strength</th><th>Weakness</th></tr></thead>
<tbody>
<tr><td>Batch (Spark, nightly jobs)</td><td>Minutes to hours</td><td>Simple, efficient, easy reprocessing</td><td>Stale results</td></tr>
<tr><td>Stream (Kafka + Flink)</td><td>Seconds or less</td><td>Fresh results, real-time alerts</td><td>Late events, state, exactly-once complexity</td></tr>
<tr><td>Short polling</td><td>Up to the poll interval</td><td>Trivial, works everywhere</td><td>Wasted requests</td></tr>
<tr><td>Long polling / SSE</td><td>Near real-time</td><td>Plain HTTP; SSE good for server-to-client</td><td>One-way (SSE); held connections</td></tr>
<tr><td>WebSockets</td><td>Real-time, bidirectional</td><td>Chat, games, collaboration</td><td>Stateful connections complicate load balancing and deploys</td></tr>
</tbody>
</table>

<h3>Monolith vs microservices</h3>
<table>
<thead><tr><th></th><th>Monolith (modular)</th><th>Microservices</th></tr></thead>
<tbody>
<tr><td>Best for</td><td>Small teams, early products</td><td>Many teams needing independent deploys</td></tr>
<tr><td>Strengths</td><td>Simple deploys, in-process calls, easy transactions</td><td>Independent scaling, fault isolation, team autonomy</td></tr>
<tr><td>Costs</td><td>Coupled releases; one bug can take all down</td><td>Network failures, distributed transactions, observability burden</td></tr>
</tbody>
</table>

<h3>If you hear X, consider Y</h3>
<table>
<thead><tr><th>Requirement or phrase</th><th>Consider</th></tr></thead>
<tbody>
<tr><td>"Read-heavy", "100:1 reads"</td><td>Cache (cache-aside), read replicas, CDN, precomputed views</td></tr>
<tr><td>"Write-heavy", "millions of events/s"</td><td>Append-only log (Kafka), LSM-tree stores (Cassandra), batching, partitioning</td></tr>
<tr><td>"Global users", "low latency worldwide"</td><td>CDN, GeoDNS, multi-region deployment, data locality</td></tr>
<tr><td>"Exactly once", "payments", "no double charge"</td><td>Idempotency keys, dedup tables, transactional outbox, ledger with ACID</td></tr>
<tr><td>"Spiky traffic", "flash sale"</td><td>Queue to absorb bursts, autoscaling, rate limiting, virtual waiting room</td></tr>
<tr><td>"Real-time updates", "chat"</td><td>WebSockets or SSE, pub/sub, connection gateway with presence</td></tr>
<tr><td>"Search", "autocomplete"</td><td>Inverted index (Elasticsearch), trie or prefix index, async indexing</td></tr>
<tr><td>"Nearby", "location"</td><td>Geohash, quadtree or S2 cells; in-memory index of moving objects</td></tr>
<tr><td>"Large files", "video"</td><td>Object storage, chunked and resumable uploads, transcoding pipeline, CDN</td></tr>
<tr><td>"Unique IDs at scale"</td><td>Snowflake-style IDs, ID ranges per node, UUIDv7</td></tr>
<tr><td>"Count distinct", "top K" on huge data</td><td>HyperLogLog, Count-Min Sketch, approximate stream processing</td></tr>
<tr><td>"Highly available", "no single point of failure"</td><td>Redundancy at every tier, health checks, failover, multi-AZ</td></tr>
<tr><td>"Strong consistency", "no overselling"</td><td>Single-leader writes, transactions or conditional updates, consensus (Raft) for coordination</td></tr>
<tr><td>"Audit", "history", "undo"</td><td>Event sourcing, append-only ledger, CDC to a warehouse</td></tr>
<tr><td>"Long multi-step workflow across services"</td><td>Saga with compensations, workflow engine, outbox</td></tr>
<tr><td>"Abuse", "too many requests"</td><td>Token-bucket rate limiting at the gateway, WAF, CAPTCHAs</td></tr>
</tbody>
</table>

<h3>Numbers to remember</h3>
<table>
<thead><tr><th>Quantity</th><th>Ballpark</th></tr></thead>
<tbody>
<tr><td>Seconds per day</td><td>86,400, use 10<sup>5</sup>; 1M requests/day ≈ 12/s</td></tr>
<tr><td>Memory reference / datacenter RTT / cross-continent RTT</td><td>100 ns / 0.5 ms / about 150 ms</td></tr>
<tr><td>Redis or Memcached on one node</td><td>roughly 100k+ simple ops/s, sub-millisecond</td></tr>
<tr><td>Single PostgreSQL or MySQL primary</td><td>thousands to tens of thousands of simple writes/s; reads scale with replicas and cache</td></tr>
<tr><td>Kafka</td><td>hundreds of MB/s per broker on good hardware; millions of messages/s per cluster</td></tr>
<tr><td>Simple stateless app server</td><td>about 1k–10k requests/s, depending heavily on work per request</td></tr>
<tr><td>Availability: 99.9% / 99.99%</td><td>about 8.8 h / 53 min downtime per year</td></tr>
<tr><td>Network</td><td>1 Gbps ≈ 125 MB/s; 10 Gbps ≈ 1.25 GB/s</td></tr>
</tbody>
</table>
<p>These vary by an order of magnitude with hardware and workload. Use them to decide whether you need one machine or a hundred, not to promise exact capacity.</p>

<pre><code data-lang="python"># Idempotency key: the most reused trick in "exactly once" designs
def charge(request_id, user_id, amount_cents, db):
    with db.transaction():
        row = db.fetch_one(
            "SELECT result FROM idempotency WHERE key = %s", (request_id,))
        if row:
            return row["result"]          # retry: return the first result
        result = payment_provider.charge(user_id, amount_cents,
                                         idempotency_key=request_id)
        db.execute("INSERT INTO idempotency (key, result) VALUES (%s, %s)",
                   (request_id, result))
        return result
</code></pre>
<p>A real system must also cover the window where the provider call succeeds but the insert fails: pass the same key to the provider (as above) so its retry is also deduplicated, and put a unique constraint on the key, ideally inserting an in-progress row before calling the provider, so two concurrent retries cannot both proceed (with the select-then-insert order above, both could reach the provider, and only the provider-side key would prevent a double charge). Real code should also avoid holding a database transaction open across a slow external call. See <em>Idempotency and delivery semantics</em> and the <em>Payment system</em> case study.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you name a technology, attach the property you need from it: "Kafka, because we need a durable, replayable log with ordering per partition" is much stronger than "Kafka, because it scales."</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> reciting this table without tying choices to the requirements you gathered. A cheat sheet tells you which options exist; your requirements and estimates tell you which one wins.</p>
</div>
`,
      takeaways: [
        "State every decision as: X gives A at the cost of B; because of requirement C I choose X and mitigate B with D.",
        "Default to a relational database and cache-aside caching; deviate when a specific requirement demands it.",
        "Fan-out on write suits read-heavy feeds, fan-out on read suits celebrity accounts, and large systems combine both.",
        "Use strong consistency for money, inventory and uniqueness; eventual consistency for counts, feeds and recommendations.",
        "Map requirement phrases to patterns: read-heavy to caching and replicas, global to CDN and multi-region, exactly-once to idempotency keys.",
        "Memorise a handful of ballpark numbers to judge whether one machine or a hundred are needed."
      ],
      quiz: [
        { q: "A celebrity with 50 million followers posts. Which approach avoids writing 50 million feed entries?", options: ["Fan-out on write for everyone", "Write-through caching", "Fan-out on read for that author, merging their posts into followers' feeds at read time", "Synchronous replication"], answer: 2, explain: "Pulling the celebrity's posts at read time avoids huge write amplification. Most systems use push for normal accounts and pull for very large ones." },
        { q: "Which cache strategy risks losing recent writes if the cache node crashes?", options: ["Write-behind", "Cache-aside", "Write-around", "Read-through"], answer: 0, explain: "Write-behind acknowledges writes once they are in the cache and flushes later, so a crash before the flush loses data. The others treat the database as the source of truth." },
        { q: "The requirement says 'never charge a customer twice, even when clients retry'. What is the key technique?", options: ["A CDN", "WebSockets", "Eventual consistency", "Idempotency keys stored with the result and passed to the payment provider"], answer: 3, explain: "An idempotency key makes retries return the original result instead of repeating the side effect. The other options do not address duplicate requests." },
        { q: "A dashboard must show near real-time server-to-client updates and the team wants to stay on plain HTTP infrastructure. Which is the best fit?", options: ["Nightly batch job", "Server-Sent Events", "Short polling every 10 minutes", "Raw TCP sockets"], answer: 1, explain: "SSE streams one-way updates over standard HTTP. WebSockets would also work but add bidirectional complexity that is not needed; polling every 10 minutes is not near real-time." }
      ],
      reading: ["Designing Data-Intensive Applications (Kleppmann), ch. 5, 7, 9 and 11", "System Design Interview (Alex Xu), vol. 1, ch. 11: Design a news feed system"]
    },
    {
      id: "int-signals-mistakes",
      title: "What interviewers look for, common mistakes, and how to practise",
      minutes: 14,
      level: "Intermediate",
      summary: "The signals evaluated at junior, mid, senior and staff levels, the mistakes that sink otherwise strong candidates, how to handle gaps in your knowledge, and a practice plan built on this course's case studies.",
      body: `
<p>Two candidates can draw nearly identical diagrams and get opposite outcomes. The difference is rarely the boxes; it is how they got there — whether they clarified the problem, used numbers, compared options, anticipated failures and drove the conversation. Knowing what is being evaluated lets you show it deliberately instead of hoping it comes across.</p>

<h3>What is being evaluated</h3>
<p>Rubrics differ by company, but most grade some version of these dimensions:</p>
<ul>
<li><strong>Problem exploration:</strong> did you find the real requirements and constraints, and scope sensibly?</li>
<li><strong>Design quality:</strong> does the design work end to end and meet the stated non-functional requirements?</li>
<li><strong>Technical depth:</strong> can you go below the boxes into data models, algorithms, consistency and failure behaviour?</li>
<li><strong>Trade-off reasoning:</strong> do you compare alternatives and justify choices against requirements?</li>
<li><strong>Communication and leadership:</strong> are you clear, structured, collaborative, and in control of the session?</li>
</ul>

<h3>Expectations by level</h3>
<table>
<thead><tr><th>Level</th><th>What a strong performance looks like</th><th>Typical gap</th></tr></thead>
<tbody>
<tr><td>Junior / new grad</td><td>Sensible components, working main flows, correct basics (load balancer, DB, cache). Takes hints well.</td><td>Needs prompting for scale and failures; that is acceptable.</td></tr>
<tr><td>Mid-level</td><td>Complete design with little prompting, reasonable estimates, one or two solid deep dives, knows common patterns.</td><td>Deep dives stay generic; trade-offs named but not quantified.</td></tr>
<tr><td>Senior</td><td>Drives the whole session; quantifies; picks the right hard problems; discusses failure modes, consistency and operations unprompted; justifies choices.</td><td>Over-engineering, or not going deep enough on the hardest part.</td></tr>
<tr><td>Staff and above</td><td>Senior signals plus breadth across the system's lifecycle: evolution and migration, cost, multi-team ownership, org and product trade-offs, what to build vs buy, what to defer.</td><td>Staying at component level without discussing strategy and risk.</td></tr>
</tbody>
</table>
<p>A useful mental model: a junior candidate answers the questions asked; a senior candidate asks the right questions; a staff candidate also explains which questions matter most for the business and why.</p>

<h3>The mistakes that sink candidates</h3>
<pre class="diagram">
  Weak pattern                    Strong pattern
  ────────────                    ──────────────
  Draws boxes in minute 1   ──▶   Clarifies scope and numbers first
  "It needs to scale"       ──▶   "180k peak QPS, so cache tier"
  Kafka, K8s, Cassandra...  ──▶   Each component tied to a need
  Happy path only           ──▶   "If this node dies, then..."
  Waits for hints           ──▶   Proposes next topic, checks in
  Bluffs when unsure        ──▶   States assumption, reasons aloud
</pre>
<p class="caption">Most failures are behavioural, not knowledge gaps, and each has a direct replacement habit.</p>
<ol>
<li><strong>Jumping to the solution.</strong> Drawing a familiar architecture before understanding the problem. You may solve the wrong problem or miss the one constraint that matters (for example, "inventory must never oversell"). Fix: spend the first five minutes on requirements, out loud.</li>
<li><strong>No numbers.</strong> Without estimates you cannot justify a cache, a shard or a queue. Fix: even rough figures ("about 10k QPS") anchor every later decision.</li>
<li><strong>Buzzword soup.</strong> Listing technologies ("Kafka, Kubernetes, Cassandra, GraphQL") without saying what property each provides. Interviewers will probe one, and a shallow answer hurts more than not mentioning it. Fix: only name what you can defend.</li>
<li><strong>Ignoring failure modes.</strong> A design that only works when everything is healthy is incomplete. Fix: for each critical component, say how it fails, how you detect it, and what happens to users.</li>
<li><strong>Not driving.</strong> Waiting for the interviewer to tell you what to do next. Fix: announce the plan, propose deep-dive topics, and check in ("does this level of detail work, or should I go deeper on storage?").</li>
<li><strong>Over-engineering.</strong> Multi-region active-active with consensus for a service with 1,000 users. Fix: start simple and scale in response to numbers.</li>
<li><strong>Going silent or monologuing.</strong> Both lose the interviewer. Fix: think aloud in short bursts and pause for reactions.</li>
<li><strong>Fighting the interviewer.</strong> If they push back, they are usually testing whether you can weigh new information. Consider it seriously; change your mind if they are right, or explain your reasoning calmly if not.</li>
</ol>

<h3>Handling something you do not know</h3>
<p>Nobody knows every system. What matters is how you behave at the edge of your knowledge.</p>
<ul>
<li><strong>Be honest and precise:</strong> "I haven't operated Cassandra in production, but I understand it's a leaderless, LSM-based wide-column store with tunable consistency."</li>
<li><strong>Reason from first principles:</strong> "I don't know Elasticsearch's exact limits, but an inverted index sharded by document ID means each query fans out to all shards, so tail latency matters."</li>
<li><strong>State an assumption and move on:</strong> "I'll assume a single node handles about 50k writes/s; if that's wrong, the shard count changes but not the design."</li>
<li><strong>Never bluff specifics.</strong> Interviewers often know the topic deeply, and a confident wrong claim damages trust more than an honest gap.</li>
</ul>
<div class="callout example">
<p><strong>Worked example:</strong> the interviewer asks "How does your database handle a primary failure?" A weak answer: "It fails over automatically." A strong answer: "With asynchronous replication, a replica is promoted, typically within 10–30 seconds, by an orchestrator or a consensus-based manager. Writes in that window fail and clients retry with idempotency keys. We may lose the last few hundred milliseconds of acknowledged writes, which is acceptable for likes but not for orders, so the orders database uses semi-synchronous replication to at least one replica, trading some write latency for durability." Same topic; the second answer shows mechanism, numbers, consequences and a requirement-driven choice.</p>
</div>

<h3>How to practise</h3>
<p>Reading designs is not the same as producing them under time pressure. Practise actively: set a 45-minute timer, design on paper or a whiteboard tool, then compare with the case study and note what you missed. Work through this course's case studies roughly in this order:</p>
<table>
<thead><tr><th>Stage</th><th>Case studies</th><th>Main skills</th></tr></thead>
<tbody>
<tr><td>1. Warm-up</td><td>URL shortener, Typeahead, Leaderboard</td><td>Estimation, key-value design, caching, ID generation</td></tr>
<tr><td>2. Core social and web</td><td>Photo sharing, News feed, Notification system, Web crawler</td><td>Fan-out, object storage, queues, politeness and dedup</td></tr>
<tr><td>3. Real-time and media</td><td>Chat, Video streaming, Ride hailing, File sync</td><td>WebSockets, CDNs, geospatial indexing, sync and conflicts</td></tr>
<tr><td>4. Correctness-critical</td><td>Payment system, Ticket booking, Job scheduler</td><td>Idempotency, transactions, locking, exactly-once effects</td></tr>
<tr><td>5. Infrastructure and data</td><td>Key-value store, Metrics monitoring, Ad click aggregation, Collaborative editor</td><td>Replication, partitioning, stream processing, CRDTs and OT</td></tr>
</tbody>
</table>

<h4>A weekly mock-interview routine</h4>
<ol>
<li><strong>Two solo sessions:</strong> pick a case study you have not read, do it in 45 minutes against the framework, record yourself, then read the lesson and list three gaps.</li>
<li><strong>One concept review:</strong> close the gaps by re-reading the relevant module lessons and redoing their quizzes.</li>
<li><strong>One live mock:</strong> with a peer acting as interviewer, using the rubric above. The interviewer should interrupt, push back and change requirements mid-way.</li>
<li><strong>Swap roles:</strong> interviewing someone else teaches you what clear and unclear answers feel like from the other side.</li>
<li><strong>Keep a log:</strong> track recurring weaknesses (time management, estimates, failure modes) and pick one to fix each week.</li>
</ol>
<p>Four to six weeks of this routine, covering 10–15 case studies, is a realistic preparation for most mid and senior interviews.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> in the last minutes, summarise what you would improve with more time: "Next I'd add multi-region failover, tighten the cache invalidation for edited posts, and load-test the fan-out workers." It signals self-awareness and gives the interviewer a strong final impression.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> memorising designs. Interviewers routinely change a requirement ("now make it work offline", "now the data must stay in the EU") to see whether you understand <em>why</em> the design looks the way it does. Practise re-deriving designs from requirements, not recalling diagrams.</p>
</div>
`,
      takeaways: [
        "Interviewers grade problem exploration, design quality, depth, trade-off reasoning and communication, with expectations rising by level.",
        "Senior candidates drive the session, quantify, and raise failure modes and operations without prompting; staff candidates add evolution, cost and organisational trade-offs.",
        "The most common failures are behavioural: jumping to a solution, no numbers, buzzwords, ignoring failures and not driving.",
        "When you do not know something, say so precisely, reason from first principles, state an assumption and keep moving; never bluff.",
        "Practise actively against a timer, compare with the case study, log gaps, and do regular live mocks in both roles."
      ],
      quiz: [
        { q: "Which behaviour most distinguishes a senior candidate from a mid-level one?", options: ["Naming more technologies", "Drawing faster", "Driving the session, quantifying decisions and raising failure modes without prompting", "Skipping requirements to save time"], answer: 2, explain: "Senior signals are about ownership and judgement. More technology names is often buzzword soup, and skipping requirements is a common mistake." },
        { q: "The interviewer asks about a database you have never used. What is the best response?", options: ["Say honestly what you know, reason from its general design principles, and state any assumptions", "Confidently describe detailed internals you are unsure of", "Refuse to discuss it", "Replace it with a technology you know without explaining why"], answer: 0, explain: "Honest, first-principles reasoning builds trust. Bluffing is risky because interviewers often know the topic well." },
        { q: "Why do interviewers often change a requirement mid-interview?", options: ["To fill time", "To test whether you understand why your design looks the way it does, rather than having memorised it", "Because they forgot the original requirement", "To make you start over from scratch"], answer: 1, explain: "Adapting a design to new constraints reveals understanding. Memorised diagrams break when requirements shift." },
        { q: "Which is the most effective practice method?", options: ["Reading as many case studies as possible", "Watching mock interview videos", "Memorising one design per company", "Designing under a 45-minute timer, comparing with a reference, and logging gaps to fix"], answer: 3, explain: "Active, timed practice with feedback builds the skill being tested. Passive reading and watching help less, and memorisation fails when requirements change." }
      ],
      reading: ["System Design Interview (Alex Xu), vol. 1, ch. 3: A framework for system design interviews", "Staff Engineer: Leadership Beyond the Management Track (Will Larson), chapters on technical strategy"]
    }
  ]
});
