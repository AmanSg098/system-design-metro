window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "distributed",
  order: 6,
  title: "Distributed systems fundamentals",
  tagline: "The theory every large system quietly depends on: CAP and PACELC, consistency models, clocks, consensus, quorums, distributed transactions, failure handling and idempotency.",
  lessons: [
    {
      id: "dst-cap-pacelc",
      title: "CAP, PACELC and the fallacies of distributed computing",
      minutes: 15,
      level: "Intermediate",
      summary: "What CAP actually says (and does not say), how PACELC extends it to the normal no-failure case, and how real databases are classified.",
      body: `
<p>The moment your data lives on more than one machine, you inherit a new class of problems: messages get lost, machines pause, and two replicas can disagree. Every replicated database, cache cluster and coordination service is a set of choices about what to do when that happens. CAP and PACELC are the vocabulary engineers use to describe those choices. They are also among the most misquoted ideas in software, so this lesson states them precisely and then shows how to use them to make real design decisions.</p>

<h3>Start with the eight fallacies</h3>
<p>In the 1990s, L. Peter Deutsch and colleagues at Sun listed assumptions that newcomers to distributed systems make and that eventually break their designs. They are worth memorizing because every pattern in this module exists to counter one of them:</p>
<ol>
<li><strong>The network is reliable.</strong> Packets drop, switches reboot, cables get cut.</li>
<li><strong>Latency is zero.</strong> A same-datacenter round trip is roughly 0.5 ms; cross-continent is 70 to 150 ms.</li>
<li><strong>Bandwidth is infinite.</strong> Cross-region links are expensive and congest.</li>
<li><strong>The network is secure.</strong> See the Security module.</li>
<li><strong>Topology does not change.</strong> Autoscaling and failover move nodes constantly.</li>
<li><strong>There is one administrator.</strong> Different teams and providers own different hops.</li>
<li><strong>Transport cost is zero.</strong> Serialization costs CPU; egress costs money.</li>
<li><strong>The network is homogeneous.</strong> Mixed hardware, kernels and versions behave differently.</li>
</ol>
<p>The first fallacy is the one CAP is about. If the network can fail, then sometimes replicas will be unable to talk to each other, and the system must decide how to behave while they cannot.</p>

<h3>CAP stated precisely: during a partition, choose C or A</h3>
<p>Eric Brewer conjectured CAP in 2000; Seth Gilbert and Nancy Lynch proved a formal version in 2002. The three properties, as defined in the proof, are narrower than their everyday names suggest:</p>
<ul>
<li><strong>Consistency (C)</strong> means <em>linearizability</em>: every read returns the most recent completed write, as if there were a single copy of the data. This is not the C in ACID (which is about application invariants).</li>
<li><strong>Availability (A)</strong> means <em>every request received by a non-failing node gets a non-error response</em>, eventually. Not "99.99% uptime"; a strict, every-node property.</li>
<li><strong>Partition tolerance (P)</strong> means the system keeps operating even if the network drops an arbitrary number of messages between nodes.</li>
</ul>
<p>The theorem: <strong>if a network partition occurs, a system cannot be both linearizable and available.</strong> Picture two replicas, one on each side of a broken link. A client writes x=2 to the left replica. Another client reads x from the right replica. The right replica either answers with its stale value (available, not consistent) or refuses / waits until the link heals (consistent, not available). There is no third option.</p>

<pre class="diagram">
   Client A                                         Client B
      │ write x=2                                       │ read x
      ▼                                                 ▼
 ┌──────────┐        ✗  partition  ✗              ┌──────────┐
 │ Replica 1│ ─ ─ ─ ─ ─ ─ ─ ✗ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │ Replica 2│
 │   x = 2  │                                     │   x = 1  │
 └──────────┘                                     └──────────┘
                                         CP: return error / block
                                         AP: return x = 1 (stale)
</pre>
<p class="caption">During a partition, Replica 2 must either refuse (CP) or answer with possibly stale data (AP).</p>

<h3>Common misreadings of CAP</h3>
<ul>
<li><strong>"Pick two of three."</strong> You cannot opt out of partitions in a distributed system; they happen whether you like it or not. So "CA" is not a real choice for a multi-node system. The only real choice is what you do <em>when</em> a partition happens. A single-node database is "CA" only in the trivial sense that it has no network between replicas.</li>
<li><strong>"CAP applies all the time."</strong> It only constrains behaviour during a partition. When the network is healthy, a system can be both consistent and available. PACELC addresses what you trade off the rest of the time.</li>
<li><strong>"AP systems are never consistent."</strong> They are usually consistent within milliseconds; they just do not <em>guarantee</em> linearizability during a partition.</li>
<li><strong>"CP systems are down during partitions."</strong> Only the minority side is unavailable. A 5-node etcd cluster split 3/2 keeps serving on the 3-node side.</li>
<li><strong>The choice is per operation, not per product.</strong> Cassandra with <code>QUORUM</code> reads and writes behaves CP-like; with <code>ONE</code> it is AP. DynamoDB offers eventually consistent and strongly consistent reads on the same table.</li>
</ul>

<h3>CP and AP in practice</h3>
<p><strong>CP systems</strong> prefer refusing service to returning stale or conflicting data. ZooKeeper, etcd and Consul use consensus (see the consensus lesson in this module): a write succeeds only when a majority acknowledges it, and a node cut off from the majority stops accepting writes. HBase serves each key range from exactly one RegionServer; if that server is unreachable, the range is unavailable until the master reassigns it. Google Spanner and CockroachDB are CP as well.</p>
<p><strong>AP systems</strong> keep accepting reads and writes on both sides of a partition and reconcile later. Cassandra and Riak with low consistency levels, DynamoDB with its default eventually consistent reads, and the original Amazon Dynamo shopping-cart store are the classic examples. They need conflict resolution (last-write-wins, vector clocks or CRDTs, covered in the quorums lesson).</p>

<h3>PACELC: the trade-off you pay every day</h3>
<p>Daniel Abadi pointed out in 2010 that partitions are rare, but replication has a cost all the time. PACELC says: <strong>if there is a Partition, trade Availability against Consistency; Else, trade Latency against Consistency.</strong> Synchronously waiting for remote replicas to confirm a write buys consistency at the price of latency. Answering from the nearest replica is fast but may be stale.</p>

<table>
<thead><tr><th>System (default config)</th><th>On partition (PA / PC)</th><th>Else (EL / EC)</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>Cassandra, Riak (low consistency levels)</td><td>PA</td><td>EL</td><td>Tunable per request; stronger levels move toward PC/EC</td></tr>
<tr><td>DynamoDB</td><td>PC for writes (one leader per partition); default reads PA</td><td>EL for default reads; EC with <code>ConsistentRead</code></td><td>Eventually consistent reads may hit any replica</td></tr>
<tr><td>MongoDB (majority write concern)</td><td>PC</td><td>EC</td><td>Reads from secondaries make it EL</td></tr>
<tr><td>etcd, ZooKeeper, Consul</td><td>PC</td><td>EC</td><td>Consensus on every write</td></tr>
<tr><td>Google Spanner, CockroachDB</td><td>PC</td><td>EC</td><td>Pay commit latency for external consistency</td></tr>
<tr><td>PostgreSQL / MySQL with async replicas</td><td>PC on primary</td><td>EL for replica reads</td><td>Failover can lose recent writes</td></tr>
<tr><td>Yahoo PNUTS</td><td>PC</td><td>EL</td><td>Per-record master; the classic odd case</td></tr>
</tbody>
</table>
<p>The table is a simplification: most modern stores let you move along the spectrum per table, per query or per write. Use the classification to explain <em>defaults</em> and to ask "what happens to this request when the replicas cannot agree?"</p>

<h3>Worked scenario: bank balance vs shopping cart</h3>
<div class="callout example">
<p><strong>Worked example:</strong> A retailer runs two features on replicas in us-east and eu-west, about 80 ms apart. A fibre cut partitions the regions for 4 minutes.</p>
<ul>
<li><strong>Store-credit balance (CP).</strong> A customer has 100 dollars of credit. If both regions accept a 100-dollar spend during the partition, the company loses 100 dollars per abused account, and reconciliation cannot "merge" money already shipped. So writes route to a single leader (say us-east) through consensus. European users get errors or a "try again" page for 4 minutes. The cost of that outage is bounded; the cost of double spending is not.</li>
<li><strong>Shopping cart (AP).</strong> If the cart refuses writes, users abandon purchases; Amazon reported that even 100 ms of added latency measurably cut sales. Both regions accept "add item" writes. When the partition heals, carts are merged by union of items (the Dynamo paper's approach). The worst case: a deleted item reappears, and the customer removes it again at checkout.</li>
<li><strong>Else (normal operation).</strong> The balance write waits for a cross-region quorum: about 80 to 160 ms extra per write (EC). Cart reads are served from the local region in a few milliseconds (EL).</li>
</ul>
</div>
<p>The pattern generalizes: <strong>choose CP where an inconsistency causes irreversible harm</strong> (money, inventory you cannot oversell, uniqueness like usernames, locks), and <strong>AP where staleness is cheap and availability drives revenue or engagement</strong> (carts, feeds, likes counters, presence, recommendations). Most real systems mix both, per feature.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> Never say "I'll pick CA". Say instead: "Partitions will happen, so for this feature I prefer consistency: on partition the minority side returns errors. In normal operation I accept roughly X ms of extra write latency for synchronous replication." Naming both halves of PACELC with a number signals real understanding.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Treating a database's marketing label as its behaviour. A "strongly consistent" store may only be strongly consistent for single-key operations, or only when reads go to the leader. Always ask which read path and which write acknowledgement your code actually uses.</p>
</div>
`,
      takeaways: [
        "Partitions are not optional in a distributed system, so CAP is really a choice between consistency and availability while a partition lasts.",
        "CAP consistency means linearizability and CAP availability means every non-failing node answers, both stricter than everyday usage.",
        "PACELC adds the everyday trade-off: without a partition you still trade latency against consistency.",
        "Consensus-based stores (etcd, ZooKeeper, Spanner) are PC/EC; Dynamo-style stores (Cassandra, Riak at low consistency levels) are PA/EL, and most are tunable per request.",
        "Choose consistency per feature: CP where inconsistency is irreversible (money, uniqueness, locks), AP where staleness is cheap (carts, feeds, counters)."
      ],
      quiz: [
        { q: "What does CAP actually force a distributed system to choose between?", options: ["Consistency and partition tolerance, at all times", "Linearizable consistency and availability, but only while a network partition is happening", "Latency and throughput during normal operation", "Any two of consistency, availability and partition tolerance at design time"], answer: 1, explain: "Partitions cannot be designed away, so the only real choice is how to behave during one. Pick-two-of-three is the classic misreading; latency vs consistency is the Else part of PACELC." },
        { q: "A 5-node etcd cluster is partitioned into groups of 3 and 2. What happens?", options: ["Both sides keep accepting writes and reconcile later", "The whole cluster stops serving writes", "The 3-node side keeps serving writes; the 2-node side cannot commit writes", "The 2-node side wins because it has the older leader"], answer: 2, explain: "etcd is CP via Raft: only a majority (3 of 5) can elect a leader and commit. CP does not mean the whole system is down, only the minority side." },
        { q: "Under PACELC, a Cassandra cluster using consistency level ONE for reads and writes is best described as:", options: ["PC/EC", "PA/EC", "PC/EL", "PA/EL"], answer: 3, explain: "With ONE it answers from any replica during partitions (PA) and does not wait for other replicas in normal operation (EL). Raising levels to QUORUM moves it toward PC/EC." },
        { q: "Which feature most clearly needs CP behaviour?", options: ["Assigning unique usernames at signup", "Showing a like count on a post", "A product recommendation carousel", "Showing which friends are online"], answer: 0, explain: "Two partitions both granting the same username creates an irreversible conflict. Like counts, recommendations and presence tolerate brief staleness, so AP fits them." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 9 (Consistency and Consensus)", "Gilbert and Lynch, Brewer's Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services (2002)", "Daniel Abadi, Consistency Tradeoffs in Modern Distributed Database System Design (IEEE Computer, 2012)", "Eric Brewer, CAP Twelve Years Later: How the Rules Have Changed (2012)"]
    },
    {
      id: "dst-consistency-models",
      title: "Consistency models: from linearizable to eventual",
      minutes: 16,
      level: "Intermediate",
      summary: "The precise guarantees behind linearizability, sequential, causal, session and eventual consistency, what each allows a reader to see, and what strong guarantees cost.",
      body: `
<p>"Is it consistent?" is not a yes/no question. A consistency model is a contract between a data store and its clients: given the writes that have happened, which values is a read <em>allowed</em> to return? Stronger models forbid more surprising results and are easier to program against, but they require more coordination between replicas, which costs latency and availability. Knowing the ladder of models lets you pick the weakest one your feature can tolerate, which is usually where the performance is.</p>

<h3>The ladder, strongest to weakest</h3>
<table>
<thead><tr><th>Model</th><th>Guarantee in one line</th><th>Typical implementation</th></tr></thead>
<tbody>
<tr><td>Linearizable</td><td>Behaves like one copy; once a write completes, every later read sees it</td><td>Single leader + consensus, quorum reads through leader</td></tr>
<tr><td>Sequential</td><td>All clients see the same order of operations, consistent with each client's program order, but not necessarily real time</td><td>Total order broadcast; ZooKeeper (reads served by followers)</td></tr>
<tr><td>Causal</td><td>Operations that are causally related are seen in the same order by everyone; concurrent ones may differ</td><td>Dependency tracking, vector clocks</td></tr>
<tr><td>Session guarantees</td><td>Read-your-writes, monotonic reads, monotonic writes, writes-follow-reads, per client</td><td>Sticky routing, version tokens</td></tr>
<tr><td>Eventual</td><td>If writes stop, all replicas eventually converge</td><td>Async replication, anti-entropy</td></tr>
</tbody>
</table>

<h3>Linearizability: one copy, real-time order</h3>
<p>Linearizability (Herlihy and Wing, 1990) says each operation appears to take effect atomically at some instant between its start and its end, and those instants respect real time. Practically: <strong>once any read has returned a new value, no later read anywhere may return the old one</strong>, and once a write has been acknowledged, every read that starts afterwards sees it.</p>

<pre class="diagram">
time ───────────────────────────────────────────────────────────▶

Client A  ├────────────── write(x=1) ──────────────┤
Client B     ├─ read → 0 ─┤              (OK: overlaps the write)
Client C          ├─ read → 1 ─┤         (OK: write may have landed)
Client D                          ├─ read → 0 ─┤
           FORBIDDEN: C already saw 1 and D started after C ended,
           even though the write has not been acknowledged yet
Client E                                             ├─ read → 0 ─┤
           FORBIDDEN: write acked before E started, so E must see 1
</pre>
<p class="caption">Reads that overlap a write may see old or new; after the write ends, or after anyone has seen the new value, the old value is forbidden.</p>

<p>Linearizability is what you need for <strong>leader election, distributed locks, uniqueness constraints</strong> (two users must not both get the username "alice") and anything where a value read on one channel is acted on through another channel. The classic example from DDIA: Alice refreshes a sports page and sees the final score; Bob, next to her, refreshes and sees the game still in progress because his request hit a lagging replica. In a linearizable system that is impossible.</p>

<h3>Sequential consistency</h3>
<p>Sequential consistency (Lamport, 1979) drops the real-time requirement. There must be some single global order of all operations that every client agrees on and that respects each client's own program order, but that order may lag behind wall-clock time. Clients D and E in the diagram could legally read 0 under sequential consistency, as long as everyone agrees their reads are ordered before the write (and C's read after it). ZooKeeper offers roughly this for reads: writes are totally ordered through the leader, but a read served by a follower may be behind; you call <code>sync()</code> before a read when you need the latest value.</p>

<h3>Causal consistency</h3>
<p>Causality captures "happened-before": if I read your post and then reply, my reply causally depends on your post. Causal consistency guarantees that <strong>anyone who sees the reply also sees the post</strong>. Operations with no causal relationship (two people posting independently) are <em>concurrent</em> and different replicas may show them in different orders.</p>
<pre class="diagram">
Alice:  post P "Lost my dog"            ──┐
                                          │ Bob reads P, then
Bob:                       reply R "Found him!"   (R depends on P)

Carol's replica:   sees P, then R      ✓ allowed
Dave's replica:    sees R, P missing   ✗ forbidden under causal
Eve's replica:     sees neither yet    ✓ allowed (just stale)
</pre>
<p class="caption">Causal consistency forbids seeing an effect without its cause, but still permits staleness.</p>
<p>Causal consistency is, roughly, the strongest model that can remain available during a partition (Mahajan et al., 2011, proved this for a variant called real-time causal consistency), which is why it is attractive for geo-replicated systems. MongoDB offers causally consistent sessions; research systems such as COPS showed how to do it at scale by tracking dependencies with each write.</p>

<h3>Session guarantees: what users actually notice</h3>
<p>Many anomalies users complain about are fixed by per-client guarantees, which are far cheaper than global ones:</p>
<ul>
<li><strong>Read-your-writes:</strong> after you update your profile photo, <em>you</em> see the new one, even if other users see the old one for a second. Implement by reading from the leader for N seconds after a user's write, or by sending the write's version (log position) with later reads and having replicas wait until they have caught up to it.</li>
<li><strong>Monotonic reads:</strong> once you have seen a value, you never see an older one. Without it, refreshing a page can make a comment appear, vanish, then reappear as requests bounce between replicas with different lag. Implement with sticky routing (hash user ID to a replica) or a "minimum version" token.</li>
<li><strong>Monotonic writes</strong> and <strong>writes-follow-reads</strong> ensure a client's writes apply in order and after whatever it read first.</li>
</ul>
<pre class="diagram">
                 lag 0 ms           lag 900 ms
User ─write─▶ [Leader v7] ──async──▶ [Replica v5]
User ─read──────────────────────────▶ [Replica v5]  ✗ read-your-writes
User ─read (min_version=7) ─────────▶ [Replica] waits until v7, then ✓
</pre>
<p class="caption">A version token turns a cheap replica read into a read-your-writes read without going to the leader.</p>

<h3>Eventual consistency</h3>
<p>Eventual consistency promises only convergence: if no new writes arrive, replicas will eventually hold the same value. It says nothing about how long "eventually" is or what you see meanwhile. In practice, replication lag in a healthy cluster is often milliseconds, but during load spikes or failures it can stretch to seconds or minutes, and every anomaly above becomes possible. Eventual consistency is fine for like counts, view counts, search indexes and caches; it needs conflict resolution for concurrent writes (see the quorums lesson).</p>

<h3>The cost of strong consistency</h3>
<p>Linearizable writes require coordination with a majority of replicas before acknowledging, and linearizable reads must either go to the leader (after confirming it is still leader) or contact a quorum. That has three costs:</p>
<ul>
<li><strong>Latency floor.</strong> A write cannot be faster than the round trip to the nearest majority. In one datacenter that is about 1 ms. Across us-east, us-west and eu-west, a majority round trip is roughly 60 to 80 ms, every write.</li>
<li><strong>Availability.</strong> Minority partitions cannot serve linearizable operations (CAP).</li>
<li><strong>Throughput.</strong> Funnelling ordered writes through a leader limits a single consensus group; systems shard into many groups (Spanner, CockroachDB, TiKV) to scale.</li>
</ul>
<p>Attiya and Welch proved that the response time of linearizable reads and writes is at least proportional to the uncertainty of network delays, so this is a physical limit, not an engineering shortfall.</p>

<h3>Tunable consistency in real systems</h3>
<table>
<thead><tr><th>System</th><th>Knob</th><th>Effect</th></tr></thead>
<tbody>
<tr><td>Cassandra</td><td><code>CONSISTENCY ONE / QUORUM / LOCAL_QUORUM / ALL</code> per query</td><td>Trade latency for overlap between read and write replicas</td></tr>
<tr><td>DynamoDB</td><td><code>ConsistentRead=true</code> on GetItem / Query</td><td>Strong read at twice the read-capacity cost; default is eventual</td></tr>
<tr><td>MongoDB</td><td><code>writeConcern</code>, <code>readConcern</code>, <code>readPreference</code>, causal sessions</td><td>From fire-and-forget to linearizable reads</td></tr>
<tr><td>Cosmos DB</td><td>Strong, bounded staleness, session, consistent prefix, eventual</td><td>Five named levels; session is the default</td></tr>
<tr><td>PostgreSQL</td><td><code>synchronous_commit</code>, read from primary vs replica</td><td>Durability and read freshness per transaction</td></tr>
</tbody>
</table>
<pre><code data-lang="javascript">// MongoDB: read-your-writes and monotonic reads within a causal session
const session = client.startSession({ causalConsistency: true });
const users = client.db("app").collection("users");

await users.updateOne({ _id: uid }, { $set: { photo: url } },
  { session, writeConcern: { w: "majority" } });

// May be served by a secondary, which waits until it has
// replicated past the session's last operation time.
const me = await users.findOne({ _id: uid },
  { session, readPreference: "secondaryPreferred",
    readConcern: { level: "majority" } });
</code></pre>

<div class="callout example">
<p><strong>Worked example:</strong> A social app serves 50,000 profile reads/s and 500 profile writes/s from a leader plus 4 replicas. Making every read linearizable would send all 50,000 reads to the leader. Instead: profile owners get read-your-writes (version token, about 1% of reads hit a replica that must briefly wait), everyone else gets eventual reads from any replica, and the username-uniqueness check alone goes through the leader. The leader handles roughly 1,000 ops/s (writes plus uniqueness checks) instead of 50,500.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> When an interviewer asks "what consistency do you need here?", answer per operation and name the anomaly you are preventing: "Users must see their own posts immediately (read-your-writes via version token); other users can see them within a few seconds (eventual)." That is much stronger than "strong consistency everywhere".</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> "Serializable" and "linearizable" are different. Serializability is about transactions over many objects (isolation, see the ACID lesson in Databases); linearizability is about single-object recency. A system can be serializable but serve stale snapshots, and linearizable without multi-key transactions. Strict serializability is both.</p>
</div>
`,
      takeaways: [
        "A consistency model defines which values a read may return; stronger models forbid more anomalies but need more coordination.",
        "Linearizability means one-copy behaviour with real-time order: after a write completes or a new value is seen, nobody may read the old value.",
        "Causal consistency keeps cause before effect and is the strongest model that stays available during partitions.",
        "Session guarantees such as read-your-writes and monotonic reads fix most user-visible anomalies cheaply with sticky routing or version tokens.",
        "Strong consistency has a latency floor of a majority round trip, so pick the weakest model each operation can tolerate.",
        "Most databases expose consistency as a per-request knob: Cassandra levels, DynamoDB ConsistentRead, MongoDB read and write concerns."
      ],
      quiz: [
        { q: "A write of x=1 is acknowledged at 10:00:00.000. A read that starts at 10:00:00.050 on another replica returns x=0. Which model does this violate?", options: ["Eventual consistency", "Causal consistency only", "Linearizability", "None; this is allowed by every model"], answer: 2, explain: "Linearizability requires any read starting after a write completes to see it. Eventual consistency allows the stale read, and without a causal dependency the causal model can allow it too." },
        { q: "A user edits their bio, refreshes, and sees the old bio. Which guarantee is missing?", options: ["Monotonic writes", "Read-your-writes", "Sequential consistency", "Linearizability of other users' reads"], answer: 1, explain: "Read-your-writes is the session guarantee that a client sees its own writes. It can be provided without making the whole system linearizable." },
        { q: "Why is causal consistency attractive for geo-replicated systems?", options: ["It is the strongest model that can remain available during a network partition", "It requires no metadata at all", "It guarantees all replicas show the same order of all writes", "It is equivalent to linearizability but faster"], answer: 0, explain: "Causal consistency can be served locally on each side of a partition, unlike linearizability. It needs dependency metadata, and concurrent writes may appear in different orders." },
        { q: "Comments appear, disappear and reappear as a user refreshes a page. What is the cheapest fix?", options: ["Make all reads go through consensus", "Switch to two-phase commit", "Increase the replication factor", "Provide monotonic reads, for example by routing each user to the same replica"], answer: 3, explain: "The anomaly is reads bouncing between replicas with different lag. Sticky routing or a minimum-version token gives monotonic reads without global coordination." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 5 (Problems with Replication Lag) and ch. 9 (Linearizability)", "Herlihy and Wing, Linearizability: A Correctness Condition for Concurrent Objects (1990)", "Terry et al., Session Guarantees for Weakly Consistent Replicated Data (1994)", "Lloyd et al., Don't Settle for Eventual: Scalable Causal Consistency for Wide-Area Storage with COPS (2011)"]
    },
    {
      id: "dst-time-clocks",
      title: "Time, clocks and ordering events",
      minutes: 17,
      level: "Advanced",
      summary: "Why physical clocks cannot order events across machines, and how Lamport clocks, vector clocks, hybrid logical clocks and TrueTime solve it.",
      body: `
<p>On one machine, "which happened first?" has an easy answer: compare timestamps. Across machines it does not, because every server has its own clock and those clocks disagree. Yet ordering is everywhere in distributed systems: last-write-wins conflict resolution, lease expiry, log merging, snapshot reads, transaction ordering. This lesson explains why wall clocks lie, which clock to use for which job, and the logical and hybrid clocks that real databases use to order events correctly.</p>

<h3>Why wall clocks lie</h3>
<p>Each server keeps time with a quartz oscillator whose frequency drifts with temperature and manufacturing variance. Google's Spanner paper assumes a worst-case drift of 200 parts per million: that is about 6 ms of error if you resynchronize every 30 seconds, or about 17 seconds per day if you never do. NTP (Network Time Protocol) corrects this by polling time servers, but:</p>
<ul>
<li><strong>Skew is bounded only by network asymmetry.</strong> NTP estimates offset assuming the request and response took equal time. Inside a datacenter, skew is usually under a millisecond; across the public internet, tens of milliseconds is common, and a congested or misconfigured host can be off by seconds.</li>
<li><strong>Clocks jump.</strong> If the offset is large, NTP may <em>step</em> the clock, so time can jump forward or <strong>backwards</strong>. A VM paused for live migration wakes up with a stale clock.</li>
<li><strong>Leap seconds.</strong> A UTC minute can have 61 seconds. The June 2012 leap second triggered a Linux kernel bug that pegged CPUs at Reddit, Mozilla and others; on 1 January 2017 a leap second made time appear to go backwards inside Cloudflare's DNS software, producing a negative duration that crashed it. Google and AWS now "smear" leap seconds over 24 hours, and international timekeeping bodies voted in 2022 to stop adding them by 2035.</li>
<li><strong>Misconfiguration.</strong> A host whose NTP daemon died silently drifts for weeks, and nothing alerts until data goes wrong.</li>
</ul>

<h3>Monotonic vs wall clock: use the right one</h3>
<table>
<thead><tr><th>Clock</th><th>Examples</th><th>Use for</th><th>Never use for</th></tr></thead>
<tbody>
<tr><td>Wall clock (time of day)</td><td><code>CLOCK_REALTIME</code>, <code>System.currentTimeMillis()</code>, <code>time.time()</code></td><td>Showing times to humans, log timestamps, calendar logic</td><td>Measuring durations, ordering events across nodes</td></tr>
<tr><td>Monotonic clock</td><td><code>CLOCK_MONOTONIC</code>, <code>System.nanoTime()</code>, <code>time.monotonic()</code></td><td>Timeouts, latency measurement, lease countdowns on one node</td><td>Comparing across machines (its zero point is arbitrary)</td></tr>
</tbody>
</table>
<pre><code data-lang="python">import time

# WRONG: an NTP step during the call can make this negative or huge
start = time.time()
call_backend()
elapsed = time.time() - start

# RIGHT: monotonic clock never goes backwards on this machine
start = time.monotonic()
call_backend()
elapsed = time.monotonic() - start
if elapsed &gt; 2.0:
    metrics.increment("backend.slow")
</code></pre>

<h3>Lamport timestamps: order without clocks</h3>
<p>Leslie Lamport's 1978 paper defined <strong>happened-before</strong> (written a → b): a → b if a and b are on the same process and a came first, or a is the send of a message and b is its receipt, or by transitivity. If neither a → b nor b → a, the events are <strong>concurrent</strong>. A Lamport clock is a single counter per process with three rules:</p>
<ol>
<li>Before each local event or send, increment the counter.</li>
<li>Attach the counter to every message sent.</li>
<li>On receive, set counter = max(local, received) + 1.</li>
</ol>
<pre class="diagram">
P1:  a(1) ── send m1(2) ──────────────────────────────────▶
                  │ m1
                  ▼
P2:  b(1) ── recv m1: max(1,2)+1 = 3 ── send m2(4) ───────▶
                                           │ m2
                                           ▼
P3:  c(1) ─────────────────────────── recv m2: max(1,4)+1 = 5
</pre>
<p class="caption">Lamport clocks: every causal chain has strictly increasing timestamps (a=1 → send m1=2 → 3 → 4 → 5).</p>
<p><strong>Worked example:</strong> a (1) → send m1 (2) → receive at P2 (3) → send m2 (4) → receive at P3 (5): timestamps increase along every causal path, so <strong>if a → b then L(a) &lt; L(b)</strong>. Breaking ties with the process ID gives a total order consistent with causality, which is enough for things like totally ordered broadcast. But the converse fails: b on P2 has timestamp 1 and send m1 has timestamp 2, yet they are concurrent. <strong>A Lamport timestamp cannot tell you whether two events are concurrent</strong>, and you cannot use it to detect conflicting writes.</p>

<h3>Vector clocks: detecting concurrency</h3>
<p>A vector clock keeps one counter per node. Node i increments its own entry on each event; on receive it takes the element-wise maximum, then increments its own entry. Compare two vectors V and W:</p>
<ul>
<li>V ≤ W if every entry of V is ≤ the matching entry of W. Then V happened before (or equals) W.</li>
<li>If neither V ≤ W nor W ≤ V, the events are <strong>concurrent</strong>.</li>
</ul>
<div class="callout example">
<p><strong>Worked example (Dynamo-style shopping cart):</strong> Three storage nodes X, Y, Z version one key.</p>
<ol>
<li>Client 1 adds "book" via X: cart = {book}, clock [X:1].</li>
<li>Client 1 adds "pen" via X: cart = {book, pen}, clock [X:2]. [X:1] ≤ [X:2], so the old version is safely discarded.</li>
<li>During a partition, client 2 reads [X:2] and adds "mug" via Y: clock [X:2, Y:1].</li>
<li>Client 3 also read [X:2] and adds "lamp" via Z: clock [X:2, Z:1].</li>
<li>Compare [X:2, Y:1] with [X:2, Z:1]: Y:1 &gt; Y:0 but Z:0 &lt; Z:1. Neither dominates, so they are <strong>concurrent siblings</strong>. A Lamport clock would have picked one and silently lost an item.</li>
<li>The next read returns both siblings; the application merges them to {book, pen, mug, lamp} and writes via X with clock [X:3, Y:1, Z:1], which dominates both.</li>
</ol>
</div>
<p>The cost is size: one entry per node (or per client, if clients act as actors) that has ever written the key. Riak uses "dotted version vectors" and prunes old entries; Amazon's Dynamo truncated vectors beyond about 10 entries, accepting rare false conflicts.</p>

<h3>Hybrid logical clocks (HLC)</h3>
<p>Logical clocks capture causality but have no relation to real time, so you cannot ask for "the state as of 10:00". HLC (Kulkarni et al., 2014) combines both: each timestamp is (l, c) where l is the largest physical time seen so far and c is a small counter for events within the same l. On each event, l = max(l, physical now, any received l); c resets to 0 when the local physical clock moves l forward, and otherwise becomes one more than the largest counter already seen with that l (its own, or the received one). The result stays within the clock skew bound of real time, fits in 64 bits, and still guarantees that if a → b then HLC(a) &lt; HLC(b). CockroachDB and YugabyteDB use HLCs to timestamp transactions, and MongoDB's cluster time is a similar hybrid.</p>

<h3>Google TrueTime and commit-wait</h3>
<p>Spanner takes a different route: make clock uncertainty explicit. Every datacenter has GPS receivers and atomic clocks; the TrueTime API returns an interval <code>TT.now() = [earliest, latest]</code> guaranteed to contain true time. The uncertainty ε is typically a few milliseconds (the 2012 paper reports roughly 1 to 7 ms).</p>
<pre class="diagram">
 Txn T1 commits:  s1 = TT.now().latest
 ├──────── ε ────────┼──────── ε ────────┤
 earliest           s1             wait until TT.now().earliest &gt; s1
                                         │ then release locks / reply
                                         ▼
 Txn T2 starts after T1 replied → TT.now().earliest &gt; s1 → s2 &gt; s1 ✓
</pre>
<p class="caption">Commit-wait: Spanner sleeps out the uncertainty so timestamp order matches real-time order.</p>
<p>When a transaction commits, Spanner picks timestamp s = <code>TT.now().latest</code> and then <strong>waits</strong> until <code>TT.now().earliest &gt; s</code> before making the commit visible, about 2ε. After that, any transaction that starts later anywhere in the world will get a larger timestamp. This gives <strong>external consistency</strong> (strict serializability) with lock-free snapshot reads at any timestamp. The price is a few milliseconds of commit latency, which is why Google invested in shrinking ε. CockroachDB, lacking atomic clocks, uses HLC plus a configured maximum offset (500 ms by default) and handles uncertainty by restarting reads that encounter values inside the uncertainty window.</p>

<h3>The danger of last-write-wins</h3>
<p>Many stores resolve concurrent writes with last-write-wins (LWW): keep the value with the highest timestamp. Cassandra does this per cell using the writer's (client or coordinator) timestamp. With skewed clocks, "last" means "from the fastest clock", not "most recent":</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> Node A's clock runs 150 ms fast. A user sets status=away via A at true time 12:00:00.000 (stamped 12:00:00.150). 100 ms later they set status=online via B (stamped 12:00:00.100). LWW keeps "away" forever, and no error is logged. The newer write was silently discarded. Worse, a node with a clock hours ahead can make a key effectively unwritable until real time catches up.</p>
</div>
<p>Use LWW only when losing concurrent writes is acceptable (caches, sensor readings, immutable keys written once). Otherwise use version vectors, CRDTs, or conditional writes (compare-and-set on a version number) so the database, not the clock, decides.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> If a design relies on comparing timestamps from different machines, say so explicitly and state the skew bound you are assuming. Then offer the fix: "I will use a monotonically increasing version from the leader" or "a fencing token from the lock service" instead of wall-clock time.</p>
</div>
`,
      takeaways: [
        "Wall clocks drift, get stepped backwards by NTP and suffer leap seconds, so they cannot order events across machines reliably.",
        "Use monotonic clocks for durations and timeouts, and wall clocks only for human-facing time.",
        "Lamport timestamps respect causality (a before b implies L(a) less than L(b)) but cannot detect concurrency.",
        "Vector clocks detect concurrent writes by element-wise comparison, at the cost of one entry per writer.",
        "Hybrid logical clocks combine causality with approximate real time; TrueTime exposes uncertainty and Spanner waits it out with commit-wait.",
        "Last-write-wins with skewed clocks silently drops newer writes; prefer versions, CRDTs or conditional writes when data matters."
      ],
      quiz: [
        { q: "Why should you measure a request timeout with a monotonic clock rather than the wall clock?", options: ["Monotonic clocks are synchronized across all servers", "Monotonic clocks have nanosecond accuracy relative to UTC", "The wall clock can be stepped backwards or forwards by NTP, corrupting the measured duration", "Wall clocks are not available inside containers"], answer: 2, explain: "Monotonic clocks never jump backwards on a given machine, which is what durations need. They are not synchronized across machines and say nothing about UTC." },
        { q: "Event e1 has Lamport timestamp 5 and event e2 has Lamport timestamp 9. What can you conclude?", options: ["e2 is not causally before e1, but they may be concurrent", "e1 happened before e2", "e1 and e2 are concurrent", "e2 happened before e1"], answer: 0, explain: "L(e1) < L(e2) rules out e2 happening before e1, but it does not prove e1 happened before e2. Lamport clocks cannot distinguish causality from concurrency." },
        { q: "Version A has vector clock [X:3, Y:1] and version B has [X:2, Y:2]. What is their relationship?", options: ["A happened before B", "B happened before A", "They are identical", "They are concurrent, so both must be kept as siblings or merged"], answer: 3, explain: "A is larger in X and B is larger in Y, so neither dominates. That means concurrent writes, which a store should surface or merge instead of discarding one." },
        { q: "What does Spanner's commit-wait achieve?", options: ["It removes the need for Paxos replication", "It guarantees that a transaction starting after another commits gets a larger timestamp, giving external consistency", "It eliminates clock skew between datacenters", "It lets writes commit without acquiring locks"], answer: 1, explain: "By waiting until TT.now().earliest exceeds the commit timestamp, Spanner ensures timestamp order matches real-time order. Skew still exists; it is just bounded and waited out." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 8 (Unreliable Clocks)", "Leslie Lamport, Time, Clocks, and the Ordering of Events in a Distributed System (1978)", "Corbett et al., Spanner: Google's Globally-Distributed Database (2012)", "Kulkarni et al., Logical Physical Clocks and Consistent Snapshots in Globally Distributed Databases (2014)"]
    },
    {
      id: "dst-consensus",
      title: "Consensus: Raft, Paxos and coordination services",
      minutes: 18,
      level: "Advanced",
      summary: "How a group of machines agrees on one value or one ordered log despite crashes, explained through Raft in detail, with Paxos, FLP and the practical uses of etcd, ZooKeeper and Consul.",
      body: `
<p>Many problems in distributed systems reduce to getting several machines to agree: which node is the leader, whether a transaction committed, who holds a lock, what the cluster configuration is. If two nodes disagree, you get split brain: two leaders accepting writes, two clients both believing they hold a lock. <strong>Consensus</strong> is the formal name for agreement that survives crashes and message loss. It is the foundation of etcd (and therefore Kubernetes), ZooKeeper (HBase, and Kafka's metadata store before KRaft), Consul, Spanner and CockroachDB.</p>

<h3>The consensus problem</h3>
<p>A set of processes each propose a value; they must decide on one. A correct algorithm guarantees:</p>
<ul>
<li><strong>Agreement:</strong> no two nodes decide different values.</li>
<li><strong>Validity:</strong> the decided value was proposed by some node (no making things up).</li>
<li><strong>Integrity:</strong> a node decides at most once; decisions are never reversed.</li>
<li><strong>Termination:</strong> every non-crashed node eventually decides.</li>
</ul>
<p>Real systems need more than one decision: they need agreement on a sequence of commands, a <strong>replicated log</strong>. If every replica applies the same commands in the same order to a deterministic state machine, all replicas end in the same state. This is <em>state machine replication</em>, and it is what Raft and Multi-Paxos provide.</p>

<h3>FLP in one paragraph</h3>
<p>Fischer, Lynch and Paterson proved in 1985 that in a fully asynchronous network (no bound on message delay) where even one process may crash, no deterministic algorithm can guarantee consensus always terminates. The reason: a slow node and a dead node are indistinguishable, so there is always some schedule of delays that keeps the algorithm undecided. Practical algorithms escape by <strong>never compromising safety</strong> (agreement, integrity) while making <strong>liveness depend on timeouts</strong>: they assume the network is eventually well-behaved ("partial synchrony"). Raft may stall during a storm of failed elections, but it will never let two leaders commit conflicting entries.</p>

<h3>Raft: roles and terms</h3>
<p>Raft (Ongaro and Ousterhout, 2014) was designed to be understandable. Each node is a <strong>follower</strong>, <strong>candidate</strong> or <strong>leader</strong>. Time is divided into <strong>terms</strong>, numbered 1, 2, 3 and so on; each term starts with an election and has at most one leader. Every message carries the sender's term; a node that sees a higher term immediately updates its own and steps down to follower. Terms act as a logical clock that exposes stale leaders.</p>
<pre class="diagram">
              times out,            receives votes from
   start      starts election       a majority
     │      ┌──────────────┐      ┌──────────────────┐
     ▼      │              ▼      │                  ▼
 ┌──────────┴┐          ┌─────────┴─┐            ┌────────┐
 │ Follower  │          │ Candidate │            │ Leader │
 └───────────┘          └───────────┘            └────────┘
     ▲  ▲   discovers current leader│ or higher term  │
     │  └───────────────────────────┘                 │
     └────────────── discovers higher term ───────────┘
</pre>
<p class="caption">Raft node states. Election timeouts drive followers to candidacy; higher terms force anyone back to follower.</p>

<h4>Leader election</h4>
<ol>
<li>The leader sends heartbeats (empty AppendEntries RPCs) every ~50 to 100 ms.</li>
<li>A follower that hears nothing for its <strong>election timeout</strong>, randomized (the paper suggests 150 to 300 ms; etcd defaults to 100 ms heartbeats and a 1,000 ms election timeout), becomes a candidate: it increments the term, votes for itself and sends RequestVote to all nodes.</li>
<li>Each node grants <strong>at most one vote per term</strong>, first come first served, and only if the candidate's log is at least as up-to-date as its own (compare last entry's term, then log length). This is the <em>election restriction</em>.</li>
<li>A candidate with votes from a majority becomes leader. If votes split, the randomized timeouts make it likely that one node times out first next round.</li>
</ol>
<p>Because two majorities of the same cluster always overlap in at least one node, and that node votes once per term, <strong>at most one leader can be elected per term</strong>.</p>

<h4>Log replication and the commit index</h4>
<p>Clients send commands to the leader. The leader appends the command to its log with the current term, then sends AppendEntries to followers containing the new entries plus the index and term of the entry immediately before them. A follower rejects the RPC if it does not have a matching previous entry; the leader then backs up and resends earlier entries until the logs match. This consistency check gives the <strong>Log Matching Property</strong>: if two logs have an entry with the same index and term, they are identical up to that point.</p>
<pre class="diagram">
 index:      1    2    3    4    5    6
           ┌────┬────┬────┬────┬────┬────┐
 Leader S1 │ t1 │ t1 │ t2 │ t3 │ t3 │ t3 │  commitIndex = 5
           ├────┼────┼────┼────┼────┼────┤
 S2        │ t1 │ t1 │ t2 │ t3 │ t3 │ t3 │  ✓ has 6
           ├────┼────┼────┼────┼────┼────┘
 S3        │ t1 │ t1 │ t2 │ t3 │ t3 │       ✓ has 5
           ├────┼────┼────┼────┴────┘
 S4        │ t1 │ t1 │ t2 │                 (lagging)
           ├────┼────┼────┘
 S5        │ t1 │ t1 │                      (lagging)
           └────┴────┘
 Entry 5 is on S1, S2, S3 = 3 of 5 → committed.
 Entry 6 is on S1, S2 only = 2 of 5 → not yet committed.
</pre>
<p class="caption">An entry is committed once a majority stores it; the leader then advances commitIndex and applies it.</p>
<p>Once an entry from the leader's current term is stored on a majority, the leader marks it <strong>committed</strong>, advances its <code>commitIndex</code>, applies it to its state machine and replies to the client. Followers learn the commit index from subsequent AppendEntries and apply entries up to it. A committed entry is durable: any future leader must have it.</p>

<h4>Why it is safe</h4>
<ul>
<li><strong>Election safety:</strong> at most one leader per term (overlapping majorities, one vote each).</li>
<li><strong>Leader append-only:</strong> a leader never overwrites its own log; followers' conflicting uncommitted entries are overwritten by the leader's.</li>
<li><strong>Leader completeness:</strong> a committed entry is on a majority; a candidate needs votes from a majority; those overlap in a node holding the entry, and the election restriction means that node only votes for a candidate whose log is at least as current. So every new leader already has all committed entries.</li>
<li><strong>Subtle rule:</strong> a leader only counts replicas to commit entries from <em>its own term</em>. Older-term entries become committed indirectly when a current-term entry after them commits. Skipping this rule allows a committed-looking entry to be overwritten (Figure 8 in the Raft paper).</li>
</ul>

<h3>Paxos at a high level</h3>
<p>Lamport's Paxos (1989, published 1998) predates Raft and solves the same problem. In single-decree Paxos, a <strong>proposer</strong> picks a unique ballot number n and runs two phases with a majority of <strong>acceptors</strong>: <em>Prepare(n)</em> / <em>Promise</em> (acceptors promise to ignore ballots below n and report any value they already accepted), then <em>Accept(n, v)</em> / <em>Accepted</em>, where v must be the highest-ballot value reported, if any. <strong>Learners</strong> learn the value once a majority accepts. Multi-Paxos runs phase 1 once for a stable leader and then streams phase 2 for each log slot, which in practice looks much like Raft. Google's Chubby and Spanner use Paxos; ZooKeeper uses ZAB, a closely related atomic broadcast protocol; etcd, Consul, CockroachDB, TiKV and Kafka's KRaft use Raft.</p>

<h3>Cluster size and fault tolerance</h3>
<table>
<thead><tr><th>Voting nodes</th><th>Majority (quorum)</th><th>Failures tolerated</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>1</td><td>1</td><td>0</td><td>Development only</td></tr>
<tr><td>3</td><td>2</td><td>1</td><td>Common default; one failure, or one node down for maintenance</td></tr>
<tr><td>4</td><td>3</td><td>1</td><td>No gain over 3, and slower</td></tr>
<tr><td>5</td><td>3</td><td>2</td><td>Production standard: survive maintenance plus one failure</td></tr>
<tr><td>7</td><td>4</td><td>3</td><td>Rarely worth it; every write waits on 4 nodes</td></tr>
</tbody>
</table>
<p>With 2f + 1 nodes you tolerate f failures. Even sizes add cost without tolerance. Larger clusters do not increase throughput (all writes go through one leader and must reach a majority); they only increase fault tolerance and write latency. For multi-region, place 5 nodes across 3 regions (2/2/1) so losing any one region leaves a majority.</p>

<div class="callout example">
<p><strong>Worked example:</strong> A Kubernetes control plane runs etcd on 3 nodes in one region with about 1 ms round trips and SSD fsync of about 2 ms. A write commits after the leader's fsync plus one follower's fsync in parallel: roughly 3 to 5 ms, giving a few thousand writes per second. Stretch the same cluster across us-east, us-central and us-west (round trips of about 30 to 60 ms) and every write now costs at least one cross-region round trip, about 40 ms, so a client doing sequential writes manages about 25 per second. That is why etcd recommends keeping members close and why Kubernetes clusters are usually regional.</p>
</div>

<h3>What consensus is used for</h3>
<ul>
<li><strong>Configuration and metadata:</strong> Kubernetes stores all cluster state in etcd; Kafka (via KRaft) stores topic and partition metadata.</li>
<li><strong>Leader election:</strong> services elect one active scheduler or primary by racing to create a key with a lease.</li>
<li><strong>Distributed locks:</strong> with fencing tokens (see the failure-modes lesson) to be safe.</li>
<li><strong>Service discovery:</strong> Consul and etcd hold healthy instance lists with TTLs (see the Architecture module).</li>
</ul>
<pre><code data-lang="go">// Leader election with etcd's concurrency package
cli, _ := clientv3.New(clientv3.Config{Endpoints: endpoints})
sess, _ := concurrency.NewSession(cli, concurrency.WithTTL(10)) // lease
election := concurrency.NewElection(sess, "/scheduler/leader")

// Blocks until this process is leader (lowest create revision wins).
if err := election.Campaign(ctx, hostname); err != nil {
    log.Fatal(err)
}
log.Println("I am the leader; starting scheduling loop")
// If this process dies or is partitioned, the lease expires in about
// 10s, the key is deleted, and the next candidate becomes leader.
&lt;-sess.Done() // lease lost: stop doing leader work immediately
</code></pre>

<div class="callout tip">
<p><strong>Interview tip:</strong> You almost never implement Raft or Paxos yourself. Production implementations took years to harden (snapshotting, membership changes, pre-vote, read leases, disk corruption). Say: "I'll use etcd or ZooKeeper for leader election and config, with a 5-node cluster tolerating 2 failures", and keep high-volume data out of it. Coordination services are built for kilobytes of critical metadata, not gigabytes of user data.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> Reading from a Raft follower, or even from a leader that has not confirmed it is still leader, can return stale data. etcd's default reads are linearizable because they go through a quorum check; "serializable" reads in etcd are faster but may be stale. Know which one your client uses.</p>
</div>
`,
      takeaways: [
        "Consensus lets nodes agree on a value or an ordered log despite crashes; state machine replication builds a consistent replicated service on top of it.",
        "FLP shows consensus cannot be guaranteed to terminate in a fully asynchronous system, so practical algorithms keep safety always and rely on timeouts for liveness.",
        "Raft elects one leader per term using majority votes and an up-to-date-log restriction, and commits an entry once a majority stores it.",
        "A cluster of 2f+1 voting nodes tolerates f failures; 3 and 5 are the common sizes and even sizes add no tolerance.",
        "Use etcd, ZooKeeper or Consul for leader election, locks, config and discovery rather than implementing consensus yourself."
      ],
      quiz: [
        { q: "Why can Raft never elect two leaders in the same term?", options: ["Leaders are chosen by the lowest node ID", "Each node votes at most once per term and any two majorities share at least one node", "Election timeouts are randomized", "Followers reject heartbeats from older terms"], answer: 1, explain: "Overlapping majorities plus one vote per term make two winners impossible. Randomized timeouts only reduce split votes; they do not provide safety." },
        { q: "A 4-node etcd cluster loses 2 nodes. What happens?", options: ["It keeps working because half the nodes remain", "It elects the node with the longest log as leader", "It keeps serving reads and writes in degraded mode", "It cannot commit writes because 2 of 4 is not a majority"], answer: 3, explain: "A 4-node cluster needs 3 for a majority, so it tolerates only 1 failure, the same as 3 nodes. That is why odd sizes are recommended." },
        { q: "In Raft, when is a log entry considered committed?", options: ["When an entry from the leader's current term is stored on a majority of nodes", "When the leader writes it to its own disk", "When all followers have stored it", "When the client receives an acknowledgement from any follower"], answer: 0, explain: "Commitment requires majority replication of a current-term entry; waiting for all nodes would make one slow follower block progress." },
        { q: "What is the practical consequence of the FLP impossibility result?", options: ["Consensus is impossible, so systems use eventual consistency instead", "Consensus requires atomic clocks", "Consensus algorithms guarantee safety always but can only guarantee progress when the network behaves well enough", "Consensus only works with 3 or more datacenters"], answer: 2, explain: "Raft and Paxos never violate agreement, but they rely on timeouts and partial synchrony to make progress. FLP does not make consensus useless." }
      ],
      reading: ["Ongaro and Ousterhout, In Search of an Understandable Consensus Algorithm (Raft, 2014)", "Leslie Lamport, Paxos Made Simple (2001)", "Fischer, Lynch and Paterson, Impossibility of Distributed Consensus with One Faulty Process (1985)", "Designing Data-Intensive Applications, ch. 9 (Fault-Tolerant Consensus)", "Burrows, The Chubby Lock Service for Loosely-Coupled Distributed Systems (2006)"]
    },
    {
      id: "dst-quorums",
      title: "Quorums, replica repair and conflict resolution",
      minutes: 17,
      level: "Advanced",
      summary: "How leaderless Dynamo-style stores use N, R and W to trade consistency for latency and availability, how they repair divergent replicas, and how they resolve conflicting writes.",
      body: `
<p>Leader-based replication (see Replication in the Databases module) funnels every write through one node, which is simple but makes the leader a bottleneck and a failover risk. Amazon's 2007 Dynamo paper popularized the alternative used by Cassandra, Riak, ScyllaDB and Voldemort: <strong>leaderless replication</strong>, where a client (or a coordinator acting for it) sends each write to several replicas in parallel and each read to several replicas, and overlap between the two sets provides freshness. This lesson covers the quorum arithmetic, the repair machinery that makes replicas converge, and what happens when two writes conflict.</p>

<h3>N, R and W</h3>
<ul>
<li><strong>N</strong>, the replication factor: how many nodes store each key (chosen by consistent hashing; see the consistent-hashing lesson in Databases).</li>
<li><strong>W</strong>, the write quorum: how many replicas must acknowledge before the write is reported successful.</li>
<li><strong>R</strong>, the read quorum: how many replicas must respond before the read returns. The coordinator returns the value with the newest version among the R responses.</li>
</ul>
<p>The key rule: <strong>if R + W &gt; N, every read set overlaps every write set in at least one replica</strong>, so at least one of the replicas you read from has the latest successful write.</p>
<pre class="diagram">
 N = 3 replicas of key "cart:42"      W = 2      R = 2

 write v2 ──▶  ┌────┐ ack   ┌────┐ ack   ┌────┐ (slow/down)
               │ A  │ v2    │ B  │ v2    │ C  │ v1
               └────┘       └────┘       └────┘
 read      ◀── B: v2 ─────────┘             │
           ◀── C: v1 ───────────────────────┘
 Read set {B, C} ∩ write set {A, B} = {B}  → newest = v2 ✓
</pre>
<p class="caption">With R + W &gt; N, any read quorum intersects any write quorum, so the latest acknowledged version is always seen.</p>

<h3>Tuning examples</h3>
<table>
<thead><tr><th>N / W / R</th><th>Overlap?</th><th>Behaviour</th><th>Good for</th></tr></thead>
<tbody>
<tr><td>3 / 2 / 2</td><td>Yes (4 &gt; 3)</td><td>Reads and writes both tolerate 1 replica down</td><td>Default balanced choice (Cassandra QUORUM)</td></tr>
<tr><td>3 / 3 / 1</td><td>Yes</td><td>Fast reads; any replica down blocks writes</td><td>Read-heavy, rarely written config</td></tr>
<tr><td>3 / 1 / 3</td><td>Yes</td><td>Fast writes; any replica down blocks fresh reads</td><td>Write-heavy logs read rarely</td></tr>
<tr><td>3 / 1 / 1</td><td>No (2 ≤ 3)</td><td>Lowest latency, highest availability, stale reads possible</td><td>Metrics, caches, view counts</td></tr>
<tr><td>5 / 3 / 3</td><td>Yes</td><td>Tolerates 2 replicas down for both operations</td><td>Higher durability needs</td></tr>
</tbody>
</table>
<p>Quorums also help tail latency. The coordinator sends each write to all N replicas (Dynamo does the same for reads) and waits only for the fastest W (or R); Cassandra reads contact R replicas and use speculative retry to an extra replica when one is slow. If each replica's p99 is 20 ms but its median is 2 ms, waiting for 2 of 3 responses hides one slow replica: the read completes at roughly the second-fastest response time, not the slowest.</p>
<p>In multi-datacenter Cassandra, <code>LOCAL_QUORUM</code> applies the quorum within the coordinator's datacenter only (2 of 3 local replicas), avoiding a cross-region round trip while other regions receive the write asynchronously.</p>

<div class="callout warn">
<p><strong>Pitfall: R + W &gt; N is not linearizability.</strong> Quorums can still return stale or inconsistent results when: a write fails after reaching fewer than W replicas but is not rolled back (later reads may or may not see it); concurrent writes are resolved by last-write-wins with skewed clocks; a sloppy quorum was used; or a node holding the new value fails and is restored from an older replica. Cassandra adds lightweight transactions (Paxos) when you truly need compare-and-set.</p>
</div>

<h3>Sloppy quorums and hinted handoff</h3>
<p>Suppose key K belongs on nodes A, B and C, but B and C are unreachable from the coordinator. A strict quorum with W = 2 fails the write. A <strong>sloppy quorum</strong> instead writes to the next healthy nodes on the hash ring (say D and E), which store the data with a <strong>hint</strong>: "this belongs to B". When B recovers, D hands the data off (<strong>hinted handoff</strong>) and deletes its copy.</p>
<pre class="diagram">
 Ring order:  A ── B ── C ── D ── E
 Home replicas for K: A, B, C      B and C unreachable

 write K ──▶ A ✓   D ✓ (hint: for B)   E ✓ (hint: for C)
                    │ later, B recovers
                    └──────── hinted handoff ──────▶ B
</pre>
<p class="caption">Sloppy quorum: writes land on stand-in nodes and are handed back when the home replicas return.</p>
<p>This maximizes write availability (Dynamo's shopping cart never refuses an add), but a read with R = 2 from A, B, C could miss the write entirely because it lives on D and E. Sloppy quorums are a durability guarantee, not a consistency one. Cassandra uses hinted handoff but not sloppy quorums: hints do not count toward the consistency level (except <code>ANY</code>), and are kept only for a limited window (3 hours by default); a node down longer needs full repair.</p>

<h3>Read repair and anti-entropy</h3>
<p>Replicas diverge through dropped messages, expired hints and node outages. Two mechanisms pull them back together:</p>
<ul>
<li><strong>Read repair:</strong> when a read sees replicas returning different versions, the coordinator writes the newest version back to the stale replicas. Cheap and automatic, but only repairs keys that get read.</li>
<li><strong>Anti-entropy:</strong> a background process compares replicas and copies missing data. Comparing every key across the network would be too expensive, so replicas build <strong>Merkle trees</strong> (hash trees) over their key ranges.</li>
</ul>
<pre class="diagram">
              Replica A                         Replica B
            root 9f3a                          root 71c2   ✗ differ
           ╱        ╲                         ╱        ╲
       h(0-499)   h(500-999)              h(0-499)   h(500-999)
        5d10        8a7e                    5d10        c4b9
         ✓ same → skip                       ✗ differ → descend
                     ╱    ╲                         ╱    ╲
               h(500-749) h(750-999)        h(500-749) h(750-999)
                 e011       77f0              e011       2b6d  ✗
                       only keys 750-999 need syncing
</pre>
<p class="caption">Merkle trees: compare roots, then descend only into subtrees whose hashes differ.</p>
<p>Each leaf hashes a slice of the key range; each parent hashes its children. If roots match, the replicas are identical and nothing more is sent. If one key out of 10 million differs, a tree with about 32,000 leaves locates it after comparing roughly 15 levels of hashes, then syncs only that leaf's few hundred keys instead of all 10 million. Cassandra's <code>nodetool repair</code> and Riak's active anti-entropy work this way; the Data module's Merkle-sync lesson goes deeper.</p>

<h3>Conflict resolution</h3>
<p>With leaderless writes, two clients can update the same key concurrently on different replicas. The store needs a rule for what survives.</p>
<table>
<thead><tr><th>Strategy</th><th>How it works</th><th>Downside</th></tr></thead>
<tbody>
<tr><td>Last-write-wins (LWW)</td><td>Keep the value with the highest timestamp</td><td>Silently discards concurrent writes; clock skew picks wrong winner</td></tr>
<tr><td>Vector-clock siblings</td><td>Detect concurrency (see the clocks lesson), return all siblings to the client to merge</td><td>Application must write merge logic; siblings can pile up</td></tr>
<tr><td>CRDTs</td><td>Data types whose merge is commutative, associative and idempotent, so replicas converge automatically</td><td>Limited set of types; metadata overhead</td></tr>
<tr><td>Conditional writes</td><td>Compare-and-set on a version, through consensus</td><td>Needs a CP path; reduces availability</td></tr>
</tbody>
</table>

<h4>CRDT example: the G-counter</h4>
<p>Counting likes across three replicas with a plain integer and LWW loses increments: two replicas each read 10, add 1 and write 11. A <strong>grow-only counter (G-counter)</strong> instead keeps one slot per replica. Each replica increments only its own slot; merge takes the element-wise maximum; the value is the sum.</p>
<pre><code data-lang="python">class GCounter:
    def __init__(self, node_id, nodes):
        self.id = node_id
        self.counts = {n: 0 for n in nodes}

    def increment(self, n=1):
        self.counts[self.id] += n          # only touch my own slot

    def value(self):
        return sum(self.counts.values())

    def merge(self, other):                # commutative, idempotent
        for n, c in other.counts.items():
            self.counts[n] = max(self.counts.get(n, 0), c)

a = GCounter("A", "ABC"); b = GCounter("B", "ABC")
a.increment(3)          # A: {A:3, B:0, C:0}
b.increment(2)          # B: {A:0, B:2, C:0}  (concurrently, during a partition)
a.merge(b); b.merge(a)  # both: {A:3, B:2, C:0}
assert a.value() == b.value() == 5
a.merge(b)              # merging again changes nothing
</code></pre>
<p>A <strong>PN-counter</strong> pairs two G-counters (increments and decrements). Other CRDTs include OR-sets (add/remove sets where a concurrent add wins), LWW-registers and sequence CRDTs used by collaborative editors. Riak ships CRDT data types, Redis Enterprise uses CRDTs for active-active replication, and the collaborative-editor case study uses them for text.</p>

<div class="callout example">
<p><strong>Worked example:</strong> A like-counter service handles 200,000 increments/s at peak across 3 regions, N = 3 per region. Using W = 1, R = 1 with a G-counter per post (one slot per region, plus per-node slots inside a region) gives single-digit millisecond writes and never loses an increment to a conflicting concurrent update, even during a cross-region partition. (With W = 1 an increment can still be lost if the one replica holding it dies before replicating; that is the durability price of W = 1.) Reads may lag by a second, which nobody notices on a like count. The same design with LWW integers would undercount whenever two regions increment the same hot post within the replication delay, which for a viral post is constantly.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> When you propose Cassandra (or another Dynamo-style store), state N, R and W and justify them: "N = 3, QUORUM reads and writes, so we tolerate one replica down and always read the latest acknowledged write; for the view counter we use ONE because staleness is harmless." Then mention how replicas heal: read repair plus scheduled anti-entropy repair.</p>
</div>
`,
      takeaways: [
        "Leaderless stores send each write to N replicas, wait for W acknowledgements, and read from R replicas, returning the newest version seen.",
        "R + W greater than N guarantees read and write sets overlap, but edge cases such as partial writes, LWW and sloppy quorums still allow stale reads.",
        "Sloppy quorums with hinted handoff keep writes available when home replicas are down, at the cost of reads possibly missing those writes.",
        "Read repair fixes keys as they are read; anti-entropy with Merkle trees finds and syncs differences efficiently in the background.",
        "Conflicts are resolved by LWW (lossy), vector-clock siblings (application merge) or CRDTs such as the G-counter, which converge automatically."
      ],
      quiz: [
        { q: "With N = 3, which setting guarantees read and write quorums overlap while tolerating one unavailable replica for both reads and writes?", options: ["W = 3, R = 1", "W = 1, R = 1", "W = 2, R = 2", "W = 1, R = 3"], answer: 2, explain: "2 + 2 > 3 gives overlap, and each operation needs only 2 of 3 replicas. W = 3 or R = 3 also overlaps but fails when any one replica is down." },
        { q: "What is the main consistency risk of a sloppy quorum?", options: ["Writes are rejected more often", "A subsequent quorum read of the home replicas may not see a write stored on stand-in nodes", "It requires a leader election per write", "It doubles storage permanently"], answer: 1, explain: "Sloppy quorums trade consistency for availability: the write lives on non-home nodes until hinted handoff completes, so a read from the home replicas can miss it." },
        { q: "Why do anti-entropy processes use Merkle trees?", options: ["To find differing key ranges by comparing a small number of hashes instead of every key", "To encrypt data between replicas", "To elect a repair coordinator", "To order writes by timestamp"], answer: 0, explain: "Matching subtree hashes let replicas skip identical ranges and descend only where data differs, so repair traffic is proportional to the differences." },
        { q: "Two replicas of a G-counter hold {A:5, B:1} and {A:3, B:4}. What is the counter's value after they merge?", options: ["8", "13", "6", "9"], answer: 3, explain: "Merge takes the element-wise maximum, giving {A:5, B:4}, and the value is the sum, 9. Adding everything (13) would double count, which is why the merge uses max." }
      ],
      reading: ["DeCandia et al., Dynamo: Amazon's Highly Available Key-value Store (2007)", "Designing Data-Intensive Applications, ch. 5 (Leaderless Replication)", "Shapiro et al., Conflict-free Replicated Data Types (2011)", "Cassandra: The Definitive Guide, chapters on consistency and repair"]
    },
    {
      id: "dst-distributed-transactions",
      title: "Distributed transactions: 2PC, TCC and how to avoid them",
      minutes: 17,
      level: "Advanced",
      summary: "Why atomic commits across shards and services are hard, how two-phase commit works and where it blocks, the alternatives (3PC, TCC, sagas, Spanner-style commits) and how to design so you rarely need them.",
      body: `
<p>On a single database, a transaction that debits one account and credits another is easy: the database writes both changes to its log and commits them atomically (see the ACID lesson in the Databases module). Split that data across two shards, or two microservices with separate databases, and the guarantee vanishes. Each side can commit or fail independently, and a crash in between leaves money debited but never credited. A <strong>distributed transaction</strong> restores atomicity across participants: either all of them commit, or none do. This lesson shows how that works, why it is expensive, and what experienced teams do instead.</p>

<h3>Why it is hard</h3>
<ul>
<li><strong>Independent failure.</strong> Any participant, or the network between them, can fail at any moment, including halfway through.</li>
<li><strong>No shared log.</strong> Each database has its own write-ahead log; there is no single place where "committed" becomes true.</li>
<li><strong>Uncertainty.</strong> A participant that has not heard the outcome cannot tell whether the coordinator crashed or is just slow (the same problem behind FLP; see the consensus lesson).</li>
<li><strong>Locks held across the network.</strong> To guarantee it can still commit, each participant must hold its locks until the outcome arrives, which may take a network round trip, or forever.</li>
</ul>

<h3>Two-phase commit (2PC)</h3>
<p>2PC introduces a <strong>coordinator</strong> (often the application server or a transaction manager) and splits commit into two phases:</p>
<ol>
<li><strong>Prepare (voting):</strong> the coordinator asks every participant "can you commit?". Each participant writes all changes and a prepare record durably to its log, keeps its locks, and replies YES or NO. A YES is a <em>promise</em>: the participant gives up its right to abort and must commit if told to, even after a crash and restart.</li>
<li><strong>Commit (decision):</strong> if all voted YES, the coordinator writes COMMIT to its own log (this is the commit point) and tells everyone to commit. If anyone voted NO or timed out, it decides ABORT. Participants apply the decision, release locks and acknowledge.</li>
</ol>
<pre class="diagram">
 Coordinator          Orders DB             Payments DB
     │── PREPARE ─────────▶│                      │
     │── PREPARE ──────────────────────────────── ▶│
     │                     │ write + lock, fsync  │ write + lock, fsync
     │◀──────── YES ───────│                      │
     │◀─────────────────────────────── YES ───────│
     │ log COMMIT (fsync)   ◀── commit point
     │── COMMIT ──────────▶│                      │
     │── COMMIT ───────────────────────────────── ▶│
     │                     │ release locks        │ release locks
     │◀──────── ACK ───────│◀──────── ACK ────────│
</pre>
<p class="caption">Two-phase commit: unanimous YES votes, a durable decision at the coordinator, then commit everywhere.</p>

<h4>The blocking failure mode</h4>
<p>Suppose both participants vote YES and then the coordinator crashes before sending the decision. The participants are <strong>in doubt</strong>: they promised to commit if asked, so they cannot abort unilaterally (the coordinator may have logged COMMIT and told another participant), and they cannot commit (it may have decided ABORT). They must hold their row locks until the coordinator recovers. If the coordinator's disk is lost, a human may have to decide. Meanwhile every other transaction touching those rows queues behind the locks.</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> In PostgreSQL, a prepared-but-unresolved transaction (<code>PREPARE TRANSACTION</code>) survives restarts, keeps its locks and prevents vacuum from cleaning old row versions. Orphaned prepared transactions from a crashed transaction manager have caused real outages; monitor <code>pg_prepared_xacts</code> if you use 2PC.</p>
</div>
<pre><code data-lang="sql">-- Participant side of 2PC in PostgreSQL (needs max_prepared_transactions &gt; 0)
BEGIN;
UPDATE accounts SET balance = balance - 100 WHERE id = 'alice';
PREPARE TRANSACTION 'transfer-7781';     -- phase 1: durable, locks held

-- later, on the coordinator's decision (phase 2):
COMMIT PREPARED 'transfer-7781';   -- or ROLLBACK PREPARED 'transfer-7781'

-- find in-doubt transactions after a crash
SELECT gid, prepared, owner FROM pg_prepared_xacts;
</code></pre>

<h4>The performance cost</h4>
<p>2PC needs at least two round trips and several synchronous disk flushes (each participant's prepare, the coordinator's decision). With three participants 5 ms apart, locks are held for at least 10 to 20 ms instead of under a millisecond. On a hot row, say a popular product's stock count, that caps throughput at roughly 50 to 100 transactions per second for that row. Cross-region, with 70 ms round trips, it falls to single digits. XA, the standard interface for 2PC across heterogeneous resources (databases plus message brokers), adds further overhead, and many cloud-managed databases and brokers do not support it.</p>

<h3>Three-phase commit, briefly</h3>
<p>3PC inserts a <strong>pre-commit</strong> phase between voting and committing, so that no participant commits until everyone knows the vote was unanimous. If the coordinator dies, participants can consult each other and finish without blocking. The catch: it assumes bounded network delays and no partitions. Under a real partition, two groups can reach different decisions. Because of that, and the extra round trip, 3PC is essentially unused in practice. The real fix for blocking is to make the coordinator highly available with consensus.</p>

<h3>Spanner-style distributed transactions</h3>
<p>Google Spanner, CockroachDB and YugabyteDB still use 2PC across shards, but each participant and the coordinator is itself a <strong>consensus group</strong> (Paxos in Spanner, Raft in the others) replicated across 3 or 5 nodes. The prepare record and the commit decision are replicated logs, so if the coordinator's leader machine dies, another replica takes over with the decision intact. 2PC stops being blocking because no single machine's failure loses the state. Spanner adds TrueTime commit timestamps (see the clocks lesson) for external consistency, and CockroachDB's "parallel commits" overlap the phases to cut latency to about one consensus round in the common case. You pay in latency and operational complexity, but you get SQL transactions that span shards transparently.</p>

<h3>TCC: Try, Confirm, Cancel</h3>
<p>TCC moves 2PC's idea into the application layer for services that cannot share a transaction manager. Each service exposes three operations:</p>
<ul>
<li><strong>Try:</strong> check and <em>reserve</em> resources without making them final, e.g. move 100 dollars from "available" to "frozen", or hold 2 seats with a 10-minute expiry.</li>
<li><strong>Confirm:</strong> make the reservation final. Must be idempotent and must not fail for business reasons (the Try already checked).</li>
<li><strong>Cancel:</strong> release the reservation. Also idempotent, and must handle a Cancel arriving before (or instead of) the Try ("empty rollback").</li>
</ul>
<p>Unlike 2PC, nothing holds database locks between phases; the reservation itself is a visible business state, and expired reservations are cleaned up by timeout. That makes TCC popular in payment and booking systems, especially in China's large e-commerce platforms (for example, Alibaba's Seata framework supports it). The cost is that every service must implement three carefully idempotent operations.</p>

<h3>Sagas</h3>
<p>A saga splits a business transaction into a sequence of local transactions, each with a <strong>compensating action</strong> that semantically undoes it (refund a charge, release stock). If step 3 fails, the saga runs compensations for steps 2 and 1. There is no isolation: other transactions can see intermediate states. Sagas are the default for long-running, cross-service workflows; orchestration vs choreography, compensation design and the outbox pattern are covered in the Messaging module.</p>

<table>
<thead><tr><th>Approach</th><th>Atomicity</th><th>Isolation</th><th>Blocking risk</th><th>Typical use</th></tr></thead>
<tbody>
<tr><td>2PC / XA</td><td>Strong</td><td>Yes (locks)</td><td>High if coordinator fails</td><td>Within one vendor's database cluster</td></tr>
<tr><td>2PC over consensus (Spanner)</td><td>Strong</td><td>Yes</td><td>Low</td><td>Distributed SQL databases</td></tr>
<tr><td>TCC</td><td>Eventual, via reservations</td><td>Partial (reserved state)</td><td>Low, timeouts release</td><td>Payments, inventory, bookings</td></tr>
<tr><td>Saga</td><td>Eventual, via compensation</td><td>None</td><td>None</td><td>Long-running cross-service workflows</td></tr>
</tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> An e-commerce checkout must create an order, reserve stock and charge a card, owned by three services. With 2PC, the card network cannot participate (Stripe will not hold an XA lock for you), so 2PC is not even possible. Design instead: (1) Orders writes the order as PENDING plus an outbox event in one local transaction; (2) Inventory <em>Tries</em> a 15-minute stock reservation; (3) Payments charges with an idempotency key (next lesson); (4) on success Inventory <em>Confirms</em> and the order becomes CONFIRMED; on payment failure the saga <em>Cancels</em> the reservation and marks the order FAILED. Each step is a fast single-database transaction, so stock rows are locked for about a millisecond instead of the duration of a card authorization (often 1 to 3 seconds).</p>
</div>

<h3>How to avoid distributed transactions</h3>
<ul>
<li><strong>Draw boundaries around invariants.</strong> Data that must change atomically belongs in the same service and, ideally, the same shard. Shard orders and order lines by <code>order_id</code> together.</li>
<li><strong>Use single-key atomic operations</strong>: conditional writes, <code>UPDATE ... WHERE stock &gt;= 2</code>, single-item conditional writes in DynamoDB.</li>
<li><strong>Use the outbox pattern</strong> instead of "write DB and publish to Kafka" as a distributed transaction.</li>
<li><strong>Reserve, then settle</strong> (TCC-style) where business allows a pending state.</li>
<li><strong>Accept eventual consistency with reconciliation</strong>: banks settle in batches and reconcile ledgers daily.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> If your design has a step like "update the order DB and the payment DB atomically", the interviewer will probe it. Say: "2PC would block on coordinator failure and the payment provider cannot participate anyway, so I'll use a saga with idempotent steps and compensations, plus an outbox so events are not lost."</p>
</div>
`,
      takeaways: [
        "Distributed transactions are hard because participants fail independently, have no shared log and must hold locks while waiting for an outcome.",
        "Two-phase commit gets unanimous prepare votes, then a durable decision; a coordinator crash after YES votes leaves participants blocked holding locks.",
        "Three-phase commit avoids blocking only under unrealistic timing assumptions and is not used in practice.",
        "Spanner-style systems make 2PC non-blocking by replicating each participant and the coordinator with consensus.",
        "TCC reserves resources then confirms or cancels; sagas use compensating actions; both trade isolation for availability and loose coupling.",
        "The best distributed transaction is the one you design away by keeping invariants within one service and shard."
      ],
      quiz: [
        { q: "In 2PC, a participant has voted YES and then loses contact with the coordinator. What can it safely do?", options: ["Abort after a timeout to release its locks", "Commit after a timeout, since it voted YES", "Nothing; it must hold its locks and wait to learn the decision", "Ask the client to decide"], answer: 2, explain: "After voting YES it is in doubt: the coordinator may have decided either way, so any unilateral action could break atomicity. This is the blocking problem." },
        { q: "What is the commit point in two-phase commit?", options: ["When the coordinator durably logs its COMMIT decision", "When the first participant votes YES", "When all participants acknowledge the commit", "When the client sends the request"], answer: 0, explain: "Once the decision is in the coordinator's log the transaction is committed and must be driven to completion, even if participants have not heard yet." },
        { q: "How do Spanner and CockroachDB avoid 2PC's blocking problem?", options: ["They use three-phase commit", "They never use 2PC", "They let participants abort unilaterally after a timeout", "Each participant and the coordinator is a replicated consensus group, so the decision survives machine failures"], answer: 3, explain: "They still run 2PC, but over Paxos or Raft groups. A single node dying no longer loses the prepare or decision state." },
        { q: "In TCC, what does the Try phase do for a wallet payment?", options: ["Charges the wallet immediately and refunds if later steps fail", "Moves the amount into a frozen or reserved state without finalizing it", "Locks the wallet row until Confirm arrives", "Checks the balance without changing anything"], answer: 1, explain: "Try reserves the resource as visible business state, so no database locks are held between phases. Charge-then-refund is a saga with compensation, not TCC." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 9 (Atomic Commit and Two-Phase Commit)", "Corbett et al., Spanner: Google's Globally-Distributed Database (2012)", "Garcia-Molina and Salem, Sagas (1987)", "Pat Helland, Life beyond Distributed Transactions: an Apostate's Opinion (2007)"]
    },
    {
      id: "dst-failure-modes",
      title: "Failure modes, failure detection and split brain",
      minutes: 18,
      level: "Advanced",
      summary: "The kinds of faults distributed systems face, why partial and gray failures are the hard ones, how fencing tokens prevent split brain, and how heartbeats, phi accrual detectors, gossip and leases detect failure at scale.",
      body: `
<p>A single computer tends to either work or crash. A distributed system has a third state that dominates real incidents: <strong>partial failure</strong>, where some parts work, some do not, and nobody can be sure which. A request times out: did the server crash before processing it, after processing it, or is it just slow? Every resilience mechanism in this course, from retries to consensus, exists because that question cannot be answered with certainty. This lesson gives you the taxonomy of faults, the classic split-brain bug and its fix, and the machinery large systems use to decide that a node is dead.</p>

<h3>A taxonomy of faults</h3>
<table>
<thead><tr><th>Fault model</th><th>What the node does</th><th>Example</th><th>Typical defence</th></tr></thead>
<tbody>
<tr><td>Crash-stop</td><td>Halts and never returns</td><td>Instance terminated</td><td>Replication, failover</td></tr>
<tr><td>Crash-recovery</td><td>Halts, later restarts with its disk but lost memory</td><td>Kernel panic, reboot</td><td>Write-ahead logs, durable state</td></tr>
<tr><td>Omission</td><td>Silently drops some messages</td><td>Full queue, flaky NIC, firewall rule</td><td>Timeouts, retries, acks</td></tr>
<tr><td>Timing / performance</td><td>Responds, but far too late</td><td>GC pause, swapping, noisy neighbour</td><td>Timeouts, hedged requests, leases with fencing</td></tr>
<tr><td>Byzantine</td><td>Behaves arbitrarily or maliciously, may lie</td><td>Corrupted memory, compromised node, blockchain peers</td><td>BFT protocols (3f+1 nodes), checksums, signatures</td></tr>
</tbody>
</table>
<p>Most datacenter systems (Raft, ZooKeeper, Kafka) assume crash-recovery with omission and timing faults, but <strong>not</strong> Byzantine faults: nodes may be slow or dead, but they do not lie. Byzantine fault tolerance needs 3f + 1 nodes to tolerate f liars and much more messaging, so it is reserved for settings with mutually distrusting parties, such as blockchains and some aerospace systems. Cheap partial defences such as checksums on disk blocks and network payloads still catch the most common "lying" in practice: silent corruption.</p>

<h3>Network partitions are real</h3>
<p>A partition is any situation where some nodes can talk to each other but not to others. It need not be a cut cable: a misconfigured switch, a saturated link, an overloaded load balancer or an asymmetric routing bug all qualify. A partition can even be one-directional (A can reach B, B cannot reach A). A widely cited example: in October 2018, 43 seconds of lost connectivity between a GitHub US East Coast hub and its primary datacenter caused its MySQL orchestration to promote primaries in another region. Writes had landed on both sides, and untangling them led to about 24 hours of degraded service. Short partitions, aggressive failover and leaders on both sides are a classic combination.</p>

<h3>Gray failures</h3>
<p>Microsoft researchers coined <strong>gray failure</strong> (2017) for failures that are observed differently by different parties. The health checker sees the node as healthy, while real clients experience errors. Examples:</p>
<ul>
<li>A NIC dropping 2% of packets: TCP retransmits make pings succeed, but p99 latency jumps from 10 ms to 1 second.</li>
<li>A service whose health endpoint returns 200 from a separate thread, while the request thread pool is deadlocked.</li>
<li>A disk that is slowly failing: every write succeeds, at 50 times the normal latency.</li>
</ul>
<p>The defence is to measure what clients experience: health checks that exercise the real request path, outlier detection on per-instance error rates and latency (Envoy's outlier ejection, for example), and letting callers report failures instead of trusting self-reported health.</p>

<h3>Split brain and fencing tokens</h3>
<p>Many designs elect a single leader or lock holder with a <strong>lease</strong>: "you own this for 10 seconds; renew before it expires". The danger is a process that believes it still holds the lease after it has expired. A stop-the-world GC pause, a VM migration or a <code>SIGSTOP</code> can freeze a process for seconds, and when it wakes, it has no idea time has passed. Now two nodes act as leader: <strong>split brain</strong>.</p>
<pre class="diagram">
 Lock service       Client 1          Client 2          Storage
      │                  │                 │                 │
      │── lease, tok 33 ─▶                 │                 │
      │                  │ GC pause ░░░░░  │                 │
      │ lease expires    │ ░░░░░░░░░░░░░░  │                 │
      │── lease, tok 34 ───────────────────▶                 │
      │                  │ ░░░░░░░░░░░░░░  │── write, 34 ─────▶ ok
      │                  │ wakes, thinks   │                 │
      │                  │ it holds lock   │                 │
      │                  │── write, 33 ─────────────────────────▶
                                            33 &lt; 34 → REJECT ✗
</pre>
<p class="caption">Fencing: the storage layer rejects writes carrying a token older than the newest it has seen.</p>
<p>The fix is a <strong>fencing token</strong>: a number that increases every time the lock is granted (ZooKeeper's zxid or znode version, etcd's revision). The client sends the token with every write, and the <em>resource itself</em> rejects any token lower than the highest it has accepted. The paused client can no longer do damage, no matter how long it slept.</p>
<pre><code data-lang="sql">-- The storage side enforces fencing with a conditional write
UPDATE jobs
SET    state = 'running', owner = :worker, fence = :token
WHERE  id = :job_id
  AND  fence &lt;= :token;         -- reject stale lock holders
-- 0 rows updated → this worker's lease is stale; stop immediately
</code></pre>
<div class="callout warn">
<p><strong>Pitfall:</strong> A lock without fencing is only an efficiency optimization (it usually prevents duplicate work), never a correctness guarantee. Redis-based locks such as Redlock do not produce fencing tokens, which is why Martin Kleppmann argued they are unsafe for correctness-critical mutual exclusion. Locking strategies are covered further in the Architecture module.</p>
</div>

<h3>Failure detection: heartbeats and timeouts</h3>
<p>Since you cannot distinguish dead from slow, failure detectors <em>suspect</em> failure after silence. A node sends a heartbeat every interval; if none arrives within the timeout, it is marked down. Choosing the timeout is a trade-off:</p>
<ul>
<li><strong>Too short</strong>: false positives during GC pauses or load spikes, triggering needless failovers, which add load and can cascade.</li>
<li><strong>Too long</strong>: real failures go unnoticed; requests keep going to a dead node.</li>
</ul>
<p>A reasonable starting point is several times the observed p99 round trip plus the longest expected pause. For example, heartbeats every 1 s with a 5 s timeout, which tolerates 4 lost heartbeats and a 3 s GC pause.</p>

<h4>Phi accrual failure detector</h4>
<p>Fixed timeouts ignore how variable the network actually is. The <strong>phi accrual detector</strong> (Hayashibara et al., 2004), used by Cassandra and Akka, records recent heartbeat inter-arrival times, models them as a distribution, and outputs a suspicion level φ = −log<sub>10</sub>(probability that a heartbeat would arrive this late if the node were alive). φ = 1 means about a 10% chance the node is actually fine; φ = 3 means 0.1%; φ = 8 (Cassandra's default <code>phi_convict_threshold</code>) means about one in 100 million. On a jittery cloud network, intervals vary more, so φ rises more slowly and the detector automatically waits longer before convicting.</p>

<h3>Gossip protocols and SWIM</h3>
<p>In a cluster of thousands of nodes, all-to-all heartbeats cost O(N²) messages per interval: 10,000 nodes means 100 million. <strong>Gossip</strong> spreads information like an epidemic: each round, every node contacts a few random peers and exchanges what it knows. <strong>SWIM</strong> (Das, Gupta and Motivala, 2002), the basis of HashiCorp's memberlist (used by Consul and Nomad), works like this:</p>
<pre class="diagram">
 Each protocol period (e.g. 1 s), node A:
   A ── ping ───────────────▶ B        ack? → B alive
   (no ack within ~500 ms)
   A ── ping-req(B) ─▶ C ── ping ──▶ B
   A ── ping-req(B) ─▶ D ── ping ──▶ B   any ack relayed → alive
   (still nothing) → mark B SUSPECT, gossip it
   B refutes with higher incarnation number → alive again
   no refutation within suspicion timeout → B DEAD, gossip it
 Membership updates piggyback on ping / ack messages.
</pre>
<p class="caption">SWIM: direct probe, indirect probes through k peers, then suspicion before declaring death.</p>
<p>Indirect probes filter out failures of the A-to-B path (a gray failure between two nodes should not kill B), and the suspicion phase gives a paused node time to refute. Each node sends a constant number of messages per period regardless of cluster size.</p>
<div class="callout example">
<p><strong>Worked example (convergence math):</strong> With push gossip where each informed node tells f = 3 random peers per round, the informed population grows by up to a factor of about (1 + f) = 4 per round while most nodes are still uninformed. For N = 10,000 nodes, log<sub>4</sub>(10,000) ≈ 6.6, so the news reaches most of the cluster in about 7 rounds, and a few more rounds mop up stragglers (classic analysis gives about log<sub>2</sub> N + ln N rounds for fanout 1). At a 200 ms gossip interval, a membership change reaches essentially all 10,000 nodes in roughly 2 to 3 seconds, while each node sends only 3 messages per round: 15 per second, versus 50,000 per second per node for all-to-all heartbeats at 5 per second.</p>
</div>

<h3>Leases</h3>
<p>A lease is a lock with a built-in expiry, so a crashed holder cannot block others forever. Rules for using them safely:</p>
<ul>
<li>Measure the lease on the holder with a <strong>monotonic clock</strong>, and stop acting well before expiry: renew at about one third of the lease duration, and treat the lease as lost at, say, 80% of it, to allow for clock drift and pauses.</li>
<li>Check the lease <strong>immediately before</strong> each side effect, but still assume a pause can happen between the check and the action, which is why fencing tokens remain necessary.</li>
<li>Choose durations to balance failover speed against false expiry: 10 to 30 seconds is typical for leader leases; etcd and Consul session TTLs are commonly in that range.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> Whenever your design says "the leader does X" or "the worker holding the lock does Y", add one sentence: "the lock comes with a fencing token, and the database rejects writes with stale tokens". And when you set timeouts, state the trade-off: shorter detects failure faster but causes false failovers.</p>
</div>
`,
      takeaways: [
        "Partial failure is the defining problem: a timeout cannot tell you whether the remote node crashed, is slow, or already did the work.",
        "Most datacenter systems assume crash-recovery, omission and timing faults; Byzantine tolerance needs 3f+1 nodes and is reserved for untrusted settings.",
        "Gray failures look healthy to monitors but fail for clients, so health checks must exercise real request paths and outlier detection should use client-side signals.",
        "Leases plus process pauses cause split brain; fencing tokens checked by the storage layer make stale lock holders harmless.",
        "Phi accrual detectors adapt timeouts to observed jitter, and SWIM-style gossip detects failures and spreads membership in about log N rounds with constant per-node load."
      ],
      quiz: [
        { q: "Client 1 holds a lock with fencing token 41, pauses for 20 seconds, and the lock is granted to client 2 with token 42. Client 2 writes. Client 1 wakes and writes. What should happen?", options: ["Client 1's write succeeds because it still has a valid token", "The lock service kills client 1", "The storage rejects client 1's write because 41 is lower than the highest token it has seen", "Both writes are merged"], answer: 2, explain: "Fencing works only if the resource checks tokens. The lock service cannot reach into a paused process, so the storage layer must reject stale tokens." },
        { q: "A node's health checks pass but 5% of real requests to it time out. What is this called?", options: ["A gray failure", "A Byzantine failure", "A crash-stop failure", "A network partition"], answer: 0, explain: "Gray failure is differential observability: the failure detector sees healthy while clients see failures. The node is not lying, so it is not Byzantine." },
        { q: "Why does SWIM use indirect probes through other nodes before suspecting a member?", options: ["To reduce memory usage", "To encrypt membership traffic", "To elect a new leader", "To avoid declaring a node dead because of a problem on the single path between the prober and the target"], answer: 3, explain: "If C or D can reach B, the failure is likely on the A-to-B path, so B stays alive. This lowers false positives without all-to-all heartbeats." },
        { q: "With Cassandra's phi accrual detector, what happens on a network with highly variable heartbeat intervals?", options: ["Nodes are convicted faster", "Suspicion rises more slowly, so the detector waits longer before marking nodes down", "The detector switches to fixed timeouts", "Heartbeats are disabled"], answer: 1, explain: "Phi is based on the observed distribution of intervals; a wide distribution makes a given silence less surprising, which reduces false positives on noisy networks." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 8 (The Trouble with Distributed Systems)", "Das, Gupta and Motivala, SWIM: Scalable Weakly-consistent Infection-style Process Group Membership Protocol (2002)", "Hayashibara et al., The Phi Accrual Failure Detector (2004)", "Huang et al., Gray Failure: The Achilles' Heel of Cloud-Scale Systems (2017)", "Martin Kleppmann, How to do distributed locking (2016 blog post)"]
    },
    {
      id: "dst-idempotency-delivery",
      title: "Delivery semantics, idempotency and exactly-once processing",
      minutes: 17,
      level: "Intermediate",
      summary: "At-most-once, at-least-once and exactly-once semantics, why exactly-once delivery is impossible but exactly-once processing is achievable, and how to build idempotency keys and idempotent consumers.",
      body: `
<p>Networks lose messages, so every reliable system retries. Retries create the opposite problem: the same request or message arrives twice. If processing it twice is harmless (setting a user's email address), nobody notices. If it is not (charging a card, sending a shipment, incrementing a balance), a timeout plus a retry becomes a double charge and an angry customer. <strong>Idempotency</strong>, meaning that applying an operation many times has the same effect as applying it once, is how real systems make retries safe. It is the practical answer to everything the failure-modes lesson said about not knowing whether a remote call succeeded.</p>

<h3>The three delivery semantics</h3>
<table>
<thead><tr><th>Semantics</th><th>How it is achieved</th><th>Failure outcome</th><th>Use when</th></tr></thead>
<tbody>
<tr><td>At-most-once</td><td>Send once, never retry; consumer acks before processing</td><td>Messages can be lost, never duplicated</td><td>Metrics samples, logs you can afford to lose, live video frames</td></tr>
<tr><td>At-least-once</td><td>Retry until acknowledged; consumer acks after processing</td><td>Never lost, may be duplicated</td><td>The default for almost everything that matters</td></tr>
<tr><td>Exactly-once (effectively-once)</td><td>At-least-once delivery plus idempotent or deduplicated processing</td><td>Effect happens once, even if the message arrives several times</td><td>Payments, orders, ledgers, counters</td></tr>
</tbody>
</table>

<h3>Why exactly-once delivery is impossible</h3>
<p>Consider a client calling a server. The client sends a request and gets no response before its timeout. Three things could have happened: the request was lost; the server crashed before finishing; or the server finished and the <em>response</em> was lost. From the client's side these are indistinguishable (this is the Two Generals problem: no finite number of messages over an unreliable channel lets both sides be certain the other knows). The client has two choices: do not retry (risk losing the operation: at-most-once) or retry (risk doing it twice: at-least-once). No protocol makes the message <em>arrive</em> and get processed exactly once in all failure cases.</p>
<pre class="diagram">
 Client                         Server                    Card network
   │── POST /pay (key K) ──────▶│── charge 49.99 ───────────▶│
   │                            │◀──────── approved ─────────│
   │                            │ store result for K         │
   │    ✗ response lost ◀───────│                            │
   │ timeout after 10 s         │                            │
   │── POST /pay (key K) ──────▶│ K already completed:       │
   │◀──── 200, same charge id ──│ return stored response     │
   │                            │ (no second charge)         │
</pre>
<p class="caption">Retrying with the same idempotency key turns at-least-once delivery into exactly-once effect.</p>
<p>What <em>is</em> achievable is <strong>exactly-once processing</strong> (also called effectively-once): deliver at least once, and make the receiver recognize and ignore duplicates. Kafka's "exactly-once semantics" works this way inside Kafka: an idempotent producer attaches a producer ID and sequence number so brokers drop duplicate appends, and transactions commit output records and consumer offsets atomically. But the moment a consumer calls an external system (an email API, a card network), that call needs its own idempotency; Kafka cannot un-send an email.</p>

<h3>Natural idempotence vs idempotency tokens</h3>
<p>Some operations are idempotent by nature; others must be made so.</p>
<table>
<thead><tr><th>Naturally idempotent</th><th>Not idempotent</th><th>How to make it safe</th></tr></thead>
<tbody>
<tr><td><code>SET email = 'a@x.com'</code></td><td><code>balance = balance - 10</code></td><td>Record the transaction ID with a unique constraint; apply only if new</td></tr>
<tr><td>HTTP PUT /users/42 (full replace)</td><td>HTTP POST /orders</td><td>Client-generated order ID or Idempotency-Key header</td></tr>
<tr><td>DELETE /carts/42/items/7</td><td>Append to a list</td><td>Append with a unique element ID; upsert</td></tr>
<tr><td>Upsert keyed by event ID</td><td>Send an email or SMS</td><td>Dedup table keyed by notification ID before sending</td></tr>
</tbody>
</table>
<p>Prefer natural idempotence when you can design it in: "set order 981 status to SHIPPED" is safer to retry than "advance order to the next status". Note that HTTP defines GET, PUT and DELETE as idempotent and POST as not, which is why payment APIs add an explicit key to POST.</p>

<h3>Implementing idempotency keys</h3>
<p>The client generates a unique key (a UUID) per logical operation and sends it with every attempt, for example in an <code>Idempotency-Key</code> header as Stripe's API does. The server stores the key with the outcome. Stripe retains keys for at least 24 hours; that period is your <strong>deduplication window</strong>.</p>
<pre><code data-lang="sql">CREATE TABLE idempotency_keys (
  user_id        BIGINT      NOT NULL,
  idem_key       TEXT        NOT NULL,
  request_hash   TEXT        NOT NULL,   -- detect key reuse, new body
  status         TEXT        NOT NULL,   -- 'in_progress' | 'completed'
  response_code  INT,
  response_body  JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idem_key)        -- scope keys per client
);
CREATE INDEX ON idempotency_keys (created_at);  -- for TTL cleanup
</code></pre>
<pre><code data-lang="python">def create_payment(user_id, idem_key, body):
    h = sha256(canonical_json(body))
    with db.transaction():
        row = db.fetchone(
            "INSERT INTO idempotency_keys "
            "(user_id, idem_key, request_hash, status) "
            "VALUES (%s, %s, %s, 'in_progress') "
            "ON CONFLICT DO NOTHING RETURNING 1",
            (user_id, idem_key, h))
    if row is None:                                   # key seen before
        prev = db.fetchone(
            "SELECT * FROM idempotency_keys "
            "WHERE user_id = %s AND idem_key = %s", (user_id, idem_key))
        if prev.request_hash != h:
            return 422, {"error": "key reused with different request"}
        if prev.status == "in_progress":
            return 409, {"error": "request in progress, retry later"}
        return prev.response_code, prev.response_body  # replay stored result

    # Pass a key derived from ours to the provider, so OUR retries are safe too
    charge = psp.charge(amount=body["amount"], card=body["card"],
                        idempotency_key="pay-" + str(user_id) + "-" + idem_key)
    resp = {"payment_id": charge.id, "status": charge.status}
    with db.transaction():
        db.execute("INSERT INTO payments (id, user_id, amount) "
                   "VALUES (%s, %s, %s)", (charge.id, user_id, body["amount"]))
        db.execute("UPDATE idempotency_keys SET status = 'completed', "
                   "response_code = 201, response_body = %s "
                   "WHERE user_id = %s AND idem_key = %s",
                   (json(resp), user_id, idem_key))
    return 201, resp
</code></pre>
<p>Key details: the unique primary key, not a read-then-write check, decides who wins a race between two concurrent retries; the request hash catches clients that reuse a key for a different payment; storing the business row and the completed response in one transaction means a crash cannot leave one without the other; and the provider call carries its own idempotency key, so if this server crashes mid-call and a retry reaches the "in_progress" row, a recovery job can safely re-issue the charge. Stale "in_progress" rows (older than, say, 60 seconds) are picked up by that recovery job.</p>

<h3>Deduplication windows</h3>
<p>You cannot store every key forever, so every dedup scheme has a window. Size it to exceed the longest plausible retry horizon: client retry policies, queue redelivery delays and replay from backups. Some reference points: SQS FIFO queues deduplicate message IDs within a 5-minute interval; Stripe keeps keys for about 24 hours. Storage is the cost: at 2,000 payments per second with a 24-hour window you store 2,000 × 86,400 ≈ 173 million keys; at about 300 bytes each including the stored response that is roughly 50 GB, fine for a database partitioned by day (drop yesterday's partition) or a Redis cluster with TTLs. A retry arriving after the window is processed again, so for money, combine the window with a permanent natural key (the order ID can be paid once, ever).</p>

<h3>Idempotent consumers</h3>
<p>Message consumers face the same issue: a consumer processes a message, crashes before committing its offset or ack, and receives the message again after restart. Patterns:</p>
<ul>
<li><strong>Processed-messages table:</strong> in the same local transaction as the side effect, insert the message ID into a table with a unique constraint. A duplicate violates the constraint, the transaction rolls back, and the consumer acks and moves on.</li>
<li><strong>Version or sequence checks:</strong> apply "set inventory for SKU 7 to version 42" only if the stored version is 41.</li>
<li><strong>Upserts keyed by event ID</strong> into the read model, so replays overwrite rather than add.</li>
<li><strong>Store offsets with the data:</strong> write results and the consumed offset in one transaction, and on restart resume from the stored offset rather than the broker's.</li>
</ul>
<p>The Messaging module's outbox and CDC lesson shows the producing side of the same problem.</p>

<div class="callout example">
<p><strong>Worked example:</strong> A mobile app's "Pay 49.99" button calls the payments API with a 10-second timeout and up to 3 retries using exponential backoff with jitter (1 s, 2 s, 4 s). On a congested network, the first attempt succeeds at the card network after 11 seconds; the app has already timed out. Without a key, the retry charges the customer again: if 0.1% of 1 million daily payments hit this path, that is 1,000 double charges a day, each a refund, a support ticket and possibly a chargeback fee. With the key generated once when the user tapped Pay (not per attempt), the retry finds the completed row and returns the original charge ID. If the retry lands while the first attempt is still in flight, it gets 409 and tries again 2 seconds later.</p>
</div>

<div class="callout warn">
<p><strong>Pitfall:</strong> Generating the idempotency key inside the retry loop. Each attempt then has a new key and deduplication never triggers. The key belongs to the user's intent (one tap of Pay, one checkout), created before the first attempt and persisted on the client if the app may restart.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> When an interviewer says "exactly-once", answer: "Exactly-once delivery is impossible, so I'll use at-least-once delivery with idempotent processing: an idempotency key with a unique constraint, a 24-hour dedup window, and a natural key so an order can only be paid once." This one sentence covers most payment and messaging follow-ups.</p>
</div>
`,
      takeaways: [
        "At-most-once can lose messages, at-least-once can duplicate them, and exactly-once really means at-least-once delivery plus duplicate-safe processing.",
        "Exactly-once delivery is impossible because a sender cannot distinguish a lost request from a lost response.",
        "Idempotency keys stored with a unique constraint and the original response let servers replay results to retries instead of repeating side effects.",
        "Every dedup scheme has a window; size it beyond the longest retry horizon and back money flows with permanent natural keys.",
        "Make consumers idempotent with processed-message tables, version checks or upserts, committed in the same transaction as the side effect.",
        "Generate the idempotency key once per user intent, never per retry attempt, and pass derived keys to downstream providers."
      ],
      quiz: [
        { q: "A client times out waiting for a payment response. Why can't the protocol guarantee exactly-once delivery?", options: ["TCP does not support retries", "Payment providers do not acknowledge requests", "Timeouts are always too short", "The client cannot tell whether the request was lost or the response was lost after processing"], answer: 3, explain: "Lost request and lost response look identical to the sender, so it must choose between possibly losing the operation and possibly repeating it." },
        { q: "Which operation is naturally idempotent?", options: ["Setting a user's display name to 'Sam'", "Appending a row to an audit log", "Incrementing a page-view counter", "Sending a welcome email"], answer: 0, explain: "Setting a field to a fixed value has the same result however many times it runs. The others accumulate effects and need dedup keys to be retry-safe." },
        { q: "Two retries with the same idempotency key arrive at the same millisecond on different servers. What prevents a double charge?", options: ["Checking with SELECT whether the key exists before inserting", "A unique constraint on the key, so only one INSERT succeeds and the other sees a conflict", "A short HTTP timeout", "Load balancer sticky sessions"], answer: 1, explain: "Read-then-write has a race: both SELECTs can see no row. A unique constraint makes the database arbitrate atomically." },
        { q: "What does Kafka's exactly-once semantics NOT cover on its own?", options: ["Duplicate appends from producer retries", "Atomically committing consumer offsets with output records", "Side effects in external systems, such as calling an email API", "Reading only committed transactional records"], answer: 2, explain: "Kafka's idempotent producer and transactions cover reads and writes within Kafka. External side effects still need idempotency keys or dedup at the destination." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 11 (Fault Tolerance and exactly-once) and ch. 12 (Enforcing Constraints)", "Stripe engineering blog, Designing robust and predictable APIs with idempotency", "Brandur Leach, Implementing Stripe-like Idempotency Keys in Postgres", "Kafka: The Definitive Guide, chapter on exactly-once semantics"]
    }
  ]
});
