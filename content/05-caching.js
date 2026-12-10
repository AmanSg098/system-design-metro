window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "caching",
  order: 5,
  title: "Caching",
  tagline: "How to make reads fast and cheap with caches at every layer, and how to keep them correct: strategies, eviction, invalidation, failure modes, and Redis and Memcached in practice.",
  lessons: [
    {
      id: "cch-fundamentals",
      title: "Caching fundamentals",
      minutes: 14,
      level: "Beginner",
      summary: "Why caches exist, the layers where they live, how hit ratio translates into latency and database load, what to cache and how to design cache keys.",
      body: `
<p>Most systems read far more than they write: a product page is viewed thousands of times for every price change, and a profile is read on every request but edited once a month. Computing or fetching the same answer over and over wastes database capacity and adds latency. A <strong>cache</strong> stores the result of an expensive operation in a faster place so the next request can reuse it. Caching is the single most effective performance tool in system design, and also one of the most common sources of subtle bugs, because every cache is a copy, and copies go stale.</p>

<h3>Why cache: latency, throughput and cost</h3>
<ul>
  <li><strong>Latency.</strong> Reading a value from local memory takes around 100 ns; from Redis in the same availability zone, about 0.2 to 1 ms over the network; an indexed database query, a few ms; a complex join or an external API call, tens to hundreds of ms.</li>
  <li><strong>Throughput.</strong> A single Redis node can serve on the order of 100,000+ simple operations per second; a relational database doing real queries handles far fewer per core. Caching lets a small database serve a large read load.</li>
  <li><strong>Cost and protection.</strong> Every request answered from cache is one the database, the search cluster or a metered third-party API does not have to serve.</li>
</ul>

<h3>Caches exist at every layer</h3>
<pre class="diagram">
 ┌───────────┐  browser cache: HTTP Cache-Control, service worker
 │  browser  │  ~0 ms, per user
 └─────┬─────┘
       ▼
 ┌───────────┐  CDN edge: static assets, public API responses
 │    CDN    │  ~5-20 ms from user, shared by a region's users
 └─────┬─────┘
       ▼
 ┌───────────┐  reverse proxy cache (nginx, Varnish): whole responses
 │  proxy    │
 └─────┬─────┘
       ▼
 ┌───────────┐  in-process cache: hashmap / Caffeine / Guava
 │ app server│  ~100 ns, per instance, lost on restart
 └─────┬─────┘
       ▼
 ┌───────────┐  distributed cache: Redis / Memcached
 │  cache    │  ~0.5 ms, shared across all app servers
 └─────┬─────┘
       ▼
 ┌───────────┐  DB buffer pool / page cache: hot pages in RAM
 │ database  │  avoids disk I/O, invisible to the app
 └───────────┘
</pre>
<p class="caption">The closer a cache is to the user, the faster it is and the harder it is to invalidate.</p>
<ul>
  <li><strong>Browser cache</strong>: controlled by HTTP headers (see the Networking module). Free and fastest, but you cannot purge it, so use versioned URLs.</li>
  <li><strong>CDN</strong>: shared edge cache for static and public content (see the Scaling module's CDN lesson).</li>
  <li><strong>Reverse proxy cache</strong>: caches full HTTP responses in front of the app.</li>
  <li><strong>In-process (local) cache</strong>: a map inside each app instance. Fastest application-level cache and no network hop, but each instance has its own copy (N copies to keep consistent, N times the memory) and it empties on every deploy.</li>
  <li><strong>Distributed cache</strong>: Redis or Memcached cluster shared by all instances. One logical copy, survives app deploys, scales independently; costs a network round trip.</li>
  <li><strong>Database buffer pool</strong>: Postgres <code>shared_buffers</code>, the InnoDB buffer pool and the OS page cache keep hot pages in RAM. If your working set fits here, the database is already fast for point reads.</li>
</ul>
<p>Large systems often use a two-tier application cache: a small in-process cache with a short TTL (seconds) in front of a distributed cache, which sits in front of the database.</p>

<h3>Hit ratio and effective latency</h3>
<p>The <strong>hit ratio</strong> <em>h</em> is the fraction of lookups served from the cache. With a cache-aside setup, a miss pays the cache lookup and then the database:</p>
<p><code>effective latency = h × T_cache + (1 − h) × (T_cache + T_db)</code> = <code>T_cache + (1 − h) × T_db</code></p>
<div class="callout example">
<p><strong>Worked example:</strong> a product service receives 10,000 reads per second. Redis lookups take 1 ms, the database query takes 20 ms.</p>
<ul>
  <li>No cache: average 20 ms; database serves 10,000 QPS.</li>
  <li>h = 0.90: 1 + 0.10 × 20 = 3.0 ms average; database serves 1,000 QPS.</li>
  <li>h = 0.99: 1 + 0.01 × 20 = 1.2 ms average; database serves 100 QPS.</li>
</ul>
<p>Going from 90% to 99% looks like a 9-point improvement but cuts database load by 10x. Think in miss ratio, not hit ratio: the misses are what your backend has to survive. Note also the flip side: if the cache fails and h drops to 0, the database suddenly receives 10,000 QPS, 100 times its normal load. A cache that carries that much load is no longer an optimisation; it is a critical dependency (see cache avalanche in the invalidation lesson).</p>
</div>
<p>Averages hide tails. A 99% hit ratio still means 1 in 100 requests pays the full 21 ms; for a page that makes 50 cache lookups, about 40% of page views include at least one miss (1 − 0.99<sup>50</sup> ≈ 0.39). Track p99 latency, not just the mean.</p>

<h3>What to cache, and what not to</h3>
<table>
  <thead><tr><th>Good candidates</th><th>Poor candidates</th></tr></thead>
  <tbody>
    <tr><td>Read-heavy data with a high read-to-write ratio (profiles, product details, config)</td><td>Write-heavy data that changes on nearly every read</td></tr>
    <tr><td>Expensive results: aggregations, rendered fragments, ML features, search results</td><td>Cheap lookups the database already serves from its buffer pool in under 1 ms</td></tr>
    <tr><td>Data that tolerates brief staleness (like counts, recommendations, catalog)</td><td>Data that must be exact at read time (account balance before a debit, inventory at checkout)</td></tr>
    <tr><td>Skewed access: a small hot set gets most traffic</td><td>Uniform random access over a huge keyspace (low hit ratio for any affordable size)</td></tr>
    <tr><td>Responses from slow or rate-limited third-party APIs</td><td>Secrets and sensitive personal data, unless encrypted and access-controlled</td></tr>
  </tbody>
</table>
<p>Before adding a cache ask: what is the read/write ratio, how stale may the data be (seconds? minutes?), what is the expected hit ratio, and what happens when the cache is empty or down?</p>

<h3>Designing cache keys</h3>
<p>A cache key must uniquely identify <strong>everything that affects the cached value</strong>, and nothing else.</p>
<ul>
  <li><strong>Namespace and version:</strong> <code>product:v3:12345</code>. Bumping <code>v3</code> to <code>v4</code> when the serialised format changes makes old entries unreachable at once, which is safer than deserialising stale formats during a rolling deploy.</li>
  <li><strong>All inputs:</strong> if the response depends on locale, currency or user permissions, those belong in the key: <code>product:v3:12345:en-GB:GBP</code>. Forgetting one is how a French user gets an English page, or worse, how one user sees another's data.</li>
  <li><strong>Canonical form:</strong> sort query parameters, lowercase where case does not matter, so equal requests map to equal keys.</li>
  <li><strong>Bounded length:</strong> for long inputs such as a search query with filters, hash them: <code>search:v1:</code> plus a SHA-1 of the normalised query.</li>
  <li><strong>Granularity:</strong> caching whole objects keeps things simple; caching a big composite (a full page) gives the best hit latency but invalidates whenever any part changes. Caching individual entities and assembling them is more flexible.</li>
</ul>

<div class="callout warn">
<p><strong>Pitfall:</strong> caching a personalised API response under a key that omits the user ID or role. It works in testing with one account and leaks private data in production. Treat key design as a security review item.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> when you add a cache, quantify it: "with about 95% hit ratio, database reads drop from 50k to 2.5k QPS, which a primary plus two replicas can serve." Then state the staleness you accept and how invalidation works. The numbers show you know why the cache is there; the staleness answer shows you know what it costs.</p>
</div>
`,
      takeaways: [
        "Caches trade freshness for latency, throughput and cost; every cache is a copy that can go stale.",
        "Caches exist at every layer, from browser and CDN to in-process, distributed and database buffer pool; closer to the user means faster but harder to invalidate.",
        "Effective latency is roughly T_cache + miss ratio x T_db, so database load scales with the miss ratio.",
        "Going from 90% to 99% hit ratio cuts backend load tenfold, and a cold or failed cache multiplies it.",
        "Cache read-heavy, expensive, staleness-tolerant data with skewed access; avoid caching data that must be exact.",
        "Cache keys must include every input that changes the value, plus a namespace and a format version."
      ],
      quiz: [
        { q: "Redis takes 1 ms, the database 30 ms, and the hit ratio is 95%. Roughly what is the average read latency with cache-aside?",
          options: ["1.5 ms", "30 ms", "2.5 ms", "15.5 ms"],
          answer: 2,
          explain: "1 ms + 0.05 x 30 ms = 2.5 ms. Every request pays the cache lookup; only the 5% of misses also pay the database." },
        { q: "Why does an in-process cache become harder to keep consistent as you add app instances?",
          options: ["Each instance holds its own copy, so an update must reach N separate caches", "In-process caches cannot store objects", "It requires a network call for every lookup", "It is shared by all instances and needs locking"],
          answer: 0,
          explain: "Local caches are per instance. An invalidation must reach every one, or some instances serve stale data until TTL expiry." },
        { q: "A product API returns prices in the user's currency. The cache key is product:42. What goes wrong?",
          options: ["Nothing; prices are per product", "The cache is never hit", "Redis rejects keys without colons", "Users may see prices in another user's currency"],
          answer: 3,
          explain: "Currency affects the response but is not in the key, so whichever currency was cached first is served to everyone." },
        { q: "Which of these is the weakest candidate for caching?",
          options: ["A product description read 5,000 times per edit", "A per-account balance checked immediately before authorising a payment", "Results of a slow third-party geocoding API", "The rendered HTML of a popular public article"],
          answer: 1,
          explain: "A balance used to authorise a payment must be exact at decision time; stale reads cause real money errors. The others are read-heavy and tolerate brief staleness." }
      ],
      reading: [
        "Designing Data-Intensive Applications (Kleppmann), ch. 1 and ch. 3 on in-memory storage",
        "System Design Interview Vol. 1 (Alex Xu), ch. 1: cache tier",
        "Latency numbers every programmer should know (Jeff Dean, Peter Norvig)"
      ]
    },
    {
      id: "cch-strategies",
      title: "Caching strategies: read and write patterns",
      minutes: 16,
      level: "Intermediate",
      summary: "Cache-aside, read-through, write-through, write-behind, write-around and refresh-ahead: how each works, sequence diagrams, code, and which consistency and latency you get.",
      body: `
<p>Putting a cache next to a database raises two questions: who loads data into the cache on a read, and what happens to the cache on a write? The answers define a <strong>caching strategy</strong>, and they determine how stale your data can get, how slow your writes are, and what you lose if the cache dies. Most production systems use cache-aside for reads plus delete-on-write, but each alternative has a place, and interviewers expect you to name the pattern you are using and its trade-offs.</p>

<h3>Cache-aside (lazy loading)</h3>
<p>The application owns the logic. On a read it checks the cache; on a miss it queries the database and puts the result in the cache with a TTL. On a write it updates the database and then <strong>deletes</strong> the cache entry, so the next read reloads fresh data.</p>
<pre class="diagram">
 READ                                 WRITE
 app        cache       db            app        db        cache
  │──get k──▶│           │             │──UPDATE──▶│          │
  │◀─miss────│           │             │◀──ok──────│          │
  │──SELECT─────────────▶│             │──DEL k──────────────▶│
  │◀─row─────────────────│             │                      │
  │──set k,TTL─▶│        │
</pre>
<p class="caption">Cache-aside: the app reads through on miss and invalidates on write.</p>
<p>Strengths: only requested data is cached; the cache is optional (if it is down, the app reads from the database, slower but correct); works with any datastore. Weaknesses: each miss costs three trips; the app code carries cache logic; and there are race conditions between concurrent reads and writes (covered in the invalidation lesson).</p>
<p>Why delete rather than update the cache on write? Two concurrent writers updating the database and then the cache can interleave so that the database ends with value B but the cache with value A, indefinitely. Deleting is idempotent and lets the next read fetch the truth.</p>

<pre><code data-lang="python">import json, random
import redis

r = redis.Redis(host="cache.internal", port=6379, socket_timeout=0.05)
TTL = 300  # seconds

def user_key(user_id):
    return "user:v2:" + str(user_id)

def get_user(user_id):
    key = user_key(user_id)
    try:
        cached = r.get(key)
        if cached is not None:
            return json.loads(cached)   # hit (may be a cached "null")
    except redis.RedisError:
        pass                            # cache down: fall back to DB
    row = db.fetch_one(
        "SELECT id, name, email FROM users WHERE id = %s", (user_id,))
    try:
        # short TTL for "not found", jittered TTL for real rows
        ttl = 60 if row is None else TTL + random.randint(0, 60)
        r.set(key, json.dumps(row), ex=ttl)
    except redis.RedisError:
        pass
    return row

def update_email(user_id, email):
    db.execute("UPDATE users SET email = %s WHERE id = %s",
               (email, user_id))
    r.delete(user_key(user_id))         # invalidate after commit
</code></pre>
<p>Note the details that matter in production: a short socket timeout so a slow cache does not slow every request, fallback to the database on cache errors, TTL jitter, and brief caching of "not found" results.</p>

<h3>Read-through</h3>
<p>The application asks only the cache; the <strong>cache itself</strong> loads from the database on a miss, using a loader you configure. Examples: Caffeine's <code>LoadingCache</code> in Java, Amazon DynamoDB Accelerator (DAX), and many CDN and proxy caches. Behaviour is like cache-aside, but the logic lives in one place and the cache can collapse concurrent misses for the same key into a single load. The cost is coupling: the cache must know how to talk to your data source.</p>
<pre class="diagram">
 app ──get k──▶ cache ──miss: load k──▶ db
 app ◀──value── cache ◀──row─────────── db   (cache stores it)
</pre>
<p class="caption">Read-through: the cache, not the app, fetches on a miss.</p>

<h3>Write-through</h3>
<p>Every write goes to the cache and to the database <strong>synchronously</strong>, usually cache layer first which writes to the database before acknowledging. The cache stays populated and, as long as every write goes through it and both writes succeed, in step with the database, so reads after writes hit.</p>
<pre class="diagram">
 app ──write k=v──▶ cache ──write──▶ db
 app ◀──ack──────── cache ◀──ok───── db
</pre>
<p class="caption">Write-through: the write is acknowledged only when both cache and DB have it.</p>
<p>Costs: write latency is the sum of both; you cache data that may never be read (pair it with TTLs); and if the two writes are not atomic, a failure between them leaves them inconsistent. Usually combined with read-through.</p>

<h3>Write-behind (write-back)</h3>
<p>Writes go to the cache only and are acknowledged immediately; the cache flushes them to the database <strong>asynchronously</strong>, often batched and coalesced (ten updates to one counter become one database write).</p>
<pre class="diagram">
 app ──write k=v──▶ cache        (ack immediately)
                     │ later, batched
                     └──flush──▶ db
</pre>
<p class="caption">Write-behind: fastest writes, but unflushed data dies with the cache.</p>
<p>Excellent write latency and write absorption: think view counters, likes, game state, metrics. The danger is durability: if a cache node dies before flushing, those writes are gone, and the database lags reality, so anything reading the database directly (analytics, other services) sees old data. Use it only where losing seconds of writes is acceptable, or put a durable log (Kafka) in place of the in-memory buffer.</p>

<h3>Write-around</h3>
<p>Writes go straight to the database and bypass the cache entirely; the cache is filled only on reads (cache-aside or read-through). This avoids filling the cache with data written once and rarely read, such as logs, audit records or bulk imports. A read right after a write will miss. If the key might already be cached, you must still invalidate it, which makes cache-aside with delete-on-write effectively a form of write-around.</p>

<h3>Refresh-ahead</h3>
<p>The cache proactively reloads entries that are <strong>about to expire</strong> and were recently accessed, so hot keys never miss. Caffeine's <code>refreshAfterWrite</code> does this: after the refresh interval, the next read returns the current value immediately and triggers an asynchronous reload. Ideal for hot, expensive keys (a home page feed, exchange rates); wasteful if it refreshes keys nobody will read again. Probabilistic early expiration (in the invalidation lesson) is a lightweight version.</p>

<h3>Comparison</h3>
<table>
  <thead><tr><th>Strategy</th><th>Read path</th><th>Write latency</th><th>Consistency</th><th>Main risk</th></tr></thead>
  <tbody>
    <tr><td>Cache-aside</td><td>Miss costs 3 trips</td><td>DB write plus delete</td><td>Eventual; bounded by TTL and invalidation</td><td>Read/write races, logic in every app</td></tr>
    <tr><td>Read-through</td><td>Cache loads on miss</td><td>N/A (read pattern)</td><td>Same as cache-aside</td><td>Cache coupled to data source</td></tr>
    <tr><td>Write-through</td><td>Hits after writes</td><td>Higher (cache + DB)</td><td>Close to the DB if all writes go through it and both succeed</td><td>Caching unread data, partial failures</td></tr>
    <tr><td>Write-behind</td><td>Hits after writes</td><td>Lowest</td><td>DB lags; cache is source of truth briefly</td><td>Data loss on cache failure</td></tr>
    <tr><td>Write-around</td><td>Miss after write</td><td>DB only</td><td>Good if paired with invalidation</td><td>Cold reads right after writes</td></tr>
    <tr><td>Refresh-ahead</td><td>Hot keys always hit</td><td>N/A (read pattern)</td><td>Bounded by refresh interval</td><td>Wasted refreshes</td></tr>
  </tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> a social app has three kinds of data. <strong>User profiles</strong> (read 500x per write): cache-aside with delete-on-write and a 1-hour TTL as a safety net. <strong>Like counters</strong> (thousands of increments per second on viral posts): write-behind, incrementing a Redis counter with <code>INCR</code> and flushing to the database every few seconds, accepting the loss of a few seconds of likes on a crash. <strong>Audit log</strong>: write-around, since nobody reads recent entries through the hot path. One system, three strategies, chosen per data type.</p>
</div>

<div class="callout warn">
<p><strong>Pitfall:</strong> updating the cache before the database transaction commits. If the transaction rolls back, the cache holds a value that never existed. Invalidate after commit, ideally from a post-commit hook or from the change stream (see CDC-driven invalidation in the invalidation lesson).</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> say "cache-aside with delete-on-write and a TTL" for the default read path, and reach for write-behind only when you explicitly accept losing recent writes. If asked how reads see their own writes, mention deleting the key synchronously after commit, or writing through for that user's session.</p>
</div>
`,
      takeaways: [
        "Cache-aside is the default: the app reads from cache, loads from the DB on a miss, and deletes the key after writes.",
        "Delete rather than update the cache on write; deletes are idempotent and avoid concurrent-writer ordering bugs.",
        "Read-through and write-through move cache logic into the cache layer; write-through keeps the cache warm at the cost of write latency.",
        "Write-behind gives the fastest writes and absorbs bursts but risks losing unflushed data.",
        "Write-around avoids polluting the cache with rarely read data; refresh-ahead keeps hot keys from ever missing.",
        "Pick the strategy per data type based on read/write ratio, staleness tolerance and durability needs."
      ],
      quiz: [
        { q: "Which strategy risks losing acknowledged writes if a cache node crashes?",
          options: ["Cache-aside", "Write-through", "Write-behind", "Write-around"],
          answer: 2,
          explain: "Write-behind acknowledges once the cache has the data and flushes to the database later, so unflushed writes vanish with the node. Write-through waits for the database." },
        { q: "In cache-aside, why is deleting the key on write generally preferred to setting the new value?",
          options: ["Deletes are faster than sets in Redis", "Concurrent writers can interleave so the cache keeps an older value than the DB; a delete is idempotent and forces a fresh load", "Sets are not supported for JSON values", "Deleting avoids the need for TTLs entirely"],
          answer: 1,
          explain: "Two writers can update the DB in one order and the cache in the other, leaving the cache permanently wrong. Delete-then-reload avoids writer ordering; TTLs are still advisable." },
        { q: "A service writes millions of audit records per hour that are almost never read back. Which write strategy fits best?",
          options: ["Write-around", "Write-through", "Refresh-ahead", "Write-behind"],
          answer: 0,
          explain: "Write-around sends writes straight to the database so the cache is not filled with data nobody reads. Write-through would evict useful entries." },
        { q: "What is the defining feature of read-through compared with cache-aside?",
          options: ["Data is never stale", "Writes go to the cache first", "There is no TTL", "The cache component itself loads missing data from the source, not the application"],
          answer: 3,
          explain: "In read-through the loader lives in the cache layer. Staleness and TTLs behave much as in cache-aside." }
      ],
      reading: [
        "Scaling Memcache at Facebook (Nishtala et al., NSDI 2013)",
        "AWS whitepaper: Database Caching Strategies Using Redis",
        "Caffeine (Java caching library) wiki: Population and Refresh"
      ]
    },
    {
      id: "cch-eviction",
      title: "Eviction policies and cache sizing",
      minutes: 15,
      level: "Intermediate",
      summary: "What a full cache throws away: LRU, LFU, FIFO, random, TTL, ARC and W-TinyLFU, an O(1) LRU implementation, Redis maxmemory policies, and how to size a cache.",
      body: `
<p>Memory is finite and much more expensive per GB than disk. A cache will eventually fill, and then every insert must push something out. The <strong>eviction policy</strong> decides what goes. A good policy keeps the entries most likely to be requested next, which maximises hit ratio for a given amount of memory. A poor one can halve your hit ratio, which, as the fundamentals lesson showed, can multiply database load several times over.</p>

<h3>The classic policies</h3>
<ul>
  <li><strong>LRU (least recently used):</strong> evict the entry not accessed for the longest time. Exploits temporal locality: what was used recently is likely to be used again. The most common general-purpose choice. Weakness: a one-off scan of many keys (a batch job, a crawler) flushes the genuinely hot entries.</li>
  <li><strong>LFU (least frequently used):</strong> evict the entry with the fewest accesses. Protects long-term popular items from scans. Weaknesses: needs counters, and items that were popular yesterday linger unless counts decay over time.</li>
  <li><strong>FIFO:</strong> evict the oldest inserted entry regardless of use. Trivial and cheap; ignores popularity. Surprisingly, recent research (for example the S3-FIFO work) shows FIFO-based designs with a small probationary queue can match LRU with less overhead.</li>
  <li><strong>Random:</strong> evict a random entry. No metadata at all, and often only a little worse than LRU for skewed workloads. Good when bookkeeping cost matters.</li>
  <li><strong>TTL-based:</strong> entries expire after a fixed time regardless of memory pressure. This is a freshness mechanism, not really an eviction policy, but it frees memory too; most caches combine TTL expiry with one of the policies above.</li>
</ul>
<h4>Adaptive policies</h4>
<ul>
  <li><strong>ARC (Adaptive Replacement Cache):</strong> keeps two LRU lists, for items seen once and items seen at least twice, plus "ghost" lists of recently evicted keys, and adapts the split between recency and frequency to the workload. Used in ZFS.</li>
  <li><strong>W-TinyLFU:</strong> a small LRU "window" admits new items; a compact frequency sketch (a count-min sketch, see the Data module's probabilistic structures lesson) decides whether a candidate is popular enough to displace a victim in the main area. Scan-resistant and near-optimal on many traces. Used by Caffeine (Java); Ristretto (Go) uses a TinyLFU admission filter with sampled LFU eviction.</li>
</ul>

<table>
  <thead><tr><th>Policy</th><th>Keeps</th><th>Overhead</th><th>Scan-resistant</th><th>Typical use</th></tr></thead>
  <tbody>
    <tr><td>LRU</td><td>Recently used</td><td>Linked list + map</td><td>No</td><td>General default</td></tr>
    <tr><td>LFU</td><td>Frequently used</td><td>Counters, decay</td><td>Yes</td><td>Stable popularity (catalogs)</td></tr>
    <tr><td>FIFO</td><td>Recently inserted</td><td>Queue</td><td>No</td><td>Simple or very high-throughput caches</td></tr>
    <tr><td>Random</td><td>Anything</td><td>None</td><td>Partly</td><td>Low-overhead approximations</td></tr>
    <tr><td>W-TinyLFU / ARC</td><td>Balance of both</td><td>Sketch or ghost lists</td><td>Yes</td><td>Modern local caches</td></tr>
  </tbody>
</table>

<h3>Implementing LRU in O(1)</h3>
<p>An LRU cache needs <code>get</code> and <code>put</code> in constant time. Combine a <strong>hash map</strong> (key to node, for O(1) lookup) with a <strong>doubly linked list</strong> ordered by recency (for O(1) move-to-front and remove-from-tail). This is a classic interview coding question.</p>
<pre class="diagram">
  map: { a → ●, b → ●, c → ● }
                │      │      │
                ▼      ▼      ▼
  head ⇄ [ c ] ⇄ [ a ] ⇄ [ b ] ⇄ tail
         most recent      least recent (evict here)
</pre>
<p class="caption">The map finds a node in O(1); the list reorders and evicts in O(1).</p>
<pre><code data-lang="python">class Node:
    __slots__ = ("key", "val", "prev", "next")
    def __init__(self, key=None, val=None):
        self.key, self.val, self.prev, self.next = key, val, None, None

class LRUCache:
    def __init__(self, capacity):
        self.cap = capacity
        self.map = {}
        self.head, self.tail = Node(), Node()    # sentinels
        self.head.next, self.tail.prev = self.tail, self.head

    def _remove(self, n):
        n.prev.next, n.next.prev = n.next, n.prev

    def _push_front(self, n):
        n.prev, n.next = self.head, self.head.next
        self.head.next.prev = n
        self.head.next = n

    def get(self, key):
        n = self.map.get(key)
        if n is None:
            return None
        self._remove(n)
        self._push_front(n)                      # mark as most recent
        return n.val

    def put(self, key, val):
        if key in self.map:
            self._remove(self.map[key])
        n = Node(key, val)
        self.map[key] = n
        self._push_front(n)
        if len(self.map) &gt; self.cap:
            lru = self.tail.prev                 # least recently used
            self._remove(lru)
            del self.map[lru.key]
</code></pre>
<p>In Python, <code>collections.OrderedDict</code> with <code>move_to_end</code> and <code>popitem(last=False)</code> does the same in a few lines; Java's <code>LinkedHashMap</code> with access order and <code>removeEldestEntry</code> likewise. Production local caches must also be thread-safe; a single global lock around the list becomes a bottleneck, which is why libraries like Caffeine use buffered, striped designs.</p>

<h3>Redis maxmemory policies</h3>
<p>Redis evicts only when <code>maxmemory</code> is set and reached. The <code>maxmemory-policy</code> setting chooses what to evict:</p>
<table>
  <thead><tr><th>Policy</th><th>Candidates</th><th>Evicts</th><th>When to use</th></tr></thead>
  <tbody>
    <tr><td>noeviction (the default)</td><td>None</td><td>Rejects writes with an OOM error</td><td>Redis as a primary store or queue where losing data is unacceptable</td></tr>
    <tr><td>allkeys-lru</td><td>All keys</td><td>Approximate LRU</td><td>Pure cache, the usual choice</td></tr>
    <tr><td>allkeys-lfu</td><td>All keys</td><td>Approximate LFU (with decay)</td><td>Cache with stable hot set and scans</td></tr>
    <tr><td>allkeys-random</td><td>All keys</td><td>Random</td><td>Uniform access patterns</td></tr>
    <tr><td>allkeys-lrm (Redis 8.6+)</td><td>All keys</td><td>Least recently modified (reads do not refresh)</td><td>Read-heavy data that should age out if not updated</td></tr>
    <tr><td>volatile-lru / volatile-lfu / volatile-random (and volatile-lrm in Redis 8.6+)</td><td>Keys with a TTL</td><td>LRU, LFU or random among them</td><td>Mixed instance: cache keys have TTLs, persistent keys do not</td></tr>
    <tr><td>volatile-ttl</td><td>Keys with a TTL</td><td>Shortest remaining TTL first</td><td>When TTL reflects value</td></tr>
  </tbody>
</table>
<p>Redis's LRU and LFU are <strong>approximate</strong>: rather than maintaining a full list, it samples a few keys (<code>maxmemory-samples</code>, default 5) and evicts the best candidate from a small pool, saving memory per key. Raising the sample count gets closer to true LRU at some CPU cost. Note the trap with volatile policies: if no keys have TTLs, nothing is evictable and writes fail exactly like <code>noeviction</code>.</p>

<h3>Sizing the cache</h3>
<p>You do not need to cache everything; you need to cache the <strong>working set</strong>, the data accessed frequently within a time window. Access in most products is highly skewed (roughly Zipfian): a small fraction of keys receive most requests. The common "80/20" rule of thumb says about 20% of items get about 80% of the traffic; real skew is often steeper.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a marketplace has 50 million product listings, about 2 KB each as cached JSON. Caching everything needs 50M × 2 KB = 100 GB, plus overhead.</p>
<ul>
  <li>Analytics show 20% of listings (10M) get about 85% of views. Caching them needs 10M × 2 KB = 20 GB of data.</li>
  <li>Add per-key overhead in Redis (roughly 50 to 100 bytes per key for small keys, see the Redis lesson) and fragmentation headroom of about 1.3x: 10M × 2.1 KB × 1.3 ≈ 27 GB.</li>
  <li>Expected hit ratio ≈ 85%, with an LRU-like policy keeping the hot set resident. Database read load drops from 40,000 to about 6,000 QPS.</li>
  <li>Doubling memory to cache 40% of listings might raise the hit ratio to about 93%, cutting DB load to 2,800 QPS. Whether that is worth another 27 GB depends on database cost; plot hit ratio against cache size (a miss-ratio curve) from real traffic samples to decide.</li>
</ul>
</div>
<p>Monitor evictions and hit ratio continuously. A steadily rising eviction rate with a falling hit ratio means the working set has outgrown the cache.</p>

<div class="callout warn">
<p><strong>Pitfall:</strong> running Redis as a cache without <code>maxmemory</code> set. It grows until the operating system's OOM killer terminates it or the host starts swapping, at which point latency jumps from sub-millisecond to tens of milliseconds and the whole cache layer effectively goes down.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> if asked to design a cache, state the policy (LRU by default, LFU or W-TinyLFU if scans are a concern) and size it from the working set rather than the total dataset. If asked to implement one, write the hash map plus doubly linked list version and explain why each structure is needed.</p>
</div>
`,
      takeaways: [
        "LRU is the general default; LFU and adaptive policies such as ARC and W-TinyLFU resist scans and keep long-term popular items.",
        "An O(1) LRU combines a hash map for lookup with a doubly linked list for recency order.",
        "Redis evicts only when maxmemory is set; allkeys-lru or allkeys-lfu suit pure caches, and noeviction suits data that must not be lost.",
        "Redis LRU and LFU are approximate, based on sampling a few keys per eviction.",
        "Size caches for the working set, not the full dataset, using real access skew.",
        "Watch eviction rate and hit ratio together to know when the working set has outgrown the cache."
      ],
      quiz: [
        { q: "A nightly batch job reads every product once and your LRU cache's hit ratio collapses the next morning. Which policy would best avoid this?",
          options: ["FIFO", "W-TinyLFU or LFU", "Random", "Shorter TTLs"],
          answer: 1,
          explain: "Scans pollute LRU because each scanned item becomes most recent. Frequency-aware policies refuse to evict popular items for one-off accesses. FIFO is equally vulnerable." },
        { q: "In an O(1) LRU cache, what is the doubly linked list for?",
          options: ["Finding a key by name", "Storing TTLs", "Maintaining recency order so items can be moved to the front and evicted from the tail in constant time", "Hashing keys to buckets"],
          answer: 2,
          explain: "The hash map handles lookup; the doubly linked list allows O(1) unlinking and reinsertion, which a singly linked list or array cannot do." },
        { q: "Redis runs with maxmemory-policy volatile-lru, but no keys have a TTL. What happens when memory is full?",
          options: ["Writes fail with an out-of-memory error", "Redis evicts the least recently used keys anyway", "Redis evicts random keys", "Redis switches to allkeys-lru automatically"],
          answer: 0,
          explain: "Volatile policies only consider keys with an expiry. With none eligible, Redis behaves like noeviction and rejects writes." },
        { q: "You have 200 GB of data but 15% of keys receive 90% of reads. What is the most cost-effective starting cache size?",
          options: ["200 GB to cache everything", "2 GB", "Exactly 50% of the data", "Roughly the size of the hot 15% plus overhead, about 30 to 40 GB"],
          answer: 3,
          explain: "Sizing for the working set gives about a 90% hit ratio at a fraction of the cost. Measure the miss-ratio curve before buying more." }
      ],
      reading: [
        "TinyLFU: A Highly Efficient Cache Admission Policy (Einziger, Friedman, Manes)",
        "ARC: A Self-Tuning, Low Overhead Replacement Cache (Megiddo and Modha, FAST 2003)",
        "Redis documentation: Key eviction",
        "Operating Systems: Three Easy Pieces, ch. 22: Beyond Physical Memory: Policies"
      ]
    },
    {
      id: "cch-invalidation-pitfalls",
      title: "Cache invalidation and failure modes",
      minutes: 18,
      level: "Advanced",
      summary: "How to keep caches correct and how they fail under load: invalidation approaches, the set-after-delete race and leases, stampedes, penetration, avalanches and hot keys.",
      body: `
<p>Phil Karlton's famous line says there are only two hard things in computer science: cache invalidation and naming things. Invalidation is hard because a cache is a copy of data held somewhere else, updated by a different process, over a network that reorders and delays messages. Every design is a compromise between freshness, load on the source of truth, and complexity. And beyond correctness, caches create failure modes of their own: when a busy cache misses at the wrong moment, the database behind it can receive a hundred times its normal load within a second. This lesson covers both halves.</p>

<h3>Invalidation approaches</h3>
<ul>
  <li><strong>TTL only.</strong> Every entry expires after a fixed time; no explicit invalidation. Simple and self-healing: staleness is bounded by the TTL. Right for data where "up to 60 seconds old" is acceptable (trending lists, counts, recommendations). Shorter TTL means fresher data and more misses.</li>
  <li><strong>Explicit delete on write.</strong> After committing a write, the writer deletes the affected keys (cache-aside). Fresh within milliseconds in the common case. Requires every write path, including admin tools, batch jobs and migrations, to know which keys to delete, which is where bugs creep in. Keep a TTL anyway as a safety net.</li>
  <li><strong>Versioned keys.</strong> Include a version in the key, such as <code>product:123:v17</code>, where the version is stored with the entity or in a small, cheap lookup. A write increments the version; readers build the new key and miss once; old entries are never read again and age out. No deletes to lose, and no race on deletion, at the cost of an extra version lookup and memory held by dead entries until eviction.</li>
  <li><strong>CDC-driven invalidation.</strong> A change data capture pipeline (Debezium reading the MySQL binlog or Postgres WAL, see the Messaging module's outbox and CDC lesson) emits an event for every committed row change, and an invalidator service deletes the matching keys. It catches every write path, including ones that bypass application code, and it only fires after commit. Facebook's memcache deployment works this way, with daemons tailing the MySQL commit log to broadcast deletes. Costs: a pipeline to operate, and invalidation lag of milliseconds to seconds.</li>
</ul>

<h3>The set-after-delete race</h3>
<p>Cache-aside with delete-on-write has a classic race between a slow reader and a writer:</p>
<pre class="diagram">
 time  Reader A               Writer B             cache      DB
 ────  ─────────────────────  ───────────────────  ─────────  ────
  t1   GET k → miss                                (empty)    v1
  t2   SELECT → reads v1
  t3                          UPDATE → v2                     v2
  t4                          DEL k                (empty)
  t5   SET k = v1  ← stale!                        v1         v2
       ...cache serves v1 until the TTL expires
</pre>
<p class="caption">The reader's slow write-back lands after the writer's delete, resurrecting old data.</p>
<p>Reader A's database read happened before B's write, but its cache fill happens after B's invalidation. The window is small (A needs to be slow between t2 and t5, say due to a GC pause), but at millions of requests per second small windows happen constantly. Fixes, from simplest to strongest:</p>
<ul>
  <li><strong>Always set a TTL.</strong> It does not prevent the race but bounds the damage to the TTL.</li>
  <li><strong>Delayed double delete.</strong> The writer deletes, then deletes again after a delay longer than a typical read (for example 500 ms). Cheap and catches most cases, but not a guarantee.</li>
  <li><strong>Conditional set with versions.</strong> Store a version or update timestamp with the value and use a Lua script or <code>WATCH</code> to set only if the cached version is not newer. Requires that the reader knows the row version.</li>
  <li><strong>Leases (Facebook memcache).</strong> On a miss, memcached hands the client a <strong>lease token</strong> tied to that key. The client may fill the cache only by presenting the token. A delete on the key invalidates outstanding leases, so A's set at t5 is rejected. The same mechanism throttles stampedes: the server issues a lease for a key only once every few seconds (10 s in the paper), and other clients that miss are told to wait briefly and retry, by which time the value is usually present.</li>
</ul>
<div class="callout info">
<p><strong>Why not update the DB after deleting the cache?</strong> Deleting first and then writing widens the window: any read between the delete and the commit reloads the old value. Write the database first, then invalidate.</p>
</div>

<h3>Cache stampede (thundering herd)</h3>
<p>A hot key expires. In the next 50 ms, before anyone has refilled it, 2,000 concurrent requests all miss and all run the same expensive query. The database slows under the burst, which makes each recomputation slower, which keeps more requests missing. Three standard defences:</p>
<ol>
  <li><strong>Locking (mutex on miss).</strong> The first request to miss acquires a short lock, for example <code>SET lock:k token NX PX 3000</code>, and recomputes; others wait briefly and retry the cache, or are served a stale copy if you keep one.</li>
  <li><strong>Request coalescing.</strong> Within a process (Go's <code>singleflight</code>, Caffeine's loading cache) or at a proxy (nginx <code>proxy_cache_lock</code>, CDN collapsed forwarding), concurrent misses for the same key share one in-flight load. With 50 app instances this caps the herd at 50 instead of 2,000.</li>
  <li><strong>Probabilistic early expiration (XFetch).</strong> Each reader independently decides to refresh <em>before</em> expiry, with probability rising as expiry approaches and with the cost of recomputation. Refreshes spread out over time instead of synchronising at the expiry instant, with no locks.</li>
</ol>
<pre><code data-lang="python">import math, random, time

def fetch(key, recompute, ttl, beta=1.0):
    entry = cache.get(key)              # (value, delta, expiry) or None
    now = time.time()
    if entry is not None:
        value, delta, expiry = entry
        # log(random()) is negative, so this looks "into the future"
        # by an amount scaled by how long the recompute takes (delta)
        # (1 - random()) is in (0, 1], so log() never sees zero
        if now - delta * beta * math.log(1.0 - random.random()) &lt; expiry:
            return value
    start = time.time()
    value = recompute()
    delta = time.time() - start          # cost of recomputation
    cache.set(key, (value, delta, time.time() + ttl), ttl)
    return value
</code></pre>

<h3>Cache penetration</h3>
<p>Requests for keys that do not exist anywhere (a scraper iterating random IDs, or an attacker requesting <code>/users/-1</code> millions of times) always miss the cache, because there is nothing to cache, and always hit the database. Defences:</p>
<ul>
  <li><strong>Negative caching:</strong> cache "not found" with a short TTL (30 to 60 s). Simple, but random IDs still fill the cache with junk entries.</li>
  <li><strong>Bloom filter</strong> in front of the cache: a compact probabilistic set of all existing IDs (see the Data module's probabilistic structures lesson). If the filter says "definitely not present", reject without touching cache or database. About 10 bits per element gives roughly a 1% false-positive rate, so 100 million IDs need about 120 MB. Deletions need a counting filter or periodic rebuilds.</li>
  <li><strong>Input validation and rate limiting</strong> catch the obvious abuse before it reaches either.</li>
</ul>

<h3>Cache avalanche</h3>
<p>An avalanche is a mass miss: many keys expire at once, or the cache cluster restarts or fails. Typical cause: a job warms a million keys at 09:00 with a TTL of exactly one hour, so they all expire at 10:00. Or a Redis failover empties a shard. The database receives the full read load at once (recall from the fundamentals lesson that a 99% hit ratio means the DB normally sees 1% of reads: 100x headroom vanishes). Defences:</p>
<ul>
  <li><strong>Jittered TTLs:</strong> TTL = base + random(0, 10–20% of base), so expirations spread out.</li>
  <li><strong>Highly available cache:</strong> replicas with automatic failover; spread keys across many shards so one failure loses a fraction.</li>
  <li><strong>Protect the database:</strong> circuit breakers, concurrency limits and load shedding on the miss path, so an empty cache degrades latency instead of taking down the database (see the Architecture module's resilience lesson).</li>
  <li><strong>Warm before cutting over:</strong> pre-populate a new cache cluster from logs of hot keys before sending traffic; serve stale values on errors where acceptable.</li>
</ul>

<h3>Hot keys</h3>
<p>Consistent hashing spreads keys evenly, but not load: a celebrity's profile, a flash-sale product or a global config key may get 500,000 reads per second, all landing on one shard whose single node manages perhaps 100,000 to 200,000. Defences:</p>
<ul>
  <li><strong>Local (in-process) cache</strong> for known-hot keys with a TTL of a few seconds. With 200 app instances, the shard sees at most about 200 requests per TTL window instead of 500k per second.</li>
  <li><strong>Key replication:</strong> store copies under <code>k#0</code> … <code>k#9</code>, which hash to different shards; readers pick a random suffix, writers update or delete all copies.</li>
  <li><strong>Read replicas</strong> of the hot shard, if slightly stale reads are acceptable.</li>
  <li><strong>Detection:</strong> sample key access in the client, or use <code>redis-cli --hotkeys</code> (which needs an LFU eviction policy). Hot keys are often predictable (scheduled sales, celebrity events), so you can pre-warm local caches.</li>
</ul>

<table>
  <thead><tr><th>Problem</th><th>Trigger</th><th>Primary fixes</th></tr></thead>
  <tbody>
    <tr><td>Stale after race</td><td>Slow reader fills after writer's delete</td><td>TTL, leases, versioned sets, double delete</td></tr>
    <tr><td>Stampede</td><td>One hot key expires</td><td>Lock, coalescing, early probabilistic refresh</td></tr>
    <tr><td>Penetration</td><td>Requests for non-existent keys</td><td>Negative caching, Bloom filter, validation</td></tr>
    <tr><td>Avalanche</td><td>Many keys expire or cache fails at once</td><td>TTL jitter, HA cache, DB load shedding</td></tr>
    <tr><td>Hot key</td><td>One key exceeds one node's capacity</td><td>Local cache, key replication, replicas</td></tr>
  </tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> a ticketing site opens sales for a stadium tour at 10:00. The event page key is cached with a 60 s TTL. At 10:00:00 about 300,000 users refresh. Without protection, the first expiry after opening sends thousands of concurrent identical queries to the database; with 30 app pods each using <code>singleflight</code>, at most 30 queries run. The same page is a hot key, so each pod also keeps a 2-second local copy, capping Redis reads to about 15 per second for that key. Availability counts, which must be exact, are not cached at all; they are read from the inventory service at checkout.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you add a cache to a design, proactively mention the stampede on hot keys (coalescing or locking), TTL jitter against avalanche, and what happens to the database if the cache is cold. Naming the set-after-delete race and leases from the Facebook memcache paper is a strong signal at senior level.</p>
</div>
`,
      takeaways: [
        "Combine explicit invalidation (delete on write or CDC) with TTLs as a safety net that bounds staleness.",
        "Write the database first, then invalidate; a slow reader can still resurrect stale data, which leases or versioned sets prevent.",
        "Stop stampedes with a lock on miss, request coalescing, or probabilistic early refresh.",
        "Stop penetration with negative caching and Bloom filters; stop avalanches with jittered TTLs, an HA cache and database load shedding.",
        "Hot keys need local caching or key replication because consistent hashing spreads keys, not load.",
        "Design for the cold cache: the database must degrade gracefully when the hit ratio suddenly drops."
      ],
      quiz: [
        { q: "In cache-aside, Reader A misses and reads v1 from the DB. Writer B then updates the DB to v2 and deletes the key. Then A sets the cache to v1. What mechanism from the Facebook memcache paper prevents this?",
          options: ["Write-behind batching", "Leases: the delete invalidates A's lease token, so A's set is rejected", "Consistent hashing", "Negative caching"],
          answer: 1,
          explain: "Leases tie the right to fill a key to a token issued on miss; an intervening delete voids the token. The other options do not address ordering between fill and delete." },
        { q: "A warm-up job sets one million keys at 09:00 with a TTL of exactly 3600 seconds. What is the risk at 10:00?",
          options: ["Cache penetration", "A hot key", "Cache avalanche: mass simultaneous expiry sends the full read load to the database", "The set-after-delete race"],
          answer: 2,
          explain: "Identical TTLs synchronise expiry. Adding random jitter to each TTL spreads the misses out over time." },
        { q: "Attackers request millions of random, non-existent product IDs. Which defence stops these requests before they reach cache or database?",
          options: ["A Bloom filter of existing IDs", "Longer TTLs", "Write-through caching", "Key replication"],
          answer: 0,
          explain: "A Bloom filter answers 'definitely not present' with no false negatives, so non-existent IDs are rejected cheaply. Longer TTLs do nothing for keys that never get cached." },
        { q: "One Redis key receives 400,000 reads per second and its shard is saturated, while other shards are idle. What is the most effective fix?",
          options: ["Add more shards to the cluster", "Switch the eviction policy to LFU", "Lower the key's TTL", "Cache the key in-process on each app server for a few seconds, or replicate it under several suffixed keys"],
          answer: 3,
          explain: "Adding shards does not split a single key. Local caching or key replication spreads one key's load across many places." }
      ],
      reading: [
        "Scaling Memcache at Facebook (Nishtala et al., NSDI 2013), sections on leases and invalidation",
        "Optimal Probabilistic Cache Stampede Prevention (Vattani, Chierichetti, Lowenstein, VLDB 2015)",
        "Designing Data-Intensive Applications (Kleppmann), ch. 11 on change data capture"
      ]
    },
    {
      id: "cch-redis-memcached",
      title: "Redis and Memcached in practice",
      minutes: 18,
      level: "Intermediate",
      summary: "Choosing between Redis and Memcached, Redis data structures and their use cases, persistence, replication and Sentinel, Redis Cluster hash slots, and sizing memory.",
      body: `
<p>Two systems dominate distributed caching. <strong>Memcached</strong> (2003) is a deliberately simple, multi-threaded, in-memory key-value cache. <strong>Redis</strong> (2009) is an in-memory data-structure server: strings, hashes, lists, sets, sorted sets, streams and more, with optional persistence, replication and clustering. Redis is now the default choice for most teams, but knowing why, and what Redis buys you beyond caching, is what lets you use it as a leaderboard, rate limiter, queue or session store in a design instead of drawing a generic "cache" box.</p>

<h3>Redis vs Memcached</h3>
<table>
  <thead><tr><th>Aspect</th><th>Memcached</th><th>Redis</th></tr></thead>
  <tbody>
    <tr><td>Data model</td><td>Opaque string values</td><td>Rich structures with server-side operations</td></tr>
    <tr><td>Threading</td><td>Multi-threaded; scales up on many cores</td><td>Commands execute on one main thread (I/O threads since 6.0); scale out with more shards</td></tr>
    <tr><td>Persistence</td><td>None</td><td>RDB snapshots and/or AOF log</td></tr>
    <tr><td>Replication and HA</td><td>None built in; clients handle failures</td><td>Async replicas, Sentinel, Redis Cluster</td></tr>
    <tr><td>Sharding</td><td>Client-side consistent hashing</td><td>Redis Cluster (hash slots) or client-side</td></tr>
    <tr><td>Max value</td><td>1 MB by default (configurable)</td><td>512 MB per string</td></tr>
    <tr><td>Extras</td><td>Minimal by design</td><td>Lua scripts and functions, transactions, pub/sub, per-field TTL on hashes, modules</td></tr>
  </tbody>
</table>
<p>Choose Memcached for a pure, very large, simple object cache where multi-threaded vertical scaling and predictable slab-allocated memory matter (Facebook's famous deployment). Choose Redis when you need data structures, persistence, replication or any of the extras, which is most of the time.</p>
<div class="callout info">
<p><strong>Real world:</strong> in 2024 Redis changed its licence from BSD to source-available terms, and the Linux Foundation launched <strong>Valkey</strong>, a BSD-licensed fork that major clouds adopted; Redis 8 later added an AGPL option. The core commands and concepts in this lesson apply to both, though newer features increasingly differ between them.</p>
</div>

<h3>Data structures and what they are for</h3>
<p>Each operation below is atomic and runs on the server, which avoids read-modify-write races in your application.</p>
<pre><code data-lang="text"># STRINGS: cached objects, counters, locks
SET product:42 "{json}" EX 300          # cache with 300 s TTL
INCR page:views:2026-12-10               # atomic counter
SET lock:order:9 a1b2 NX PX 3000         # acquire lock only if absent

# HASHES: objects with fields (sessions, profiles)
HSET session:abc user_id 7 role admin
HINCRBY cart:7 sku:991 2                 # add 2 of an item

# LISTS: recent items, simple queues
LPUSH feed:7 post:555
LTRIM feed:7 0 499                       # keep latest 500
BRPOP jobs 5                             # blocking pop for workers

# SETS: unique membership, intersections
SADD post:555:likers 7 9 12
SISMEMBER post:555:likers 7
SINTER user:7:follows user:9:follows     # mutual follows

# SORTED SETS: leaderboards, priority, time-ordered indexes
ZINCRBY leaderboard 50 player:7
ZRANGE leaderboard 0 9 REV WITHSCORES    # top 10
ZREMRANGEBYSCORE ratelimit:7 0 1765400000   # sliding window trim

# STREAMS: durable append-only log with consumer groups
XADD orders * id 9 total 4999
XREADGROUP GROUP billing w1 COUNT 10 STREAMS orders &gt;

# HYPERLOGLOG: approximate distinct counts in at most 12 KB
PFADD uv:2026-12-10 user7 user9
PFCOUNT uv:2026-12-10

# GEO: nearby search
GEOADD drivers -0.1276 51.5072 driver:3
GEOSEARCH drivers FROMLONLAT -0.12 51.50 BYRADIUS 2 km ASC COUNT 10
</code></pre>
<table>
  <thead><tr><th>Structure</th><th>Typical use cases</th><th>Complexity note</th></tr></thead>
  <tbody>
    <tr><td>String</td><td>Cached JSON, counters, distributed locks, rate-limit buckets</td><td>O(1) get, set, incr</td></tr>
    <tr><td>Hash</td><td>Sessions, user profiles, carts</td><td>Small hashes use a compact encoding</td></tr>
    <tr><td>List</td><td>Activity feeds, simple job queues</td><td>O(1) push/pop at ends; O(N) by index</td></tr>
    <tr><td>Set</td><td>Tags, likes, unique visitors (exact), mutual friends</td><td>Set algebra on the server</td></tr>
    <tr><td>Sorted set</td><td>Leaderboards, sliding-window rate limits, delayed jobs</td><td>O(log N) insert and rank (skip list)</td></tr>
    <tr><td>Stream</td><td>Event log, lightweight message queue with acks</td><td>Consumer groups like a mini Kafka</td></tr>
    <tr><td>HyperLogLog</td><td>Approximate unique counts (about 0.81% standard error)</td><td>At most 12 KB per counter (sparse encoding when small)</td></tr>
    <tr><td>Geo</td><td>Nearby drivers, stores</td><td>A sorted set with geohash scores</td></tr>
  </tbody>
</table>
<p>The case studies use these directly: sorted sets in the leaderboard design, geo in ride hailing, HyperLogLog for unique counts in the Data module.</p>

<h3>Persistence: RDB and AOF</h3>
<ul>
  <li><strong>RDB snapshots:</strong> Redis forks and the child writes a compact point-in-time file (for example every 5 minutes if 100 keys changed). Fast restarts and good for backups, but you lose writes since the last snapshot. The fork uses copy-on-write, so under heavy writes memory use can temporarily grow substantially; leave headroom.</li>
  <li><strong>AOF (append-only file):</strong> every write command is appended to a log. With <code>appendfsync everysec</code> (the usual setting) you lose at most about a second of writes; <code>always</code> fsyncs every write and is much slower. The log is periodically rewritten (compacted), and modern Redis writes it with an RDB preamble for fast loading.</li>
  <li><strong>None:</strong> for a pure cache that can be rebuilt from the database, persistence is optional. Many teams keep RDB just to restart warm.</li>
</ul>

<h3>Replication and Sentinel</h3>
<p>A primary streams its write commands to one or more replicas <strong>asynchronously</strong>. Replicas serve reads (possibly stale) and stand by for failover. <strong>Redis Sentinel</strong> is a set of monitoring processes (run at least three) that agree by quorum when the primary is down, promote a replica, reconfigure the others, and tell clients the new primary's address. Because replication is asynchronous, writes acknowledged just before a failover can be lost; the <code>WAIT</code> command can block until N replicas acknowledge, narrowing but not eliminating this. If you need durable, consistent writes, Redis is not your system of record.</p>

<h3>Redis Cluster and hash slots</h3>
<p>Redis Cluster shards data across several primaries, each with replicas. The keyspace is divided into <strong>16,384 hash slots</strong>: <code>slot = CRC16(key) mod 16384</code>, and each primary owns a range of slots.</p>
<pre class="diagram">
  key "user:42" → CRC16 mod 16384 = slot 15880

  ┌────────────────┐ ┌────────────────┐ ┌────────────────┐
  │ primary A      │ │ primary B      │ │ primary C      │
  │ slots 0-5460   │ │ slots 5461-    │ │ slots 10923-   │
  │                │ │       10922    │ │       16383    │
  │  replica A'    │ │  replica B'    │ │  replica C'    │
  └────────────────┘ └────────────────┘ └────────────────┘
        client sends to C; a wrong node replies MOVED
</pre>
<p class="caption">Slots, not keys, are assigned to nodes; resharding moves slots between primaries.</p>
<ul>
  <li>Clients cache the slot map and send each command straight to the owner; a node that does not own a slot answers <code>MOVED</code> (or <code>ASK</code> during migration) and the client updates its map.</li>
  <li>Adding a node means migrating some slots to it, online. Classic migration moves keys one by one; Valkey 9.0 and Redis 8.4+ add atomic slot migration, which hands over a whole slot at once.</li>
  <li>Multi-key commands and transactions work only when all keys are in one slot. <strong>Hash tags</strong> force this: only the part inside braces is hashed, so <code>{user:42}:cart</code> and <code>{user:42}:profile</code> share a slot. Overusing one tag recreates a hot shard.</li>
  <li>Nodes detect failures by gossip and promote replicas automatically, without Sentinel.</li>
</ul>
<p>Hash slots are a fixed-partition scheme: a level of indirection between keys and nodes. Memcached clients instead typically use consistent hashing (commonly the ketama algorithm) directly on node names. Both minimise data movement when nodes change; the trade-offs are discussed in the Databases module's consistent hashing lesson.</p>

<h3>Memory sizing</h3>
<p>Redis memory is more than the sum of your values. Each key carries overhead for the key's internal object, dictionary entry, expiry metadata and allocator rounding, commonly several tens of bytes up to around 100 bytes for small keys. Use <code>MEMORY USAGE key</code> on real samples rather than guessing.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a session store for 20 million active sessions, each a hash with about 10 fields, around 600 bytes of data.</p>
<ul>
  <li>Data plus overhead: about 20M × (600 + roughly 150 bytes of key, hash and expiry overhead) ≈ 15 GB.</li>
  <li>Fragmentation (watch <code>mem_fragmentation_ratio</code>) of about 1.2 to 1.5: plan for about 20 GB.</li>
  <li>RDB or AOF rewrite forks need copy-on-write headroom; a common practice is setting <code>maxmemory</code> to about 60 to 75% of RAM on persistent nodes.</li>
  <li>Result: 3 primaries with about 7 GB of data each, on 16 GB nodes, plus one replica each: 6 nodes. That leaves room for 50% growth and keeps each shard small enough to resync a replica quickly.</li>
</ul>
<p>Encoding matters a lot. Instagram famously reported that storing about 300 million photo-to-user mappings as individual string keys needed about 21 GB, while grouping them into small hashes of about 1,000 fields each, which Redis stores in a compact encoding, brought it to about 5 GB.</p>
</div>

<div class="callout warn">
<p><strong>Pitfall:</strong> running <code>KEYS *</code>, <code>HGETALL</code> on a million-field hash, or <code>DEL</code> on a huge set in production. Command execution is single-threaded, so one O(N) command blocks every other client for its duration. Use <code>SCAN</code> family commands and <code>UNLINK</code> (asynchronous delete), and keep values small: a "big key" of tens of MB also hurts replication and cluster migration.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> name the Redis structure that fits: a sorted set for a leaderboard, <code>INCR</code> with expiry or a sorted set for rate limiting, a hash for sessions, HyperLogLog for unique visitors. Then add one line on durability: "Redis is a cache here; the source of truth is Postgres", or "we accept losing about a second of counts with AOF everysec".</p>
</div>
`,
      takeaways: [
        "Memcached is a simple multi-threaded object cache; Redis adds data structures, persistence, replication and clustering, and is the usual default.",
        "Pick the Redis structure that matches the access pattern: sorted sets for rankings, hashes for objects, HyperLogLog for unique counts, streams for logs.",
        "RDB gives compact snapshots, AOF with everysec loses at most about a second; a pure cache may need neither.",
        "Replication is asynchronous, so failover via Sentinel or Cluster can lose recently acknowledged writes.",
        "Redis Cluster maps keys to 16,384 hash slots owned by primaries; hash tags keep related keys in one slot for multi-key operations.",
        "Size memory from measured per-key usage plus fragmentation and fork headroom, and avoid O(N) commands and big keys."
      ],
      quiz: [
        { q: "You need a real-time top-100 leaderboard with frequent score updates. Which Redis structure fits best?",
          options: ["List", "Sorted set", "HyperLogLog", "Set"],
          answer: 1,
          explain: "Sorted sets keep members ordered by score with O(log N) updates and rank queries. Lists have no score ordering; sets are unordered; HyperLogLog only counts distinct items." },
        { q: "In Redis Cluster, a MULTI transaction touching user:1:cart and user:1:profile fails with CROSSSLOT. What fixes it?",
          options: ["Disable cluster mode", "Increase the number of slots", "Rename the keys with a hash tag such as {user:1}:cart and {user:1}:profile", "Use Sentinel instead of Cluster"],
          answer: 2,
          explain: "Only the part in braces is hashed, so both keys map to the same slot. The slot count is fixed at 16,384." },
        { q: "With appendfsync everysec, roughly how much acknowledged data can be lost if the Redis host crashes?",
          options: ["About one second of writes", "Nothing", "Everything since the last RDB snapshot", "All data in memory"],
          answer: 0,
          explain: "The AOF is fsynced about once per second, so at most about a second of writes is lost. Replication lag can add more on failover." },
        { q: "Why might a team choose Memcached over Redis for a cache?",
          options: ["It supports sorted sets", "It persists data to disk", "It has built-in automatic failover", "It is a simple multi-threaded object cache that scales well on large many-core machines"],
          answer: 3,
          explain: "Memcached's strength is simplicity and multi-threaded performance for plain key-value caching. It has no persistence, no rich data types and no built-in replication." }
      ],
      reading: [
        "Redis documentation: Data types, Persistence, and Scaling with Redis Cluster",
        "Scaling Memcache at Facebook (Nishtala et al., NSDI 2013)",
        "Redis in Action (Josiah Carlson)",
        "Instagram Engineering: Storing hundreds of millions of simple key-value pairs in Redis (2011)"
      ]
    }
  ]
});
