window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "databases",
  order: 4,
  title: "Databases & storage",
  tagline: "How to choose, model, index, replicate and shard the stores that hold your system's state, from SQL rows to S3 objects.",
  lessons: [
    {
      id: "db-sql-vs-nosql",
      title: "SQL vs NoSQL: choosing a data store",
      minutes: 12,
      level: "Beginner",
      summary: "The relational model versus document, key-value, wide-column and graph stores, how to pick between them, and why most real systems use several.",
      body: `
<p>Almost every system design question eventually becomes a question about state: where does it live, how is it shaped, and how will it be read and written at scale? The database is usually the hardest component to change later. Application servers are stateless and can be swapped in an afternoon; migrating a billion rows from one store to another takes months. So the choice deserves real reasoning, not fashion. This lesson gives you a mental map of the main families, a decision table, and a worked example.</p>

<h3>The relational model: tables, joins and a declarative query language</h3>
<p>A <strong>relational database</strong> (PostgreSQL, MySQL, SQL Server, Oracle) stores data as <strong>tables</strong> of rows with a fixed set of typed columns. Relationships are expressed with <strong>foreign keys</strong> and reassembled at query time with <strong>joins</strong>. You describe <em>what</em> you want in SQL and a <strong>query planner</strong> decides <em>how</em> to fetch it, choosing indexes and join algorithms for you.</p>
<p>What you get in exchange for defining a schema up front:</p>
<ul>
<li><strong>Integrity</strong>: constraints (NOT NULL, UNIQUE, CHECK, foreign keys) are enforced by the database, not by every service that writes.</li>
<li><strong>Transactions</strong>: multi-row, multi-table ACID updates (see <em>ACID and transactions</em> later in this module).</li>
<li><strong>Ad-hoc queries</strong>: questions you did not anticipate ("revenue by country for users who signed up in March") can be answered without redesigning storage.</li>
<li><strong>Maturity</strong>: decades of tooling, backup, replication and operational knowledge.</li>
</ul>

<h3>The NoSQL families at a glance</h3>
<p>"NoSQL" is not one thing. It is an umbrella for stores that gave up some relational features (usually joins, sometimes multi-row transactions, sometimes the fixed schema) to optimize for a particular access pattern or for easy horizontal scaling. The lesson <em>NoSQL database types</em> goes deep on each; here is the one-line version.</p>
<ul>
<li><strong>Key-value</strong> (Redis, DynamoDB, Riak): a giant distributed hash map. <code>GET key</code>, <code>PUT key value</code>. Extremely fast and simple; in the pure model you can look data up only by its key (DynamoDB adds sort-key ranges and secondary indexes, Redis adds rich value types, but there are no ad-hoc queries by value).</li>
<li><strong>Document</strong> (MongoDB, Couchbase, Firestore): values are JSON-like documents with nested fields and arrays. Good when an entity is naturally a self-contained tree (an order with its line items) and read as a whole.</li>
<li><strong>Wide-column</strong> (Cassandra, HBase, Bigtable, ScyllaDB): rows grouped by a partition key and sorted by a clustering key inside each partition. Built for massive write throughput and queries like "the latest 50 events for device X".</li>
<li><strong>Graph</strong> (Neo4j, Amazon Neptune): nodes and edges as first-class citizens, optimized for multi-hop traversals ("friends of friends who like jazz").</li>
</ul>

<pre class="diagram">
 Relational           Document              Key-value
┌────┬──────┬────┐   {                      ┌──────────┬────────────┐
│ id │ name │ ...│     "_id": 42,           │ key      │ value      │
├────┼──────┼────┤     "name": "Ana",       ├──────────┼────────────┤
│ 42 │ Ana  │    │     "addresses": [...]   │ sess:9f1 │ {blob}     │
└────┴──────┴────┘   }                      └──────────┴────────────┘

 Wide-column (partition → sorted rows)      Graph
 device:17 ─┬─ 12:00:01 temp=21             (Ana)──FOLLOWS──▶(Bo)
            ├─ 12:00:02 temp=22               │               │
            └─ 12:00:03 temp=22             LIKES           LIKES
                                              └───▶(Jazz)◀────┘
</pre>
<p class="caption">The same idea, "store some data", shaped five different ways for five different access patterns.</p>

<h3>A decision table</h3>
<table>
<thead><tr><th>If your data and workload look like...</th><th>Lean towards</th><th>Why</th></tr></thead>
<tbody>
<tr><td>Many related entities, invariants across them, money</td><td>Relational</td><td>Joins, constraints, multi-row transactions</td></tr>
<tr><td>Self-contained aggregates read and written whole, evolving shape</td><td>Document</td><td>One read fetches the whole tree; flexible schema</td></tr>
<tr><td>Lookups by a single key, huge QPS, low latency</td><td>Key-value</td><td>O(1) access, trivially partitioned</td></tr>
<tr><td>Append-heavy time-ordered data per entity, multi-region writes</td><td>Wide-column</td><td>LSM write path, partition + clustering key</td></tr>
<tr><td>Questions are about relationships many hops deep</td><td>Graph</td><td>Traversals without repeated self-joins</td></tr>
<tr><td>Full-text search, relevance ranking</td><td>Search engine</td><td>Inverted indexes (see the Data module)</td></tr>
</tbody>
</table>

<h3>Myths worth unlearning</h3>
<h4>"NoSQL scales, SQL doesn't"</h4>
<p>Scaling is a property of the <em>architecture</em>, not the query language. A single well-tuned PostgreSQL primary on modern hardware handles on the order of tens of thousands of simple transactions per second and multiple terabytes of data; read replicas multiply read capacity. Beyond that, relational databases can be sharded (Instagram famously sharded PostgreSQL by user id; YouTube built Vitess to shard MySQL), and distributed SQL systems such as Spanner and CockroachDB scale horizontally with full SQL. What is true is that many NoSQL stores <em>ship with</em> partitioning built in, so scaling out is less work, and they achieve it by forbidding the operations that are hard to distribute (cross-partition joins and transactions).</p>
<h4>"NoSQL means schemaless"</h4>
<p>There is always a schema; the question is whether the database enforces it (<strong>schema-on-write</strong>) or your code interprets it on every read (<strong>schema-on-read</strong>). Schema-on-read is convenient for heterogeneous data, but every reader must now handle every historical shape of the document.</p>
<h4>"NoSQL is faster"</h4>
<p>A key lookup in Redis is faster than a SQL query over the network, but a primary-key lookup in PostgreSQL with a warm buffer cache also completes in well under a millisecond of server time. Speed comes from data layout matching access pattern, not from the label.</p>

<div class="callout warn">
<p><strong>Pitfall:</strong> choosing a document store for data that is actually highly relational (users, teams, permissions, invoices) and then reimplementing joins and foreign-key checks in application code. You end up with an inconsistent, slower, hand-written relational database.</p>
</div>

<h3>Polyglot persistence</h3>
<p>Mature systems rarely use one store. <strong>Polyglot persistence</strong> means each kind of data lives in the store that suits it, with one store designated as the <strong>source of truth</strong> and the others derived from it, typically via change data capture or events (see <em>Outbox and CDC</em> in the Messaging module). The cost is operational: every extra database is another thing to back up, monitor, secure and keep in sync. A good rule is to start with one relational database and add a specialized store only when a concrete access pattern demands it.</p>

<div class="callout example">
<p><strong>Worked example:</strong> choosing stores for an e-commerce app with about 5 million products, 20 million users and a peak of roughly 2,000 orders per minute.</p>
<ul>
<li><strong>Orders, payments, inventory, users</strong>: PostgreSQL. Placing an order must atomically decrement stock and create an order row; that is a textbook multi-row transaction. 2,000 orders/min is only about 33 writes/s, easily one primary.</li>
<li><strong>Product catalog</strong>: product attributes differ wildly by category (a TV has screen size, a shirt has fabric). Either a document store or a PostgreSQL <code>JSONB</code> column works; many teams pick JSONB to avoid a second database.</li>
<li><strong>Shopping carts and sessions</strong>: Redis or DynamoDB keyed by user id. High churn, single-key access, losing an abandoned cart is tolerable.</li>
<li><strong>Product search with facets and typo tolerance</strong>: Elasticsearch/OpenSearch, fed from the catalog via CDC. It is a derived index, never the source of truth.</li>
<li><strong>"Customers who bought X also bought Y"</strong>: computed offline in a warehouse and served from a key-value store; a graph database only if recommendations need live multi-hop traversals.</li>
<li><strong>Product images</strong>: object storage plus CDN (see <em>Object storage</em> at the end of this module).</li>
</ul>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not say "I'll use NoSQL because it scales." Say what the access patterns are, what consistency each piece of data needs, and then name a store. "Orders need multi-row transactions, so PostgreSQL; the activity feed is append-heavy and read by user id, so Cassandra keyed by user_id with time as the clustering key" is the kind of sentence interviewers want.</p>
</div>
`,
      takeaways: [
        "Choose a store by access pattern and consistency needs, not by the SQL or NoSQL label.",
        "Relational databases give joins, constraints and multi-row transactions; NoSQL families trade some of those away for a specific access pattern or built-in partitioning.",
        "SQL databases do scale: replicas, sharding (Vitess, Citus) and distributed SQL (Spanner, CockroachDB) are all proven at very large scale.",
        "Schemaless really means schema-on-read: the schema moves from the database into every reader.",
        "Polyglot persistence is normal, but keep one source of truth and derive the other stores from it.",
        "Default to one relational database and add specialized stores only when a concrete requirement forces it."
      ],
      quiz: [
        {
          q: "Which requirement most strongly points towards a relational database?",
          options: ["Values are looked up only by a single key", "Data is a stream of sensor readings per device", "Queries traverse relationships six hops deep", "Placing an order must atomically update stock, payment and order rows"],
          answer: 3,
          explain: "Atomic updates across several rows and tables are the core strength of relational databases. Single-key lookups suit key-value stores, time-ordered per-device data suits wide-column stores, and deep traversals suit graph databases."
        },
        {
          q: "What is the most accurate statement about scaling SQL databases?",
          options: ["SQL databases cannot be sharded", "SQL databases can be scaled with replicas, sharding and distributed SQL, though NoSQL stores often build partitioning in", "Only NoSQL databases support read replicas", "SQL databases scale better than all NoSQL stores"],
          answer: 1,
          explain: "Relational systems are routinely sharded (Instagram, Vitess at YouTube) and distributed SQL exists. The real difference is that many NoSQL stores make partitioning a built-in default by restricting cross-partition operations."
        },
        {
          q: "A team says their MongoDB collection is schemaless. What does that really mean?",
          options: ["The data has no structure at all", "The database enforces the schema on write", "The schema is enforced by application code when reading (schema-on-read)", "Documents cannot have nested fields"],
          answer: 2,
          explain: "Data always has a structure. Without database enforcement, every reader must interpret and handle all historical document shapes, which is schema-on-read."
        },
        {
          q: "In a polyglot e-commerce design, what role should Elasticsearch usually play?",
          options: ["A derived search index fed from the primary database", "Source of truth for orders", "The session store", "The payment ledger"],
          answer: 0,
          explain: "Search engines are excellent for relevance and facets but are not transactional systems of record. They are typically populated from the source of truth via CDC or events and can be rebuilt from it."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 2 (Data Models and Query Languages)", "System Design Interview Vol. 1 (Alex Xu), ch. 1"]
    },
    {
      id: "db-data-modeling",
      title: "Data modeling: normalization, relationships and access patterns",
      minutes: 14,
      level: "Intermediate",
      summary: "Normalize to protect integrity, denormalize to serve reads, model 1:1, 1:N and N:M relationships in SQL and documents, design from access patterns and evolve schemas safely.",
      body: `
<p>A data model is a set of decisions about duplication. Store each fact exactly once and writes are simple and consistent, but reads must reassemble data from many places. Store facts where they are read and reads are fast, but every write must update several copies. Good modeling means choosing deliberately, per piece of data, based on how it is accessed. This lesson covers the relational toolkit, the document toolkit, access-pattern-first design used by DynamoDB, and how to change a schema without downtime.</p>

<h3>Normalization: each fact in one place</h3>
<p><strong>Normalization</strong> removes redundancy so that an update touches one row. The first three normal forms are the practical ones:</p>
<ul>
<li><strong>1NF</strong>: every column holds a single atomic value; no repeating groups like <code>phone1, phone2, phone3</code> or comma-separated lists. Put repeating values in a child table.</li>
<li><strong>2NF</strong>: 1NF, and every non-key column depends on the <em>whole</em> primary key. In an <code>order_items(order_id, product_id, product_name, qty)</code> table, <code>product_name</code> depends only on <code>product_id</code>, so it belongs in <code>products</code>.</li>
<li><strong>3NF</strong>: 2NF, and no non-key column depends on another non-key column. If <code>users</code> holds <code>zip_code</code> and <code>city</code>, city depends on zip, not on the user.</li>
</ul>
<p>The informal summary: every non-key column depends on "the key, the whole key, and nothing but the key". Normalization prevents <strong>update anomalies</strong>: if a product name lives in 40,000 order rows and you rename it, you must update all of them or the data disagrees with itself.</p>

<h3>Denormalization: duplicating on purpose</h3>
<p><strong>Denormalization</strong> stores derived or copied data to make a hot read cheap. Classic examples: a <code>comment_count</code> column on <code>posts</code> instead of <code>COUNT(*)</code> on every page view, or copying the author's display name into each feed item. The price: the write path must keep copies in sync (in the same transaction, via a trigger, or asynchronously via events, accepting brief staleness). Note that an order line storing the <em>price at time of purchase</em> is not denormalization at all; it is a different fact (historical price) that must not change when the catalog price does.</p>

<h3>Modeling relationships</h3>
<table>
<thead><tr><th>Relationship</th><th>Relational</th><th>Document</th></tr></thead>
<tbody>
<tr><td>1:1 (user → profile)</td><td>Same table, or child table with the PK also as FK</td><td>Embed as a sub-object</td></tr>
<tr><td>1:N, small and owned (order → line items)</td><td>Child table with FK to parent</td><td>Embed an array; read and written together</td></tr>
<tr><td>1:N, large or unbounded (user → posts)</td><td>Child table with FK and an index on it</td><td>Separate collection with a reference; never an unbounded array</td></tr>
<tr><td>N:M (users ↔ groups)</td><td>Join table with a composite PK</td><td>Arrays of references on one or both sides, or a membership collection</td></tr>
</tbody>
</table>
<p>The document rule of thumb: <strong>embed what you read together and what is bounded; reference what is shared or grows without limit</strong>. MongoDB caps a document at 16 MB, and rewriting a large document on every append is expensive, so a celebrity's follower list must never be an embedded array.</p>

<h3>Worked example: a blog / social app in SQL</h3>
<p>Requirements: users write posts, posts have tags (N:M), users comment on posts (1:N each way), users follow users (self-referencing N:M). Main screens: a user profile with recent posts, a post page with comments, and a "posts tagged X" page.</p>
<pre><code data-lang="sql">CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE,
  display_name  TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE posts (
  id             BIGSERIAL PRIMARY KEY,
  author_id      BIGINT NOT NULL REFERENCES users(id),
  title          TEXT NOT NULL,
  body           TEXT NOT NULL,
  comment_count  INT NOT NULL DEFAULT 0,   -- denormalized counter
  published_at   TIMESTAMPTZ
);
-- serves "recent posts by this author"
CREATE INDEX posts_author_time ON posts (author_id, published_at DESC);

CREATE TABLE comments (
  id          BIGSERIAL PRIMARY KEY,
  post_id     BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  author_id   BIGINT NOT NULL REFERENCES users(id),
  body        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX comments_post_time ON comments (post_id, created_at);

CREATE TABLE tags      (id SERIAL PRIMARY KEY, name TEXT NOT NULL UNIQUE);
CREATE TABLE post_tags (                      -- N:M join table
  post_id BIGINT REFERENCES posts(id) ON DELETE CASCADE,
  tag_id  INT    REFERENCES tags(id),
  PRIMARY KEY (post_id, tag_id)
);
CREATE INDEX post_tags_by_tag ON post_tags (tag_id, post_id);

CREATE TABLE follows (                        -- self-referencing N:M
  follower_id BIGINT REFERENCES users(id),
  followee_id BIGINT REFERENCES users(id),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX follows_by_followee ON follows (followee_id, follower_id);</code></pre>
<p>Notice that every index exists because a screen needs it, and the join tables are indexed in both directions ("whom do I follow" uses the PK; "who follows me" uses the second index). The only denormalization is <code>comment_count</code>, incremented in the same transaction that inserts a comment.</p>

<h3>Access-pattern-driven modeling (the DynamoDB single-table idea)</h3>
<p>Relational modeling starts from entities and lets the planner answer any query. Key-value and wide-column stores cannot join, so you invert the process: <strong>list every access pattern first, then design keys so each pattern is one request</strong>. DynamoDB's <strong>single-table design</strong> stores several entity types in one table, using generic partition key (<code>PK</code>) and sort key (<code>SK</code>) attributes so that related items sit in the same partition, pre-joined.</p>
<pre class="diagram">
 PK            SK                       attributes
┌─────────────┬────────────────────────┬──────────────────────────┐
│ USER#ana    │ PROFILE                │ display_name, joined     │
│ USER#ana    │ POST#2026-11-02#p81    │ title, comment_count     │
│ USER#ana    │ POST#2026-12-01#p97    │ title, comment_count     │
│ POST#p97    │ META                   │ author=ana, title, body  │
│ POST#p97    │ COMMENT#2026-12-01#c1  │ author=bo, body          │
│ POST#p97    │ COMMENT#2026-12-02#c2  │ author=cy, body          │
└─────────────┴────────────────────────┴──────────────────────────┘
 "profile + recent posts" = Query PK=USER#ana (newest first)
 "post page with comments" = Query PK=POST#p97
</pre>
<p class="caption">One partition per user and per post: each screen is a single Query on one partition key, sorted by the sort key.</p>
<p>The payoff is predictable single-digit-millisecond reads at any scale. The cost is rigidity: a new access pattern ("all posts tagged rust") may require a new global secondary index or a data backfill, and the table is hard to read for newcomers. Use it when the access patterns are well known and stable; prefer a relational model while the product is still discovering what it needs.</p>

<h3>Schema evolution and migrations</h3>
<p>Schemas change constantly, and with rolling deploys old and new application versions run side by side. A safe change must work with both. The standard technique is <strong>expand and contract</strong> (also called parallel change):</p>
<ol>
<li><strong>Expand</strong>: add the new column or table as nullable, with no code depending on it yet.</li>
<li><strong>Dual write</strong>: deploy code that writes both old and new shapes.</li>
<li><strong>Backfill</strong>: copy historical data in small batches (for example 5,000 rows at a time with a short pause) to avoid long locks and replication lag.</li>
<li><strong>Switch reads</strong> to the new shape, behind a feature flag.</li>
<li><strong>Contract</strong>: stop writing the old shape, then drop it in a later release.</li>
</ol>
<div class="callout warn">
<p><strong>Pitfall:</strong> some DDL takes a heavy lock. On large tables, adding a column with a volatile default, changing a column type, or <code>CREATE INDEX</code> without <code>CONCURRENTLY</code> in PostgreSQL can block writes for minutes. MySQL teams often use online schema-change tools (gh-ost, pt-online-schema-change) that copy the table in the background. Renaming a column in one step breaks every running instance of the old code.</p>
</div>
<p>Document stores are not exempt: changing a field name means old documents keep the old name forever unless you backfill, so readers carry version-handling code (often a <code>schema_version</code> field). Encoding formats like Protocol Buffers and Avro formalize the same rules for messages: add optional fields, never reuse a field number.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you present a schema, attach each index and each denormalized field to a specific query from your requirements ("this index serves the profile page"). It shows you modeled from access patterns rather than listing tables from memory.</p>
</div>
`,
      takeaways: [
        "Normalization (1NF to 3NF) stores each fact once and prevents update anomalies; denormalization deliberately duplicates data to make hot reads cheap.",
        "In documents, embed data that is read together and bounded; reference data that is shared or grows without limit.",
        "N:M relationships need a join table in SQL, indexed in both directions for both query directions.",
        "Key-value and wide-column stores require access-pattern-first design: list the queries, then design keys so each is one request.",
        "Change schemas with expand and contract: add, dual write, backfill in batches, switch reads, then remove the old shape.",
        "Every index and denormalized field in a design should be justified by a named query."
      ],
      quiz: [
        {
          q: "An order_items table has columns (order_id, product_id, product_name, qty) with primary key (order_id, product_id). Which normal form does product_name violate?",
          options: ["1NF", "2NF", "3NF", "None, it is fully normalized"],
          answer: 1,
          explain: "product_name depends only on product_id, which is part of the composite key, not the whole key. That partial dependency violates 2NF. A 3NF violation would be a dependency between two non-key columns."
        },
        {
          q: "In MongoDB, how should you model the followers of a user who may have 50 million followers?",
          options: ["Embed an array of follower ids in the user document", "Store followers as a comma-separated string", "Embed full follower profiles in the user document", "Store followers in a separate collection, one document per follow relationship"],
          answer: 3,
          explain: "An unbounded array would exceed the 16 MB document limit and make every update rewrite a huge document. Unbounded 1:N relationships should be references in a separate collection."
        },
        {
          q: "What is the first step when designing a DynamoDB single-table schema?",
          options: ["Draw an entity-relationship diagram and normalize to 3NF", "Enumerate the application's access patterns", "Create one table per entity type", "Add a global secondary index on every attribute"],
          answer: 1,
          explain: "Without joins, the key design must make each access pattern a single request, so access patterns come first. Normalizing first is the relational approach and leads to many round trips in DynamoDB."
        },
        {
          q: "You need to rename column fullname to display_name on a busy table with rolling deploys. What is the safe approach?",
          options: ["Add display_name, dual write, backfill in batches, switch reads, then drop fullname later", "ALTER TABLE ... RENAME COLUMN during a deploy", "Drop fullname and add display_name in one migration", "Rename it in the ORM only"],
          answer: 0,
          explain: "During a rolling deploy old code still reads fullname, so a one-step rename breaks it. Expand and contract keeps both versions working throughout."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 2 and ch. 4 (Encoding and Evolution)", "The DynamoDB Book (Alex DeBrie)", "Refactoring Databases (Ambler and Sadalage)"]
    },
    {
      id: "db-acid-transactions",
      title: "ACID, isolation levels and transactions",
      minutes: 16,
      level: "Intermediate",
      summary: "What ACID really guarantees, the isolation levels and the anomalies each allows (with concrete timelines), how MVCC works, explicit locking with SELECT FOR UPDATE, and the BASE alternative.",
      body: `
<p>Two requests arrive at the same millisecond: one withdraws 100 from an account, the other withdraws 80, and the balance is 150. Without care, both read 150, both decide there is enough money, and the account ends at 70 or 50 instead of rejecting one. Concurrency bugs like this do not show up in tests, appear only under load, and corrupt data silently. <strong>Transactions</strong> are the database's answer: a way to group reads and writes into a unit that behaves sensibly despite crashes and concurrency. Knowing exactly what your database's transactions do and do not promise is one of the most practically valuable things in this course.</p>

<h3>ACID, precisely</h3>
<ul>
<li><strong>Atomicity</strong>: all writes in a transaction take effect, or none do. If the process crashes halfway or you issue <code>ROLLBACK</code>, partial work is undone. It is really about <em>abortability</em>, not concurrency.</li>
<li><strong>Consistency</strong>: the database moves from one valid state to another with respect to your invariants ("debits equal credits"). The database enforces only the constraints you declare; the rest is the application's job. This C is the odd one out, and is unrelated to the C in CAP.</li>
<li><strong>Isolation</strong>: concurrent transactions do not see each other's intermediate states. The ideal, <strong>serializability</strong>, means the result equals <em>some</em> serial order. Most databases default to weaker levels for performance, which is where the bugs live.</li>
<li><strong>Durability</strong>: once committed, data survives crashes. In practice: the write-ahead log is flushed with <code>fsync</code> before the commit is acknowledged (see <em>Storage engines</em>), and in replicated systems the write reaches other nodes.</li>
</ul>

<h3>The anomalies, each as a two-transaction timeline</h3>
<h4>Dirty read: seeing uncommitted data</h4>
<pre class="diagram">
 T1 (transfer)                  T2 (balance report)
 BEGIN
 UPDATE A: 500 → 400
                                BEGIN
                                SELECT A  → 400   ◀ uncommitted!
 ROLLBACK  (A back to 500)
                                report shows 400, a value that
                                never officially existed
</pre>
<p class="caption">T2 acts on a value that was rolled back.</p>
<h4>Non-repeatable read (read skew): the same row changes under you</h4>
<pre class="diagram">
 T1 (audit: sum two accounts)   T2 (transfer 100 from B to A)
 SELECT A → 500
                                UPDATE A: 500 → 600
                                UPDATE B: 500 → 400
                                COMMIT
 SELECT B → 400
 total = 900   ◀ but money was never lost; true total is 1000
</pre>
<p class="caption">Each read saw committed data, yet the combination is inconsistent.</p>
<h4>Phantom read: a range query's result set changes</h4>
<pre class="diagram">
 T1                             T2
 SELECT count(*) FROM bookings
   WHERE room=7 AND day=Mon → 0
                                INSERT booking room=7, Mon
                                COMMIT
 SELECT ... same query → 1     ◀ a "phantom" row appeared
</pre>
<p class="caption">No existing row changed; a new row matching the predicate appeared.</p>
<h4>Lost update: read-modify-write clobbers a concurrent write</h4>
<pre class="diagram">
 T1 (like)                      T2 (like)
 SELECT likes → 10
                                SELECT likes → 10
 UPDATE likes = 11
 COMMIT
                                UPDATE likes = 11
                                COMMIT
 final: 11   ◀ one like vanished; should be 12
</pre>
<p class="caption">Both computed the new value from the same stale read.</p>
<h4>Write skew: two transactions each keep an invariant, together break it</h4>
<pre class="diagram">
 Invariant: at least one doctor on call. Alice and Bob both on call.
 T1 (Alice goes off)            T2 (Bob goes off)
 SELECT count(on_call) → 2
                                SELECT count(on_call) → 2
 UPDATE alice: on_call=false
                                UPDATE bob: on_call=false
 COMMIT                         COMMIT
 result: nobody on call   ◀ each wrote a different row, no conflict
</pre>
<p class="caption">Write skew is the hardest anomaly: the two writes touch different rows, so row locks taken on write do not help.</p>

<h3>Isolation levels</h3>
<table>
<thead><tr><th>Level</th><th>Dirty read</th><th>Non-repeatable read</th><th>Phantom</th><th>Lost update / write skew</th></tr></thead>
<tbody>
<tr><td>Read uncommitted</td><td>Possible</td><td>Possible</td><td>Possible</td><td>Possible</td></tr>
<tr><td>Read committed (PostgreSQL, Oracle, SQL Server default)</td><td>Prevented</td><td>Possible</td><td>Possible</td><td>Possible</td></tr>
<tr><td>Repeatable read / snapshot (MySQL InnoDB default)</td><td>Prevented</td><td>Prevented</td><td>PostgreSQL: prevented (snapshot). InnoDB: prevented for plain reads (snapshot) and locking reads (next-key locks), but can appear when the two are mixed</td><td>Lost update: PostgreSQL aborts, InnoDB allows; write skew possible in both</td></tr>
<tr><td>Serializable</td><td>Prevented</td><td>Prevented</td><td>Prevented</td><td>Prevented</td></tr>
</tbody>
</table>
<p>The SQL standard defines levels by the first three anomalies only, and vendors implement them differently. PostgreSQL's "repeatable read" is <strong>snapshot isolation</strong>: each transaction reads from a consistent snapshot taken at its first statement, so it sees no phantoms and aborts on concurrent updates to the same row, yet it still allows write skew; PostgreSQL's SERIALIZABLE adds SSI (below) on top to catch that. MySQL InnoDB's repeatable read also gives plain SELECTs a snapshot, but <code>UPDATE</code>, <code>DELETE</code> and locking reads (<code>FOR UPDATE</code>) act on the latest committed rows, which is why InnoDB does not detect lost updates. PostgreSQL also has no true read uncommitted: requesting it gives read committed. Always check your database's documentation rather than trusting the level's name.</p>

<h3>MVCC: how snapshots work without read locks</h3>
<p><strong>Multi-version concurrency control</strong> keeps several versions of each row. In PostgreSQL every row version carries <code>xmin</code> (the transaction that created it) and <code>xmax</code> (the one that deleted or replaced it). An update writes a new version instead of overwriting. A transaction's snapshot records which transaction ids were committed when it started, and it sees only versions created by those. The big win: <strong>readers never block writers and writers never block readers</strong>. A long analytics query does not freeze checkout. The costs: old versions must be garbage-collected (PostgreSQL <code>VACUUM</code>, InnoDB purge of the undo log), and a transaction left open for hours prevents cleanup and bloats tables.</p>
<pre class="diagram">
 row id=1 versions             snapshot of txn 105 (started when
 ┌──────┬──────┬──────────┐    100 and 102 had committed, 104 not)
 │ xmin │ xmax │ balance  │
 ├──────┼──────┼──────────┤
 │ 100  │ 102  │ 500      │  ✗ replaced by 102, which 105 sees
 │ 102  │ 104  │ 400      │  ✓ visible: 104 not committed for 105
 │ 104  │  -   │ 300      │  ✗ created by txn not in snapshot
 └──────┴──────┴──────────┘
</pre>
<p class="caption">Visibility rules pick exactly one version per row for each snapshot.</p>

<h3>Fixing lost updates and write skew in practice</h3>
<p>You have four tools, from cheapest to most general:</p>
<pre><code data-lang="sql">-- 1. Atomic update: let the database do the read-modify-write
UPDATE posts SET likes = likes + 1 WHERE id = 42;

UPDATE accounts SET balance = balance - 100
 WHERE id = 7 AND balance &gt;= 100;        -- 0 rows updated = insufficient funds

-- 2. Pessimistic lock: lock the rows you read and will decide on
BEGIN;
SELECT * FROM doctors
 WHERE shift_id = 9 AND on_call = true
   FOR UPDATE;                            -- T2 blocks here until T1 ends
-- application checks count &gt;= 2
UPDATE doctors SET on_call = false WHERE id = 1 AND shift_id = 9;
COMMIT;

-- 3. Optimistic concurrency: compare-and-set on a version column
UPDATE documents SET body = 'new', version = version + 1
 WHERE id = 5 AND version = 17;           -- 0 rows = someone else won; retry

-- 4. Serializable isolation: the database detects the conflict
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;
-- on conflict you get SQLSTATE 40001: retry the whole transaction</code></pre>
<p><code>SELECT ... FOR UPDATE</code> fixes the doctors example because both transactions lock the <em>same set of rows</em> they read, so the second waits and then sees count = 1. It cannot lock rows that do not exist yet (the room-booking phantom); for that, use a unique constraint, materialize the conflict as a lockable row (one row per room-day), or use serializable. <code>FOR UPDATE SKIP LOCKED</code> is a handy variant for work queues. The <em>Concurrency control and locking</em> lesson in the Architecture module covers distributed locks and fencing tokens.</p>
<h4>How serializable is implemented</h4>
<ul>
<li><strong>Actual serial execution</strong>: run transactions one at a time on a single thread (VoltDB, Redis scripts). Fast if transactions are short and data fits in memory.</li>
<li><strong>Two-phase locking (2PL)</strong>: readers take shared locks, writers exclusive locks, held until commit, plus predicate or range locks for phantoms. Correct, but readers and writers block each other and deadlocks happen; MySQL's SERIALIZABLE works this way.</li>
<li><strong>Serializable snapshot isolation (SSI)</strong>: run optimistically on snapshots, track read/write dependencies, abort one transaction when a dangerous cycle appears. PostgreSQL's SERIALIZABLE uses it; throughput is close to snapshot isolation when conflicts are rare.</li>
</ul>

<div class="callout example">
<p><strong>Worked example:</strong> a ticketing service sells the last 3 seats at a launch with about 5,000 buy attempts per second. With read committed and "SELECT remaining; if remaining &gt; 0 then UPDATE", oversells are near certain. The fix used by many teams is the atomic conditional update <code>UPDATE events SET remaining = remaining - 1 WHERE id = ? AND remaining &gt; 0</code>, checking the affected-row count. It holds the row lock only from the update until commit, so one hot row can sustain roughly hundreds to a few thousand updates per second, bounded mainly by commit (log flush) latency; queuing and seat holds are covered in the ticket-booking case study.</p>
</div>

<h3>BASE: the other end of the spectrum</h3>
<p>Many distributed NoSQL stores describe themselves as <strong>BASE</strong>: <em>Basically Available</em> (respond even during partial failures), <em>Soft state</em> (state may change without input as replicas converge), <em>Eventually consistent</em> (if writes stop, replicas converge). They often offer only single-key atomicity: DynamoDB conditional writes and Cassandra lightweight transactions work on one item or partition, and DynamoDB adds limited multi-item transactions at higher cost. BASE is not "worse"; it is a choice of availability and latency over coordination. The Distributed systems module covers consistency models and cross-service transactions (two-phase commit, sagas).</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when a design involves money, inventory or bookings, say which anomaly you are preventing and how: "Read committed is the default, so I use an atomic conditional update to prevent lost updates" or "this check-then-insert is a write skew risk, so I add a unique constraint on (room_id, date)." Naming the anomaly is a strong senior signal.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> serializable and optimistic schemes abort transactions under contention. Code must retry the whole transaction, including its reads, with a bounded number of attempts and backoff. Retrying only the failed statement is a bug.</p>
</div>
`,
      takeaways: [
        "Atomicity is about all-or-nothing aborts, isolation about concurrency, durability about surviving crashes; consistency is mostly your application's invariants.",
        "Read committed is the default in PostgreSQL, Oracle and SQL Server and still allows non-repeatable reads, lost updates and write skew.",
        "MVCC keeps multiple row versions so readers and writers do not block each other, at the cost of garbage collection such as VACUUM.",
        "Prevent lost updates with atomic updates, SELECT FOR UPDATE, or compare-and-set on a version column.",
        "Write skew needs serializable isolation, locks on the rows the decision depends on, or a constraint that materializes the conflict.",
        "BASE systems trade multi-key transactions for availability and latency; know which guarantees each store actually gives."
      ],
      quiz: [
        {
          q: "Two transactions each read that 2 doctors are on call, then each sets a different doctor off call. Which anomaly is this?",
          options: ["Write skew", "Dirty read", "Lost update", "Phantom read"],
          answer: 0,
          explain: "Each transaction writes a different row based on a premise that the other invalidates. It is not a lost update because no row is overwritten by both."
        },
        {
          q: "What does PostgreSQL's default isolation level guarantee?",
          options: ["Serializability", "Snapshot isolation for the whole transaction", "Nothing; dirty reads are possible", "No dirty reads, but non-repeatable reads are possible"],
          answer: 3,
          explain: "PostgreSQL defaults to read committed: each statement sees data committed before it began, so two reads in the same transaction can differ."
        },
        {
          q: "Which statement about MVCC is correct?",
          options: ["Readers must take shared locks that block writers", "Updates create new row versions so readers see a consistent snapshot without blocking writers", "Updates overwrite the row in place and readers wait", "MVCC eliminates the need for any cleanup process"],
          answer: 1,
          explain: "MVCC's key property is non-blocking reads via versioning. The old versions must eventually be garbage-collected, for example by VACUUM."
        },
        {
          q: "Which approach prevents a lost update on a likes counter with the least contention?",
          options: ["UPDATE posts SET likes = likes + 1 WHERE id = 42", "Read likes in the app, add one, write it back", "Switch the whole database to read uncommitted", "Cache the counter in each app server"],
          answer: 0,
          explain: "An atomic in-database increment makes the read-modify-write a single operation under a brief row lock. The app-side read-modify-write is exactly what causes lost updates."
        },
        {
          q: "Under SERIALIZABLE in PostgreSQL, a transaction fails with a serialization error. What should the application do?",
          options: ["Ignore it; the write was applied", "Retry only the failing UPDATE statement", "Lower the isolation level permanently", "Retry the entire transaction from the start, with a bounded number of attempts"],
          answer: 3,
          explain: "The aborted transaction's reads may be stale, so the whole transaction must rerun. Retrying a single statement keeps the stale premise."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 7 (Transactions)", "A Critique of ANSI SQL Isolation Levels (Berenson et al., 1995)", "PostgreSQL documentation: Transaction Isolation"]
    },
    {
      id: "db-indexing",
      title: "Indexing: B-trees, composite indexes and query plans",
      minutes: 15,
      level: "Intermediate",
      summary: "How B-tree indexes turn full scans into a few page reads, clustered versus secondary indexes, composite column order and the leftmost-prefix rule, covering and specialized indexes, their write cost, and how to read EXPLAIN.",
      body: `
<p>Without an index, finding the orders for customer 4821 in a 100-million-row table means reading every row: a <strong>full table scan</strong> over perhaps 20 GB, taking seconds even on fast disks, and repeated for every request. An <strong>index</strong> is an additional data structure, kept in sync with the table, that maps column values to row locations so the database can jump straight to the matching rows. Indexes are the single highest-leverage performance tool in most systems: a missing index is the most common cause of a slow endpoint, and too many indexes are a common cause of slow writes.</p>

<h3>The B-tree: a shallow, wide, sorted tree</h3>
<p>Almost every relational index is a <strong>B+tree</strong> (usually just called a B-tree). Data lives in fixed-size <strong>pages</strong> (8 KB in PostgreSQL, 16 KB in InnoDB). Internal pages hold sorted keys and pointers to child pages; leaf pages hold the keys plus row pointers, and leaves are linked to their neighbours so range scans can walk sideways.</p>
<pre class="diagram">
                       ┌─────────────────┐
             root      │  100  │  200    │
                       └──┬──────┬────┬──┘
           ┌──────────────┘      │    └──────────────┐
           ▼                     ▼                   ▼
   ┌──────────────┐     ┌──────────────┐     ┌──────────────┐
   │ 20 │ 50 │ 80 │     │120 │150 │180 │     │250 │300 │... │
   └─┬────┬────┬──┘     └──────────────┘     └──────────────┘
     │    │    └───────────────────┐            internal pages
     ▼    ▼                        ▼
   ┌─────────┐   ┌─────────┐   ┌─────────┐
   │ 20 .. 49│ → │ 50 .. 79│ → │ 80 .. 99│ → ...   leaf pages,
   └─────────┘   └─────────┘   └─────────┘         linked for scans
   each leaf entry: key + row pointer (or the row, if clustered)
</pre>
<p class="caption">A lookup descends from root to leaf; a range scan finds the first leaf then follows sibling links.</p>
<p>The magic is the <strong>fan-out</strong>. With 8-byte keys and page pointers, one 8 KB page holds a few hundred entries. With a fan-out of 500, three levels address 500<sup>3</sup> = 125 million rows and four levels about 62 billion. So any lookup touches only 3 or 4 pages, and the top levels are almost always cached in memory: in practice one or two disk reads, or none. Lookup cost is O(log n), with a very large log base.</p>

<h3>Clustered vs secondary indexes</h3>
<ul>
<li><strong>Clustered index</strong>: the table rows themselves are stored in the index's leaf pages, in key order. A table can have only one. In MySQL InnoDB the primary key is always the clustered index.</li>
<li><strong>Secondary index</strong>: leaves store the indexed value plus a <em>reference</em> to the row. In InnoDB that reference is the primary key, so a secondary lookup is two tree descents (secondary, then clustered). In PostgreSQL every index is secondary: tables are unordered <strong>heaps</strong> and index leaves hold a physical tuple id.</li>
</ul>
<div class="callout warn">
<p><strong>Pitfall:</strong> random UUIDv4 primary keys in InnoDB. Each insert lands on a random leaf page of the clustered index, causing page splits, half-empty pages and a working set that no longer fits in cache. Time-ordered ids (auto-increment, UUIDv7, Snowflake ids; see <em>Unique ID generation</em> in the Data module) append to the right edge of the tree instead.</p>
</div>

<h3>Composite indexes and the leftmost-prefix rule</h3>
<p>A composite index on <code>(country, city, created_at)</code> sorts entries by country, then by city within a country, then by time within a city, like a phone book sorted by surname then first name. The index can only be used efficiently for a <strong>leftmost prefix</strong> of its columns.</p>
<table>
<thead><tr><th>Query predicate</th><th>Uses index (country, city, created_at)?</th></tr></thead>
<tbody>
<tr><td>country = 'IN'</td><td>Yes, prefix (country)</td></tr>
<tr><td>country = 'IN' AND city = 'Pune'</td><td>Yes, prefix (country, city)</td></tr>
<tr><td>country = 'IN' AND city = 'Pune' AND created_at &gt; '2026-12-01'</td><td>Yes, all three; range on the last column</td></tr>
<tr><td>city = 'Pune'</td><td>No direct seek: the leading column is missing (MySQL 8.0.13+, PostgreSQL 18+ and Oracle can sometimes "skip scan" if country has few distinct values)</td></tr>
<tr><td>country = 'IN' AND created_at &gt; '2026-12-01'</td><td>Seeks on country only; created_at filtered inside that range</td></tr>
</tbody>
</table>
<p>Ordering rule of thumb: <strong>equality columns first, then the column you sort by or range over</strong>. A range predicate stops the index from being used for columns after it, so <code>(created_at, status)</code> serves <code>status = 'paid' AND created_at &gt; X</code> worse than <code>(status, created_at)</code>. An index whose order matches <code>ORDER BY</code> also avoids a sort: <code>(user_id, created_at DESC)</code> answers "latest 20 posts for user 7" by reading 20 consecutive leaf entries and stopping.</p>

<h3>Covering indexes</h3>
<p>If every column a query needs is in the index, the database answers from the index alone without visiting the table: an <strong>index-only scan</strong>. In PostgreSQL you can add non-key payload columns with <code>INCLUDE</code>:</p>
<pre><code data-lang="sql">-- Serves: SELECT id, total FROM orders
--         WHERE customer_id = ? ORDER BY created_at DESC LIMIT 20;
CREATE INDEX orders_cust_time ON orders (customer_id, created_at DESC)
  INCLUDE (id, total);
-- (id is the primary key; InnoDB puts it in every secondary index implicitly,
--  PostgreSQL does not, so it is listed in INCLUDE. PostgreSQL index-only
--  scans also need VACUUM to have marked the heap pages all-visible)</code></pre>

<h3>Beyond B-trees</h3>
<table>
<thead><tr><th>Index type</th><th>Good for</th><th>Example</th></tr></thead>
<tbody>
<tr><td>Hash</td><td>Equality only, no ranges or ordering</td><td>PostgreSQL HASH, in-memory engines</td></tr>
<tr><td>GIN (inverted)</td><td>"Contains" queries on arrays, JSONB keys, full-text tokens</td><td><code>WHERE tags @&gt; '{rust}'</code></td></tr>
<tr><td>Full-text</td><td>Word search with stemming and ranking</td><td>PostgreSQL tsvector, MySQL FULLTEXT; Elasticsearch at scale</td></tr>
<tr><td>Geospatial (R-tree, GiST, geohash)</td><td>"Within 2 km of this point"</td><td>PostGIS, MongoDB 2dsphere; see Geospatial in the Data module</td></tr>
<tr><td>Partial / expression</td><td>Indexing a subset, or a computed value</td><td><code>WHERE status = 'pending'</code>; <code>ON lower(email)</code></td></tr>
<tr><td>BRIN (block range)</td><td>Huge, naturally ordered tables (logs by time)</td><td>Tiny index storing min/max per block range</td></tr>
</tbody>
</table>

<h3>Indexes are not free</h3>
<p>Every index is a separate structure updated on every insert, on every delete, and on every update that touches an indexed column (in PostgreSQL, on every update that cannot be done as a heap-only "HOT" update, even if no indexed column changed). A table with a primary key and five secondary indexes performs six B-tree modifications per insert, each possibly a random page write plus WAL. Indexes also consume memory competing with hot data in the buffer cache. Write-heavy tables (events, logs) should carry few indexes; read-heavy tables can afford more. Periodically remove unused indexes (PostgreSQL's <code>pg_stat_user_indexes</code> shows scan counts).</p>
<p><strong>Selectivity</strong> matters too: an index on a boolean <code>is_active</code> where 95% of rows are true is nearly useless, because reading 95% of the table via random index lookups is slower than one sequential scan. The planner knows this from column statistics and will ignore such an index.</p>

<h3>Reading a query plan</h3>
<p><code>EXPLAIN</code> shows the plan the optimizer chose; <code>EXPLAIN ANALYZE</code> actually runs it and reports real row counts and timings.</p>
<pre><code data-lang="sql">EXPLAIN ANALYZE
SELECT id, total FROM orders
 WHERE customer_id = 4821 ORDER BY created_at DESC LIMIT 20;

-- Before: no suitable index
-- Limit (actual time=812.4..812.4 rows=20)
--   -&gt; Sort (Sort Method: top-N heapsort)
--     -&gt; Seq Scan on orders (actual time=0.02..811.9 rows=57 loops=1)
--          Filter: (customer_id = 4821)
--          Rows Removed by Filter: 9999943

-- After CREATE INDEX orders_cust_time ... (shown above)
-- Limit (actual time=0.03..0.06 rows=20)
--   -&gt; Index Only Scan using orders_cust_time on orders
--        Index Cond: (customer_id = 4821)
--        Heap Fetches: 0</code></pre>
<p>What to look for: <strong>Seq Scan</strong> on a large table with a selective filter; a big gap between estimated and actual rows (stale statistics, run <code>ANALYZE</code>); <strong>Rows Removed by Filter</strong> in the millions; sorts spilling to disk; nested loops over large inputs.</p>

<div class="callout example">
<p><strong>Worked example:</strong> the query above dropped from about 800 ms to under 0.1 ms, roughly four orders of magnitude, because it went from reading 10 million rows to reading 20 index entries. At 200 requests per second, the old plan needed about 160 CPU-seconds per second of database time (impossible on one server); the new one needs a few milliseconds.</p>
</div>

<h3>Common slow-query fixes</h3>
<ul>
<li><strong>Function on the column</strong>: <code>WHERE lower(email) = ?</code> cannot use an index on <code>email</code>; add an expression index or store normalized values.</li>
<li><strong>Leading wildcard</strong>: <code>LIKE '%phone'</code> cannot seek a B-tree; use a trigram (pg_trgm GIN) index or a search engine.</li>
<li><strong>Type mismatch</strong>: comparing a VARCHAR column to a number forces a cast per row.</li>
<li><strong>Deep OFFSET pagination</strong>: <code>OFFSET 100000</code> reads and discards 100,000 rows; use keyset pagination (<code>WHERE created_at &lt; last_seen ORDER BY created_at DESC LIMIT 20</code>).</li>
<li><strong>N+1 queries</strong>: one query per item in a loop from the ORM; batch with <code>IN (...)</code> or a join.</li>
<li><strong>SELECT *</strong>: defeats covering indexes and ships unneeded bytes.</li>
<li><strong>OR across different columns</strong>: may prevent index use; rewrite as <code>UNION ALL</code> or rely on bitmap scans.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you write a query in a design, name the index that serves it and its column order: "feed reads use an index on (user_id, created_at DESC), so fetching a page is a single range scan." If the system is write-heavy, mention that you are keeping secondary indexes to a minimum.</p>
</div>
`,
      takeaways: [
        "A B-tree index with fan-out in the hundreds reaches any of hundreds of millions of rows in 3 to 4 page reads, most of them cached.",
        "InnoDB stores rows in the primary key's clustered index, so secondary lookups go through the primary key; PostgreSQL tables are heaps and all indexes are secondary.",
        "Composite indexes serve only leftmost prefixes; put equality columns first, then the range or sort column.",
        "Covering indexes let the database answer from the index alone, avoiding table lookups.",
        "Every index slows writes and consumes cache, and low-selectivity indexes are ignored by the planner.",
        "Use EXPLAIN ANALYZE to find sequential scans, misestimated row counts and large filtered row counts."
      ],
      quiz: [
        {
          q: "Given an index on (country, city, created_at), which query cannot seek efficiently using it?",
          options: ["WHERE country = 'IN'", "WHERE city = 'Pune'", "WHERE country = 'IN' AND city = 'Pune'", "WHERE country = 'IN' AND city = 'Pune' AND created_at > '2026-12-01'"],
          answer: 1,
          explain: "Without the leading column, the matching entries are scattered across the whole index. All other options use a leftmost prefix."
        },
        {
          q: "Why is a random UUIDv4 primary key particularly costly in MySQL InnoDB?",
          options: ["UUIDs cannot be indexed", "Rows are clustered by primary key, so random keys cause inserts across random pages, page splits and poor cache locality", "InnoDB stores UUIDs as text only", "Secondary indexes cannot reference UUIDs"],
          answer: 1,
          explain: "Because InnoDB's table is the primary key B-tree, insert order matters. Sequential keys append to the rightmost leaf; random ones scatter writes across the tree."
        },
        {
          q: "Which query best benefits from the index (status, created_at)?",
          options: ["WHERE created_at > X", "WHERE lower(status) = 'paid'", "WHERE status = 'paid' AND created_at > X ORDER BY created_at", "WHERE total > 100"],
          answer: 2,
          explain: "Equality on the leading column then a range and sort on the second is the ideal shape. created_at alone is not a leftmost prefix, and a function on status defeats the index."
        },
        {
          q: "An index on is_deleted exists, but 97% of rows have is_deleted = false. The planner ignores it for WHERE is_deleted = false. Why?",
          options: ["The index is corrupt", "Low selectivity: scanning the table sequentially is cheaper than millions of random index lookups", "Booleans cannot be indexed", "The planner never uses indexes on small columns"],
          answer: 1,
          explain: "When a predicate matches most rows, a sequential scan wins. A partial index on the rare value (WHERE is_deleted = true) is the useful alternative."
        }
      ],
      reading: ["Use The Index, Luke (Markus Winand)", "Designing Data-Intensive Applications, ch. 3", "Database Internals (Alex Petrov), ch. 2-4"]
    },
    {
      id: "db-storage-engines",
      title: "Storage engines: B-trees, LSM-trees and the write-ahead log",
      minutes: 15,
      level: "Advanced",
      summary: "How databases lay data out on disk: update-in-place B-trees versus log-structured merge trees with memtables, SSTables, compaction and bloom filters, the write-ahead log, amplification trade-offs and row versus column storage.",
      body: `
<p>Why can Cassandra absorb hundreds of thousands of writes per second per cluster on commodity disks while a single PostgreSQL node starts to struggle at a fraction of that write rate, yet PostgreSQL answers a point read or a range query with fewer disk reads? The answer is the <strong>storage engine</strong>: the component that decides how bytes are laid out on disk and in memory. There are two dominant families, <strong>page-oriented B-trees</strong> that update data in place and <strong>log-structured merge trees (LSM-trees)</strong> that only ever append. Knowing their mechanics lets you predict a database's behaviour under your workload instead of trusting benchmarks.</p>

<h3>The write-ahead log: durability first</h3>
<p>Both families start with the same idea. Before changing any data structure, the database appends a description of the change to a sequential <strong>write-ahead log (WAL)</strong> and flushes it to stable storage with <code>fsync</code>. Only then is the commit acknowledged. If the process crashes, recovery replays the log to redo committed changes (engines with an undo log, such as InnoDB, also roll back uncommitted ones; PostgreSQL's MVCC simply leaves them invisible), so the main data files can be updated lazily in the background.</p>
<ul>
<li>Sequential appends are much cheaper than random writes, so the WAL is the fast path that makes a commit durable.</li>
<li><strong>Group commit</strong> batches many transactions' log records into one <code>fsync</code>, which is how a database sustains thousands of commits per second even though each flush costs from tens of microseconds to milliseconds depending on the device.</li>
<li>The WAL doubles as the <strong>replication stream</strong>: PostgreSQL streaming replication ships WAL records to followers; MySQL replicates its binlog. Change data capture tools such as Debezium read the same log.</li>
</ul>
<p>Names vary: WAL in PostgreSQL, redo log in InnoDB, commit log in Cassandra. The principle is identical.</p>

<h3>B-tree engines: update in place</h3>
<p>A B-tree engine (see <em>Indexing</em> for the structure) keeps fixed-size pages in a <strong>buffer pool</strong> in memory. A write modifies the page in memory, appends to the WAL, and the dirty page is written back to its fixed location on disk later, at a <strong>checkpoint</strong>. Reads find a key by descending 3 to 4 levels, usually hitting cached upper levels.</p>
<ul>
<li><strong>Strengths</strong>: each key lives in exactly one place, so reads are predictable and range scans are efficient; mature locking and transactions fit naturally.</li>
<li><strong>Weaknesses</strong>: changing a 100-byte row eventually rewrites a whole 8 or 16 KB page, plus the WAL record; to protect against torn pages PostgreSQL logs a full page image the first time each page is modified after a checkpoint and InnoDB uses a doublewrite buffer. Random inserts cause page splits and fragmentation.</li>
</ul>

<h3>LSM-trees: never update in place</h3>
<pre class="diagram">
 write(k,v)
    │
    ├──▶ commit log (append, fsync)          ┌ memory ────────────┐
    └──▶ memtable (sorted, e.g. skip list) ──│ k1 k4 k9 ...       │
                                             └─────────┬──────────┘
                                   when full (~64 MB): flush
                                                       ▼
 disk   L0: [SSTable 7] [SSTable 6]       newest, may overlap
        L1: [a-f][g-m][n-s][t-z]          ┐ compaction merges and
        L2: [a-c][d-f][g-i] ... 10x L1    ┘ drops overwritten data

 read(k): memtable → L0 newest→oldest → L1 → L2 ...
          each SSTable: bloom filter says "definitely not here"? skip
</pre>
<p class="caption">Writes go to memory and a sequential log; immutable sorted files on disk are merged in the background.</p>
<ol>
<li>A write appends to the commit log and inserts into the <strong>memtable</strong>, an in-memory sorted structure. That is the entire synchronous write path: no disk seeks.</li>
<li>When the memtable reaches a threshold (tens of MB), it is written out as an immutable, sorted <strong>SSTable</strong> (sorted string table) in one sequential pass, and the commit log segment can be discarded.</li>
<li>A read checks the memtable, then SSTables from newest to oldest; the first hit wins. Each SSTable has a sparse index (one key per block) so only one block is read per file.</li>
<li><strong>Compaction</strong> merges SSTables in the background, like a merge sort, keeping only the newest value per key and dropping deleted keys. Deletes are written as <strong>tombstones</strong> that shadow older values until compaction removes them.</li>
</ol>
<h4>Compaction strategies</h4>
<ul>
<li><strong>Size-tiered</strong> (Cassandra's long-standing default; Cassandra 5.0 added the Unified Compaction Strategy, now recommended for most new tables): merge several similarly sized SSTables into one bigger one. Low write amplification, but a key may exist in many files (worse reads) and a merge temporarily needs extra disk, up to about double.</li>
<li><strong>Leveled</strong> (LevelDB, RocksDB): each level is about 10 times larger than the previous and its files have non-overlapping key ranges, so a read checks at most one file per level. Better reads and space usage, but more rewriting per byte written.</li>
</ul>
<h4>Bloom filters make LSM reads cheap</h4>
<p>Reading a key that is absent would otherwise touch every SSTable. Each SSTable therefore carries a <strong>bloom filter</strong>: a bit array plus k hash functions that answers "definitely not present" or "maybe present". It has false positives but never false negatives. About 10 bits per key gives roughly a 1% false-positive rate, so 99% of pointless file reads are skipped for little memory. The <em>Probabilistic data structures</em> lesson in the Data module derives the maths.</p>

<h3>A toy LSM in Python</h3>
<pre><code data-lang="python">import bisect

class ToyLSM:
    def __init__(self, memtable_limit=4):
        self.memtable = {}            # real engines use a skip list
        self.sstables = []            # newest last; each is a sorted list
        self.limit = memtable_limit

    def put(self, key, value):        # value None acts as a tombstone
        self.memtable[key] = value    # (a real engine appends to a WAL first)
        if len(self.memtable) &gt;= self.limit:
            self.sstables.append(sorted(self.memtable.items()))
            self.memtable = {}

    def get(self, key):
        if key in self.memtable:
            return self.memtable[key]
        for table in reversed(self.sstables):      # newest first
            keys = [k for k, _ in table]           # real SSTables keep an index
            i = bisect.bisect_left(keys, key)
            if i &lt; len(keys) and keys[i] == key:
                return table[i][1]
        return None

    def compact(self):                # merge all tables, newest value wins
        merged = {}
        for table in self.sstables:
            merged.update(table)
        live = sorted((k, v) for k, v in merged.items() if v is not None)
        self.sstables = [live]</code></pre>

<h3>Read, write and space amplification</h3>
<p>Engines are compared by three ratios: <strong>write amplification</strong> (bytes written to disk per byte written by the application), <strong>read amplification</strong> (disk reads per logical read) and <strong>space amplification</strong> (disk bytes per byte of live data). You cannot minimize all three at once; this is sometimes called the RUM conjecture.</p>
<table>
<thead><tr><th>Engine</th><th>Write amp.</th><th>Read amp.</th><th>Space amp.</th></tr></thead>
<tbody>
<tr><td>B-tree</td><td>High for small random updates (whole page per change)</td><td>Low: one path, about 1 to 2 disk reads</td><td>Moderate: pages often 50 to 70% full after splits</td></tr>
<tr><td>LSM, size-tiered</td><td>Lowest</td><td>Highest: many overlapping files</td><td>Highest: duplicates until merged</td></tr>
<tr><td>LSM, leveled</td><td>Higher: data rewritten at each level, often 10x or more</td><td>Low with bloom filters</td><td>Low: about 10% overhead</td></tr>
</tbody>
</table>
<p>LSM engines also compress better because SSTables are immutable and densely packed. A widely cited data point: Facebook reported that moving a large MySQL user database from InnoDB to MyRocks (RocksDB) roughly halved its storage. The price is background compaction that competes with foreground traffic and can cause latency spikes if it falls behind.</p>

<h3>Who uses what</h3>
<table>
<thead><tr><th>Family</th><th>Databases</th><th>Typical fit</th></tr></thead>
<tbody>
<tr><td>B-tree</td><td>PostgreSQL, MySQL InnoDB, SQL Server, Oracle, SQLite, MongoDB WiredTiger</td><td>OLTP with mixed reads and writes, range queries, transactions</td></tr>
<tr><td>LSM-tree</td><td>Cassandra, ScyllaDB, HBase, Bigtable, RocksDB, LevelDB, CockroachDB (Pebble), TiKV, MyRocks</td><td>Write-heavy ingestion, time series, large datasets on flash</td></tr>
</tbody>
</table>
<p>RocksDB is an embeddable library that many systems use as their per-node engine, which is why distributed databases with very different APIs share LSM behaviour underneath.</p>

<div class="callout example">
<p><strong>Worked example:</strong> an IoT platform ingests 200,000 readings per second of about 200 bytes, roughly 40 MB/s or 3.5 TB/day before compression. In a B-tree keyed by (device, time), each insert dirties a page on a different device's region of the tree: hundreds of thousands of random page updates per second plus WAL. An LSM engine buffers them in the memtable and writes large sorted files sequentially, so a modest Cassandra or ScyllaDB cluster absorbs the load. Reads are "last hour for one device", which the clustering order turns into one contiguous range per SSTable.</p>
</div>

<h3>Teaser: row vs column storage</h3>
<p>Everything above stores a row's columns together, which is ideal for OLTP ("fetch order 123"). Analytics queries ("average order value by country over 2 billion rows") read a few columns of many rows. <strong>Column-oriented</strong> storage (Parquet, ClickHouse, BigQuery, Redshift, Snowflake) stores each column contiguously, so the query reads only the columns it needs, compresses repetitive values extremely well, and processes them in vectorized batches. The <em>Data warehouses and lakes</em> lesson in the Data module covers this in depth.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when justifying Cassandra or another LSM store for a write-heavy design, explain the mechanism in one sentence: "writes are a memtable insert plus a sequential log append, and compaction happens in the background." Then name the cost: reads may check several files and compaction needs disk headroom and I/O.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> heavy deletes in an LSM store. Tombstones live until compaction purges them (in Cassandra, not before <code>gc_grace_seconds</code>, 10 days by default), and a query scanning a partition with many tombstones can time out. Queue-like access patterns (insert, read, delete) are a classic Cassandra anti-pattern.</p>
</div>
`,
      takeaways: [
        "The write-ahead log makes commits durable with cheap sequential appends and doubles as the replication and CDC stream.",
        "B-tree engines update fixed pages in place: predictable reads and range scans, but small random writes rewrite whole pages.",
        "LSM-trees write to a memtable and commit log, flush immutable sorted SSTables, and merge them through background compaction.",
        "Bloom filters let LSM reads skip SSTables that cannot contain a key; about 10 bits per key gives roughly 1% false positives.",
        "Write, read and space amplification trade off against each other; size-tiered and leveled compaction pick different points.",
        "Row stores suit OLTP point access; column stores suit analytics that scan a few columns of many rows."
      ],
      quiz: [
        {
          q: "In an LSM-tree, what happens synchronously when a write is accepted?",
          options: ["The SSTable containing the key is rewritten", "A B-tree page is updated in place", "Compaction merges all levels", "The write is appended to the commit log and inserted into the in-memory memtable"],
          answer: 3,
          explain: "The synchronous path is only a sequential log append and an in-memory insert. Flushing to SSTables and compaction happen later in the background."
        },
        {
          q: "Why does each SSTable carry a bloom filter?",
          options: ["To quickly rule out files that definitely do not contain the requested key", "To compress the data", "To encrypt keys at rest", "To order keys within the file"],
          answer: 0,
          explain: "Bloom filters have no false negatives, so a negative answer safely skips the file. They save disk reads, especially for keys that do not exist."
        },
        {
          q: "Compared with size-tiered compaction, leveled compaction typically has:",
          options: ["Higher write amplification but lower read and space amplification", "Lower write amplification and higher read amplification", "Identical amplification on all three axes", "No need for bloom filters"],
          answer: 0,
          explain: "Leveled compaction keeps non-overlapping files per level, so reads touch at most one file per level and duplicates are few, but data is rewritten at each level."
        },
        {
          q: "Which databases use a B-tree based storage engine by default?",
          options: ["Cassandra and HBase", "PostgreSQL and MySQL InnoDB", "RocksDB and LevelDB", "ScyllaDB and Bigtable"],
          answer: 1,
          explain: "PostgreSQL and InnoDB are page-oriented B-tree engines. The other options are all LSM-based."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 3 (Storage and Retrieval)", "Database Internals (Alex Petrov), parts I and II", "The Log-Structured Merge-Tree (O'Neil et al., 1996)", "Bigtable: A Distributed Storage System for Structured Data (Chang et al., 2006)"]
    },
    {
      id: "db-replication",
      title: "Replication: leaders, followers, lag and failover",
      minutes: 16,
      level: "Intermediate",
      summary: "Why and how databases keep copies on several machines: leader-follower with sync, async and semi-sync modes, replication lag anomalies and their fixes, failover and split brain, multi-leader conflict resolution and leaderless Dynamo-style replication.",
      body: `
<p>A single database server is a single point of failure, a ceiling on read throughput, and far away from users on other continents. <strong>Replication</strong> keeps a copy of the same data on multiple machines. It serves four goals: <strong>availability</strong> (keep working when a node dies), <strong>durability</strong> (a disk failure does not lose data), <strong>read scaling</strong> (spread reads over many copies) and <strong>latency</strong> (place copies near users). Replicating data that never changes is trivial; all of the difficulty is in handling <em>changes</em>, and there are three basic approaches: single-leader, multi-leader and leaderless.</p>

<h3>Single-leader (leader-follower) replication</h3>
<p>One replica, the <strong>leader</strong> (primary), accepts all writes. It writes changes to its log and streams them to <strong>followers</strong> (replicas, secondaries), which apply them in the same order. Reads can go to the leader or any follower. This is the default in PostgreSQL, MySQL, SQL Server, MongoDB replica sets and Redis.</p>
<pre class="diagram">
              writes                    reads
   client ─────────────▶ ┌────────┐ ◀──────── client
                         │ leader │
                         └───┬────┘
              replication log│ (WAL / binlog / oplog)
            ┌────────────────┼────────────────┐
            ▼                ▼                ▼
      ┌──────────┐     ┌──────────┐     ┌──────────┐
      │follower 1│     │follower 2│     │follower 3│ ◀── reads
      │ (sync)   │     │ (async)  │     │ (async,  │
      └──────────┘     └──────────┘     │ other DC)│
                                        └──────────┘
</pre>
<p class="caption">All writes flow through one leader; followers replay its log in order.</p>
<p>What is shipped varies: <strong>physical</strong> log shipping (PostgreSQL WAL, byte-level page changes, requires identical versions), <strong>logical</strong> row-based logs (MySQL row-based binlog, PostgreSQL logical replication; version-independent and usable for CDC), or statement-based replication, which breaks on non-deterministic functions like <code>NOW()</code> and is mostly avoided.</p>

<h4>Synchronous, asynchronous and semi-synchronous</h4>
<table>
<thead><tr><th>Mode</th><th>Leader acknowledges commit when...</th><th>Durability on leader loss</th><th>Write latency and availability</th></tr></thead>
<tbody>
<tr><td>Synchronous</td><td>All (or the designated) followers have the write</td><td>No acknowledged write lost</td><td>Adds a round trip; one slow or dead follower blocks writes</td></tr>
<tr><td>Asynchronous</td><td>Written locally only</td><td>Recent writes (the lag window) can be lost</td><td>Fastest; followers never block the leader</td></tr>
<tr><td>Semi-synchronous</td><td>At least one follower has received it</td><td>Survives loss of the leader alone</td><td>One extra round trip to the fastest follower</td></tr>
</tbody>
</table>
<p>Fully synchronous replication to every follower is rare because any follower outage stops writes. Common production setups are semi-synchronous: MySQL's semi-sync plugin, or PostgreSQL with <code>synchronous_standby_names = 'ANY 1 (s1, s2)'</code>, so a commit waits for whichever standby answers first. Note that MySQL semi-sync silently falls back to asynchronous if no replica acknowledges within a timeout (10 seconds by default), so it is not a strict zero-loss guarantee unless you monitor or disable that fallback; PostgreSQL instead blocks commits until a standby answers. Cross-region followers are typically async, since a synchronous round trip of 70 to 150 ms would be added to every write.</p>

<h3>Replication lag and the anomalies it causes</h3>
<p>Async followers are usually milliseconds behind, but under heavy write load, long-running queries on the replica or network trouble, lag can grow to seconds or minutes. Reading from a lagging follower produces anomalies that users notice:</p>
<pre class="diagram">
 user           leader              follower (lag 2 s)
  │ update bio    │                      │
  ├──────────────▶│ commit ✓             │
  │ refresh page  │                      │
  ├───────────────┼─────────────────────▶│ old bio  ✗
  │               │ ── replicate (t+2s) ▶│
</pre>
<p class="caption">Read-your-writes violation: the user's own update seems to have vanished.</p>
<ul>
<li><strong>Read-your-writes</strong> (read-after-write consistency): a user should always see their own updates. Fixes: read data the user may have modified from the leader (for example their own profile); or read from the leader for N seconds after that user's last write; or have the client remember its last write position (an LSN or timestamp) and route reads only to a follower that has caught up to it.</li>
<li><strong>Monotonic reads</strong>: a user refreshes twice, hits a fresh follower then a stale one, and a comment appears then disappears. Fix: pin each user to one follower, for example by hashing the user id.</li>
<li><strong>Consistent prefix reads</strong>: in partitioned systems, a reader sees an answer before the question it replies to because the partitions replicate at different speeds. Fix: write causally related data to the same partition, or track causal dependencies.</li>
</ul>
<p>These are consistency models in miniature; the <em>Consistency models</em> lesson in the Distributed module places them on the full spectrum from eventual to linearizable.</p>

<h3>Failover, and how it goes wrong</h3>
<p>Follower failure is easy: it reconnects and catches up from its last log position. Leader failure requires <strong>failover</strong>: detect the failure (usually missed heartbeats over a timeout, often 10 to 30 seconds), choose the most up-to-date follower, promote it, and repoint clients and other followers. Tools such as Patroni (PostgreSQL), Orchestrator (MySQL) and managed services like Amazon RDS Multi-AZ automate this, typically completing in tens of seconds to a couple of minutes.</p>
<ul>
<li><strong>Lost writes</strong>: with async replication, writes the old leader acknowledged but did not ship are gone. If the old leader comes back, its extra writes conflict and are usually discarded. A well-known GitHub incident (2012) involved promoting an out-of-date MySQL follower: it reissued auto-increment ids that the old leader had already used and that were also stored in Redis, so some private data was shown to the wrong users.</li>
<li><strong>Split brain</strong>: a network partition makes the old leader look dead, a new one is promoted, and both accept writes. Data diverges. Defences: elect leaders through a consensus system (etcd, ZooKeeper, Raft) so at most one holds a valid lease; <strong>fencing</strong>, where the old leader is cut off (STONITH: "shoot the other node in the head") or its writes are rejected via fencing tokens.</li>
<li><strong>Timeout tuning</strong>: too short and a GC pause or load spike triggers needless failovers, which add load and can cascade; too long and you are down for longer.</li>
</ul>
<div class="callout warn">
<p><strong>Pitfall:</strong> treating "async replica in another region" as a backup with zero data loss. Its RPO equals the replication lag at the moment of failure. If you need zero loss, at least one synchronous or semi-synchronous copy must acknowledge each commit (see <em>Disaster recovery</em> in the Reliability module).</p>
</div>

<h3>Multi-leader replication</h3>
<p>With several leaders, each accepting writes and replicating to the others asynchronously, every region can write locally with low latency and keep working if another region is cut off. The same model appears in offline-first apps (each device is a "leader" that syncs later) and collaborative editors.</p>
<pre class="diagram">
   region EU                          region US
 ┌──────────────┐   async, both    ┌──────────────┐
 │  leader EU   │ ◀──────────────▶ │  leader US   │
 └──────┬───────┘    directions    └──────┬───────┘
        ▼                                 ▼
   followers EU                      followers US

 t=0  EU: title = "A"      t=0  US: title = "B"
 later both receive the other's write → conflict!
</pre>
<p class="caption">Concurrent writes to the same record in two regions must be reconciled.</p>
<p>The cost is <strong>write conflicts</strong>. Resolution options:</p>
<ul>
<li><strong>Avoid them</strong>: route all writes for a given record (say, a user's data) to that record's home region. This is the most common real-world answer.</li>
<li><strong>Last write wins (LWW)</strong>: attach a timestamp and keep the highest. Simple and convergent, but it silently discards concurrent writes, and clock skew can make an older write win. Cassandra uses LWW per column.</li>
<li><strong>Merge in the application</strong>: keep both versions (siblings) and let code or the user reconcile, as in a shopping cart that unions items.</li>
<li><strong>CRDTs</strong> (conflict-free replicated data types): counters, sets, maps and text sequences designed so concurrent updates always merge deterministically. Used by Riak, Redis Enterprise active-active and collaborative editors; see the collaborative editor case study.</li>
</ul>

<h3>Leaderless replication (Dynamo-style)</h3>
<p>Amazon's Dynamo paper (2007) popularized a design with no leader at all, used by Cassandra, Riak and ScyllaDB. The client (or a coordinator node) sends each write to all <em>n</em> replicas of a key and considers it successful after <em>w</em> acknowledgements; reads query replicas and wait for <em>r</em> responses, picking the newest version. With <em>w + r &gt; n</em> (for example n = 3, w = 2, r = 2) every read overlaps at least one replica that has the latest write. Stale replicas are fixed by <strong>read repair</strong> (the coordinator writes back the newest value it saw) and <strong>anti-entropy</strong> (background comparison using Merkle trees), and writes destined for a down node are held as <strong>hinted handoff</strong>. Quorum maths, sloppy quorums and their edge cases are covered in <em>Quorums</em> in the Distributed module.</p>

<h3>Choosing a model</h3>
<table>
<thead><tr><th>Model</th><th>Write path</th><th>Conflicts</th><th>Typical use</th></tr></thead>
<tbody>
<tr><td>Single-leader</td><td>All writes through one node</td><td>None (single order)</td><td>Most OLTP databases; the default choice</td></tr>
<tr><td>Multi-leader</td><td>Any leader, async between them</td><td>Must be resolved</td><td>Multi-region active-active, offline clients</td></tr>
<tr><td>Leaderless</td><td>Any w of n replicas</td><td>Concurrent writes resolved by LWW, versions or CRDTs</td><td>High write availability, tolerance of node failures without failover</td></tr>
</tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> a SaaS app runs PostgreSQL with 1 leader and 3 followers; reads are 90% of 20,000 queries per second. Sending reads to followers cuts leader load from 20,000 to about 2,000 writes plus whatever reads must be fresh. The app routes "my settings" and "my drafts" to the leader for 5 seconds after that user writes, tracked in a cookie, and pins all other reads to a follower by user id hash for monotonic reads. One follower is semi-synchronous in a second availability zone, so a leader crash loses no acknowledged commits and Patroni promotes it in under a minute.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> whenever you add read replicas, say what happens with lag. "Reads go to replicas, except read-your-writes paths, which go to the leader" is a one-line answer that shows you know replicas are not free consistency. When you mention failover, mention split brain and how leader election prevents it.</p>
</div>
`,
      takeaways: [
        "Replication buys availability, durability, read scaling and lower latency; the hard part is propagating changes.",
        "Synchronous replication loses no acknowledged writes but couples write availability to followers; async is fast but loses the lag window on failover; semi-sync is the common compromise.",
        "Replication lag breaks read-your-writes and monotonic reads; fix with leader reads for recently written data, position tracking, or sticky replicas.",
        "Failover risks lost writes and split brain; use consensus-based leader election and fencing.",
        "Multi-leader setups must handle write conflicts; prefer routing each record to a home region, otherwise LWW, merges or CRDTs.",
        "Leaderless systems write to w of n replicas and read from r, with w + r > n for overlapping quorums, plus read repair and anti-entropy."
      ],
      quiz: [
        {
          q: "A user edits their profile and the next page load shows the old version. The app reads from async followers. Which guarantee was violated?",
          options: ["Monotonic reads", "Read-your-writes", "Linearizability of all writes", "Consistent prefix reads"],
          answer: 1,
          explain: "The user failed to see their own write, the definition of a read-your-writes violation. Monotonic reads is about seeing time go backwards between successive reads."
        },
        {
          q: "With asynchronous replication, what is the main risk during leader failover?",
          options: ["Followers cannot serve reads", "Writes become synchronous", "The new leader rejects all reads", "Writes acknowledged by the old leader but not yet replicated can be lost"],
          answer: 3,
          explain: "Async means the leader acknowledges before followers have the data, so anything in the lag window disappears if a follower is promoted."
        },
        {
          q: "What is the most common practical way to handle write conflicts in multi-leader replication?",
          options: ["Avoid conflicts by routing all writes for a given record to one home leader", "Use last write wins with wall clocks everywhere", "Disable replication between regions", "Make every write synchronous to all regions"],
          answer: 0,
          explain: "Conflict avoidance is simplest and keeps semantics clear. LWW converges but silently drops concurrent writes and suffers from clock skew."
        },
        {
          q: "In a leaderless store with n = 3 replicas, which setting guarantees that reads overlap the latest successful write?",
          options: ["w = 1, r = 1", "w = 2, r = 1", "w = 2, r = 2", "w = 1, r = 2"],
          answer: 2,
          explain: "Overlap requires w + r > n. Only 2 + 2 = 4 exceeds 3; the others sum to 3 or less."
        },
        {
          q: "What prevents split brain when automating failover?",
          options: ["Shorter heartbeat timeouts", "Adding more async followers", "Electing the leader via a consensus system and fencing the old leader", "Using statement-based replication"],
          answer: 2,
          explain: "Consensus ensures only one node holds leadership at a time, and fencing stops a deposed leader from accepting writes. Shorter timeouts actually increase false failovers."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 5 (Replication)", "Dynamo: Amazon's Highly Available Key-value Store (DeCandia et al., 2007)", "PostgreSQL documentation: High Availability, Load Balancing, and Replication"]
    },
    {
      id: "db-partitioning",
      title: "Partitioning and sharding",
      minutes: 17,
      level: "Advanced",
      summary: "Splitting data across machines: range, hash, directory and geo sharding, choosing a shard key and handling hot keys, local versus global secondary indexes, rebalancing, cross-shard queries, and resharding a live system.",
      body: `
<p>Replication copies the same data to more machines; it multiplies read capacity but every node still stores everything and every write still goes through one leader. When the dataset outgrows one machine's disk or memory (say 20 TB), or writes outgrow one leader (say 50,000 per second of non-trivial transactions), you must <strong>partition</strong> the data: give each machine a subset. Partitioning is called <strong>sharding</strong> in MySQL, PostgreSQL and MongoDB, a <em>region</em> in HBase, a <em>tablet</em> in Bigtable, a <em>vnode</em> in Cassandra and Riak. Each partition is usually also replicated, so the two techniques combine. Sharding is powerful and permanent: it makes every cross-shard query, transaction and schema change harder, so exhaust vertical scaling, read replicas and caching first.</p>

<h3>Partitioning strategies</h3>
<pre class="diagram">
 Range (by username)              Hash (by hash(user_id))
 ┌────────┬────────┬────────┐     ┌────────┬────────┬────────┐
 │shard 1 │shard 2 │shard 3 │     │shard 1 │shard 2 │shard 3 │
 │ a .. h │ i .. q │ r .. z │     │ h%3=0  │ h%3=1  │ h%3=2  │
 └────────┴────────┴────────┘     └────────┴────────┴────────┘
  + range scans on one shard       + even spread of keys and load
  - skew: many names start "s"     - a key range hits every shard

 Directory: key → lookup table → shard   Geo: EU users → EU shards,
  tenant 17 → shard 4, tenant 18 → 9     US users → US shards
</pre>
<p class="caption">Mod 3 is shown only for illustration; real systems avoid modulo N, as the next lesson explains.</p>
<table>
<thead><tr><th>Strategy</th><th>How a key is placed</th><th>Strengths</th><th>Weaknesses / examples</th></tr></thead>
<tbody>
<tr><td>Range</td><td>Contiguous key ranges per shard, split as they grow</td><td>Efficient range scans; natural ordering</td><td>Hot spots on sequential keys (timestamps); HBase, Bigtable, Spanner, CockroachDB, MongoDB ranged</td></tr>
<tr><td>Hash</td><td>Hash of key determines the shard</td><td>Even distribution, no manual tuning</td><td>No efficient range queries across keys; Cassandra, DynamoDB, MongoDB hashed</td></tr>
<tr><td>Directory / lookup</td><td>A mapping service stores key → shard</td><td>Fully flexible; move one tenant at will</td><td>Extra lookup (cache it); the directory must be highly available</td></tr>
<tr><td>Geo</td><td>By user region or data residency</td><td>Low latency, data sovereignty (GDPR)</td><td>Uneven region sizes; users who move or travel</td></tr>
</tbody>
</table>
<p>Hybrids are common. Cassandra's <strong>compound primary key</strong> hashes the first part (partition key) to choose the node, and sorts rows inside the partition by the rest (clustering columns), so <code>PRIMARY KEY ((user_id), created_at)</code> spreads users evenly and keeps one user's timeline as a contiguous range.</p>

<h3>Choosing a shard key</h3>
<p>The shard key is the most consequential decision in a sharded design and the hardest to change. Evaluate candidates against four questions:</p>
<ol>
<li><strong>Cardinality</strong>: are there many more distinct values than shards? <code>country</code> (about 200 values, a few enormous) is a poor key; <code>user_id</code> is a good one.</li>
<li><strong>Even load</strong>: is access spread across values, or do a few values get most traffic?</li>
<li><strong>Monotonicity</strong>: with range partitioning, an increasing key (timestamp, auto-increment) sends every insert to the last shard.</li>
<li><strong>Query alignment</strong>: do your most frequent queries include the key, so they hit one shard? Shard a chat app by <code>conversation_id</code> and "messages in this conversation" is a single-shard query.</li>
</ol>
<h4>Hot keys and the celebrity problem</h4>
<p>Even a perfect hash spreads <em>keys</em> evenly, not <em>traffic</em>. When a celebrity with 100 million followers posts, every read and like for that post hits one partition. Mitigations: split the hot key across sub-keys (<code>post42#0</code> to <code>post42#9</code>) and sum them on read; put a cache in front of hot reads; detect heavy hitters and treat them specially (for example, fan-out-on-read for celebrities in the news feed case study). Each trick adds complexity, so apply it only to keys known to be hot.</p>

<h3>Secondary indexes across shards</h3>
<pre class="diagram">
 Local (document-partitioned)      Global (term-partitioned)
 shard 1: cars 1-500               idx shard A: black → [7, 712]
   local idx red → [3, 41]         idx shard B: red   → [3, 41, 610]
 shard 2: cars 501-1000
   local idx red → [610]           query red → idx shard B only
 query red → ask ALL shards        write car 610 → data shard 2
 write → one shard only              AND idx shard B (often async)
</pre>
<p class="caption">Local indexes make writes cheap and reads scatter-gather; global indexes do the opposite.</p>
<ul>
<li><strong>Local index</strong>: each shard indexes only its own data. Writes touch one shard, but a query by the indexed field must <strong>scatter-gather</strong> to every shard and is only as fast as the slowest one. MongoDB, Cassandra secondary indexes and Elasticsearch work this way.</li>
<li><strong>Global index</strong>: the index is itself partitioned by the indexed value. Reads go to one index partition, but a single write may update several partitions, so global indexes are usually updated asynchronously. DynamoDB global secondary indexes are eventually consistent for exactly this reason.</li>
</ul>

<h3>Rebalancing</h3>
<p>Data grows, nodes are added and fail, so partitions must move. Goals: spread load fairly, keep serving during the move, and move no more data than necessary. Never use <code>hash(key) % N</code> for node placement: changing N relocates almost every key (see <em>Consistent hashing</em>).</p>
<ul>
<li><strong>Fixed number of partitions</strong>: create many more partitions than nodes up front (for example 1,024 partitions on 8 nodes) and move whole partitions when nodes join. The key-to-partition mapping never changes, only partition-to-node. Used by Elasticsearch, Couchbase (1,024 vBuckets), Riak and Redis Cluster (16,384 hash slots). Pick the count carefully: too few limits growth, too many adds overhead.</li>
<li><strong>Dynamic splitting</strong>: start with one partition and split it when it exceeds a size threshold (HBase regions, MongoDB chunks, DynamoDB partitions, CockroachDB ranges of about 512 MB by default). Adapts to data volume; pre-split for a large initial load.</li>
<li><strong>Partitions proportional to nodes</strong>: each node owns a fixed number of token ranges (Cassandra vnodes); a new node takes over a share from existing ones.</li>
</ul>
<p>Prefer automated movement with a human approval step: fully automatic rebalancing triggered by a node that is merely slow can move terabytes at the worst moment.</p>

<h3>Request routing and cross-shard queries</h3>
<p>Something must know which shard holds a key: the client library (Cassandra drivers are token-aware), a routing tier (MongoDB <code>mongos</code>, Vitess <code>vtgate</code>), or any node that forwards the request. The mapping itself often lives in a consensus-backed store (ZooKeeper or etcd for HBase and Vitess, a config-server replica set for MongoDB); Cassandra instead spreads token ownership by gossip.</p>
<p>Queries that do not include the shard key become scatter-gather, and joins across shards become application-side work. Strategies, best first:</p>
<ul>
<li><strong>Co-locate</strong> related data under the same shard key: shard every table of a SaaS app by <code>tenant_id</code> so each tenant's joins and transactions are single-shard.</li>
<li><strong>Replicate small reference tables</strong> (countries, plans) to every shard.</li>
<li><strong>Denormalize</strong> into a second copy keyed differently (orders by customer and orders by merchant), fed by events.</li>
<li><strong>Send analytics elsewhere</strong>: replicate to a warehouse rather than running cross-shard aggregates on OLTP shards.</li>
<li>Cross-shard transactions need two-phase commit or sagas; see <em>Distributed transactions</em>.</li>
</ul>

<div class="callout example">
<p><strong>Worked example: Instagram-style sharding by user id.</strong> Instagram described (2012) splitting PostgreSQL into thousands of <em>logical</em> shards, each a PostgreSQL schema, mapped onto a much smaller number of physical servers. Their 64-bit ids embed the logical shard: 41 bits of milliseconds since a custom epoch, 13 bits of logical shard id, 10 bits of per-shard sequence. Any id therefore says where its row lives, with no lookup.</p>
<ul>
<li>Suppose 2,048 logical shards on 8 servers: 256 per server, about 1.5 TB each and nearing disk limits. Goal: 16 servers.</li>
<li>Step 1: for each existing server, start a new server as a streaming replica of it. It now holds a full copy of those 256 shards.</li>
<li>Step 2: for the 128 shards that will move, briefly block writes (seconds), wait for the replica to catch up, update the logical → physical mapping in the config store, promote, and release writes.</li>
<li>Step 3: on each side, drop the 128 schemas the server no longer owns. No row was rewritten and no id changed.</li>
</ul>
<p>Because the number of logical shards is fixed, doubling capacity is a mapping change plus replication, not a re-hash. Changing the shard key itself (say from user id to organization id) is far harder: dual-write to a new cluster, backfill, verify by comparing reads, then cut over, the same expand and contract pattern used for schema migrations.</p>
</div>
<pre><code data-lang="python">LOGICAL_SHARDS = 2048
# logical shard -&gt; physical host, loaded from etcd/ZooKeeper and cached
shard_map = {s: "pg-%02d" % (s // 128) for s in range(LOGICAL_SHARDS)}

def shard_of_id(object_id):
    # bits: [41 time][13 shard][10 sequence]
    return (object_id &gt;&gt; 10) &amp; 0x1FFF

def host_for(object_id):
    return shard_map[shard_of_id(object_id) % LOGICAL_SHARDS]</code></pre>

<div class="callout tip">
<p><strong>Interview tip:</strong> state the shard key, why it aligns with the dominant query, and what happens to the queries it does not serve. "Shard messages by conversation_id; the inbox query by user_id hits a separate user_inbox table sharded by user_id, written asynchronously" is much stronger than "we shard the database."</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> sharding by a time-based key with range partitioning. All current writes hit the newest shard while the others sit idle. Prefix the key with something high-cardinality (device or user id) or use hash partitioning.</p>
</div>
`,
      takeaways: [
        "Partition when data or write volume outgrows one leader; exhaust vertical scaling, replicas and caching first because sharding is hard to undo.",
        "Range partitioning keeps scans efficient but hot-spots on sequential keys; hash partitioning spreads load but loses cross-key range queries.",
        "A good shard key has high cardinality, even access, no monotonic hot end, and matches the most frequent queries.",
        "Local secondary indexes mean cheap writes and scatter-gather reads; global indexes mean single-partition reads and multi-partition, often async, writes.",
        "Use many fixed logical partitions or dynamic splitting so rebalancing moves whole partitions instead of re-hashing every key.",
        "Co-locate data that is joined or updated together under the same shard key to avoid cross-shard queries and transactions."
      ],
      quiz: [
        {
          q: "An events table is range-partitioned by created_at. What problem will appear?",
          options: ["Range queries become impossible", "Data cannot be replicated", "Secondary indexes stop working", "All new writes land on the newest partition, creating a hot spot"],
          answer: 3,
          explain: "Monotonically increasing keys send every insert to the partition holding the latest range, so one node takes all writes while others idle."
        },
        {
          q: "Why are DynamoDB global secondary indexes eventually consistent?",
          options: ["A global index is partitioned by the indexed attribute, so updating it synchronously would require a multi-partition write for each item change", "DynamoDB does not support consistency", "They are stored in a cache", "They are rebuilt nightly"],
          answer: 0,
          explain: "Term-partitioned indexes live on different partitions from the base item. Updating them asynchronously avoids a distributed transaction on every write."
        },
        {
          q: "Instagram-style ids embed a 13-bit logical shard id. What is the main benefit of thousands of logical shards on few physical servers?",
          options: ["Faster single-row lookups", "Capacity can grow by remapping whole logical shards to new servers without re-hashing or rewriting ids", "It removes the need for replication", "It allows cross-shard joins"],
          answer: 1,
          explain: "The key-to-logical-shard mapping never changes; only the logical-to-physical mapping does, so resharding is moving schemas, not rehashing rows."
        },
        {
          q: "A SaaS app's queries almost always filter by tenant and join several tables. Which shard key is best?",
          options: ["A random UUID per row", "tenant_id on every table", "created_at", "country"],
          answer: 1,
          explain: "Sharding every table by tenant_id co-locates each tenant's data so joins and transactions stay on one shard. Random keys scatter related rows; created_at hot-spots; country has low cardinality and skew."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 6 (Partitioning)", "Instagram Engineering: Sharding and IDs at Instagram (2012)", "Vitess documentation: Sharding"]
    },
    {
      id: "db-consistent-hashing",
      title: "Consistent hashing",
      minutes: 14,
      level: "Intermediate",
      summary: "Why hash mod N reshuffles almost everything when nodes change, how a hash ring with virtual nodes moves only about 1/N of the data, a Python implementation, where it is used, and the rendezvous and jump hash alternatives.",
      body: `
<p>You have a cache cluster of 4 nodes holding 100 million keys, and you place each key with <code>node = hash(key) % 4</code>. Traffic grows and you add a fifth node. Suddenly the cache hit rate collapses, the database behind it is hammered with misses, and the site slows to a crawl. Nothing broke; you simply changed N. <strong>Consistent hashing</strong> is the technique that lets a distributed cache or database add and remove nodes while moving only a small, fair share of keys. It is one of the most frequently referenced ideas in system design interviews and underpins Dynamo, Cassandra, Riak, many cache client libraries and load balancers.</p>

<h3>The modulo-N problem, with numbers</h3>
<p>With <code>hash(key) % N</code>, a key stays on the same node after going from N to N+1 only if <code>h % N == h % (N+1)</code>. For 4 → 5 nodes, look at h from 0 to 19 (the pattern repeats every 20): only h = 0, 1, 2, 3 satisfy it. That is 4 of 20, so <strong>80% of keys move</strong>. In general about N/(N+1) of keys move: 91% when going from 10 to 11 nodes, 99% from 100 to 101. For the cache above that means 80 million misses at once. For a database, it means copying 80% of the data across the network to add 25% more capacity.</p>
<p>What we want instead: when a node joins, only about 1/(N+1) of keys should move, all of them <em>onto</em> the new node; when a node leaves, only its keys should move.</p>

<h3>The hash ring</h3>
<p>Map the hash output space, say 0 to 2<sup>32</sup> - 1, onto a circle. Hash each <strong>node</strong> (by name or IP) to a position on the circle. Hash each <strong>key</strong> to a position too, then walk clockwise: the first node you meet owns the key.</p>
<pre class="diagram">
                        0 / 2^32
                     ┌─── N1 (pos 10) ───┐
                 k4 ●                     ● k1  → N2
           N4 (pos 80)                     N2 (pos 30)
                 │                            │
          k3 ●   │       clockwise ▶          ● k2 → N3
                 │                            │
                     └─── N3 (pos 55) ───┘
                     add N5 at pos 40:
             only keys in (30, 40] move, from N3 to N5
</pre>
<p class="caption">Each node owns the arc between its predecessor and itself; a new node takes over part of one arc.</p>
<p>Adding node N5 at position 40 only affects keys between N2 (30) and N5 (40), which previously belonged to N3. Every other key stays put. Removing a node hands its arc to its clockwise successor. On average, a join or leave moves 1/N of the keys: the theoretical minimum.</p>
<p>Replication fits naturally: store each key on the first <em>R</em> distinct physical nodes clockwise from it. Dynamo calls this list the <strong>preference list</strong>.</p>

<h3>Virtual nodes fix uneven arcs</h3>
<p>With only a few nodes at random positions, arcs are very unequal; one node might own 40% of the ring while another owns 10%. And when a node fails, its entire load lands on a single neighbour, which may then fail too. <strong>Virtual nodes</strong> (vnodes) solve both: each physical node is hashed to many positions, for example <code>"nodeA#0"</code> to <code>"nodeA#199"</code>.</p>
<ul>
<li><strong>Balance</strong>: with V points per node, each node's share is the sum of many small arcs, so imbalance shrinks roughly as 1/sqrt(V). With random placement and 100 vnodes per node, the standard deviation of a node's share is about 10% of the fair share; with 1,000 vnodes it is about 3%.</li>
<li><strong>Spread recovery load</strong>: a failed node's many small arcs are inherited by many different nodes, so no single node is overwhelmed.</li>
<li><strong>Heterogeneous hardware</strong>: a machine with twice the capacity gets twice the vnodes.</li>
</ul>
<p>The cost is a larger routing table (nodes times vnodes entries, still tiny) and, in storage systems, more ranges to stream and repair. Cassandra once defaulted to 256 tokens per node and lowered the default to 16 in version 4.0, using a smarter token allocation algorithm to keep balance with fewer ranges.</p>

<div class="callout example">
<p><strong>Worked example: how much data moves when a node joins.</strong> A cluster has 10 nodes with 1 TB each (10 TB total). Adding an 11th node should leave every node with 10/11 TB, about 0.91 TB. So the new node receives about 0.91 TB and the other 10 each give up about 91 GB. With vnodes, those 91 GB come from each of the 10 nodes in parallel; at a throttled 100 MB/s per source node that takes about 15 minutes. Without vnodes, the whole 0.91 TB would come from one neighbour, take 10 times longer, and leave the ring unbalanced. With <code>hash % N</code>, roughly 9.1 TB (91%) would move.</p>
</div>

<h3>A Python implementation</h3>
<pre><code data-lang="python">import bisect
import hashlib

def h(s):
    # stable 32-bit position; never use Python's built-in hash() (it is salted)
    return int(hashlib.md5(s.encode()).hexdigest(), 16) % (2 ** 32)

class HashRing:
    def __init__(self, vnodes=100):
        self.vnodes = vnodes
        self.positions = []          # sorted vnode positions
        self.owner = {}              # position -&gt; physical node

    def add(self, node):
        for i in range(self.vnodes):
            pos = h(node + "#" + str(i))
            bisect.insort(self.positions, pos)
            self.owner[pos] = node

    def remove(self, node):
        self.positions = [p for p in self.positions if self.owner[p] != node]
        self.owner = {p: n for p, n in self.owner.items() if n != node}

    def get(self, key):
        # first vnode clockwise from the key; wrap around past the end
        i = bisect.bisect_left(self.positions, h(key)) % len(self.positions)
        return self.owner[self.positions[i]]

ring = HashRing()
for n in ["A", "B", "C", "D"]:
    ring.add(n)
keys = ["user:" + str(i) for i in range(100000)]
before = {k: ring.get(k) for k in keys}
ring.add("E")
moved = sum(1 for k in keys if ring.get(k) != before[k])
print(moved / len(keys))   # roughly 0.15-0.25 (ideal 1/5); hash % N: 0.8</code></pre>

<h3>Where it is used</h3>
<ul>
<li><strong>Amazon Dynamo</strong> (2007 paper), <strong>Cassandra</strong>, <strong>Riak</strong> and <strong>ScyllaDB</strong> place partitions on a token ring.</li>
<li><strong>Cache clients</strong>: memcached clients using the ketama algorithm so adding a cache server does not flush the whole cache.</li>
<li><strong>Load balancers</strong>: Envoy's ring-hash and Maglev policies, NGINX <code>hash ... consistent</code>, for session affinity that survives backend changes.</li>
<li><strong>Discord</strong> has described routing each guild (server) to the process that owns it via a consistent hash ring, so membership changes move few guilds.</li>
<li>The idea originated at MIT and Akamai (Karger et al., 1997) for distributing web caches.</li>
</ul>

<h3>Alternatives: rendezvous and jump hashing</h3>
<p><strong>Rendezvous hashing</strong> (highest random weight): for each key, compute <code>score = hash(node + key)</code> for every node and pick the highest. Removing a node only moves the keys it owned, and balance is excellent without vnodes, but each lookup costs O(N), which is fine for tens of nodes. It also gives a natural replica order (top R scores).</p>
<p><strong>Jump consistent hash</strong> (Lamping and Veach, Google, 2014) maps a key to a bucket number in 0 to N-1 with a few lines of arithmetic, no memory, near-perfect balance and minimal movement. The catch: buckets are numbered, and you can only add or remove at the end, so it suits sharded storage with numbered shards rather than caches whose arbitrary members can fail.</p>
<pre><code data-lang="python">def jump_hash(key, num_buckets):        # key: 64-bit integer
    b, j = -1, 0
    while j &lt; num_buckets:
        b = j
        key = (key * 2862933555777941757 + 1) % (1 &lt;&lt; 64)
        j = int((b + 1) * (float(1 &lt;&lt; 31) / float((key &gt;&gt; 33) + 1)))
    return b</code></pre>
<table>
<thead><tr><th>Method</th><th>Lookup cost</th><th>Keys moved on change</th><th>Best for</th></tr></thead>
<tbody>
<tr><td>hash % N</td><td>O(1)</td><td>About N/(N+1), nearly all</td><td>Fixed N that never changes</td></tr>
<tr><td>Ring with vnodes</td><td>O(log(N·V))</td><td>About 1/N</td><td>Dynamic clusters with arbitrary membership</td></tr>
<tr><td>Rendezvous (HRW)</td><td>O(N)</td><td>About 1/N, minimal</td><td>Small to medium node sets, simple code</td></tr>
<tr><td>Jump hash</td><td>O(log N), no memory</td><td>About 1/N, minimal</td><td>Numbered shards that grow at the end</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you introduce consistent hashing, mention virtual nodes in the same breath, and quantify: "adding a node to 10 moves about 9% of keys instead of 91%." Also note that it balances <em>keys</em>, not <em>traffic</em>: a single hot key still lands on one node and needs caching or key splitting.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> using a language's built-in hash function for placement. Python salts its string hashes per process, and identity-based hashes such as Java's default <code>Object.hashCode</code> differ between runs, so two clients disagree about where a key lives. Use a stable hash such as MD5, MurmurHash3 or xxHash.</p>
</div>
`,
      takeaways: [
        "With hash mod N, changing N from 4 to 5 moves 80% of keys, and about N/(N+1) in general.",
        "A hash ring assigns each key to the first node clockwise, so a join or leave moves only about 1/N of keys.",
        "Virtual nodes give each physical node many ring positions, which balances load, spreads recovery traffic and supports uneven hardware.",
        "Replicas are placed on the next R distinct physical nodes clockwise, the preference list.",
        "Rendezvous hashing and jump hash also achieve minimal movement, with different lookup costs and constraints.",
        "Consistent hashing balances keys, not traffic: hot keys still need caching or splitting."
      ],
      quiz: [
        {
          q: "A cache uses hash(key) % N. Roughly what fraction of keys change nodes when N goes from 4 to 5?",
          options: ["20%", "50%", "80%", "100%"],
          answer: 2,
          explain: "A key stays only if h mod 4 equals h mod 5, which holds for 4 of every 20 values, so 80% move. 20% is what consistent hashing achieves."
        },
        {
          q: "On a consistent hash ring, which keys move when a new node is inserted?",
          options: ["All keys", "Keys on the node's predecessor only", "A random 50% of keys", "Keys between the new node and its predecessor, taken from its successor"],
          answer: 3,
          explain: "The new node takes over the part of its successor's arc that now falls between the predecessor and the new node. All other keys stay where they were."
        },
        {
          q: "What is the main benefit of virtual nodes?",
          options: ["They even out load and spread a failed node's keys across many nodes", "They make lookups O(1)", "They remove the need for replication", "They eliminate hot keys"],
          answer: 0,
          explain: "Many small arcs per node average out imbalance and mean recovery load is shared. Hot keys remain a separate problem."
        },
        {
          q: "When is jump consistent hash a poor fit?",
          options: ["When shards are numbered 0 to N-1", "When arbitrary nodes in a cache cluster can fail and be removed from the middle", "When you need very low memory", "When keys are 64-bit integers"],
          answer: 1,
          explain: "Jump hash only supports adding or removing buckets at the end of the numbered range, so it fits numbered storage shards, not caches with arbitrary member failures."
        }
      ],
      reading: ["Consistent Hashing and Random Trees (Karger et al., 1997)", "Dynamo: Amazon's Highly Available Key-value Store (DeCandia et al., 2007)", "A Fast, Minimal Memory, Consistent Hash Algorithm (Lamping and Veach, 2014)", "System Design Interview Vol. 1 (Alex Xu), ch. 5"]
    },
    {
      id: "db-nosql-types",
      title: "NoSQL database types in depth",
      minutes: 16,
      level: "Intermediate",
      summary: "Key-value, document, wide-column, graph, time-series, search and NewSQL databases: how each stores and queries data, concrete examples in their own query languages, and when each is the right or wrong choice.",
      body: `
<p>The first lesson of this module sketched the NoSQL families in a sentence each. This lesson opens each box: what the data model looks like, how you query it, what it is genuinely good at, and where teams get hurt. The recurring theme is that every non-relational store is optimized for a narrow set of access patterns. Inside those patterns it can be dramatically faster or cheaper than a general-purpose relational database; outside them it is painful. Pick a store only after you have written down your queries.</p>

<h3>Key-value stores: Redis and DynamoDB</h3>
<p>A key-value store maps an opaque key to a value. Operations are get, put and delete by key, which makes partitioning trivial and latency tiny.</p>
<ul>
<li><strong>Redis</strong> keeps everything in memory, executes commands on a single thread per instance (no lock contention), and offers rich value types: strings, hashes, lists, sets, sorted sets, streams. One instance commonly handles on the order of 100,000 simple operations per second with sub-millisecond latency. Persistence (RDB snapshots, append-only file) is optional, and capacity is bounded by RAM. It is covered in depth in the Caching module.</li>
<li><strong>DynamoDB</strong> is a managed, partitioned, replicated store on disk. Items are addressed by a partition key and an optional sort key, so it is really "key-value plus sorted ranges within a key". It offers single-digit-millisecond latency at practically any scale, items up to 400 KB, and pay-per-request or provisioned capacity.</li>
</ul>
<pre><code data-lang="text">SET session:9f1c "{...}" EX 1800        # session with 30-minute TTL
INCR ratelimit:user:42:202612101405      # per-minute counter
ZADD leaderboard 4200 "player:7"         # sorted set: score, member
ZREVRANGE leaderboard 0 9 WITHSCORES     # top 10</code></pre>
<p><strong>Weakness</strong>: no queries by value. "Find all sessions for user 42" requires you to have designed a key or secondary index for it in advance.</p>

<h3>Document stores: MongoDB</h3>
<p>A document store holds JSON-like documents (BSON in MongoDB) in collections. Unlike pure key-value, the database understands the document's structure: you can index and query nested fields and arrays, and update a single field in place.</p>
<pre><code data-lang="javascript">// one order, read and written as a unit
db.orders.insertOne({
  _id: "o_981", customerId: "c_42", status: "paid",
  items: [ { sku: "TV-55", qty: 1, price: 499 },
           { sku: "HDMI-2", qty: 2, price: 9 } ],
  shipTo: { city: "Pune", zip: "411001" }
});
db.orders.createIndex({ customerId: 1, status: 1, _id: -1 });  // equality, then sort
db.orders.find({ customerId: "c_42", status: "paid" }).sort({ _id: -1 });</code></pre>
<p><strong>Strengths</strong>: natural mapping to objects, locality (one read fetches the aggregate), flexible schema, built-in sharding and replica sets, and multi-document ACID transactions since version 4.0 (4.2 for sharded clusters). <strong>Weaknesses</strong>: joins (<code>$lookup</code>) are limited and slow at scale, many-to-many data gets awkward, and the 16 MB document cap punishes unbounded arrays.</p>

<h3>Wide-column stores: Cassandra, HBase, Bigtable</h3>
<p>Wide-column stores organize data as <strong>partitions</strong> of rows. The <strong>partition key</strong> is hashed to choose the nodes; within a partition, rows are kept sorted by the <strong>clustering key</strong>. A query names one partition and reads a contiguous slice of it, which within each SSTable of the LSM-based engine is a sequential read (see <em>Storage engines</em>).</p>
<pre><code data-lang="sql">-- Cassandra CQL: chat messages, newest first per channel
CREATE TABLE messages (
  channel_id  bigint,
  bucket      int,          -- e.g. 10-day time window, bounds partition size
  message_id  bigint,       -- time-ordered id (Snowflake-style)
  author_id   bigint,
  content     text,
  PRIMARY KEY ((channel_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

SELECT * FROM messages
 WHERE channel_id = 123 AND bucket = 2051
 LIMIT 50;                  -- one partition, one sorted slice</code></pre>
<pre class="diagram">
 partition (channel 123, bucket 2051)   → replicas on nodes 4, 7, 9
 ┌───────────────┬───────────┬──────────────────────┐
 │ message_id ▼  │ author_id │ content              │
 ├───────────────┼───────────┼──────────────────────┤
 │ 9071          │ 42        │ "ship it"            │
 │ 9070          │ 17        │ "tests are green"    │
 │ 9065          │ 42        │ "PR is up"           │
 └───────────────┴───────────┴──────────────────────┘
 partition (channel 123, bucket 2050)   → replicas on nodes 2, 4, 8
</pre>
<p class="caption">The compound partition key spreads data; the clustering key orders rows inside each partition.</p>
<p><strong>Strengths</strong>: very high write throughput, linear horizontal scaling, multi-datacenter replication, tunable consistency per query (Cassandra <code>ONE</code>, <code>QUORUM</code>, <code>ALL</code>). <strong>Weaknesses</strong>: you need one table per query pattern, no joins, limited secondary indexes, tombstone and large-partition problems. HBase (on HDFS) and Bigtable use range partitioning and give strongly consistent single-row operations; Cassandra and ScyllaDB are leaderless and eventually consistent by default.</p>
<div class="callout example">
<p><strong>Real world:</strong> Discord stores its messages with essentially this schema. It moved from MongoDB to Cassandra around the end of 2015 (described in a 2017 blog post), then in 2022 migrated trillions of messages to ScyllaDB, a Cassandra-compatible engine written in C++, citing more predictable latency. The time bucket in the partition key exists to stop busy channels creating unbounded partitions.</p>
</div>

<h3>Graph databases: Neo4j</h3>
<p>A <strong>property graph</strong> has nodes and relationships, both with properties. Engines like Neo4j store adjacency directly, so following an edge costs roughly the same regardless of total graph size ("index-free adjacency"). Queries are pattern matches:</p>
<pre><code data-lang="text">// Cypher: friends-of-friends of Ana who like jazz, not already her friends
MATCH (me:Person {name: "Ana"})-[:FRIEND]-&gt;(f)-[:FRIEND]-&gt;(fof),
      (fof)-[:LIKES]-&gt;(:Genre {name: "Jazz"})
WHERE NOT (me)-[:FRIEND]-&gt;(fof) AND fof &lt;&gt; me
RETURN fof.name, count(f) AS mutual
ORDER BY mutual DESC LIMIT 10;</code></pre>
<p>The same query in SQL needs several self-joins on a friendships table, and each extra hop multiplies cost. Graph stores shine for fraud rings, recommendations, network topology and access-control graphs. Their weaknesses: harder horizontal partitioning (graphs do not cut cleanly), weaker fit for bulk aggregation, and smaller operational ecosystems. Many teams start with recursive CTEs in PostgreSQL and move to a graph database only when traversals dominate.</p>

<h3>Time-series databases</h3>
<p>Metrics, sensor readings and financial ticks are append-only, arrive in time order, are queried by time range and aggregated (avg per minute), and lose value with age. Time-series databases exploit this: InfluxDB, Prometheus and TimescaleDB (a PostgreSQL extension that automatically chunks a "hypertable" by time) offer time-partitioned storage, retention policies that drop old chunks cheaply, downsampling (keep 10-second data for a week, hourly averages for a year), and specialized compression such as delta-of-delta timestamps and XOR-encoded floats, which Facebook's Gorilla paper reported compressing points to under 2 bytes on average. See the metrics monitoring case study.</p>

<h3>Search engines</h3>
<p>Elasticsearch and OpenSearch build <strong>inverted indexes</strong> (term → list of documents) for full-text search with relevance scoring, fuzzy matching and faceted filtering, plus log analytics. They are near-real-time (documents become searchable after a refresh, about 1 second by default) and are best treated as a derived index fed from a source of truth. The <em>Search</em> lesson in the Data module covers them in depth.</p>

<h3>NewSQL / distributed SQL</h3>
<p><strong>Google Spanner</strong>, <strong>CockroachDB</strong>, <strong>YugabyteDB</strong> and <strong>TiDB</strong> combine SQL and ACID transactions with automatic sharding and replication. Data is split into ranges, each replicated by a consensus group (Paxos in Spanner, Raft in the others), and cross-range transactions use a distributed commit protocol. Spanner uses TrueTime, GPS- and atomic-clock-bounded timestamps, to provide external consistency globally; CockroachDB defaults to serializable isolation. The costs: every write needs a consensus round trip (a few ms within a region, much more across regions), and operational complexity and price are higher than a single PostgreSQL. They fit when you need relational semantics <em>and</em> more write capacity or geographic distribution than one primary can provide.</p>

<h3>Summary table</h3>
<table>
<thead><tr><th>Type (examples)</th><th>Strengths</th><th>Weaknesses</th><th>Typical use cases</th></tr></thead>
<tbody>
<tr><td>Key-value (Redis, DynamoDB)</td><td>Lowest latency, simple scaling</td><td>Access by key only; Redis bounded by RAM</td><td>Sessions, caches, carts, rate limits, feature flags</td></tr>
<tr><td>Document (MongoDB, Firestore)</td><td>Flexible schema, aggregate locality</td><td>Weak joins, many-to-many awkward</td><td>Catalogs, content, user profiles, mobile backends</td></tr>
<tr><td>Wide-column (Cassandra, HBase, Bigtable)</td><td>Massive writes, multi-DC, linear scale</td><td>Query-specific tables, no joins, tombstones</td><td>Messages, activity feeds, IoT, event logs</td></tr>
<tr><td>Graph (Neo4j, Neptune)</td><td>Fast multi-hop traversals</td><td>Hard to shard, poor bulk analytics</td><td>Social graphs, fraud detection, recommendations</td></tr>
<tr><td>Time-series (InfluxDB, TimescaleDB)</td><td>Compression, retention, time aggregation</td><td>Narrow model, updates and deletes awkward</td><td>Metrics, monitoring, sensor data</td></tr>
<tr><td>Search (Elasticsearch)</td><td>Full-text relevance, facets</td><td>Not a system of record, near-real-time</td><td>Product search, log search</td></tr>
<tr><td>NewSQL (Spanner, CockroachDB)</td><td>SQL + ACID + horizontal scale</td><td>Write latency, cost, complexity</td><td>Global financial and inventory systems</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> for each NoSQL store you propose, show the key design. Saying "Cassandra" earns little; saying "Cassandra with partition key (channel_id, bucket) and clustering key message_id DESC, so loading a channel is one partition slice" earns a lot.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> picking a store for its headline feature and ignoring the second-most-common query. A team that chose Cassandra for write throughput then discovers that product needs "all messages containing a word" or ad-hoc reporting, which Cassandra cannot serve. Plan the derived stores (search index, warehouse) from the start.</p>
</div>
`,
      takeaways: [
        "Every NoSQL type is optimized for a narrow set of access patterns; write the queries down before choosing.",
        "Key-value stores give the lowest latency but only key access; Redis is memory-bound, DynamoDB adds sort keys and managed scale.",
        "Document stores suit self-contained aggregates; avoid unbounded arrays and heavy many-to-many relationships.",
        "Wide-column stores hash a partition key to place data and sort rows by a clustering key; bound partition size with time buckets.",
        "Graph databases make multi-hop traversals cheap; time-series databases add retention, downsampling and compression.",
        "NewSQL systems such as Spanner and CockroachDB provide SQL and ACID at horizontal scale at the cost of consensus latency and complexity."
      ],
      quiz: [
        {
          q: "In the Cassandra table with PRIMARY KEY ((channel_id, bucket), message_id), what does message_id do?",
          options: ["Chooses which node stores the row", "Acts as a global secondary index", "Defines the replication factor", "Orders rows within a partition as the clustering key"],
          answer: 3,
          explain: "The compound partition key (channel_id, bucket) is hashed to place data; message_id is the clustering column that sorts rows inside the partition."
        },
        {
          q: "Why do chat schemas in Cassandra often include a time bucket in the partition key?",
          options: ["To bound partition size so busy channels do not create huge partitions", "To enable joins", "To make writes synchronous", "To allow full-text search"],
          answer: 0,
          explain: "Without a bucket, a busy channel's partition grows forever, causing slow reads, compaction pressure and hot nodes."
        },
        {
          q: "Which workload most clearly calls for a graph database?",
          options: ["Storing user sessions with a TTL", "Recording CPU metrics every 10 seconds", "Serving product images", "Detecting rings of accounts linked through shared devices and cards several hops apart"],
          answer: 3,
          explain: "Fraud ring detection is a multi-hop traversal problem. Sessions suit key-value, metrics suit time-series, images suit object storage."
        },
        {
          q: "What is the main cost of NewSQL systems like CockroachDB compared with a single PostgreSQL primary?",
          options: ["They cannot run SQL joins", "Every write needs a consensus round trip, adding latency, especially across regions", "They lack transactions", "They store data only in memory"],
          answer: 1,
          explain: "Replicating each range through Raft or Paxos makes writes durable and consistent across nodes but adds network round trips and operational complexity."
        }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 2 and ch. 3", "Cassandra: The Definitive Guide (Carpenter and Hewitt)", "Spanner: Google's Globally-Distributed Database (Corbett et al., 2012)", "Gorilla: A Fast, Scalable, In-Memory Time Series Database (Pelkonen et al., 2015)"]
    },
    {
      id: "db-object-storage",
      title: "Object storage: S3-style blob stores",
      minutes: 15,
      level: "Intermediate",
      summary: "Block, file and object storage compared, how an S3-like store works inside (metadata service, data nodes, replication versus erasure coding with durability math), multipart uploads, presigned URLs, storage classes and lifecycle rules, and the metadata-in-DB, bytes-in-object-store pattern.",
      body: `
<p>Photos, videos, backups, logs, ML datasets and static web assets share three traits: they are large, written once and rarely modified, and there are a lot of them. Putting them in a relational database bloats backups, replication and the buffer cache; putting them on a server's local disk makes them disappear with the server. <strong>Object storage</strong> (Amazon S3, Google Cloud Storage, Azure Blob Storage, and self-hosted MinIO or Ceph) is the standard answer: a flat, practically unlimited namespace of immutable blobs accessed over HTTP, designed for extreme durability at a low price per gigabyte.</p>

<h3>Block vs file vs object storage</h3>
<table>
<thead><tr><th>Type</th><th>Abstraction and access</th><th>Strengths</th><th>Typical uses</th></tr></thead>
<tbody>
<tr><td>Block (EBS, SAN, local NVMe)</td><td>Raw fixed-size blocks; mounted by one host, which puts a filesystem or database on top</td><td>Lowest latency (sub-millisecond), random in-place writes</td><td>Database data files, VM boot disks</td></tr>
<tr><td>File (NFS, EFS, SMB)</td><td>Hierarchical directories, POSIX operations, shared by many hosts</td><td>Familiar semantics, shared access, locking</td><td>Shared home directories, legacy apps, CMS uploads</td></tr>
<tr><td>Object (S3, GCS, Azure Blob)</td><td>Bucket + key → immutable object with metadata; HTTP PUT/GET/DELETE</td><td>Near-unlimited scale, high durability, cheap, CDN-friendly</td><td>Media, backups, data lakes, static sites, logs</td></tr>
</tbody>
</table>
<p>Object storage trades features for scale. You cannot modify byte 500 of an object in place; you replace the whole object (or use multipart tricks). There are no real directories: <code>photos/2026/12/a.jpg</code> is one key, and "folders" are just a listing by prefix. First-byte latency is typically tens of milliseconds rather than microseconds, but aggregate throughput is enormous because many requests run in parallel. Since December 2020, S3 provides strong read-after-write consistency for object PUTs (new and overwrite), DELETEs and LIST operations; bucket configuration changes remain eventually consistent.</p>

<h3>Inside an S3-like object store</h3>
<pre class="diagram">
  client ── PUT /bucket/key ──▶ ┌──────────────────────┐
                                │ API front end        │ auth, rate
                                │ (stateless, many)    │ limits, routing
                                └───┬─────────────┬────┘
                    1. where to put │             │ 3. commit metadata
                                    ▼             ▼
                      ┌──────────────────┐   ┌────────────────────────┐
                      │ placement service│   │ metadata service       │
                      │ (cluster map,    │   │ bucket+key → version,  │
                      │  node health)    │   │ size, checksum, chunk  │
                      └──────────────────┘   │ locations (sharded KV) │
                                    │        └────────────────────────┘
                   2. write chunks  ▼
       ┌──────────┐  ┌──────────┐  ┌──────────┐  ┌──────────┐
       │ data node│  │ data node│  │ data node│  │ data node│  ...
       │  (AZ a)  │  │  (AZ b)  │  │  (AZ c)  │  │  (AZ a)  │
       └──────────┘  └──────────┘  └──────────┘  └──────────┘
</pre>
<p class="caption">Metadata and bytes are stored separately: a sharded metadata index and a large fleet of data nodes.</p>
<ul>
<li><strong>Write path</strong>: the front end authenticates the request, the object is split into chunks, each chunk is replicated or erasure-coded across data nodes in different failure domains (racks, availability zones), and only after enough fragments are durable is the metadata entry committed and <code>200 OK</code> returned. Readers never see a half-written object because the metadata pointer is what makes it visible.</li>
<li><strong>Read path</strong>: look up the key in the metadata service, fetch fragments from data nodes, verify checksums, reassemble and stream.</li>
<li><strong>Background work</strong>: scrubbers re-read data and verify checksums to catch silent corruption, repair processes rebuild lost fragments onto healthy disks, and garbage collection removes data for deleted or overwritten objects.</li>
</ul>
<p>The metadata service is the hard part to scale: it holds hundreds of billions to trillions of keys and must support listing by prefix. It is typically a partitioned, replicated key-value store, range-partitioned by bucket and key so prefix listings are efficient. The <em>Distributed key-value store</em> case study designs one.</p>

<h3>Replication vs erasure coding</h3>
<p><strong>Replication</strong> stores full copies, typically 3. Simple, fast reads and repairs, but 200% storage overhead. <strong>Erasure coding</strong> (Reed-Solomon) splits an object into <em>k</em> data fragments and computes <em>m</em> parity fragments; any <em>k</em> of the <em>k + m</em> fragments can reconstruct the object. With RS(10, 4), 14 fragments are spread over 14 disks, any 4 can be lost, and overhead is only 40%.</p>
<div class="callout example">
<p><strong>Worked example: durability math (simplified).</strong> Assume each fragment independently has probability p = 0.001 of being lost before the repair system rebuilds it (illustrative, not a real figure).</p>
<ul>
<li>3-way replication loses the object only if all 3 copies are lost: p<sup>3</sup> = 10<sup>-9</sup>. Storage: 3.0x.</li>
<li>RS(10, 4) loses the object only if 5 or more of 14 fragments are lost: about C(14, 5) × p<sup>5</sup> = 2,002 × 10<sup>-15</sup> ≈ 2 × 10<sup>-12</sup>. Storage: 1.4x.</li>
</ul>
<p>So erasure coding is both about 500 times more durable and over twice as cheap here. Real systems also face correlated failures (a whole rack or zone), which is why fragments are spread across failure domains and repair speed matters as much as redundancy. AWS states S3 Standard is designed for 99.999999999% (11 nines) annual durability: storing 10 million objects, you would expect to lose one about every 10,000 years.</p>
</div>
<p>The costs of erasure coding: CPU for encoding, and reads or repairs that must contact k nodes instead of 1; a degraded read reconstructs data on the fly. Many systems therefore replicate small or hot objects and erasure-code large or cold ones.</p>

<h3>Multipart upload</h3>
<p>Uploading a 20 GB video as one HTTP request is fragile: one network blip near the end and you start over. <strong>Multipart upload</strong> splits it into parts: initiate (get an upload id), upload parts in parallel with retries per part, then complete with the list of part numbers and their ETags, which atomically assembles the object. In S3 parts are 5 MiB to 5 GiB (the last may be smaller), there can be up to 10,000 parts, and an object can be up to about 50 TB (48.8 TiB; raised from 5 TB in December 2025). A single PUT without multipart is limited to 5 GB. With 100 MB parts, a 20 GB file is 200 parts, and 8 parallel streams typically saturate a good connection. Add a lifecycle rule to abort incomplete uploads after a few days, because orphaned parts are billed.</p>

<h3>Presigned URLs: keep bytes off your servers</h3>
<p>Proxying uploads through application servers wastes their bandwidth and memory. Instead, the app server authorizes the request and hands the client a <strong>presigned URL</strong>: a URL that embeds the bucket, key, allowed operation, expiry and a signature computed with the server's credentials. The client uploads directly to the object store.</p>
<pre class="diagram">
 client            app server              object store        worker
   │ 1. POST /uploads  │                         │                │
   ├──────────────────▶│ auth, quota check,      │                │
   │                   │ insert media row        │                │
   │                   │ (status=pending), sign  │                │
   │◀──────────────────┤ 2. {upload_url, key}    │                │
   │ 3. PUT bytes to upload_url (direct)         │                │
   ├────────────────────────────────────────────▶│                │
   │                   │                         │ 4. event:      │
   │                   │                         │ ObjectCreated  │
   │                   │                         ├───────────────▶│
   │                   │ 5. mark ready, store size, thumbnails    │
   │                   │◀─────────────────────────────────────────┤
</pre>
<p class="caption">The app server handles only small control requests; gigabytes flow straight between client and storage.</p>
<pre><code data-lang="python">import uuid
import boto3

s3 = boto3.client("s3")

def create_upload(user_id, content_type):
    # the server chooses the key: clients never pick arbitrary paths
    key = "uploads/" + str(user_id) + "/" + str(uuid.uuid4())
    url = s3.generate_presigned_url(
        "put_object",
        Params={"Bucket": "media-prod", "Key": key,
                "ContentType": content_type},
        ExpiresIn=900,                       # 15 minutes
    )
    # also: INSERT INTO media (key, owner_id, status) VALUES (..., 'pending')
    return {"upload_url": url, "key": key}</code></pre>
<p>Downloads work the same way for private content: a presigned GET URL valid for a few minutes, or for heavy traffic, signed CDN URLs or cookies so a CDN serves the bytes (see <em>CDNs</em> in the Scaling module).</p>

<h3>Storage classes and lifecycle policies</h3>
<table>
<thead><tr><th>Class (S3 names)</th><th>Access pattern</th><th>Retrieval</th><th>Relative storage cost</th></tr></thead>
<tbody>
<tr><td>Standard</td><td>Hot, frequently read</td><td>Milliseconds</td><td>Baseline</td></tr>
<tr><td>Standard-IA / One Zone-IA</td><td>Read less than about monthly</td><td>Milliseconds, per-GB retrieval fee</td><td>About half</td></tr>
<tr><td>Glacier Instant / Flexible Retrieval</td><td>Archives read rarely</td><td>Milliseconds to hours</td><td>Roughly a fifth to a sixth</td></tr>
<tr><td>Glacier Deep Archive</td><td>Compliance archives, read almost never</td><td>Up to about 12 to 48 hours</td><td>Roughly a twentieth</td></tr>
<tr><td>Intelligent-Tiering</td><td>Unknown or changing</td><td>Moves objects automatically</td><td>Small monitoring fee per object</td></tr>
</tbody>
</table>
<p><strong>Lifecycle rules</strong> automate transitions and deletion by age and prefix, for example: move <code>logs/</code> to Standard-IA after 30 days, to Deep Archive after 180, delete after 7 years. Watch minimum storage durations and per-object fees: archiving millions of tiny objects can cost more than it saves.</p>

<h3>Metadata in the database, bytes in the object store</h3>
<p>The standard pattern for user media keeps a row per object in your database, holding everything you query by, and only the bytes in object storage:</p>
<pre><code data-lang="sql">CREATE TABLE media (
  id            BIGINT PRIMARY KEY,
  owner_id      BIGINT NOT NULL,
  object_key    TEXT   NOT NULL UNIQUE,   -- e.g. uploads/42/5f1c...
  content_type  TEXT   NOT NULL,
  size_bytes    BIGINT,
  sha256        TEXT,                     -- dedupe and integrity
  status        TEXT   NOT NULL DEFAULT 'pending',  -- pending, ready, deleted
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX media_owner_time ON media (owner_id, created_at DESC);</code></pre>
<p>Queries such as "this user's last 50 photos" hit the database index; rendering uses the object key to build a CDN URL. A periodic reconciliation job deletes objects whose rows were never marked ready and rows whose objects are missing.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a photo app receives 10 million uploads a day at about 2 MB each after client-side compression: 20 TB/day, about 7.3 PB/year of originals. Storing them as database BLOBs is out of the question. In object storage with erasure coding, raw capacity is about 1.4x that; moving originals older than 90 days to an infrequent-access class roughly halves their cost, while the database holds only about 10 million rows a day of roughly 200 bytes, about 2 GB/day. See the photo-sharing case study for the full design.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> whenever a design involves files, say three things: bytes go to object storage behind a CDN, uploads use presigned URLs (multipart for large files), and the database stores only metadata and the object key. Then mention lifecycle tiering for cost.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> public buckets and guessable keys have caused many large data leaks. Keep buckets private, block public access at the account level, use random keys, and serve private content only via short-lived signed URLs. Also remember request-rate limits per key prefix (S3 documents about 3,500 writes and 5,500 reads per second per prefix), so spread very hot workloads across prefixes.</p>
</div>
`,
      takeaways: [
        "Block storage serves one host with low latency, file storage shares a POSIX tree, and object storage offers a flat, HTTP-accessed, practically unlimited namespace of immutable objects.",
        "S3-like stores separate a sharded metadata service from a fleet of data nodes and commit metadata only after the bytes are durable.",
        "Erasure coding such as RS(10,4) tolerates 4 lost fragments at 1.4x storage, typically more durable and far cheaper than 3x replication.",
        "Use multipart upload for large files and presigned URLs so clients transfer bytes directly to storage, not through app servers.",
        "Storage classes and lifecycle rules move ageing data to cheaper tiers automatically; watch retrieval fees and minimum durations.",
        "Store queryable metadata and the object key in the database, and the bytes in object storage behind a CDN."
      ],
      quiz: [
        {
          q: "Which storage type should hold a PostgreSQL server's data files?",
          options: ["Object storage", "Block storage", "A CDN", "Glacier Deep Archive"],
          answer: 1,
          explain: "Databases need low-latency random in-place writes on a mounted volume, which is block storage. Object storage cannot modify bytes in place."
        },
        {
          q: "With Reed-Solomon RS(10, 4), how many fragments can be lost without losing data, and what is the storage overhead?",
          options: ["1 fragment, 10% overhead", "10 fragments, 400% overhead", "4 fragments, 40% overhead", "4 fragments, 200% overhead"],
          answer: 2,
          explain: "Any 10 of the 14 fragments reconstruct the object, so 4 can be lost; 4 parity fragments on 10 data fragments is 40% overhead, versus 200% for 3-way replication."
        },
        {
          q: "What is the main reason to use presigned URLs for uploads?",
          options: ["They compress files", "They make objects public permanently", "They replace the need for a database", "They let clients upload directly to the object store with a short-lived, scoped permission, keeping large transfers off app servers"],
          answer: 3,
          explain: "The app server authorizes and signs a narrow, expiring permission; the bytes bypass the app tier entirely. Presigned URLs do not make objects public."
        },
        {
          q: "A 30 GB upload keeps failing near the end over a flaky connection. What is the best fix?",
          options: ["Use multipart upload with parallel parts and per-part retries", "Increase the HTTP timeout", "Store the file in the database instead", "Upload through the app server"],
          answer: 0,
          explain: "Multipart upload lets each part be retried independently and uploaded in parallel, so a failure costs one part rather than the whole file."
        }
      ],
      reading: ["System Design Interview Vol. 2 (Alex Xu and Sahn Lam), ch. 9 (S3-like Object Storage)", "Amazon S3 User Guide: multipart upload and presigned URLs", "Erasure Coding in Windows Azure Storage (Huang et al., 2012)"]
    }
  ]
});
