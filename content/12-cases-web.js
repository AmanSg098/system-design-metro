window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "cases-web",
  order: 12,
  title: "Case studies: everyday web products",
  tagline: "Complete, interview-grade designs for the products everyone uses: URL shorteners, photo sharing, news feeds, autocomplete, web crawlers and notification systems.",
  lessons: [
    {
      id: "cs-url-shortener",
      title: "Design a URL shortener",
      minutes: 15,
      level: "Intermediate",
      summary: "A bit.ly-style service that turns long URLs into short codes, redirects billions of clicks with a read-heavy cache, supports custom aliases and expiry, and feeds a click-analytics pipeline.",
      body: `
<p>A URL shortener like bit.ly or TinyURL looks like a weekend project: store a mapping from a short code to a long URL and issue an HTTP redirect. That is exactly why it is the most common opening system design question. The interesting decisions hide in the details: how to generate billions of short, unique, non-guessable codes without a coordination bottleneck; whether to answer with a 301 or a 302; how to serve tens of thousands of redirects per second from cache; and how to count every click without slowing the redirect down. This case study walks through a complete design using the standard eight-part structure, and points to the concept lessons (caching, unique IDs, stream processing) instead of re-teaching them.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Given a long URL, return a short URL such as <code>https://sho.rt/aZ3kP9x</code>.</li>
<li>Visiting the short URL redirects the browser to the original long URL.</li>
<li>Optional <strong>custom alias</strong> (<code>sho.rt/spring-sale</code>) chosen by the user, if available.</li>
<li>Optional <strong>expiry</strong>: links stop working after a given time.</li>
<li><strong>Click analytics</strong> per link: total clicks, clicks over time, referrers, countries, device types.</li>
<li>Registered users can list and delete their links.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Very low redirect latency</strong>: the redirect sits in front of every click, so target p99 &lt; 50 ms at the server, excluding the client network.</li>
<li><strong>High availability</strong> for redirects (99.99%): a dead shortener breaks every link ever printed on a poster or embedded in an email.</li>
<li>Short codes must be <strong>unique</strong> and should <strong>not be trivially enumerable</strong> (people shorten private documents).</li>
<li>Analytics may lag by seconds to minutes; it must never slow down the redirect.</li>
</ul>
<h4>Out of scope</h4>
<p>Link-in-bio pages, QR code rendering, billing and team management. We will mention malicious-URL scanning but not design it in depth.</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>100 million new links per day</strong> and a read-to-write ratio of <strong>10:1</strong> (many links are shortened once and clicked a handful of times; a few go viral).</p>
<ul>
<li>Writes: 100,000,000 / 86,400 ≈ <strong>1,160 creates/s</strong> on average; with a 3× peak factor, about <strong>3,500/s</strong>.</li>
<li>Reads: 1 billion redirects/day ≈ <strong>11,600/s</strong> on average, about <strong>35,000/s</strong> at peak.</li>
<li>Retention of 10 years: 100M × 365 × 10 ≈ <strong>365 billion links</strong>.</li>
<li>Storage: about 500 bytes per record (long URL averages ~100–200 bytes, plus code, owner, timestamps, indexes) → 365B × 500 B ≈ <strong>180 TB</strong>. That is too big for a single relational node, but routine for a partitioned key-value store.</li>
<li>Code length: we need at least 365 billion distinct codes. With base62 (a–z, A–Z, 0–9), 62<sup>6</sup> ≈ 56.8 billion is not enough, while 62<sup>7</sup> ≈ <strong>3.5 trillion</strong> gives roughly 10× headroom. So codes are <strong>7 characters</strong>.</li>
<li>Bandwidth: a redirect response is ~500 bytes → 35,000 × 500 B ≈ 17.5 MB/s at peak. Trivial.</li>
<li>Cache: clicks follow a power law. If we cache the hottest 20% of the links clicked each day, and roughly 200 million distinct links are clicked daily, that is 40M × 500 B ≈ <strong>20 GB</strong> — a small Redis cluster, with room to cache far more.</li>
<li>Analytics: 1B click events/day × ~200 bytes ≈ <strong>200 GB/day</strong> of raw events, ~73 TB/year before compression.</li>
</ul>
<p>The headline: writes are modest, reads are moderate but must be fast, storage is large but simple, and analytics is the biggest data stream in the system. See <em>Foundations › Back-of-the-envelope estimation</em> for the method.</p>

<h3>3. API design</h3>
<pre><code data-lang="http">POST /api/v1/links
Authorization: Bearer &lt;token&gt;
{
  "long_url": "https://example.com/blog/2026/12/a-very-long-path?utm_source=x",
  "custom_alias": "spring-sale",          // optional
  "expires_at": "2027-03-01T00:00:00Z"    // optional
}

201 Created
{
  "code": "spring-sale",
  "short_url": "https://sho.rt/spring-sale",
  "long_url": "https://example.com/blog/2026/12/a-very-long-path?utm_source=x",
  "expires_at": "2027-03-01T00:00:00Z"
}
409 Conflict  { "error": "alias_taken" }

GET /aZ3kP9x
302 Found
Location: https://example.com/blog/2026/12/a-very-long-path?utm_source=x
Cache-Control: private, max-age=60

GET    /api/v1/links/aZ3kP9x/stats?from=2026-12-01&amp;to=2026-12-10&amp;interval=day
DELETE /api/v1/links/aZ3kP9x          → 204 No Content
</code></pre>
<p>The redirect endpoint returns <strong>404</strong> for unknown codes and <strong>410 Gone</strong> for expired or deleted ones, so crawlers and clients can tell the difference. Creation should be rate limited per API key and per IP (see <em>Architecture › Rate limiting</em>), because shorteners are a favourite tool for spammers.</p>

<h3>4. Data model</h3>
<p>The core access pattern is a single-key lookup by code, billions of rows, no joins, and no multi-row transactions. That is the textbook fit for a <strong>partitioned key-value or wide-column store</strong> (DynamoDB, Cassandra, Bigtable-style), partitioned by the hash of <code>code</code>. A relational database with sharding works too, but buys little here.</p>
<pre><code data-lang="sql">-- Primary table: partition key = code
links (
  code         VARCHAR(16) PRIMARY KEY,   -- 7-char generated or custom alias
  long_url     TEXT        NOT NULL,
  owner_id     BIGINT,                    -- NULL for anonymous links
  created_at   TIMESTAMP   NOT NULL,
  expires_at   TIMESTAMP,                 -- NULL = never
  is_custom    BOOLEAN     NOT NULL,
  status       SMALLINT    NOT NULL       -- active / deleted / blocked
)

-- Secondary table for "my links" pages: partition key = owner_id
links_by_owner (owner_id BIGINT, created_at TIMESTAMP, code VARCHAR(16),
                PRIMARY KEY (owner_id, created_at, code))

-- Users and API keys live in an ordinary relational DB (small, transactional)
</code></pre>
<p>Should two users shortening the same long URL get the same code? Usually not: each user wants their own analytics and their own expiry. If you want deduplication per user, add a table keyed by <code>(owner_id, hash(long_url))</code>. Click aggregates live in a separate analytical store, described below.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
                     ┌──────────────┐
  browser ──GET /c──▶│  CDN / edge  │ (optional, short TTL)
                     └──────┬───────┘
                            ▼
                     ┌──────────────┐   click event   ┌─────────┐
                     │ Redirect svc │ ──────────────▶ │  Kafka  │
                     └──┬───────┬───┘   (async)       └────┬────┘
              cache hit │       │ miss                     ▼
                  ┌─────▼──┐  ┌─▼────────────┐     ┌──────────────┐
                  │ Redis  │  │ Links store  │     │ Stream agg   │
                  │ cache  │  │ (KV, by code)│     │ (Flink etc.) │
                  └────────┘  └─▲────────────┘     └──────┬───────┘
                                │ write                   ▼
  client ──POST /links──▶ ┌─────┴────────┐         ┌──────────────┐
                          │ Write API    │         │ OLAP store + │
                          │ (+ ID ranges)│         │ data lake    │
                          └──────────────┘         └──────────────┘
</pre>
<p class="caption">Two paths: a cheap, cache-first redirect path, and a write path that allocates codes; clicks flow asynchronously into analytics.</p>
<p><strong>Create flow.</strong> The write API validates the URL (scheme, length, blocklists), obtains a code (generated or custom alias), writes the row with a <em>conditional put</em> ("insert only if the key does not exist"), writes the owner index, and returns the short URL. Write latency of tens of milliseconds is fine.</p>
<p><strong>Redirect flow.</strong> The redirect service looks up the code in Redis; on a miss it reads the links store and populates the cache (cache-aside, see <em>Caching › Caching strategies</em>). It checks <code>status</code> and <code>expires_at</code>, returns the redirect, and emits a click event (code, timestamp, IP-derived country, user agent, referrer) to Kafka through an in-memory buffer — fire-and-forget, never on the critical path.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: generating short codes</h4>
<p>There are three classic approaches, and interviewers expect you to compare them.</p>
<p><strong>(a) Hash the long URL.</strong> Compute MD5 or SHA-256 of the URL, base62-encode it, take the first 7 characters. Identical URLs map to identical codes for free. But truncation makes collisions inevitable: with 365 billion links in a 3.5-trillion space, the birthday bound says collisions start appearing after only about 2 million links. Every write must therefore check the store and, on collision, re-hash with a salt (URL + counter) and retry. Those checks add a read per write and grow in cost as the space fills.</p>
<p><strong>(b) Counter plus base62.</strong> Give each link a unique integer and base62-encode it. Uniqueness is guaranteed by construction, so no collision check is needed. The problem is the counter: one global sequence is a bottleneck and a single point of failure. The standard fix is <strong>range allocation</strong>: a small coordination service (ZooKeeper, etcd, or a single database row updated transactionally) hands each write server a block of, say, one million IDs. The server serves those from memory and asks for a new block when it runs out. At 3,500 writes/s spread over the fleet, the coordinator sees a request every few minutes. If a server crashes, the rest of its block is simply wasted, which is fine in a 3.5-trillion space. See <em>Data processing › Unique ID generation</em> for Snowflake-style alternatives.</p>
<p>Raw sequential codes are enumerable: anyone can try <code>aZ3kP9y</code>, <code>aZ3kP9z</code> and harvest private links. So we pass the integer through a <strong>bijective scramble</strong> before encoding — for example a small Feistel network or multiplication by a large constant modulo 62<sup>7</sup> — which keeps codes unique while making neighbours unrelated.</p>
<p><strong>(c) Pre-generated key service (KGS).</strong> An offline job generates random 7-character keys, stores them in an "unused" table, and app servers fetch batches into memory, marking them used. Random keys are not enumerable and there are no collisions at write time. The costs: another stateful service, the need to make batch hand-out atomic so two servers never receive the same keys, and storage for the pool (10 billion keys × 7 bytes ≈ 70 GB).</p>
<table><thead><tr><th>Approach</th><th>Collisions</th><th>Coordination</th><th>Guessability</th></tr></thead><tbody>
<tr><td>Hash + truncate</td><td>Yes; check and retry on every write</td><td>None</td><td>Low (looks random)</td></tr>
<tr><td>Counter + base62 (ranges)</td><td>None</td><td>Range allocator, rarely hit</td><td>High unless scrambled</td></tr>
<tr><td>Pre-generated keys (KGS)</td><td>None at write time</td><td>Key pool service</td><td>Low (random)</td></tr>
</tbody></table>
<p><strong>Choice:</strong> range-allocated counter with a bijective scramble. It is collision-free, nearly coordination-free, and the only extra component is a tiny allocator. KGS is an equally defensible answer.</p>
<pre><code data-lang="python">ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
SPACE = 62 ** 7                      # 3.5 trillion codes
MULT = 1_580_030_173                 # odd, coprime with 62**7 -&gt; bijection

def scramble(n: int) -&gt; int:
    # Multiplicative permutation of [0, SPACE): unique in, unique out
    return (n * MULT) % SPACE

def encode(n: int) -&gt; str:
    chars = []
    for _ in range(7):               # fixed width: always 7 characters
        n, r = divmod(n, 62)
        chars.append(ALPHABET[r])
    return "".join(reversed(chars))

# id 1_000_001 from this server's range -&gt; "FloqIJT"
code = encode(scramble(1_000_001))
</code></pre>
<p>A multiplicative scramble only hides order from casual guessers; if codes must be truly unguessable (private documents), use random keys (KGS) or add a keyed cipher.</p>

<h4>Deep dive 2: 301 versus 302</h4>
<p>A <strong>301 Moved Permanently</strong> tells browsers and proxies they may cache the redirect indefinitely. Repeat clicks then never reach us: great for load, terrible for analytics, and it makes expiry, deletion and editing ineffective for anyone who already clicked. A <strong>302 Found</strong> (or 307) is temporary: every click comes back to us, so we count it and can change or disable the link. Since analytics is a requirement and our redirect path is cheap, we return <strong>302 with a short <code>Cache-Control</code></strong>. Products that care about SEO link equity and not analytics may prefer 301. The honest answer in an interview is "it depends on whether analytics and mutability matter more than load".</p>

<h4>Deep dive 3: making redirects fast and cheap</h4>
<ul>
<li><strong>Redis cache-aside</strong> with LRU eviction in front of the store. Hit rates above 90% are realistic because clicks are concentrated on recent and viral links. Entries carry a TTL so status changes propagate; deletes also invalidate the key explicitly.</li>
<li><strong>Negative caching:</strong> cache "not found" for a short time so scanners hammering random codes do not reach the database. A Bloom filter of existing codes is an alternative (see <em>Data processing › Probabilistic data structures</em>).</li>
<li><strong>Edge caching:</strong> even with 302 we may let a CDN cache the redirect for 30–60 seconds. That requires a shared-cache directive such as <code>Cache-Control: public, s-maxage=60</code> instead of the <code>private</code> shown in the API example, which forbids CDN caching. A viral link then costs one origin request per edge location per minute. Clicks are still counted by shipping CDN logs into the analytics pipeline instead of from the origin.</li>
<li><strong>Stateless redirect servers</strong> behind a load balancer, deployed in several regions with the links store replicated globally. Reads tolerate replication lag of seconds; a just-created link that misses in a remote region falls back to the home region.</li>
</ul>

<h4>Deep dive 4: the analytics pipeline</h4>
<p>Synchronously incrementing a counter in the links table on every click would turn a read-heavy system into a write-heavy one and create hot rows for viral links. Instead, the redirect service appends a click event to a local buffer that is flushed to <strong>Kafka</strong>, partitioned by code. A stream processor (Flink, Kafka Streams) aggregates events into per-code, per-minute buckets with dimensions such as country and device, and writes them to a columnar <strong>OLAP store</strong> (ClickHouse, Druid, Pinot) that answers the stats endpoint. Raw events also land in object storage for batch reprocessing. Unique visitors are estimated with HyperLogLog per code per day rather than storing every IP. Bots and link-preview fetchers (chat apps unfurling links) are filtered by user agent and heuristics so they do not inflate counts. Losing a handful of click events during a crash is acceptable; the redirect itself must never fail because analytics is slow. See <em>Data processing › Batch vs stream processing</em>.</p>

<h4>Custom aliases and expiry</h4>
<p>A custom alias is validated (allowed characters, length 4–30, reserved words such as <code>api</code>, <code>login</code>, <code>admin</code>, profanity list) and inserted with the same <strong>conditional put</strong>; if the key exists we return 409. Generated codes and aliases share one namespace, so a generated code could in theory hit an existing alias — the conditional put catches it and the server simply takes the next ID from its range. Expiry is enforced lazily on read (check <code>expires_at</code>, return 410) and cleaned up eagerly by the store's native TTL feature or a background sweeper. We deliberately <strong>do not recycle</strong> expired codes: an old printed link suddenly pointing at someone else's content is a security and trust problem, and the key space is large enough not to need reuse.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Hot keys:</strong> a link shared by a celebrity can draw tens of thousands of clicks per second. Edge caching and a per-server in-process LRU in front of Redis absorb it; Redis replicas spread remaining reads.</li>
<li><strong>Cache cluster loss:</strong> the store must be provisioned to survive a cold cache for a few minutes, or the redirect tier must shed load gracefully. Request coalescing ("single flight") prevents a stampede on one hot code.</li>
<li><strong>Range allocator outage:</strong> servers keep serving from their current blocks for minutes or hours; only new block allocation stops. Redirects are unaffected.</li>
<li><strong>Abuse:</strong> phishing and malware links damage the domain's reputation and can get it blocklisted by browsers and email providers. Scan URLs against threat feeds at creation, rescan periodically, and support a fast "block" status honored by the cache.</li>
<li><strong>Consistency:</strong> creation writes go to the primary region; redirects read eventually consistent replicas. The only visible anomaly is a brand-new link briefly missing in a far region, mitigated by a home-region fallback on miss.</li>
<li><strong>Trade-off summary:</strong> we chose 302 over 301 (load for analytics), counters over hashes (no collision checks, at the cost of an allocator), and asynchronous analytics (fast redirects, at the cost of a few seconds of lag and rare event loss).</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How would you let users edit the destination?"</strong> Allowed only with 302 and short cache TTLs; invalidate Redis and purge the CDN on edit.</li>
<li><strong>"How do you support 100× more writes?"</strong> Larger ID blocks, more write servers, and more partitions; nothing is centralized except block hand-out.</li>
<li><strong>"How would you go multi-region active-active?"</strong> Give each region its own disjoint ID range prefix so code generation never needs cross-region coordination; aliases need a global uniqueness check (a single home region or a strongly consistent global table).</li>
<li><strong>"How would you detect bots inflating clicks?"</strong> Per-IP and per-ASN rate analysis, known crawler user agents, and HyperLogLog-based uniqueness.</li>
<li>Geo- or device-based routing (different destinations for iOS and Android), A/B split links, QR codes and branded custom domains.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Do the 62<sup>6</sup> versus 62<sup>7</sup> arithmetic out loud — it justifies the code length in one line. Then spend your depth on key generation and the 301/302 trade-off; those are where interviewers look for judgment.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Hashing the URL and truncating to 7 characters "because MD5 is unique". Truncated hashes collide surprisingly early (birthday paradox), so a hash-based design without a collision check is wrong.</p>
</div>
`,
      takeaways: [
        "Seven base62 characters give about 3.5 trillion codes, enough for hundreds of billions of links; six characters (about 57 billion) are not.",
        "A range-allocated counter with base62 encoding is collision-free and nearly coordination-free; scramble it if codes must not be enumerable.",
        "Use 302 (or 307) with a short cache lifetime when analytics, editing or expiry matter; 301 lets browsers bypass you forever.",
        "The redirect path is a cache-first key lookup; negative caching and edge caching protect the store from scanners and viral links.",
        "Count clicks asynchronously through Kafka and a stream aggregator into an OLAP store, never with synchronous counter writes on the redirect path.",
        "Do not recycle expired codes; old links pointing to new content is a trust and security failure."
      ],
      quiz: [
        {
          q: "You must support 365 billion links over 10 years with base62 codes. What is the minimum fixed code length?",
          options: ["5 characters", "6 characters", "7 characters", "8 characters"],
          answer: 2,
          explain: "62^6 is about 56.8 billion, short of 365 billion; 62^7 is about 3.5 trillion, which fits with headroom. 8 characters works but is longer than necessary."
        },
        {
          q: "Why does the design return 302 rather than 301 for redirects?",
          options: ["302 responses are smaller on the wire", "301 lets browsers cache the redirect, so later clicks bypass the service and analytics, editing and expiry stop working", "301 is not supported by mobile browsers", "302 is required for HTTPS destinations"],
          answer: 1,
          explain: "A permanent redirect may be cached indefinitely by the client. That reduces load but loses click counts and makes the link effectively immutable for anyone who already visited it."
        },
        {
          q: "What is the main weakness of generating codes by hashing the long URL and keeping the first 7 characters?",
          options: ["Truncated hashes collide well before the space is full, so every write needs a check-and-retry", "Hash functions are too slow for 3,500 writes per second", "Identical URLs would get different codes", "Hashes cannot be base62-encoded"],
          answer: 0,
          explain: "By the birthday bound, collisions in a 3.5-trillion space appear after only a few million entries, so a collision check and salted retry are mandatory. Hashing itself is fast, and identical URLs map to the same code."
        },
        {
          q: "A counter-based code generator hands out sequential IDs. What is the risk and the usual fix?",
          options: ["Codes become too long; switch to base36", "Codes are enumerable; apply a bijective scramble or use random pre-generated keys", "Counters overflow after a few million links; use 128-bit integers", "Codes collide across servers; add a collision check on every write"],
          answer: 1,
          explain: "Sequential codes let attackers walk neighbouring codes to discover private links. A bijective permutation keeps uniqueness while hiding order. Range allocation already prevents cross-server collisions."
        },
        {
          q: "Where should click counting happen?",
          options: ["Increment a counter column in the links table on every redirect", "Ask the browser to send a separate analytics request after redirecting", "Emit an event asynchronously to a log like Kafka and aggregate it in a stream processor", "Count clicks nightly from the database's slow query log"],
          answer: 2,
          explain: "Asynchronous events keep the redirect fast and avoid hot-row writes on viral links. Synchronous increments turn reads into writes; client-side beacons are lossy and easily blocked."
        }
      ],
      reading: [
        "System Design Interview, Vol. 1 (Alex Xu), ch. 8: Design a URL Shortener",
        "Designing Data-Intensive Applications (Kleppmann), ch. 6: Partitioning",
        "RFC 9110 HTTP Semantics, section 15.4 on redirection status codes"
      ]
    },
    {
      id: "cs-photo-sharing",
      title: "Design a photo-sharing app like Instagram",
      minutes: 17,
      level: "Intermediate",
      summary: "An Instagram-like service: direct-to-object-storage uploads with presigned URLs, an asynchronous image processing pipeline, user-sharded metadata, CDN delivery and scalable like and comment counters.",
      body: `
<p>A photo-sharing app like Instagram combines two very different workloads. One is <strong>blob handling</strong>: hundreds of terabytes of images uploaded every day, resized into several variants and served to hundreds of millions of phones through a CDN. The other is <strong>metadata and social data</strong>: who posted what, who follows whom, and how many likes each photo has — small records, but enormous write rates and hot spots. A good design keeps those two worlds separate, so the bytes never flow through the application servers and the databases never store bytes. This case study covers uploads, the processing pipeline, metadata sharding, delivery and counters; the home feed itself is designed in the <em>news feed</em> case study in this module.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Users upload a photo with a caption (optionally a location).</li>
<li>Users view a photo, a user's profile grid (their photos, newest first) and a home feed of people they follow.</li>
<li>Users follow and unfollow others; like and unlike photos; comment on photos.</li>
<li>Each photo shows its like count and comment count.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Durability:</strong> an acknowledged photo must never be lost (object storage typically offers eleven nines of designed durability).</li>
<li><strong>Fast reads:</strong> images load from a nearby CDN edge; metadata APIs at p99 &lt; 200 ms.</li>
<li><strong>High availability</strong> over strong consistency for social data: a like count that is a few seconds stale is fine; a post that appears in followers' feeds a few seconds late is fine.</li>
<li><strong>Read-your-writes</strong> for the uploader: after posting, I must see my own photo immediately.</li>
</ul>
<h4>Out of scope</h4>
<p>Video and stories, direct messages, search and hashtags, the explore/recommendation system and ads. We will touch on several as extensions.</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>500 million daily active users</strong> and <strong>100 million photo uploads per day</strong>.</p>
<ul>
<li>Uploads: 100M / 86,400 ≈ <strong>1,160 uploads/s</strong>, about <strong>3,500/s</strong> at peak (evenings, holidays, New Year's Eve).</li>
<li>Original size after client-side compression: ~2 MB → 100M × 2 MB = <strong>200 TB/day</strong> of originals.</li>
<li>Derivatives: thumbnail (~150 px, ~15 KB), feed size (~640 px, ~100 KB), full size (~1080 px, ~300 KB) in one or two formats → roughly 0.4–0.8 MB more per photo → <strong>~40–80 TB/day</strong>.</li>
<li>Total ≈ 250 TB/day → about <strong>90 PB per year</strong>. Storage cost, not compute, dominates; tiering old originals to cheaper storage classes matters.</li>
<li>Image views: if each user views ~100 photos/day → 50 billion views/day ≈ <strong>580,000 image requests/s</strong>. At ~100 KB per served image that is ~58 GB/s, roughly <strong>460 Gbit/s</strong> average. Only a CDN can serve this.</li>
<li>Metadata: 100M rows/day × ~500 bytes ≈ <strong>50 GB/day</strong>, ~18 TB/year — large, but tiny next to the blobs.</li>
<li>Likes: if each user likes ~10 photos/day → 5 billion likes/day ≈ <strong>58,000 like writes/s</strong>, several times that at peak. Likes are the highest-volume write in the system.</li>
</ul>

<h3>3. API design</h3>
<p>Uploads use a two-step protocol: the app server issues a short-lived <strong>presigned URL</strong> and the client sends bytes directly to object storage; then the client finalizes the post.</p>
<pre><code data-lang="http">POST /v1/uploads
{ "content_type": "image/jpeg", "size_bytes": 2048311, "sha256": "9f2c..." }
200 OK
{ "upload_id": "up_8KxQ", "method": "PUT",
  "url": "https://media-raw.example-bucket/u/42/up_8KxQ?X-Signature=...",
  "expires_in": 900 }

PUT &lt;presigned url&gt;      (client → object storage, 2 MB body)   → 200

POST /v1/photos
Idempotency-Key: 3d1e-up_8KxQ
{ "upload_id": "up_8KxQ", "caption": "Sunset in Goa", "location_id": 1182 }
202 Accepted
{ "photo_id": "2797391634471175168", "status": "processing" }

GET /v1/photos/2797391634471175168
{ "photo_id": "2797391634471175168", "owner": { "id": 42, "username": "asha" },
  "caption": "Sunset in Goa", "created_at": "2026-12-10T13:02:11Z",
  "images": { "thumb": "https://cdn.example/p/2797.../150.webp",
              "feed":  "https://cdn.example/p/2797.../640.webp",
              "full":  "https://cdn.example/p/2797.../1080.webp" },
  "like_count": 1204, "comment_count": 37, "liked_by_me": false }

GET    /v1/users/42/photos?limit=24&amp;cursor=eyJiZWZvcmUiOi...
PUT    /v1/photos/{id}/likes/me          → 204   (idempotent)
DELETE /v1/photos/{id}/likes/me          → 204
POST   /v1/photos/{id}/comments  { "text": "Wow!" }   → 201 { "comment_id": ... }
GET    /v1/feed?cursor=...               (see the news feed case study)
</code></pre>
<p>Likes use <code>PUT</code> on a per-user resource instead of <code>POST</code>, so a retried request cannot like twice. Lists use opaque cursors, never offsets.</p>

<h3>4. Data model</h3>
<p>Images live in <strong>object storage</strong> (see <em>Databases › Object storage</em>); databases hold only keys pointing to them. For metadata, the dominant queries are "photo by id" and "photos by owner, newest first", so we <strong>shard by owner (user) id</strong>. Instagram has publicly described running sharded PostgreSQL with thousands of logical shards mapped onto fewer physical servers, and photo IDs that embed a timestamp and the logical shard id. We adopt the same pattern: a 64-bit ID of 41 bits of milliseconds, 13 bits of logical shard and 10 bits of sequence. Given a photo id, we can extract the shard with no lookup, and IDs sort by time (see <em>Data processing › Unique ID generation</em>).</p>
<pre><code data-lang="sql">-- Relational, sharded by owner_id (logical shard is encoded in photo_id)
photos (
  photo_id     BIGINT PRIMARY KEY,      -- time | shard | seq
  owner_id     BIGINT NOT NULL,
  caption      TEXT,
  location_id  BIGINT,
  raw_key      TEXT NOT NULL,           -- object key of the original
  variants     JSONB,                   -- {"150": "...", "640": "...", "1080": "..."}
  width INT, height INT,
  status       SMALLINT NOT NULL,       -- processing / ready / failed / deleted
  created_at   TIMESTAMP NOT NULL
);
CREATE INDEX ON photos (owner_id, photo_id DESC);   -- profile grid

-- Wide-column store (Cassandra-style), partitioned by photo_id
likes    (photo_id, user_id, created_at,  PRIMARY KEY (photo_id, user_id))
comments (photo_id, comment_id, user_id, text, PRIMARY KEY (photo_id, comment_id))
photo_counters (photo_id PRIMARY KEY, like_count BIGINT, comment_count BIGINT)

-- Social graph, two directions, each sharded by its first column
following (follower_id, followee_id, created_at)
followers (followee_id, follower_id, created_at)
</code></pre>
<p>Why two stores? Photos and users are modest in volume and benefit from relational constraints and secondary indexes. Likes and comments are append-heavy, enormous and always read by <code>photo_id</code>, a natural fit for a wide-column store with partition-local clustering. The follow graph is stored twice so both "who do I follow" and "who follows me" are single-partition reads.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌────────┐ 1 request URL ┌──────────┐ 4 finalize ┌──────────────┐
 │ Mobile │──────────────▶│ API tier │───────────▶│ Metadata DB  │
 │ client │◀──────────────│ (upload, │            │ (sharded by  │
 └───┬──▲─┘ 2 presigned   │ photo,   │            │  owner_id)   │
     │  │                 │ social)  │            └──────────────┘
     │  │                 └────┬─────┘
     │3 PUT bytes              │ 5 "photo.uploaded" event
     ▼  │                      ▼
 ┌──────┴──────┐  ┌───────────────┐   ┌────────────────────────┐
 │ Raw bucket  │─▶│ Queue (Kafka) │──▶│ Image workers: decode, │
 │ (originals) │  └───────────────┘   │ strip EXIF, resize,    │
 └─────────────┘                      │ moderate, encode       │
                                      └──────────┬─────────────┘
 ┌─────────┐  6 GET image   ┌───────────────┐    │ 7 write variants,
 │ Viewers │──────────────▶ │ CDN edge      │◀───┘   mark ready,
 └─────────┘                │ (origin: the  │        notify feed
                            │ public bucket)│        fan-out
                            └───────────────┘
</pre>
<p class="caption">Bytes go client → object storage → workers → CDN; the API tier only handles small JSON requests and events.</p>
<p><strong>Upload flow.</strong> (1–2) The client asks for an upload slot; the API authenticates the user, checks quotas, and signs a URL that allows exactly one <code>PUT</code> of the declared image type and byte length, valid for 15 minutes. (3) The client uploads directly to the raw bucket, with retries or multipart upload on poor mobile networks. (4) The client finalizes; the API verifies the object exists (and its checksum), inserts the <code>photos</code> row with status <code>processing</code>, and (5) publishes an event. (6–7) Workers produce variants, update the row to <code>ready</code>, and emit <code>photo.ready</code>, which triggers feed fan-out and notifications.</p>
<p><strong>View flow.</strong> The app fetches metadata JSON from the API (served largely from a Redis cache of hot photo objects) and then loads image URLs from the CDN. Image URLs are <strong>immutable</strong> — a new edit produces a new key — so they can carry year-long cache lifetimes and never need purging except on delete.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: why presigned uploads</h4>
<p>Proxying 2 MB uploads through application servers means 3,500 slow, long-lived connections per second holding memory and threads, ~7 GB/s of ingress through our fleet, and paying for that bandwidth twice. Presigned URLs let object storage — built for exactly this — absorb the bytes, while the app tier stays small and stateless. The signature covers the bucket, key, method, expiry and signed headers such as content type and exact content length (a presigned POST policy can instead enforce a size range), so the client cannot upload elsewhere or upload a 5 GB file. Two follow-ups are worth mentioning: <strong>orphaned uploads</strong> (the client uploaded but never finalized) are cleaned up because lifecycle rules see only object age, prefix and tags, never our database: uploads land under a staging prefix, finalize copies or tags the object as committed, and a lifecycle rule expires untagged staging objects after a day (or a sweeper job deletes objects with no matching row); and <strong>resumable uploads</strong> for large files use multipart upload, where each part is signed separately and retried independently.</p>

<h4>Deep dive 2: the image processing pipeline</h4>
<p>Workers consume <code>photo.uploaded</code> events and run a fixed sequence of steps:</p>
<ol>
<li><strong>Validate and decode</strong> the image; reject anything that is not really an image (protects against decompression bombs and malformed files that exploit image libraries — run decoders in a sandbox).</li>
<li><strong>Strip EXIF metadata</strong>, especially GPS coordinates, after applying the orientation flag. Leaking a user's home location from photo metadata is a real privacy incident.</li>
<li><strong>Resize</strong> into the fixed variant sizes and <strong>encode</strong> into modern formats (WebP or AVIF, with JPEG fallback). Smaller files cut CDN egress, the largest bill in the system.</li>
<li><strong>Moderate</strong>: hash-match against known illegal-content databases and run classifiers; flagged images are held for review.</li>
<li>Compute a <strong>perceptual hash</strong> for near-duplicate detection and spam control.</li>
<li>Write variants to the public bucket, update the row, emit <code>photo.ready</code>.</li>
</ol>
<p>Each job is <strong>idempotent</strong> — keyed by <code>photo_id</code>, with deterministic output keys — so at-least-once delivery from the queue is safe (see <em>Distributed systems › Idempotency and delivery semantics</em>). Workers autoscale on queue depth. Resizing a 12-megapixel photo takes on the order of 100–300 ms of CPU, so at 3,500 uploads/s peak we need roughly 3,500 × 0.3 s ≈ 1,050 busy cores, call it 1,500–2,000 cores with headroom. A separate high-priority lane can process the uploader's own photo first so the post goes live within a second or two.</p>
<table><thead><tr><th>Variant strategy</th><th>Pros</th><th>Cons</th></tr></thead><tbody>
<tr><td>Pre-generate fixed sizes at upload</td><td>Predictable latency; simple CDN caching</td><td>Pays storage for variants never viewed; new sizes require backfill</td></tr>
<tr><td>Resize on demand at the edge, cache result</td><td>Any size; no wasted storage</td><td>First-view latency; CPU spikes for viral photos; needs strict size whitelist to avoid abuse</td></tr>
</tbody></table>
<p><strong>Choice:</strong> pre-generate the three sizes every client uses, and allow on-demand resizing from a small whitelist for rare sizes.</p>

<h4>Deep dive 3: sharding metadata by user</h4>
<p>Sharding photos by <code>owner_id</code> makes the profile grid a single-shard index scan and keeps a user's data together for export and deletion. We create many <strong>logical shards</strong> (say 8,192) mapped to a smaller number of physical database clusters; rebalancing moves whole logical shards between machines without re-hashing any rows (see <em>Databases › Partitioning</em>). Each physical cluster has a primary and replicas; profile and photo reads use replicas, except the uploader's own reads right after a post, which go to the primary (or are satisfied by the client inserting its new photo locally) to provide read-your-writes. Celebrity accounts concentrate reads on one shard, but those reads are absorbed by the photo object cache and CDN, not the database. Hot-shard writes are rarely a problem because even a celebrity posts only a few times a day — the heat is in likes and comments, which live elsewhere.</p>

<h4>Deep dive 4: likes and comment counters</h4>
<p>A celebrity photo can collect a million likes in an hour, about 280 per second on one photo, with bursts far higher. Running <code>UPDATE photo_counters SET like_count = like_count + 1</code> for each like makes one row the hottest lock in the database. The design separates the <strong>source of truth</strong> from the <strong>displayed count</strong>:</p>
<ul>
<li>The <code>likes</code> table, keyed by <code>(photo_id, user_id)</code>, is the truth. Inserting an existing key is a no-op, which makes likes idempotent and lets us answer <code>liked_by_me</code>.</li>
<li>Each like or unlike emits an event to Kafka, partitioned by <code>photo_id</code>. A counter aggregator sums deltas in memory per photo and flushes one write per photo every few seconds — 10,000 likes become one <code>+10000</code> update.</li>
<li>The displayed count is served from Redis (refreshed by the aggregator) and is eventually consistent. For enormous counts the app shows "1.2M likes" anyway, so exactness is unnecessary.</li>
<li>For extreme hot keys, use <strong>sharded counters</strong>: N sub-counters per photo, incremented at random, summed on read.</li>
</ul>
<p>A periodic reconciliation job can recount <code>likes</code> for a photo to repair drift. Comments follow the same pattern for counts, while comment lists are paginated by <code>comment_id</code> within the photo's partition.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>CDN cost and hit ratio:</strong> egress is the biggest bill. Immutable URLs, modern formats and an origin shield layer (a mid-tier cache in front of the bucket) keep hit ratios high. See <em>Scaling › CDN</em>.</li>
<li><strong>Processing backlog:</strong> a spike (New Year's Eve) can grow the queue. The post stays in <code>processing</code> and the uploader sees a local preview; autoscaling and the priority lane limit the damage. Monitor queue lag as an SLO.</li>
<li><strong>Deletes:</strong> deleting must mark the row, remove it from feeds, delete objects and purge CDN caches; signed or unguessable image URLs limit exposure of private accounts' images while caches drain.</li>
<li><strong>Private accounts:</strong> image URLs for private content should be signed with short expiry rather than relying on obscurity alone.</li>
<li><strong>Storage growth:</strong> at ~90 PB/year, move originals older than a few months to infrequent-access or archive tiers; keep the hot derivatives in standard storage.</li>
<li><strong>Trade-offs made:</strong> eventual consistency for counts and feeds in exchange for availability and write throughput; pre-generated variants (storage cost) in exchange for predictable latency; two database technologies (operational complexity) in exchange for fitting each access pattern.</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How would you add video?"</strong> Same presigned-upload pattern, but a transcoding pipeline producing adaptive bitrate renditions — see the video streaming case study in the real-time module.</li>
<li><strong>"How do you add stories that disappear after 24 hours?"</strong> Separate table with a TTL, a per-user story ring cached in Redis, and lifecycle rules for the media.</li>
<li><strong>"How do you support hashtags and search?"</strong> Index captions into a search cluster through change data capture (see <em>Data processing › Search and indexing</em>).</li>
<li><strong>"How do you serve users worldwide?"</strong> CDN for images everywhere; metadata reads from regional replicas; writes routed to a home region per user.</li>
<li><strong>"How would you detect duplicate or stolen photos?"</strong> Perceptual hash index with nearest-neighbour lookup.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Draw the upload as a sequence with the presigned URL step, and say explicitly "bytes never touch our app servers". Then show you understand the hot-spot that is not obvious: likes, not photos, are the highest-rate write.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Storing images as BLOBs in the relational database. It bloats backups and replication, wastes buffer cache and makes CDN delivery awkward. Databases hold keys; object storage holds bytes.</p>
</div>
`,
      takeaways: [
        "Upload bytes directly to object storage with short-lived presigned URLs; the API tier only signs requests and records metadata.",
        "Image processing is an asynchronous, idempotent, queue-driven pipeline: validate, strip EXIF, resize, encode, moderate, then mark the photo ready.",
        "Serve images from a CDN with immutable URLs; at hundreds of thousands of image requests per second, CDN egress dominates cost.",
        "Shard photo metadata by owner id with many logical shards and embed the shard in a time-ordered photo id.",
        "Keep likes as an idempotent source-of-truth table and maintain displayed counts asynchronously with batched or sharded counters."
      ],
      quiz: [
        {
          q: "Why does the client upload photos to object storage through a presigned URL instead of through the API servers?",
          options: ["Object storage cannot accept uploads from servers", "It keeps large, slow uploads off the stateless app tier and avoids paying for the bytes twice", "Presigned URLs encrypt the photo end to end", "It makes the upload strongly consistent with the metadata database"],
          answer: 1,
          explain: "Presigned uploads let the storage service absorb bandwidth and long-lived connections; the app servers only sign a narrowly scoped URL. They do not by themselves provide end-to-end encryption or transactional consistency."
        },
        {
          q: "A celebrity photo receives thousands of likes per second. What is the best way to maintain its like count?",
          options: ["UPDATE the counter row in the same transaction as each like insert", "Count the likes table with SELECT COUNT(*) on every photo view", "Store likes only in Redis and skip the database", "Insert likes idempotently, emit events, and apply batched deltas to the counter asynchronously"],
          answer: 3,
          explain: "Batched asynchronous deltas avoid a single hot row while the likes table stays the durable source of truth. COUNT(*) per view is far too expensive, and Redis-only likes risk data loss."
        },
        {
          q: "What is the main benefit of embedding the logical shard id inside the photo id?",
          options: ["The shard for any photo can be computed from its id without a lookup service", "It guarantees photo ids are globally random", "It removes the need for replicas", "It allows photos to move between users"],
          answer: 0,
          explain: "With the shard bits inside the id, a 'get photo by id' request routes directly to the right shard. The time bits also make ids roughly sortable, which is the opposite of random."
        },
        {
          q: "Why must the image pipeline strip EXIF metadata?",
          options: ["EXIF makes images impossible to resize", "CDNs reject images containing EXIF", "EXIF can contain GPS coordinates and device details that leak user privacy", "EXIF doubles the file size of every image"],
          answer: 2,
          explain: "EXIF commonly includes location and camera information; publishing it can reveal where a user lives. Size impact is usually small and resizing works fine with it present."
        }
      ],
      reading: [
        "System Design Interview, Vol. 2 (Xu, Lam), ch. on S3-like object storage",
        "Designing Data-Intensive Applications (Kleppmann), ch. 5 and 6: Replication and Partitioning",
        "Instagram Engineering blog: Sharding and IDs at Instagram"
      ]
    },
    {
      id: "cs-news-feed",
      title: "Design a news feed (Twitter / Facebook timeline)",
      minutes: 18,
      level: "Advanced",
      summary: "A home timeline for hundreds of millions of users: fan-out on write versus read, the hybrid answer to the celebrity problem, Redis feed caches, ranking, cursor pagination and the numbers behind them.",
      body: `
<p>The home feed — Twitter's home timeline, Facebook's News Feed, the main tab of Instagram or LinkedIn — is the page most users open first and most often. It must assemble, in a couple of hundred milliseconds, the newest or most relevant posts from hundreds of accounts a user follows, out of billions of posts. The core design question is <strong>when</strong> to do the work of gathering those posts: when an author publishes (fan-out on write) or when a reader opens the app (fan-out on read). Each choice breaks at a different extreme — celebrities with tens of millions of followers on one side, heavy readers on the other — and the real answer is a hybrid. This case study builds that hybrid, then adds caching, ranking and pagination.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>A user publishes a post (text plus optional media).</li>
<li>A user sees a <strong>home feed</strong> of posts from accounts they follow, newest first or ranked by relevance, with infinite scroll.</li>
<li>Follow and unfollow; new posts appear in followers' feeds; deleted posts disappear.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Feed read latency</strong> p99 &lt; 200 ms server-side; reads vastly outnumber writes.</li>
<li><strong>Freshness:</strong> a new post appears in followers' feeds within about 5 seconds for normal accounts; slightly longer is acceptable under load.</li>
<li><strong>Availability over consistency:</strong> it is fine if two followers see a post a few seconds apart; it is not fine if the feed fails to load.</li>
<li>Scale to hundreds of millions of daily users and accounts with up to ~100 million followers.</li>
</ul>
<h4>Out of scope</h4>
<p>Post storage and media processing details (see the photo-sharing case study), ads, search, direct messages and the machine-learning internals of ranking models.</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>300 million DAU</strong>, each opening the feed about <strong>10 times a day</strong>, and <strong>150 million new posts per day</strong> (half the DAU post once). The average user follows ~200 accounts and has ~200 followers.</p>
<ul>
<li>Feed reads: 300M × 10 = 3 billion/day ≈ <strong>35,000 reads/s</strong>, about <strong>100,000/s</strong> at peak.</li>
<li>Posts: 150M / 86,400 ≈ <strong>1,700 posts/s</strong>, about <strong>5,000/s</strong> at peak.</li>
<li>Fan-out on write: 150M posts × 200 followers = 30 billion feed insertions/day ≈ <strong>350,000 inserts/s</strong> average and about <strong>1 million/s</strong> at peak. That is the price of precomputing feeds.</li>
<li>The celebrity problem: one post by an account with 100 million followers is 100 million insertions on its own — at 1M inserts/s of total capacity, it would monopolize the whole fan-out fleet for 100 seconds.</li>
<li>Feed cache size: keep the latest <strong>800</strong> entries per user (Twitter has publicly described keeping a bounded list of roughly this size per home timeline). Each entry is a post id plus its 8-byte score, 16 bytes, plus sorted-set overhead of roughly 4× → ~64 bytes × 800 ≈ <strong>50 KB per user</strong>. For 300M active users: 300M × 50 KB ≈ <strong>15 TB</strong> of RAM. With 64 GB usable per Redis node and 2 replicas, that is ~235 primaries and ~700 nodes in total — large but realistic. Caching only users active in the last 30 days, and storing compact encodings, cuts this substantially.</li>
<li>Post objects: 150M/day × ~1 KB ≈ 150 GB/day; a hot-post cache of the last day or two fits in a few hundred GB of Redis or Memcached.</li>
</ul>

<h3>3. API design</h3>
<pre><code data-lang="http">POST /v1/posts
Idempotency-Key: 0b7c...
{ "text": "Shipping the new release today", "media_ids": ["m_91f2"] }
201 Created
{ "post_id": "1866301447382401024", "created_at": "2026-12-10T09:14:03Z" }

GET /v1/feed?limit=20&amp;cursor=eyJzIjoxODY2MzAxNDQ3MzgyNDAxMDI0fQ
200 OK
{
  "items": [
    { "post_id": "1866301447382401024",
      "author": { "id": 77, "handle": "dev_ana", "avatar": "https://cdn.example/a/77.webp" },
      "text": "Shipping the new release today",
      "media": [ { "type": "image", "url": "https://cdn.example/p/91f2/640.webp" } ],
      "like_count": 312, "reply_count": 18, "liked_by_me": false,
      "created_at": "2026-12-10T09:14:03Z" }
  ],
  "next_cursor": "eyJzIjoxODY2MjkxMjAwMDAwMDAwMDAwfQ"
}

PUT    /v1/users/{id}/followers/me     → 204   (follow)
DELETE /v1/users/{id}/followers/me     → 204   (unfollow)
</code></pre>
<p>The cursor is opaque to the client. For a chronological feed it encodes the sort key of the last item returned (e.g. its post id, which is time-ordered); for a ranked feed it encodes a session snapshot id and position. We never use <code>offset</code>: new posts arriving at the top would shift every page and cause duplicates or gaps.</p>

<h3>4. Data model</h3>
<pre><code data-lang="text">posts         (post_id PK, author_id, text, media_ids, created_at, deleted)
                -- sharded by post_id; post_id is Snowflake-style (time-ordered)
user_posts    (author_id, post_id DESC)
                -- per-author timeline index, sharded by author_id
following     (follower_id, followee_id)     -- "whom do I follow"
followers     (followee_id, follower_id)     -- "who follows me" (fan-out input)
users         (user_id PK, follower_count, is_celebrity, last_active_at, ...)

Redis:
  feed:{user_id}    sorted set  member=post_id  score=created_at (ms)
                    capped at 800 entries
  post:{post_id}    hash/blob of the post object (hydration cache)
  uposts:{author}   recent post ids of celebrity authors (pull path)
</code></pre>
<p>Posts and the social graph go in a horizontally scalable store — sharded MySQL/PostgreSQL or a wide-column store; both are proven at this scale. The important point is that the <strong>feed itself is a cache</strong>: a derived, rebuildable list of post ids. It holds ids, not post bodies, so edits and deletes only touch one place and each post's bytes are stored once.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 WRITE PATH
 ┌────────┐  POST  ┌──────────┐  insert  ┌───────────┐
 │ Author │───────▶│ Post svc │─────────▶│ Posts DB  │
 └────────┘        └────┬─────┘          └───────────┘
                        │ post.created (Kafka)
                        ▼
                 ┌─────────────┐ followers  ┌───────────┐
                 │ Fan-out     │◀───────────│ Graph svc │
                 │ workers     │            └───────────┘
                 └──────┬──────┘
         skip if author │ ZADD feed:{follower} for each
         is a celebrity ▼ active follower, trim to 800
                 ┌─────────────────────┐
                 │ Redis feed cache    │
                 └──────────▲──────────┘
 READ PATH                  │ 1 ZREVRANGE ids
 ┌────────┐  GET   ┌────────┴─┐ 2 celebrity ids  ┌──────────────┐
 │ Reader │───────▶│ Feed svc │─────────────────▶│ uposts cache │
 └────────┘        └────┬─────┘                  └──────────────┘
                        │ 3 merge, rank, filter
                        │ 4 hydrate via post cache + counts
                        ▼
                  JSON page + next_cursor
</pre>
<p class="caption">Hybrid fan-out: normal authors are pushed into followers' feeds; celebrity posts are pulled and merged at read time.</p>
<p><strong>Publishing.</strong> The post service stores the post, adds it to the author's <code>user_posts</code>, writes it into the author's own feed synchronously (so the author sees it instantly), and emits <code>post.created</code>. Fan-out workers page through the author's followers in batches of a few thousand and pipeline <code>ZADD</code> plus <code>ZREMRANGEBYRANK</code> commands into each follower's feed.</p>
<p><strong>Reading.</strong> The feed service reads the user's precomputed list, fetches recent posts from the (few) celebrities the user follows, merges them, applies filters (blocked or muted accounts, deleted posts), ranks, hydrates post objects and counts in one multi-get, and returns a page.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: fan-out on write, on read, or hybrid</h4>
<table><thead><tr><th></th><th>Fan-out on write (push)</th><th>Fan-out on read (pull)</th><th>Hybrid</th></tr></thead><tbody>
<tr><td>Work done</td><td>At post time, per follower</td><td>At read time, per followee</td><td>Push for most, pull for celebrities</td></tr>
<tr><td>Read cost</td><td>One cache read: very fast</td><td>Query ~200 timelines and merge: slow</td><td>Cache read plus a few pulls</td></tr>
<tr><td>Write cost</td><td>Followers × posts; explodes for celebrities</td><td>One write</td><td>Bounded</td></tr>
<tr><td>Wasted work</td><td>Feeds of inactive users</td><td>None</td><td>Small (skip inactive users)</td></tr>
<tr><td>Freshness</td><td>Delayed by fan-out lag</td><td>Always fresh</td><td>Fresh</td></tr>
</tbody></table>
<p>Pure push gives the fastest reads but turns one celebrity post into minutes of backlog for everyone. Pure pull makes every feed load a scatter-gather over hundreds of per-author timelines — at 100,000 reads/s that is tens of millions of timeline reads per second. The <strong>hybrid</strong> marks accounts above a follower threshold (say 100,000 — tuned from measurements) as celebrities. Their posts are not fanned out; instead each reader pulls the recent posts of the celebrities they follow, from a small, heavily cached per-author list. Because users typically follow only a handful of celebrities, the read-time merge is cheap, and the write path is bounded by the threshold. Two more refinements: <strong>skip inactive users</strong> (no login for 30 days) during fan-out and rebuild their feed on next login; and process fan-out for <strong>recently active users first</strong> so the people most likely to look see the post soonest.</p>

<h4>Deep dive 2: the feed cache in Redis</h4>
<pre><code data-lang="text"># fan-out worker, pipelined for a batch of followers
ZADD   feed:42  1796894043000  1866301447382401024    # score, member
ZREMRANGEBYRANK feed:42 0 -801          # keep newest 800

# read the first page (newest 50 ids, then filter/merge/rank)
ZREVRANGE feed:42 0 49

# next page: entries strictly older than the cursor timestamp
ZREVRANGEBYSCORE feed:42 (1796891400000 -inf LIMIT 0 50
# (Redis 6.2+ also offers ZRANGE ... BYSCORE REV / ZRANGE ... REV)
</code></pre>
<p>Using the creation time in milliseconds as the score makes ordering and cursors trivial. (Why not the 64-bit post id itself? Redis scores are double-precision floats, which represent integers exactly only up to 2<sup>53</sup>, so large Snowflake ids would lose precision; ties on the same millisecond are broken by member, and the cursor carries both score and id.) The feed cache is sharded by <code>user_id</code> across a Redis cluster with replicas. It is a <strong>cache, not the source of truth</strong>: if a node is lost, affected users' feeds are rebuilt on demand by pulling from <code>user_posts</code> of their followees — the same code path used for inactive users. That rebuild is expensive (a pull over ~200 authors), so rebuild requests are rate limited and coalesced to avoid a thundering herd after a failover. Users scrolling past 800 entries fall back to the pull path, which is acceptable because very few scroll that far.</p>

<h4>Deep dive 3: ranking</h4>
<p>Most large feeds are ranked rather than strictly chronological. Ranking is a two-stage pipeline: <strong>candidate generation</strong> takes the ~500–1,000 newest ids from the precomputed feed plus celebrity posts (and, in some products, recommended posts from outside the follow graph); <strong>scoring</strong> fetches features (author affinity, post age, engagement so far, media type, past interactions) and applies a model that predicts the probability of engagement; finally <strong>business rules</strong> enforce diversity (no five posts in a row from one author), freshness and policy filters. The scoring stage must fit in a budget of roughly 50 ms, so features are precomputed and cached, and the model is light. Ranking creates a pagination problem: if we re-rank on every page, items move between pages. The fix is to rank once per session, store the ordered list of ids in a short-lived cache (<code>ranked:{user}:{session}</code>, TTL ~30 minutes), and let the cursor be an index into that snapshot. A "new posts" pill invites the user to refresh, which starts a new snapshot.</p>

<h4>Deep dive 4: hydration, media, edits and deletes</h4>
<p>The feed holds ids; hydration fetches post objects with one multi-get from the post cache (hit rates are very high because recent posts are hot), author profiles from a user cache, and counts from a counter service. Media URLs point at the CDN (see the photo-sharing case study), so the feed response stays small — about 1–2 KB per item, 20–40 KB per page. Deletes and privacy changes are applied at read time: the hydrator drops posts marked deleted or from blocked authors, so we never need to scrub 100 million feed caches; a background job can lazily remove stale ids. Unfollows are similar: filter at read time, clean up lazily.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Fan-out backlog:</strong> spikes (major sports events) can push fan-out lag past the 5-second target. Kafka buffers the work; workers autoscale on consumer lag; under extreme load we can temporarily raise the celebrity threshold so more authors are served by pull.</li>
<li><strong>Hot celebrity reads:</strong> millions of readers merging the same celebrity's recent posts hit one cache key. Replicate hot keys across nodes or cache them in-process on feed servers for a few seconds.</li>
<li><strong>Redis memory:</strong> the largest cost. Cap entries, cache only active users, store compact ids.</li>
<li><strong>Consistency:</strong> followers see posts at slightly different times; the author always sees their own post immediately because it is written synchronously into their feed.</li>
<li><strong>Graceful degradation:</strong> if the ranking service is slow, fall back to chronological order; if hydration of counts fails, render posts without counts rather than failing the page (see <em>Architecture › Resilience patterns</em>).</li>
<li><strong>Trade-offs made:</strong> memory and write amplification in exchange for fast reads; a celebrity threshold that adds read-time merging in exchange for a bounded write path; snapshot ranking in exchange for stable pagination.</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How do you show new posts in real time?"</strong> Push a lightweight "N new posts" signal over a WebSocket or SSE connection (see <em>Networking › Real-time communication</em>); the client refreshes on tap.</li>
<li><strong>"How do you insert ads?"</strong> A separate ad service returns candidates; the feed service blends them at fixed or model-chosen slots after ranking.</li>
<li><strong>"What if a user follows 5,000 accounts?"</strong> Push still works; the pull merge for celebrities is bounded by caching per-author lists and capping how many celebrities are merged per request.</li>
<li><strong>"How do you go multi-region?"</strong> Feed caches per region, built from replicated post events; users are pinned to a home region.</li>
<li>Groups and pages, "seen" tracking to avoid re-showing posts, and notifications for mentions (see the notification system case study).</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Compute the fan-out number (posts × average followers) and the celebrity number (one post × 100M followers) before choosing. Those two numbers make the case for the hybrid far better than adjectives.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Storing full post objects inside each follower's feed. Edits and deletes then require rewriting millions of copies, and memory multiplies by the payload size. Store ids and hydrate.</p>
</div>
`,
      takeaways: [
        "Fan-out on write gives one-read feeds but costs posts times followers in writes; fan-out on read is cheap to write and expensive to read.",
        "The hybrid pushes posts from normal accounts and pulls celebrity posts at read time, bounding the write path.",
        "The feed is a capped Redis sorted set of post ids, a rebuildable cache rather than the source of truth.",
        "Hydrate posts at read time so edits, deletes and blocks are applied in one place.",
        "Paginate with opaque cursors; for ranked feeds, rank once per session and page through the snapshot.",
        "Skip inactive users during fan-out and rebuild their feeds on login."
      ],
      quiz: [
        {
          q: "An account with 100 million followers posts. Why is pure fan-out on write a problem?",
          options: ["Redis cannot store a post with that many followers", "The post must be inserted into 100 million feeds, creating a large backlog that delays everyone's posts", "Followers would see the post before the author", "Fan-out on write cannot preserve chronological order"],
          answer: 1,
          explain: "Write amplification equals the follower count. One celebrity post can occupy the fan-out fleet for minutes, delaying all other posts. The other options are not real constraints."
        },
        {
          q: "In the hybrid model, how does a reader see posts from celebrities they follow?",
          options: ["Celebrity posts are emailed to followers", "Celebrity posts are fanned out only to followers who are online", "The feed service pulls recent posts from each followed celebrity at read time and merges them with the precomputed feed", "Celebrity posts are excluded from home feeds"],
          answer: 2,
          explain: "Celebrities are skipped during fan-out; their recent post lists are cached and merged into the reader's feed at request time. This keeps both writes and reads bounded."
        },
        {
          q: "Why does the design use cursors rather than offset-based pagination?",
          options: ["New posts arriving at the top shift offsets, causing duplicated or skipped items between pages", "Offsets are not supported by Redis sorted sets", "Cursors make responses smaller", "Offsets require a SQL database"],
          answer: 0,
          explain: "With offsets, page 2 is computed against a list that has changed since page 1. A cursor anchored to the last seen sort key (or a ranked snapshot position) is stable."
        },
        {
          q: "Why do feed caches store post ids rather than full post objects?",
          options: ["Ids compress better in JSON", "Redis sorted sets cannot hold strings", "Ranking models only accept integers", "Edits and deletes then touch a single copy, and memory does not multiply by post size"],
          answer: 3,
          explain: "Storing ids keeps each post stored once; hydration at read time applies edits, deletes and privacy filters. Copying full objects into millions of feeds wastes memory and makes changes expensive."
        },
        {
          q: "What happens when a Redis node holding feed caches is lost?",
          options: ["Affected users lose their feeds permanently", "Affected feeds are rebuilt on demand by pulling recent posts from followees, with rate limiting to avoid a stampede", "The whole cluster must be restored from backup before any feed can load", "Users must re-follow everyone"],
          answer: 1,
          explain: "The feed cache is derived data. It can be reconstructed from the per-author timelines; rebuilds are coalesced and rate limited to protect the stores."
        }
      ],
      reading: [
        "System Design Interview, Vol. 1 (Alex Xu), ch. 11: Design a News Feed System",
        "Designing Data-Intensive Applications (Kleppmann), ch. 1: the Twitter home timeline example",
        "Raffi Krikorian, Timelines at Scale (QCon talk)"
      ]
    },
    {
      id: "cs-typeahead",
      title: "Design search autocomplete (typeahead)",
      minutes: 16,
      level: "Intermediate",
      summary: "Top-k query suggestions within a keystroke: a trie with precomputed top-k per node, an offline aggregation and trie-building pipeline, sharded serving, browser and CDN caching, a latency budget, and personalization and filtering.",
      body: `
<p>Search autocomplete (typeahead) suggests completions as you type: type "how to b" and see "how to boil eggs", "how to buy bitcoin", "how to block a number". It looks small, but it is one of the most latency-sensitive features on the web — a suggestion that arrives after the user typed the next character is worthless — and it runs on every keystroke of every user, so it often receives more requests than search itself. The design splits cleanly into two halves: an <strong>online serving path</strong> that must answer a prefix lookup in a few milliseconds, and an <strong>offline data path</strong> that turns billions of logged queries into a compact, ranked, filtered index. Getting the split right is the whole problem.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Given a prefix, return the top <strong>k</strong> (say 8) most relevant completions.</li>
<li>Relevance is primarily <strong>popularity</strong> (how often the full query was searched), weighted towards recent activity.</li>
<li>Suggestions must exclude offensive, dangerous or personally identifying queries, and support urgent removal.</li>
<li>Support multiple languages/markets; optional light personalization (the user's own recent searches).</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Latency:</strong> suggestions must render within roughly 100 ms of a keystroke to feel instant; server-side p99 &lt; 20 ms.</li>
<li><strong>High availability:</strong> autocomplete failing should degrade silently (search still works), but it should rarely fail.</li>
<li><strong>Freshness:</strong> daily rebuilds are acceptable for the main index; trending events should surface within minutes to an hour (handled as an extension layer).</li>
<li>Eventual consistency is fine: two users may briefly see different suggestions.</li>
</ul>
<h4>Out of scope</h4>
<p>Spell correction, full search results, rich entity cards and query understanding.</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>100 million DAU</strong>, each doing about <strong>10 searches per day</strong> → 1 billion searches/day.</p>
<ul>
<li>Average query length ~20 characters. With client-side debouncing, the client sends a request roughly every 2–3 characters → ~8 suggestion requests per search → <strong>8 billion requests/day</strong> ≈ <strong>93,000 QPS</strong> average and around <strong>200,000 QPS</strong> at peak.</li>
<li>Query logs: 1B searches × ~50 bytes (query, timestamp, locale, coarse user/session hash) ≈ <strong>50 GB/day</strong> of raw logs.</li>
<li>Index size: after aggregation, keep queries searched at least a few times by distinct users — say <strong>50 million distinct queries</strong> per market. Shared prefixes mean each query adds only ~5 new trie nodes on average → ~250 million nodes. Each node stores a small child map and a top-10 list of query ids (10 × 4 bytes) → roughly 100 bytes/node → <strong>~25 GB</strong>, plus the query string table (50M × ~28 bytes ≈ 1.4 GB).</li>
<li>Serving fleet: ~27 GB fits in RAM on one large server. A server doing pure in-memory lookups can comfortably handle on the order of 10,000–20,000 QPS (network and serialization bound). Peak 200,000 QPS / 15,000 ≈ 14 servers, and a CDN absorbs a large share of traffic (see below), so a few dozen replicas across regions is ample.</li>
</ul>
<p>The insight from the math: for a single market, the index fits in memory and <strong>replication, not sharding, provides throughput</strong>. Sharding becomes necessary for many languages, much larger vocabularies, or richer per-node data.</p>

<h3>3. API design</h3>
<pre><code data-lang="http">GET /v1/suggest?q=how%20to%20b&amp;locale=en-US&amp;limit=8
200 OK
Cache-Control: public, max-age=300
{
  "prefix": "how to b",
  "suggestions": [
    { "text": "how to boil eggs" },
    { "text": "how to buy bitcoin" },
    { "text": "how to block a number" },
    { "text": "how to bake bread" }
  ],
  "index_version": "2026-12-10T02:00Z"
}

POST /v1/search-log            (fire-and-forget, batched by the client)
{ "query": "how to bake bread", "locale": "en-US", "ts": 1796866000, "selected_suggestion": 3 }
</code></pre>
<p>The prefix is normalized before lookup (lowercase, Unicode normalization, trimmed and collapsed whitespace), so <code>"How  To B"</code> and <code>"how to b"</code> hit the same cache entry. Responses for the global (non-personalized) suggestions are <strong>public and cacheable</strong> — that single header is one of the biggest scaling levers in the design.</p>

<h3>4. Data model</h3>
<pre><code data-lang="text">Offline (data warehouse / lake):
  search_logs     (ts, locale, query_norm, user_hash, ...)      -- partitioned by day
  query_counts    (locale, query_norm, day, count, distinct_users)
  query_scores    (locale, query_norm, score)                    -- decayed, filtered
  blocklist       (pattern, reason, added_by, added_at)

Build artifact (object storage, versioned):
  trie/en-US/2026-12-10T02:00Z/shard-03.bin    -- immutable serialized trie

Online:
  in-memory trie per shard on each serving node
  kill-switch set: queries removed urgently (replicated config, checked at serve time)
</code></pre>
<p>The serving index is <strong>immutable and rebuilt</strong>, not updated in place. That makes serving nodes simple (read-only memory, no locks), deployment safe (atomic swap, instant rollback to the previous version) and testing possible (diff old versus new suggestions before rollout).</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ONLINE PATH
 ┌─────────┐ debounce ┌────────────┐ miss ┌──────────────┐
 │ Browser │─────────▶│ CDN edge   │─────▶│ Suggest API  │
 │ (local  │◀─────────│ (prefix →  │◀─────│ routes by    │
 │  cache) │  top-k   │  top-k)    │      │ prefix shard │
 └────┬────┘          └────────────┘      └──────┬───────┘
      │ search logs                              ▼
      │                               ┌────────────────────┐
      │                               │ Trie servers       │
      │                               │ (in-memory, N reps)│
      │                               └─────────▲──────────┘
 OFFLINE PATH                                   │ load + swap
      ▼                                         │
 ┌─────────┐   ┌───────────────┐   ┌────────────┴───────┐
 │ Kafka   │──▶│ Aggregation   │──▶│ Trie builder       │
 │ (logs)  │   │ (Spark daily: │   │ (top-k per node,   │
 └─────────┘   │ counts, decay,│   │ shard, serialize → │
               │ filters)      │   │ object storage)    │
               └───────────────┘   └────────────────────┘
</pre>
<p class="caption">Online lookups hit three cache layers before a trie server; offline jobs rebuild the trie from logs and ship immutable snapshots.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: a trie with top-k cached at every node</h4>
<p>A <strong>trie</strong> (prefix tree) stores strings character by character; every node represents a prefix. A naive lookup walks to the prefix node (O(p) for prefix length p) and then traverses the entire subtree to find the most popular completions — for a one-letter prefix that subtree holds millions of queries, far too slow. The standard fix is to <strong>precompute the top-k completions at every node</strong> during the offline build. A lookup then becomes: walk p characters, return the stored list. Lookup cost is O(p) and independent of how many queries share the prefix. The price is memory (k references per node) and the fact that the trie must be rebuilt to change rankings — acceptable because we rebuild offline anyway.</p>
<pre><code data-lang="python">import heapq

K = 8

class Node:
    __slots__ = ("children", "top")
    def __init__(self):
        self.children = {}   # char -&gt; Node
        self.top = []        # [(score, query)] best K, filled bottom-up

def build(scored_queries):
    root = Node()
    for query, score in scored_queries:          # insert every query
        node = root
        for ch in query:
            node = node.children.setdefault(ch, Node())
        node.top = [(score, query)]               # terminal: itself
    fill_top_k(root)
    return root

def fill_top_k(node):
    # post-order: a node's top-K is the best K among itself and its children
    candidates = list(node.top)
    for child in node.children.values():
        fill_top_k(child)
        candidates.extend(child.top)
    node.top = heapq.nlargest(K, candidates)

def suggest(root, prefix):
    node = root
    for ch in prefix:
        node = node.children.get(ch)
        if node is None:
            return []
    return [q for _, q in node.top]
</code></pre>
<p>In production the trie is serialized compactly: children in sorted arrays rather than hash maps, query strings stored once and referenced by 32-bit id, and long single-child chains collapsed (a radix tree). An alternative is to skip the trie entirely and store a <strong>prefix → top-k table</strong> in a key-value store (Redis, RocksDB, Cassandra), with one row per prefix up to a maximum length such as 20 characters.</p>
<table><thead><tr><th>Index</th><th>Pros</th><th>Cons</th></tr></thead><tbody>
<tr><td>In-memory trie with top-k</td><td>Compact (shared prefixes); microsecond lookups; easy fuzzy extensions</td><td>Custom serving code; must fit shard in RAM</td></tr>
<tr><td>Prefix → top-k in a KV store</td><td>Off-the-shelf storage; trivially sharded by key</td><td>Duplicates data for every prefix; network hop per lookup</td></tr>
</tbody></table>
<p><strong>Choice:</strong> in-memory trie snapshots for serving; the prefix table is a reasonable answer if the team prefers managed storage over custom servers.</p>

<h4>Deep dive 2: data collection and aggregation</h4>
<p>Search frontends log each <strong>submitted</strong> query (not every keystroke) to Kafka. A daily batch job (Spark or similar — see <em>Data processing › Batch vs stream processing</em>) normalizes queries, counts them per locale, and computes a <strong>time-decayed score</strong> so recent popularity outweighs old: for example <code>score = Σ count(day) × 0.9^(age in days)</code> over the last 30–90 days. Logging volume can be cut by <strong>sampling</strong> (log 1 in 10 searches and scale counts), since we need relative popularity, not exact numbers. Filtering happens here, before anything reaches the index:</p>
<ul>
<li><strong>Minimum support:</strong> drop queries searched fewer than N times or by fewer than M distinct users. This removes the long tail (most distinct queries are searched once) and protects privacy — a query that only one person typed may contain their name, address or phone number.</li>
<li><strong>PII patterns:</strong> drop queries that look like emails, phone numbers, card numbers or tracking codes.</li>
<li><strong>Policy blocklist:</strong> remove hateful, sexual, violent or dangerous completions, and suggestions that make defamatory claims about people.</li>
<li><strong>Manipulation defence:</strong> count distinct users rather than raw requests, so a bot repeating a query cannot push it into suggestions.</li>
</ul>

<h4>Deep dive 3: building, sharding and deploying the trie</h4>
<p>The trie builder reads <code>query_scores</code>, builds one trie per locale (or per shard), serializes it and uploads an immutable, versioned snapshot to object storage. Serving nodes download the new version in the background, load it into a second memory region, run health checks (known prefixes return sane results), and <strong>atomically swap</strong> a pointer. Rollback is swapping back. Memory must hold two versions during the swap — plan for it.</p>
<p>When a locale outgrows one machine, shard by prefix. Sharding by first letter is the naive answer and is badly skewed: in English far more queries start with "s" or "c" than with "x" or "z". Better options are <strong>range sharding on measured traffic</strong> (the builder computes split points such as <code>a–ca</code>, <code>cb–f</code>, … so each shard gets similar volume) or hashing the first two or three characters. Every prefix of length ≥ the shard key length maps to exactly one shard; the top-level nodes (prefixes of length 1–2) are small and replicated everywhere. A shard map, versioned alongside the snapshot, tells the API router where to send each prefix. Each shard is replicated for throughput and availability (see <em>Databases › Partitioning</em>).</p>

<h4>Deep dive 4: caching and the latency budget</h4>
<table><thead><tr><th>Stage</th><th>Typical time</th><th>How we keep it there</th></tr></thead><tbody>
<tr><td>Debounce on client</td><td>~50–150 ms (deliberate)</td><td>Skip requests while the user types quickly</td></tr>
<tr><td>Browser cache hit</td><td>~0 ms</td><td>Backspacing and retyping reuse responses</td></tr>
<tr><td>Network to CDN edge</td><td>~10–40 ms</td><td>Edge close to users; HTTP/2 or HTTP/3 connection reuse</td></tr>
<tr><td>Edge to origin (on miss)</td><td>~20–80 ms</td><td>Regional serving clusters</td></tr>
<tr><td>Trie lookup + serialization</td><td>~1–5 ms</td><td>In-memory, precomputed top-k</td></tr>
<tr><td>Render in UI</td><td>~5–15 ms</td><td>Small payload (well under 1 KB)</td></tr>
</tbody></table>
<p>Caching works unusually well here because traffic is concentrated on short prefixes: there are only 26 one-letter and 676 two-letter Latin prefixes, and they receive a large share of all requests. The CDN caches responses keyed by normalized prefix and locale for a few minutes, so most short-prefix traffic never reaches origin. The browser caches recent responses for the session. Clients can also <strong>prefetch</strong>: when showing suggestions for "how to", fetch the next likely prefixes in the background. Note that the request is cancelled or ignored if a newer keystroke's response arrives first — clients must discard out-of-order responses.</p>

<h4>Deep dive 5: personalization, trending and filtering at serve time</h4>
<p>Personalized results cannot be served from a shared CDN cache. The clean solution is to <strong>blend on the client</strong>: the app keeps the user's own recent searches locally (or fetches a small per-user list once per session) and merges matching ones above the cacheable global suggestions. Server-side personalization (location, language, signed-in history) adds a second, non-cacheable call with a smaller fleet behind it. <strong>Trending</strong> queries come from a streaming job (Flink) that counts the last hour of searches and detects spikes; it publishes a small "trending" trie every few minutes that the serving layer merges with the daily snapshot. Finally, a <strong>serve-time kill switch</strong> — a replicated set of blocked queries pushed to every server within seconds — removes a harmful suggestion immediately, without waiting for the next build.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Stale index:</strong> if the build pipeline fails, keep serving the last good snapshot and alert; stale suggestions are far better than none.</li>
<li><strong>Bad build:</strong> a bug can ship garbage to every user at once. Automated diff checks between versions and canary rollout to a fraction of servers guard against it (see <em>Reliability › Deployment strategies</em>).</li>
<li><strong>Hot prefixes and traffic spikes:</strong> absorbed by CDN and browser caches; trie servers scale horizontally as stateless replicas.</li>
<li><strong>Out-of-order responses:</strong> the client must tag requests and ignore late responses for old prefixes.</li>
<li><strong>Languages:</strong> CJK input methods compose characters before committing, so "keystrokes" differ; tokenization and normalization rules are per locale.</li>
<li><strong>Trade-offs made:</strong> freshness (daily batch plus a trending layer) in exchange for a simple, immutable, fast index; memory for precomputed top-k in exchange for O(prefix) lookups; client-side blending of personalization in exchange for keeping the global path cacheable.</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How would you handle typos?"</strong> Fuzzy matching within edit distance 1 on the trie, or a separate spell-correction model that rewrites the prefix first.</li>
<li><strong>"How would you suggest completions mid-query?"</strong> Index suffix tokens or use an n-gram language model for the last word.</li>
<li><strong>"How do you evaluate quality?"</strong> Offline metrics on held-out logs (mean reciprocal rank of the query the user eventually typed) and online A/B tests on keystrokes saved.</li>
<li><strong>"How would you support product search on an e-commerce site?"</strong> Same architecture, but candidates come from the catalogue and are weighted by sales and stock.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Separate the offline and online paths explicitly on your diagram. Interviewers often probe whether you update the trie in place on every search; the strong answer is "no — aggregate offline, build immutable snapshots, swap atomically, and add a small streaming layer for trends".</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Sharding by first letter. Traffic and data are heavily skewed across letters, so some shards melt while others idle. Split on measured volume instead.</p>
</div>
`,
      takeaways: [
        "Precompute the top-k completions at every trie node so a lookup costs O(prefix length) regardless of how many queries share the prefix.",
        "Build the index offline from aggregated, time-decayed, filtered query counts and ship immutable snapshots that servers swap atomically.",
        "For one market the index fits in memory, so replicas provide throughput; shard by measured prefix ranges only when needed, never naively by first letter.",
        "Browser caching, debouncing and CDN caching of short prefixes remove most requests before they reach the servers.",
        "Blend personalization on the client to keep global suggestions cacheable, and keep a serve-time kill switch for urgent removals.",
        "Require a minimum number of distinct users per query to drop the long tail, resist manipulation and protect privacy."
      ],
      quiz: [
        {
          q: "Why store the top-k completions at every trie node?",
          options: ["To reduce the memory used by the trie", "So a lookup only walks the prefix instead of traversing the whole subtree below it", "So the trie can be updated in place on every search", "Because tries cannot otherwise store strings longer than 20 characters"],
          answer: 1,
          explain: "Without precomputation, a short prefix requires scanning millions of descendants. Precomputed lists make lookup O(prefix length) at the cost of extra memory, not less."
        },
        {
          q: "Which caching layer handles the largest share of autocomplete traffic for short prefixes?",
          options: ["The CDN edge, because a few thousand short prefixes receive a large fraction of requests", "The relational database buffer pool", "A per-user Redis cache on the origin", "None; autocomplete responses cannot be cached"],
          answer: 0,
          explain: "Short prefixes are few and extremely popular, so non-personalized responses cache very well at the edge. Per-user caches do not help shared traffic, and the database is not on the serving path."
        },
        {
          q: "A harmful suggestion is reported and must disappear within minutes. What does the design rely on?",
          options: ["Rebuilding and redeploying the trie immediately", "Asking the CDN to purge every cached prefix", "Waiting for the next daily build", "A serve-time kill-switch list replicated to all servers and applied before returning results"],
          answer: 3,
          explain: "A rebuild takes too long. A small replicated blocklist filters at serve time within seconds; targeted CDN purges for affected prefixes can complement it."
        },
        {
          q: "Why require that a query be searched by a minimum number of distinct users before it can be suggested?",
          options: ["It speeds up the trie build", "It is required for Unicode normalization", "It drops the long tail, resists bot manipulation and avoids leaking private queries", "It reduces the number of trie shards to exactly one"],
          answer: 2,
          explain: "Rare queries may contain personal data, and counting distinct users prevents a single client from inflating a query. Shrinking the index is a side benefit."
        }
      ],
      reading: [
        "System Design Interview, Vol. 1 (Alex Xu), ch. 13: Design a Search Autocomplete System",
        "Introduction to Information Retrieval (Manning, Raghavan, Schütze), ch. 3: Dictionaries and tolerant retrieval",
        "Designing Data-Intensive Applications (Kleppmann), ch. 10: Batch processing"
      ]
    },
    {
      id: "cs-web-crawler",
      title: "Design a web crawler",
      minutes: 18,
      level: "Advanced",
      summary: "A polite, distributed crawler for a billion pages a month: URL frontier with priority and per-host politeness queues, robots.txt and DNS caching, fetchers, URL-seen Bloom filters, content dedup with checksums and SimHash, and trap defence.",
      body: `
<p>A web crawler downloads pages, extracts their links, and follows those links to download more pages. Search engines use crawlers to build their index; others use them for archiving, price monitoring, SEO tools and training-data collection. The algorithm fits on a napkin — breadth-first search over a graph — but the graph is the public web: billions of pages on millions of hosts, many slow, some hostile, some infinite. A production crawler must be <strong>polite</strong> (never overload a site), <strong>prioritized</strong> (fetch important pages first), <strong>deduplicated</strong> (the same content lives at many URLs), and <strong>robust</strong> (spider traps, malformed HTML, servers that hang). This case study designs a crawler for one billion pages per month and focuses on the URL frontier, which is where most of the real engineering lives.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Start from seed URLs, fetch HTML pages, extract links, and keep crawling.</li>
<li>Store fetched content (and metadata: status, headers, fetch time) for a downstream indexer.</li>
<li>Obey <code>robots.txt</code> and per-host politeness; identify ourselves with a clear user agent.</li>
<li>Prioritize important pages and <strong>recrawl</strong> pages according to how often they change.</li>
<li>Skip duplicate URLs and duplicate or near-duplicate content.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Scale:</strong> 1 billion pages per month, with room to grow 10×.</li>
<li><strong>Politeness:</strong> at most one concurrent connection and roughly one request every few seconds per host, unless the site allows more.</li>
<li><strong>Robustness:</strong> no single bad host, trap or crashed machine stalls the crawl; progress survives restarts.</li>
<li><strong>Extensibility:</strong> new content types and processors can be plugged in.</li>
</ul>
<h4>Out of scope</h4>
<p>Indexing and ranking, JavaScript rendering (discussed as an extension), images and video, and login-protected content.</p>

<h3>2. Capacity estimation</h3>
<ul>
<li>Fetch rate: 1,000,000,000 pages / (30 days × 86,400 s) = 1B / 2.592M s ≈ <strong>386 pages/s</strong> average. Plan for ~<strong>1,000 pages/s</strong> peak capacity to catch up after outages.</li>
<li>Page size: assume ~100 KB average for HTML → 1B × 100 KB = <strong>100 TB/month</strong> raw; HTML compresses roughly 4–5× → ~<strong>25 TB/month</strong> stored. Keeping five years of monthly snapshots would be ~1.5 PB; most crawlers keep only the latest version plus change history metadata.</li>
<li>Bandwidth: 386 pages/s × 100 KB ≈ 39 MB/s ≈ <strong>310 Mbit/s</strong> average; provision ~1 Gbit/s for peaks.</li>
<li>Concurrency (Little's law): if a fetch takes ~1 s end to end (DNS, TCP and TLS handshakes, slow servers), then 1,000 pages/s needs ~<strong>1,000 fetches in flight</strong>. With asynchronous I/O one machine can hold thousands of connections, but parsing and politeness bookkeeping consume CPU, so plan ~10–20 crawler machines.</li>
<li>Links: ~50 outlinks per page → <strong>50 billion links extracted per month</strong>, most of them duplicates. Suppose ~10 billion distinct URLs are known.</li>
<li>URL-seen filter: a Bloom filter for n = 10 billion URLs at false-positive rate p = 1% needs m = −n ln p / (ln 2)<sup>2</sup> ≈ 9.6 bits per URL → 96 Gbit ≈ <strong>12 GB</strong>. A hash set of 8-byte fingerprints would need 80 GB plus overhead.</li>
<li>Content fingerprints: 1B pages × 8-byte SimHash ≈ <strong>8 GB</strong> per month of fingerprints.</li>
<li>Hosts: assume ~100 million distinct hosts; most are tiny, and a small number of large sites hold a big share of pages.</li>
</ul>
<p>The numbers show what is hard. Raw throughput (~400 pages/s) is modest; the difficulty is spreading it over millions of hosts while hitting each one gently, and handling ~50 billion link discoveries per month.</p>

<h3>3. API design</h3>
<p>A crawler is mostly internal, so the "API" is a set of control endpoints and messages between components.</p>
<pre><code data-lang="http">POST /v1/seeds
{ "urls": ["https://example.org/", "https://news.example.com/"], "priority": 0.9 }
202 Accepted   { "accepted": 2 }

GET /v1/hosts/news.example.com
{ "host": "news.example.com", "robots_fetched_at": "2026-12-10T03:00:00Z",
  "crawl_delay_s": 2, "queued_urls": 18234, "last_fetch_at": "2026-12-10T09:13:58Z",
  "error_rate_1h": 0.01, "paused": false }

POST /v1/hosts/news.example.com/pause      → 204   (operator or abuse report)
</code></pre>
<pre><code data-lang="json">{
  "type": "fetch_result",
  "url": "https://news.example.com/world/article-1182",
  "url_hash": "6c0f9e1a33b2d4e7",
  "http_status": 200,
  "fetched_at": "2026-12-10T09:14:01Z",
  "content_type": "text/html; charset=utf-8",
  "content_ref": "warc/2026/12/10/part-00417.warc.gz#offset=88213301",
  "checksum": "a91f02c77e3d5b10",
  "simhash": "f3a1c0de99b24e77",
  "outlinks": 63
}
</code></pre>

<h3>4. Data model</h3>
<pre><code data-lang="text">url_state   (url_hash PK, url, host, status, http_status, last_fetched_at,
             next_fetch_at, priority, change_rate, checksum, simhash)
             -- wide-column store (Bigtable/HBase/Cassandra), keyed by url_hash
host_state  (host PK, robots_rules, robots_expires_at, crawl_delay_s,
             last_fetch_at, error_count, ip_list, dns_expires_at)
content     WARC files in object storage, appended in large batches;
             url_state.content_ref points into them
frontier    on-disk queues with in-memory head/tail buffers (per crawler node)
seen        Bloom filter of normalized URL fingerprints (per crawler node,
             partitioned like the frontier)
</code></pre>
<p>The URL table is huge (billions of rows), keyed by a single hash, and updated constantly — a natural fit for a wide-column store. Page bodies go into large append-only container files in object storage (the WARC format is the archiving standard) rather than billions of tiny objects, which are expensive to store and list.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌───────┐   ┌──────────────────────────────┐
 │ Seeds │──▶│ URL frontier                 │
 └───────┘   │ prioritizer → front queues   │
     ▲       │ host router → back queues    │
     │       │ (one host per back queue)    │
     │       └──────────────┬───────────────┘
     │                      ▼ next polite URL
     │       ┌──────────────────────────────┐  ┌───────────────┐
     │       │ Fetchers (async HTTP)        │◀▶│ DNS cache     │
     │       │ robots check, timeouts, caps │◀▶│ robots cache  │
     │       └──────────────┬───────────────┘  └───────────────┘
     │                      ▼
     │       ┌──────────────────────────────┐  ┌───────────────┐
     │       │ Content dedup: checksum +    │─▶│ Content store │
     │       │ SimHash; parse + extract     │  │ (WARC files)  │
     │       └──────────────┬───────────────┘  └───────────────┘
     │                      ▼ links
     │       ┌──────────────────────────────┐
     └───────│ Normalize, filter, trap      │
   new URLs  │ rules, URL-seen Bloom filter │
             └──────────────────────────────┘
</pre>
<p class="caption">The crawl loop: frontier → fetch → dedup and store → extract links → filter unseen URLs → back into the frontier.</p>
<p>Each crawler node runs the full loop for the hosts it owns. A fetcher asks the frontier for the next URL it may politely fetch, resolves the host through the DNS cache, checks the cached robots rules, downloads with strict timeouts and size caps, and hands the response to processing. Processing checks for duplicate content, writes new content to the store, parses HTML, extracts and normalizes links, drops ones already seen or matching trap rules, and enqueues the rest. URLs belonging to hosts owned by other nodes are batched and sent to those nodes.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: the URL frontier (priority plus politeness)</h4>
<p>The frontier is not a single FIFO. A plain BFS queue would be dominated by a few large sites — a page on a big site links to hundreds of pages on the same site — so fetchers would hammer one host while millions of others wait. The classic design (from the Mercator crawler, described in the textbook <em>Introduction to Information Retrieval</em>) has two layers:</p>
<ul>
<li><strong>Front queues for priority.</strong> A prioritizer assigns each URL a score — link-based importance (PageRank-like), host quality, how often the page changes, how long since the last fetch — and puts it into one of F queues (say F = 16 priority levels). A biased selector pulls more often from high-priority queues.</li>
<li><strong>Back queues for politeness.</strong> URLs from front queues are routed to B back queues, with the invariant that <strong>each back queue holds URLs of exactly one host</strong> (B is a few times the number of fetcher threads). A min-heap holds one entry per back queue keyed by the <em>earliest time that host may be contacted again</em>.</li>
</ul>
<pre class="diagram">
  prioritizer                         host router
  ┌────┐   F front queues   ┌──────┐    B back queues (1 host each)
  │URL │──▶ [p0][p1]...[p15]─▶│biased│──▶ [a.com][b.org][c.net] ...
  └────┘                    │select│          │      │      │
                            └──────┘          ▼      ▼      ▼
                                       min-heap of (next_ok_time, queue)
                                                  │
                                    fetcher pops earliest ready host,
                                    fetches 1 URL, re-inserts with
                                    next_ok_time = now + delay
</pre>
<p class="caption">Front queues decide what matters; back queues plus a timing heap decide when each host may be contacted.</p>
<p>A fetcher pops the heap top, waits until its time if necessary, takes one URL from that host's queue, fetches it, and re-inserts the host with <code>next_ok_time = now + delay</code>. The delay is the larger of the robots <code>Crawl-delay</code> (where honoured) and a multiple of the last response time (Mercator used about 10×), so slow, struggling servers automatically get gentler treatment. When a back queue empties, the router refills it with a new host from the front queues. HTTP 429 or 503 responses with <code>Retry-After</code> push the host's next time out further. The frontier holds billions of URLs, far more than memory, so queues live on disk with small in-memory buffers at the head and tail.</p>

<h4>Deep dive 2: robots.txt and DNS</h4>
<p>Before fetching any URL on a host, the crawler needs the host's <code>robots.txt</code>. Fetching it per URL would double traffic, so it is cached in <code>host_state</code> with an expiry of about a day (the robots exclusion standard, RFC 9309, suggests caching for no more than 24 hours in general). Rules are parsed once into a matcher. A 404 for robots.txt means "everything allowed"; a server error or timeout is treated conservatively as "disallow for now, retry later". Robots meta tags and <code>X-Robots-Tag</code> headers (<code>noindex</code>, <code>nofollow</code>) are honoured after fetching.</p>
<p><strong>DNS</strong> is a notorious crawler bottleneck: each new host requires a lookup that may take tens to hundreds of milliseconds, and standard resolver libraries are often synchronous. At ~1,000 fetches/s over many distinct hosts, the crawler runs its own <strong>caching, asynchronous resolver</strong> (or a local caching DNS server per node), respects TTLs, and <strong>prefetches</strong> DNS for hosts that are about to reach the front of the back queues. Caching the IP also lets politeness apply per IP address, which matters when thousands of small sites share one hosting server.</p>

<h4>Deep dive 3: URL and content deduplication</h4>
<p><strong>URL normalization</strong> comes first: lowercase scheme and host, remove default ports and <code>#fragments</code>, resolve <code>../</code> segments, sort query parameters, strip known session or tracking parameters, and honour <code>rel=canonical</code>. Then a fingerprint of the normalized URL is checked against the <strong>URL-seen Bloom filter</strong>. A Bloom filter has no false negatives — a URL we have seen is always reported as seen — and a small rate of false positives, meaning about 1% of genuinely new URLs are wrongly skipped. For a crawler that is an acceptable trade for a 12 GB in-memory structure instead of a disk lookup per link (see <em>Data processing › Probabilistic data structures</em>). Important URLs (sitemaps, seeds) can bypass the filter.</p>
<p><strong>Exact content duplicates</strong> — the same page served under many URLs, mirrors, print versions — are caught with a 64-bit checksum of the normalized body. <strong>Near duplicates</strong> — identical articles that differ only in an ad block, timestamp or session token — need a similarity fingerprint. <strong>SimHash</strong> maps a document's weighted features (words or shingles) to a 64-bit fingerprint such that similar documents have fingerprints differing in only a few bits. Google's well-known 2007 paper by Manku, Jain and Das Sarma reported that, for a corpus of about 8 billion pages, 64-bit SimHash fingerprints differing in at most 3 bits was a good near-duplicate threshold, and showed how to find such neighbours quickly using a few permuted, sorted tables.</p>
<pre><code data-lang="python">import hashlib

def simhash(tokens: list[str]) -&gt; int:
    v = [0] * 64
    for tok in tokens:                        # weight could be tf-idf
        h = int.from_bytes(hashlib.blake2b(tok.encode(), digest_size=8).digest(), "big")
        for bit in range(64):
            v[bit] += 1 if (h &gt;&gt; bit) &amp; 1 else -1
    fp = 0
    for bit in range(64):
        if v[bit] &gt; 0:
            fp |= 1 &lt;&lt; bit
    return fp

def near_duplicate(a: int, b: int, k: int = 3) -&gt; bool:
    return bin(a ^ b).count("1") &lt;= k        # Hamming distance
</code></pre>
<p>Duplicates are not stored again, but their URLs are recorded as aliases of the canonical copy and their links are not re-extracted — which also cuts a lot of frontier growth.</p>

<h4>Deep dive 4: distributing the crawl and avoiding traps</h4>
<p>We partition work by <strong>host</strong>: <code>node = hash(host)</code> on a consistent-hashing ring (see <em>Databases › Consistent hashing</em>). All URLs of a host live on one node, so politeness state, robots rules, DNS entries and the Bloom filter partition are local — no cross-node locking. Links to hosts owned by other nodes are buffered and shipped in batches every second or so. Adding a node moves only a fraction of hosts. Each node periodically checkpoints its frontier and Bloom filter to durable storage; if a node dies, its hosts move to neighbours on the ring, which restore from the last checkpoint and re-fetch a few minutes of work (duplicate fetches are harmless).</p>
<p><strong>Spider traps</strong> are URL spaces that never end: calendars with a "next month" link forever, session ids embedded in every link, faceted search producing endless filter combinations, or deliberately generated link mazes. Defences are mostly budgets and heuristics: maximum URL length; maximum path depth; detecting repeating path segments (<code>/a/b/a/b/a/b</code>); a <strong>per-host page budget per crawl cycle</strong> proportional to the host's importance; and lowering priority for hosts whose pages are mostly near-duplicates. "Soft 404s" — error pages returned with status 200 — are detected by fetching a random nonexistent URL on the host and comparing fingerprints.</p>

<h4>Recrawl scheduling</h4>
<p>After the first pass, most fetches are recrawls. Each URL keeps an estimated <strong>change rate</strong> from history (did the checksum change since last time?). Pages that change often and matter (news front pages) are revisited in minutes to hours; static pages in weeks or months. Conditional requests (<code>If-Modified-Since</code>, <code>ETag</code>) let servers reply 304 Not Modified, saving bandwidth for both sides.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Slow or hanging servers</strong> tie up connections: enforce connect, first-byte and total timeouts, and a maximum body size (a few MB for HTML).</li>
<li><strong>Politeness limits throughput on big hosts:</strong> a site with 100 million pages at one fetch every 2 seconds takes years. Large sites need negotiated higher rates or sitemaps that prioritize changed pages.</li>
<li><strong>Frontier growth:</strong> discovered URLs grow faster than we can fetch them. Priorities and per-host budgets decide what never gets crawled — that is a feature, not a bug.</li>
<li><strong>Node failure:</strong> lose minutes of progress, not the crawl, thanks to checkpoints and idempotent fetches.</li>
<li><strong>Being a good citizen:</strong> descriptive user agent with a contact URL, honour 429/503, fast opt-out handling; otherwise the crawler gets blocked by IP ranges.</li>
<li><strong>Trade-offs made:</strong> a Bloom filter that occasionally skips a new URL in exchange for memory-speed checks; host-based partitioning that can skew load across nodes in exchange for local politeness; near-duplicate detection that might rarely drop a genuinely different page in exchange for large savings.</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How do you crawl JavaScript-heavy sites?"</strong> A separate rendering tier with headless browsers for pages that need it; it costs one to two orders of magnitude more CPU per page, so apply it selectively.</li>
<li><strong>"How do you keep news fresh within minutes?"</strong> Dedicated high-priority frontier for known news hosts, RSS and sitemap polling, and push protocols where sites support them.</li>
<li><strong>"How would you crawl from multiple regions?"</strong> Assign hosts to the region nearest their servers to reduce latency.</li>
<li><strong>"How do you scale to 10 billion pages a month?"</strong> More nodes on the ring: the frontier and seen-set are partitioned by host, and the URL table is a horizontally scaled wide-column store keyed by URL hash, so there is no central bottleneck.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Most candidates draw a queue between "fetch" and "parse" and stop. Draw the two-layer frontier — priority front queues, one-host-per-queue back queues and a timing heap — and explain how it enforces politeness. That is the part that shows you understand crawling.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Treating the Bloom filter's error as "it might crawl a page twice". It is the opposite: false positives mean some new URLs are wrongly considered seen and skipped. Know which direction your probabilistic structure errs.</p>
</div>
`,
      takeaways: [
        "One billion pages per month is only about 400 fetches per second; the hard parts are politeness across millions of hosts, deduplication and robustness.",
        "The URL frontier has priority front queues and one-host-per-queue back queues, with a heap of next-allowed fetch times enforcing politeness.",
        "Cache robots.txt for about a day and run a caching, asynchronous DNS resolver; both are classic crawler bottlenecks.",
        "A Bloom filter of normalized URLs answers 'seen before?' in memory; its false positives skip a small fraction of new URLs.",
        "Exact duplicates are caught by checksums and near duplicates by 64-bit SimHash with a small Hamming distance threshold.",
        "Partition the crawl by host on a consistent-hashing ring and defend against traps with URL limits and per-host budgets."
      ],
      quiz: [
        {
          q: "What does the back-queue layer of the URL frontier guarantee?",
          options: ["High-priority URLs are always fetched first", "Each queue contains URLs from exactly one host, so a timing heap can enforce per-host delays", "URLs are deduplicated before fetching", "Each fetcher thread owns exactly one domain forever"],
          answer: 1,
          explain: "Priority is handled by front queues. Back queues map one host to one queue, and the heap of next-allowed times makes politeness enforcement cheap."
        },
        {
          q: "A URL-seen Bloom filter is configured for a 1% false-positive rate. What does that mean for the crawl?",
          options: ["About 1% of URLs are fetched twice", "About 1% of already-seen URLs are reported as new", "About 1% of genuinely new URLs are wrongly reported as seen and skipped", "The filter must be rebuilt after 1% of capacity is used"],
          answer: 2,
          explain: "Bloom filters never give false negatives. A false positive says 'seen' for a URL that is actually new, so the crawler skips it."
        },
        {
          q: "Two copies of a news article differ only in an ad block and a timestamp. Which technique detects them as duplicates?",
          options: ["SimHash fingerprints compared by Hamming distance", "An MD5 checksum of the full HTML", "Comparing the URLs after normalization", "Checking the Last-Modified header"],
          answer: 0,
          explain: "A cryptographic checksum changes completely with any byte change. SimHash maps similar documents to fingerprints that differ in only a few bits."
        },
        {
          q: "Why is the crawl partitioned across nodes by host rather than by URL hash?",
          options: ["URL hashes are too expensive to compute", "Host partitioning guarantees perfectly even load", "It keeps the Bloom filter smaller in total", "All politeness, robots and DNS state for a host stays on one node, so no cross-node coordination is needed"],
          answer: 3,
          explain: "Politeness is per host; if URLs of one host were spread across nodes they would need to coordinate request timing. Host partitioning can actually skew load, which is the trade-off."
        },
        {
          q: "Roughly how many pages per second must be fetched on average to crawl 1 billion pages in 30 days?",
          options: ["About 40", "About 400", "About 4,000", "About 40,000"],
          answer: 1,
          explain: "30 days is about 2.6 million seconds; 1 billion divided by 2.6 million is roughly 386 pages per second."
        }
      ],
      reading: [
        "Introduction to Information Retrieval (Manning, Raghavan, Schütze), ch. 20: Web crawling and indexes",
        "Heydon and Najork, Mercator: A scalable, extensible web crawler (1999)",
        "Manku, Jain, Das Sarma, Detecting Near-Duplicates for Web Crawling (WWW 2007)",
        "RFC 9309: Robots Exclusion Protocol",
        "System Design Interview, Vol. 1 (Alex Xu), ch. 9: Design a Web Crawler"
      ]
    },
    {
      id: "cs-notification-system",
      title: "Design a notification system",
      minutes: 17,
      level: "Intermediate",
      summary: "A multi-channel notification platform for push (APNs/FCM), SMS, email and in-app: templates, user preferences, rate limiting, per-channel priority queues, retries with deduplication, scheduling and delivery tracking.",
      body: `
<p>Almost every product sends notifications: one-time passcodes, "your order has shipped", "Asha liked your photo", weekly digests and marketing campaigns. In a small app each team calls an email or push provider directly; at scale that becomes chaos — users receive duplicates, notifications arrive at 3 a.m., opt-outs are ignored, a marketing blast delays a login code, and an SMS bug burns thousands of dollars in an hour. A <strong>central notification service</strong> fixes this by owning everything between "some service wants to tell a user something" and "a provider accepted the message": preferences, templates, rate limits, routing to channels, retries, deduplication, scheduling and tracking. The actual last mile is delegated to external providers — Apple Push Notification service (APNs), Firebase Cloud Messaging (FCM), SMS gateways and email delivery services.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Internal services send a notification to a user (or a list/segment of users) by <strong>template</strong> and variables, for a <strong>category</strong> (security, transactional, social, marketing).</li>
<li>Channels: <strong>mobile push</strong> (iOS via APNs, Android via FCM), <strong>SMS</strong>, <strong>email</strong> and an <strong>in-app inbox</strong>.</li>
<li>Respect <strong>user preferences</strong> per category and channel, quiet hours and time zones; manage device tokens.</li>
<li><strong>Scheduling</strong> ("send at 9:00 local time") and bulk <strong>campaigns</strong>.</li>
<li><strong>Priority</strong>: security codes and transactional messages must never wait behind marketing.</li>
<li><strong>Delivery tracking</strong>: accepted, sent, delivered, opened, failed, bounced.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li><strong>Reliability:</strong> an accepted transactional notification is never silently lost (at-least-once processing).</li>
<li><strong>No spam:</strong> duplicates should be rare; frequency caps protect users.</li>
<li><strong>Latency:</strong> high-priority notifications handed to the provider within a few seconds (p99 &lt; 5 s); marketing can take minutes.</li>
<li><strong>Scale:</strong> hundreds of millions of notifications per day with campaign bursts an order of magnitude above average.</li>
<li><strong>Isolation:</strong> a slow or failing provider on one channel must not block the others.</li>
</ul>
<h4>Out of scope</h4>
<p>Building our own SMS or email infrastructure, the template authoring UI, and ML-based send-time optimization (an extension).</p>

<h3>2. Capacity estimation</h3>
<p>Assume a consumer app with <strong>50 million DAU</strong> generating per day: <strong>200M push</strong>, <strong>300M in-app</strong>, <strong>50M email</strong> and <strong>5M SMS</strong> notifications.</p>
<ul>
<li>Total ≈ 555M/day → 555M / 86,400 ≈ <strong>6,400 notifications/s</strong> on average.</li>
<li>Campaign burst: a 40-million-user push campaign delivered within 30 minutes is 40M / 1,800 s ≈ <strong>22,000/s</strong> on top of the baseline. The system is sized for bursts, not averages.</li>
<li>Tracking data: each notification produces ~3 status events (accepted, sent, delivered/opened) of ~300 bytes → 555M × 3 × 300 B ≈ <strong>500 GB/day</strong>; 90 days of history ≈ <strong>45 TB</strong>, a job for a wide-column store with TTLs.</li>
<li>Device tokens: ~80M users × ~1.5 devices × ~300 bytes ≈ <strong>36 GB</strong> — small; fits in a replicated relational database with a cache.</li>
<li>Cost: even at roughly one cent per SMS (prices vary widely by country), 5M SMS/day is on the order of <strong>$50,000 per day</strong>. Duplicate suppression and rate limiting on SMS are a financial requirement, not just a nicety.</li>
</ul>

<h3>3. API design</h3>
<pre><code data-lang="http">POST /v1/notifications
Idempotency-Key: order-81723-shipped
{
  "user_id": 42,
  "category": "order_update",
  "template_id": "order_shipped",
  "variables": { "order_id": "81723", "carrier": "BlueDart", "eta": "Dec 12" },
  "channels": ["push", "in_app", "email"],     // optional; default from category
  "priority": "high",                          // high | normal | low
  "send_at": null,                             // or ISO time; "local:09:00" for user tz
  "expires_in_s": 86400                        // do not deliver after this
}
202 Accepted
{ "notification_id": "ntf_01JEX3...", "status": "accepted" }

GET /v1/notifications/ntf_01JEX3...
{ "notification_id": "ntf_01JEX3...", "status": "partially_delivered",
  "channels": { "push": "delivered", "in_app": "read", "email": "suppressed_pref" } }

POST /v1/campaigns
{ "segment_id": "seg_inactive_30d", "template_id": "winback_dec",
  "send_at": "local:10:00", "max_rate_per_s": 20000 }

POST /v1/devices        { "user_id": 42, "platform": "ios", "token": "f3c1...", "app_version": "8.4.0" }
PUT  /v1/users/42/preferences
     { "marketing": { "push": false, "email": true },
       "quiet_hours": { "start": "22:00", "end": "08:00", "tz": "Asia/Kolkata" } }

POST /v1/webhooks/email/{provider}    (delivery, bounce, complaint callbacks)
</code></pre>
<p>Callers send <strong>intent</strong> (user, category, template, variables), not rendered text or device tokens. This keeps preferences, localization and token management in one place, and the idempotency key makes caller retries safe (see <em>Distributed systems › Idempotency and delivery semantics</em>).</p>

<h3>4. Data model</h3>
<pre><code data-lang="sql">-- Relational (PostgreSQL), cached aggressively; small and read-heavy
devices      (device_id PK, user_id, platform, token, app_version,
              last_seen_at, active BOOLEAN)          -- index on user_id
preferences  (user_id, category, channel, enabled,
              PRIMARY KEY (user_id, category, channel))
user_settings(user_id PK, timezone, locale, quiet_start, quiet_end,
              email, phone_e164, email_verified, phone_verified)
templates    (template_id, version, channel, locale, subject, body,
              PRIMARY KEY (template_id, version, channel, locale))

-- Wide-column (Cassandra-style) with TTL ~90 days; write-heavy
notifications (notification_id PK, user_id, category, template_id,
               priority, created_at, status)
deliveries    (notification_id, channel, attempt, provider,
               provider_msg_id, status, error_code, updated_at,
               PRIMARY KEY (notification_id, channel, attempt))
inbox         (user_id, created_at DESC, notification_id, rendered, read_at)

-- Redis
idem:{key}            → notification_id    TTL 24 h
cap:{user}:{cat}:{window} → counter        TTL 2× window (day or hour caps)
sched:{minute_bucket} → set of notification_ids due in that minute
</code></pre>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌───────────┐ POST  ┌──────────────┐ store  ┌──────────────────┐
 │ Services  │──────▶│ Notification │───────▶│ notifications DB │
 │ campaigns │       │ API (validate│        └──────────────────┘
 └───────────┘       │ idempotency) │──send_at──▶┌───────────┐
                     └──────┬───────┘            │ Scheduler │
                            │ now                └─────┬─────┘
                            ▼                          │ when due
                     ┌──────────────┐◀─────────────────┘
                     │ Kafka:       │
                     │ incoming.hi  │
                     │ incoming.lo  │
                     └──────┬───────┘
                            ▼
                     ┌───────────────────────────┐  ┌────────────┐
                     │ Processor: preferences,   │◀▶│ prefs,     │
                     │ caps, quiet hours, render │  │ devices,   │
                     │ template, route channels  │  │ templates  │
                     └─┬────────┬────────┬─────┬─┘  └────────────┘
                       ▼        ▼        ▼     ▼
                   push.hi  push.lo   sms   email    (per-channel
                       │        │        │     │      queues)
                       ▼        ▼        ▼     ▼
                   ┌────────────────────────────────┐
                   │ Channel workers (rate-limited) │
                   └─┬───────┬───────────┬──────────┘
                     ▼       ▼           ▼
                   APNs    FCM     SMS / email providers
                     │       │           │ callbacks
                     └───────┴───────────┴──▶ Tracking → DB, analytics
</pre>
<p class="caption">Accept fast, then process asynchronously: one pipeline for policy, separate queues and workers per channel and priority.</p>
<p><strong>Flow.</strong> The API validates the request, checks the idempotency key, writes the notification record and publishes it to the high- or low-priority incoming topic — or hands it to the scheduler if <code>send_at</code> is in the future — and returns 202 within milliseconds. The <strong>processor</strong> loads the user's preferences, settings and devices (from cache), drops or defers channels that are disabled, capped or in quiet hours, renders the template in the user's locale, and publishes one message per channel to that channel's queue. <strong>Channel workers</strong> call providers at a controlled rate, record results, and retry transient failures. Provider callbacks and app events (push opened, email clicked) flow into the <strong>tracking service</strong>. In-app notifications are simply written to the <code>inbox</code> table and, if the user is online, pushed over an existing WebSocket.</p>

<h3>6. Deep dives</h3>
<h4>Deep dive 1: per-channel queues and priority</h4>
<p>A single shared queue couples every channel's fate: if the SMS provider slows to a crawl, SMS messages pile up at the head and push notifications behind them wait too. Separate queues per channel give <strong>bulkhead isolation</strong> (see <em>Architecture › Resilience patterns</em>): each channel has its own consumers, concurrency and backlog. Within a channel, separate <strong>high and low priority</strong> topics with dedicated worker pools ensure a 40-million-message marketing campaign never delays a login code; low-priority workers can also be throttled when the provider reports pressure. Worker pools are sized against provider limits: APNs and FCM accept high throughput over persistent HTTP/2 connections, while SMS routes and email sending domains have per-sender throughput limits and reputation to protect, so those workers use a token-bucket rate limiter shared across instances (see <em>Architecture › Rate limiting</em>). Each message carries an expiry: a one-time passcode that is five minutes old is useless, so workers drop it instead of sending it late.</p>

<h4>Deep dive 2: retries, deduplication and exactly-once illusions</h4>
<p>Kafka and our workers give <strong>at-least-once</strong> processing, so duplicates must be handled explicitly at several layers:</p>
<ol>
<li><strong>Caller retries:</strong> the idempotency key maps to an existing notification id, so a retried POST returns the same result.</li>
<li><strong>Processor redelivery:</strong> per-channel messages are keyed <code>(notification_id, channel)</code>; the worker records "sending" before the call and "sent" after, and skips messages already marked sent.</li>
<li><strong>The unavoidable gap:</strong> if a worker crashes after the provider accepted the message but before recording it, the retry will send again. Some providers accept a client reference or idempotency token that narrows this gap; otherwise a rare duplicate is the accepted cost of never losing a notification (see <em>Distributed systems › Idempotency and delivery semantics</em>).</li>
</ol>
<p>Errors are classified. <strong>Transient</strong> errors (timeouts, HTTP 5xx, 429 throttling) are retried with exponential backoff and jitter — 1 s, 2 s, 4 s, up to a cap — until the message's expiry, then moved to a dead-letter queue. <strong>Permanent</strong> errors are not retried: APNs reports tokens that are no longer valid (status 410, reason Unregistered) and FCM returns an UNREGISTERED error, so the worker deactivates that device token; hard email bounces add the address to a <strong>suppression list</strong> that the processor checks before every email, protecting sender reputation. For SMS and email, a <strong>secondary provider</strong> can take over when the primary's error rate crosses a threshold, using a circuit breaker.</p>
<pre><code data-lang="python">def handle(msg):
    if now() &gt; msg.expires_at:
        return mark(msg, "expired")
    if already_sent(msg.notification_id, msg.channel):
        return                                  # duplicate delivery, skip
    try:
        ref = provider_for(msg.channel).send(msg.payload, client_ref=msg.id)
        mark(msg, "sent", provider_ref=ref)
    except PermanentError as e:                 # bad token, invalid number
        mark(msg, "failed", error=e.code)
        if e.code in ("Unregistered", "UNREGISTERED"):
            deactivate_token(msg.device_id)
    except TransientError:                      # timeout, 5xx, 429
        if msg.attempt &gt;= MAX_ATTEMPTS:
            return dead_letter(msg)
        delay = min(300, 2 ** msg.attempt) * random.uniform(0.5, 1.5)
        requeue(msg.with_attempt(msg.attempt + 1), delay_s=delay)
</code></pre>

<h4>Deep dive 3: preferences, frequency caps and quiet hours</h4>
<p>The processor applies policy in a fixed order. <strong>Category rules</strong> first: security and essential transactional messages (password reset, receipts) generally bypass marketing opt-outs, while marketing requires explicit consent where the law demands it, and every marketing email carries an unsubscribe link that writes straight into preferences. Then <strong>per-channel preferences</strong> and verified contact details (no SMS to an unverified phone). Then <strong>frequency caps</strong>: for example at most 3 marketing pushes per user per day and 1 SMS per category per hour, enforced with Redis counters keyed by user, category and time window (a day bucket for the daily cap, an hour bucket for the hourly one). Then <strong>quiet hours</strong>: a non-urgent notification due at 23:30 in the user's time zone is deferred to the scheduler for 08:00. Finally, a global <strong>per-user circuit breaker</strong> — say no more than 50 notifications per user per hour of any kind — catches bugs such as a retry loop or a misconfigured trigger before they spam users. Preferences are read on every notification, so they are cached with short TTLs and invalidated on change.</p>

<h4>Deep dive 4: scheduling and campaigns</h4>
<p>Scheduled notifications are stored with their due time and indexed into <strong>minute buckets</strong> (<code>sched:2026-12-11T08:00</code>). A scheduler, run as a few instances with leader election or with bucket ownership divided among instances, scans the current bucket each minute and publishes due notifications to the incoming topics. Time-zone-aware sends ("10:00 local") expand into one bucket per time zone. <strong>Campaigns</strong> are a different shape: one request targeting tens of millions of users. A campaign job pages through the segment (from the data warehouse or a user index), creates notifications in batches and enqueues them at the campaign's <code>max_rate_per_s</code> into the low-priority lane. Throttling a campaign protects not only providers but also our own backend — a push campaign makes millions of users open the app within minutes.</p>

<h4>Deep dive 5: delivery tracking</h4>
<p>Each delivery moves through a state machine: <code>accepted → suppressed | queued → sent → delivered → opened/clicked</code>, or <code>failed/bounced/expired</code>. "Sent" means the provider accepted the message; "delivered" depends on the channel — SMS and email providers send delivery and bounce webhooks, while push providers generally do not confirm display, so the app reports receipt and opens itself. Email opens measured with tracking pixels are unreliable because many mail clients prefetch or block images; clicks through a redirect link are a better signal. Events are appended to the deliveries table and streamed to analytics, which powers dashboards (delivery rate per provider, p99 queue latency) and alerts.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Provider outages:</strong> per-channel isolation, circuit breakers and secondary providers; backlogs drain when the provider returns, and expiries stop stale messages.</li>
<li><strong>Campaign bursts:</strong> controlled by rate-limited enqueueing and the low-priority lane; monitor consumer lag per topic.</li>
<li><strong>Token churn:</strong> uninstalls produce dead tokens; deactivate on provider feedback and on long inactivity.</li>
<li><strong>Ordering:</strong> notifications are not strictly ordered across channels; per-user ordering within a channel can be approximated by partitioning on user id.</li>
<li><strong>Duplicates vs loss:</strong> we choose at-least-once and accept rare duplicates; for SMS, stronger dedup checks are worth their latency because duplicates cost money.</li>
<li><strong>Trade-offs made:</strong> asynchronous acceptance (fast, resilient callers) at the cost of callers not knowing the final outcome synchronously; central policy (consistent user experience) at the cost of a shared dependency that every team relies on, which must be highly available.</li>
</ul>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>"How do you avoid 20 separate 'X liked your photo' pushes?"</strong> Aggregate within a window: hold social notifications for a few minutes per user and send one digest ("Asha and 19 others liked your photo").</li>
<li><strong>"How would you pick the best time to send marketing?"</strong> Send-time optimization from each user's historical open times.</li>
<li><strong>"How do you A/B test templates?"</strong> Template versions assigned by experiment bucket; measure opens and conversions in analytics.</li>
<li><strong>"How do you go multi-region?"</strong> Run the pipeline per region with users pinned to a home region; replicate preferences.</li>
<li><strong>"How do you handle a user deletion request?"</strong> Delete devices, preferences and inbox; tracking history ages out via TTL or is anonymized.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> Say early that the system is asynchronous ("accept with 202, process through queues") and that queues are split per channel and per priority. Then go deep on dedup and retries — interviewers want to hear the honest answer that exactly-once delivery to an external provider is impossible, and how you make duplicates rare.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Retrying every failure. Retrying an invalid device token or a hard-bounced email wastes capacity, harms sender reputation and can get your account throttled. Classify errors and act on permanent ones.</p>
</div>
`,
      takeaways: [
        "Callers send intent (user, category, template, variables) with an idempotency key; the service owns preferences, rendering, tokens and routing.",
        "Separate queues per channel and per priority isolate provider failures and keep passcodes ahead of marketing campaigns.",
        "Delivery to external providers is at-least-once: dedupe by idempotency key and per-channel sent markers, and accept rare duplicates over loss.",
        "Retry only transient errors with backoff and jitter until expiry; deactivate dead tokens and suppress hard-bounced addresses.",
        "Apply policy in order: category rules, preferences, frequency caps, quiet hours, then a per-user circuit breaker against bugs.",
        "Schedule with time buckets and throttle campaigns, which protect both providers and your own backend."
      ],
      quiz: [
        {
          q: "Why does the design use separate queues per channel instead of one shared queue?",
          options: ["Kafka cannot store messages for more than one channel", "A slow or failing provider on one channel would otherwise delay notifications on every channel", "Separate queues guarantee exactly-once delivery", "It reduces storage cost"],
          answer: 1,
          explain: "Per-channel queues act as bulkheads: an SMS provider outage builds a backlog only in the SMS queue. They do not provide exactly-once delivery."
        },
        {
          q: "APNs returns 410 Unregistered for a device token. What should the worker do?",
          options: ["Retry with exponential backoff", "Switch to a secondary push provider", "Send the notification by SMS instead", "Mark the delivery failed and deactivate the token without retrying"],
          answer: 3,
          explain: "The token is permanently invalid (for example the app was uninstalled). Retrying wastes capacity, and silently switching channels would ignore user preferences."
        },
        {
          q: "A worker crashes right after the SMS provider accepted a message but before recording success. What happens and why is it accepted?",
          options: ["The message may be sent twice on retry; rare duplicates are the price of never losing notifications", "The message is lost; at-most-once is required for SMS", "The provider automatically detects the duplicate in all cases", "Nothing; Kafka transactions make the provider call exactly-once"],
          answer: 0,
          explain: "Exactly-once side effects on an external system are not achievable in general. At-least-once with dedup markers makes duplicates rare; provider-side idempotency references narrow the window further where supported."
        },
        {
          q: "A marketing campaign targets 40 million users. Which approach fits the design?",
          options: ["Insert all 40 million messages into the high-priority topic at once", "Have each user's app poll for campaigns", "Expand the segment in batches and enqueue into the low-priority lane at a capped rate", "Send the campaign directly from the campaign service to providers, bypassing preferences"],
          answer: 2,
          explain: "Throttled enqueueing into the low-priority lane protects providers, the backend and urgent traffic, and still applies preferences and caps. Bypassing the pipeline breaks opt-outs."
        }
      ],
      reading: [
        "System Design Interview, Vol. 1 (Alex Xu), ch. 10: Design a Notification System",
        "Apple Developer Documentation: Sending notification requests to APNs",
        "Firebase Cloud Messaging documentation: Best practices for FCM registration token management",
        "Release It! (Michael Nygard), chapters on bulkheads and circuit breakers"
      ]
    }
  ]
});
