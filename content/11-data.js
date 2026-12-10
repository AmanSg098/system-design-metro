window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "data",
  order: 11,
  title: "Data processing & special structures",
  tagline: "How large systems crunch, store, search and summarise data: batch and stream pipelines, warehouses and lakes, search engines, probabilistic sketches, geospatial indexes, Merkle trees and distributed ID generation.",
  lessons: [
    {
      id: "dat-batch-stream",
      title: "Batch and stream processing",
      minutes: 15,
      level: "Intermediate",
      summary: "How MapReduce, Spark and stream processors like Flink turn huge or never-ending datasets into results, and how event time, windows, watermarks and checkpoints make streaming correct.",
      body: `
<p>Your online request path answers one user at a time: fetch a row, render a page, return in 50 ms. But a business also needs answers about <em>all</em> the data: daily revenue per country, which videos are trending right now, which card transactions look fraudulent in the last five minutes. Scanning terabytes inside a web request is impossible, so we build <strong>data processing</strong> systems that run beside the online system, reading its logs, events and database snapshots. There are two fundamental styles: <strong>batch</strong> processing of a bounded dataset, and <strong>stream</strong> processing of an unbounded one that never ends.</p>

<h3>Bounded versus unbounded data decides the style</h3>
<p>A batch job takes a fixed input (yesterday's 2 TB of click logs), runs to completion and writes an output. If the code had a bug you fix it and re-run the job over the same input: batch is easy to reason about and easy to repeat. A stream job runs forever, consuming events as they arrive (usually from Kafka, see the Kafka lesson in the Messaging module) and emitting results continuously. It gives answers in seconds instead of hours, but must cope with out-of-order events, failures mid-flight and state that grows over time.</p>
<table><thead><tr><th>Dimension</th><th>Batch</th><th>Stream</th></tr></thead><tbody>
<tr><td>Input</td><td>Bounded files or tables</td><td>Unbounded event log</td></tr>
<tr><td>Latency</td><td>Minutes to hours</td><td>Milliseconds to seconds</td></tr>
<tr><td>Throughput per dollar</td><td>Highest (big sequential scans)</td><td>Lower (always-on resources)</td></tr>
<tr><td>Reprocessing</td><td>Re-run the job</td><td>Replay the log from an old offset</td></tr>
<tr><td>Typical tools</td><td>Hadoop MapReduce, Spark, warehouse SQL</td><td>Flink, Kafka Streams, Spark Structured Streaming</td></tr>
<tr><td>Typical uses</td><td>Reports, ML training sets, billing, backfills</td><td>Fraud alerts, live dashboards, anomaly detection</td></tr>
</tbody></table>

<h3>MapReduce: split the work, shuffle by key, combine</h3>
<p>Google's 2004 MapReduce paper made batch processing over thousands of commodity machines routine. The programmer writes two pure functions and the framework handles distribution and failure:</p>
<ul>
<li><strong>Map</strong>: called once per input record, emits zero or more <code>(key, value)</code> pairs.</li>
<li><strong>Shuffle</strong>: the framework partitions pairs by <code>hash(key) mod R</code>, sorts them, and sends every pair with the same key to the same reducer. This is the expensive, network-heavy step.</li>
<li><strong>Reduce</strong>: called once per key with all its values, emits the final result.</li>
</ul>
<pre class="diagram">
 Split            Map output         Shuffle (by key)   Reduce
┌────────────┐   ┌──────────────┐                     ┌──────────────┐
│the cat sat │──→│the,1 cat,1   │──┐                ┌→│cat: 1,1  → 2 │
└────────────┘   │sat,1         │  │  ┌───────────┐ │ │dog: 1    → 1 │
┌────────────┐   ├──────────────┤  ├─→│hash(key)  │─┤ └──────────────┘
│the dog sat │──→│the,1 dog,1   │──┤  │mod R, sort│ │ ┌──────────────┐
└────────────┘   │sat,1         │  │  └───────────┘ └→│sat: 1,1  → 2 │
┌────────────┐   ├──────────────┤  │                  │the: 1,1,1→ 3 │
│the cat     │──→│the,1 cat,1   │──┘                  └──────────────┘
└────────────┘   └──────────────┘
</pre>
<p class="caption">Word count: mappers emit (word, 1), the shuffle groups pairs by word, reducers sum.</p>
<pre><code data-lang="python"># Hadoop-streaming style word count (mapper and reducer are separate scripts)
import sys

def mapper(lines):
    for line in lines:
        for word in line.lower().split():
            yield word, 1                     # emit (key, value)

def reducer(sorted_pairs):
    # the framework guarantees pairs arrive sorted by key
    current, total = None, 0
    for word, count in sorted_pairs:
        if word != current:
            if current is not None:
                yield current, total
            current, total = word, 0
        total += count
    if current is not None:
        yield current, total

# A "combiner" runs the reducer logic on each mapper's local output first,
# turning a million (the, 1) pairs into one (the, 1000000) before the shuffle.
</code></pre>
<p>Three ideas made it work at scale. <strong>Move computation to the data</strong>: input lives in a distributed file system (HDFS) in 128 MB blocks replicated three times, and the scheduler runs each map task on a machine that already holds its block. <strong>Determinism enables fault tolerance</strong>: if a machine dies, its tasks simply run again elsewhere; because map and reduce are side-effect free, re-execution gives the same answer. <strong>Stragglers</strong> are handled by speculatively launching a backup copy of the slowest tasks and taking whichever finishes first.</p>
<div class="callout example"><p><strong>Worked example:</strong> 1 TB of logs in 128 MB blocks is about 8,000 map tasks. On 100 machines with 16 task slots each (1,600 slots) that is just over 5 "waves" of maps. If each task reads its 128 MB at roughly 100 MB/s and does light parsing, a wave takes a few seconds of I/O plus JVM start-up, so the map phase finishes in minutes. The weak point is everything between stages: classic MapReduce writes all intermediate output to local disk and every chained job writes to HDFS, so a 10-step pipeline pays for 10 full disk round trips.</p></div>

<h3>Spark: lazy DAGs kept in memory</h3>
<p>Apache Spark generalises MapReduce to arbitrary graphs of operators and keeps intermediate data in memory where possible. Its original abstraction is the <strong>RDD</strong> (Resilient Distributed Dataset): an immutable, partitioned collection that remembers its <strong>lineage</strong>, the chain of transformations that produced it. If a partition is lost, Spark recomputes just that partition from lineage instead of replicating everything.</p>
<p>Operations are either <strong>transformations</strong> (<code>map</code>, <code>filter</code>, <code>join</code>), which are lazy and only add nodes to a DAG, or <strong>actions</strong> (<code>count</code>, <code>write</code>), which trigger execution. Laziness lets the scheduler see the whole plan: it pipelines narrow transformations (each output partition depends on one input partition) into a single <strong>stage</strong>, and cuts stage boundaries only at <strong>wide</strong> dependencies such as <code>groupBy</code> and <code>join</code> that need a shuffle.</p>
<p>Modern Spark code mostly uses <strong>DataFrames</strong> and SQL. Because a DataFrame has a schema, the Catalyst optimiser can push filters down to the file reader, prune unused columns, reorder joins and pick broadcast joins for small tables; the result usually beats hand-written RDD code.</p>
<pre><code data-lang="python">from pyspark.sql import SparkSession, functions as F

spark = SparkSession.builder.appName("wordcount").getOrCreate()

lines = spark.read.text("s3://logs/2026/12/09/")  # lazy: nothing read
counts = (lines
    .select(F.explode(F.split(F.lower("value"), " ")).alias("word"))
    .groupBy("word").count()                      # wide: shuffle
    .orderBy(F.desc("count")))

# action: the whole DAG executes now
counts.write.parquet("s3://reports/wordcount/2026-12-09/")
</code></pre>

<h3>Stream processing: time is the hard part</h3>
<p>Stream processors such as <strong>Apache Flink</strong>, <strong>Kafka Streams</strong> (a library inside your service, using Kafka for partitioning and state backup) and <strong>Spark Structured Streaming</strong> (micro-batches) consume events continuously. The first subtlety is that every event has two timestamps:</p>
<ul>
<li><strong>Event time</strong>: when it actually happened, stamped by the producer (the phone, the sensor).</li>
<li><strong>Processing time</strong>: when the stream processor sees it.</li>
</ul>
<p>They can differ by seconds (network) or hours (a phone in airplane mode uploads its backlog on landing). If you count "taps per minute" by processing time, a backlog flush produces a fake spike. Correct analytics aggregate by <strong>event time</strong>, which means events arrive <strong>out of order</strong>.</p>

<h4>Windows group an infinite stream into finite chunks</h4>
<pre class="diagram">
 event time →   0s        60s       120s      180s
 Tumbling 60s  [─────────)[─────────)[─────────)      fixed, no overlap
 Sliding 60s   [─────────)
  every 30s         [─────────)
                         [─────────)                  overlapping
 Session        ●●● ●●           ●  ●●●●              gap 30s closes
 (gap = 30s)   [──────────)     [───────────)         a session
</pre>
<p class="caption">Tumbling windows partition time; sliding windows overlap; session windows follow bursts of activity per key.</p>
<ul>
<li><strong>Tumbling</strong>: fixed-size, non-overlapping (page views per minute). Each event is in exactly one window.</li>
<li><strong>Sliding (hopping)</strong>: fixed size with a smaller slide (5-minute average updated every 30 s). Each event lands in size/slide windows, here 10.</li>
<li><strong>Session</strong>: per key, a window that stays open while events keep arriving and closes after an inactivity gap (a user's browsing session ends after 30 minutes idle). Sizes vary.</li>
</ul>

<h4>Watermarks decide when a window is complete</h4>
<p>With out-of-order events, when can the processor emit the result for the 10:00 to 10:01 window? A <strong>watermark</strong> is a marker flowing through the stream that says "no more events with event time earlier than T are expected". A common strategy is bounded out-of-orderness: watermark = largest event time seen minus 5 seconds. When the watermark passes 10:01, the window fires.</p>
<p>The watermark is a heuristic, so some events still arrive after it: <strong>late data</strong>. Options are to drop them, to keep the window state for an <em>allowed lateness</em> period and emit an updated result, or to route them to a side output for a batch correction. A tight watermark lowers latency but increases late data; a loose one is more complete but slower. That latency versus completeness dial is the central design choice of streaming.</p>

<h4>State and checkpoints give exactly-once results</h4>
<p>Windows, joins and deduplication require <strong>state</strong>: counts per key, buffered events. Flink keeps it locally (in memory or embedded RocksDB, partitioned by key alongside the data) so access is fast. To survive crashes, Flink periodically injects <strong>checkpoint barriers</strong> into the sources; when an operator has received the barrier on all its inputs, it snapshots its state to durable storage such as S3 and forwards the barrier. A completed checkpoint is a consistent cut: all state as of particular Kafka offsets. On failure, every operator restores the last checkpoint and the sources rewind to the stored offsets, so each event affects state <strong>exactly once</strong>. Effects on the outside world are only exactly-once if the sink is transactional or idempotent (see the idempotency and delivery semantics lesson in Distributed systems).</p>

<h3>Lambda versus Kappa architecture</h3>
<pre class="diagram">
 LAMBDA
           ┌─→ Batch layer (Spark, nightly, complete) ──┐
 events ───┤                                            ├─→ Serving
           └─→ Speed layer (Flink, seconds, approx.) ───┘   (merge)

 KAPPA
 events ─→ Kafka (long retention) ─→ stream job v1 ─→ serving table v1
                   │
                   └─ reprocess: job v2 reads from offset 0 ─→ table v2
                      (switch readers to v2 once it has caught up)
</pre>
<p class="caption">Lambda runs two code paths and merges them; Kappa uses one streaming path and replays the log to reprocess.</p>
<table><thead><tr><th></th><th>Lambda</th><th>Kappa</th></tr></thead><tbody>
<tr><td>Code paths</td><td>Two (batch + speed), must agree</td><td>One streaming job</td></tr>
<tr><td>Reprocessing</td><td>Batch recomputes everything nightly</td><td>Replay retained log into a new job version</td></tr>
<tr><td>Strength</td><td>Batch layer corrects streaming errors</td><td>Simplicity, one set of semantics</td></tr>
<tr><td>Weakness</td><td>Duplicate logic drifts apart</td><td>Needs long log retention and a capable stream engine</td></tr>
</tbody></table>
<p>Lambda (named by Nathan Marz) emerged when stream engines were approximate. Kappa (proposed by Jay Kreps) argues that a stream processor with exactly-once state and a replayable log makes the batch layer redundant. Many teams today run a pragmatic mix: streaming for fresh numbers, and periodic batch recomputation from the lake for billing-grade totals (see the ad click aggregation case study).</p>

<div class="callout tip"><p><strong>Interview tip:</strong> When a design needs aggregates, say explicitly which you choose and why: "dashboards refresh every few seconds, so a Flink job with 1-minute tumbling windows on event time, 10-second watermark delay, late events to a side output, and a daily batch job to reconcile". Mentioning event time and late data unprompted is a strong senior signal.</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Hot keys. A shuffle sends every event for a key to one task, so one celebrity user or one "null" country can make a single reducer or Flink subtask run 100 times longer than the rest. Mitigate with combiners or pre-aggregation, salting the key (append a random suffix, aggregate twice), or filtering junk keys early.</p></div>
`,
      takeaways: [
        "Batch processes bounded data with high throughput and easy re-runs; streaming processes unbounded data with low latency but harder correctness.",
        "MapReduce is map, shuffle by key, reduce; determinism lets failed tasks simply re-run, and combiners shrink the expensive shuffle.",
        "Spark builds a lazy DAG of transformations, pipelines narrow steps into stages, shuffles only at wide dependencies and recovers lost partitions from lineage.",
        "Streaming aggregates should use event time; watermarks decide when a window is complete and late data is dropped, updated or side-output.",
        "Checkpoint barriers snapshot operator state together with source offsets, giving exactly-once state; external effects need idempotent or transactional sinks.",
        "Lambda runs batch and speed layers in parallel; Kappa uses one streaming path and replays the log to reprocess."
      ],
      quiz: [
        {
          q: "A mobile game counts taps per minute by processing time. After a regional network outage ends, the chart shows a huge spike. What is the best fix?",
          options: ["Increase the number of Kafka partitions", "Aggregate by event time with a watermark and handle late events", "Switch from tumbling to session windows", "Add a combiner to the job"],
          answer: 1,
          explain: "The spike is a backlog of old events arriving at once. Grouping by event time places each tap in the minute it happened; more partitions or combiners only change speed, not correctness."
        },
        {
          q: "In Spark, which operation creates a new stage boundary in the DAG?",
          options: ["filter", "map", "select of two columns", "groupBy followed by an aggregation"],
          answer: 3,
          explain: "groupBy is a wide dependency that requires shuffling data across partitions, so Spark cuts a stage there. filter, map and select are narrow and get pipelined in one stage."
        },
        {
          q: "Why can MapReduce recover from a dead worker simply by re-running its tasks elsewhere?",
          options: ["Map and reduce functions are deterministic and side-effect free", "HDFS stores every intermediate result in triplicate", "The master keeps all data in memory", "Reducers acknowledge each record with two-phase commit"],
          answer: 0,
          explain: "Because tasks are pure functions of their input, re-executing gives the same output. Intermediate map output is actually on local disk, not replicated in HDFS."
        },
        {
          q: "Which statement about watermarks is correct?",
          options: ["They guarantee no event will ever arrive late", "They are timestamps of processing time used to trigger checkpoints", "A more lenient watermark increases completeness but delays results", "They are only needed for tumbling windows"],
          answer: 2,
          explain: "A watermark is a heuristic about event-time progress. Waiting longer catches more stragglers at the cost of latency; it never guarantees zero late data, and every event-time window type needs it."
        },
        {
          q: "What is the main criticism of the Lambda architecture that Kappa addresses?",
          options: ["Batch jobs cannot read from object storage", "Two separate code paths must implement the same logic and tend to diverge", "Stream processors cannot hold state", "It cannot produce low-latency results"],
          answer: 1,
          explain: "Lambda does give low latency through its speed layer; the pain is maintaining the same business logic twice. Kappa keeps one streaming path and replays the log for reprocessing."
        }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 10 (Batch Processing) and ch. 11 (Stream Processing)",
        "Dean and Ghemawat, MapReduce: Simplified Data Processing on Large Clusters (2004)",
        "Akidau et al., The Dataflow Model (2015) and the book Streaming Systems",
        "Zaharia et al., Resilient Distributed Datasets (2012)"
      ]
    },
    {
      id: "dat-warehouse-lake",
      title: "Data warehouses, lakes and lakehouses",
      minutes: 14,
      level: "Intermediate",
      summary: "Why analytics needs different storage from your production database: columnar formats, star schemas, ETL versus ELT, warehouses, data lakes, lakehouse table formats, orchestration and data quality.",
      body: `
<p>Ask your production Postgres "what was revenue per product category per week for the last two years?" and you will scan hundreds of millions of rows, thrash the buffer cache and slow down checkout for real customers. Production databases are tuned for many small transactions; analytics needs a few enormous scans. So companies copy data out of operational systems into a separate analytical store, reshape it for questions, and point dashboards, analysts and ML pipelines at that copy. This lesson covers how that store is built and why it is so much faster for analytics.</p>

<h3>OLTP and OLAP are opposite workloads</h3>
<table><thead><tr><th>Aspect</th><th>OLTP (operational)</th><th>OLAP (analytical)</th></tr></thead><tbody>
<tr><td>Typical query</td><td>Fetch or update one order by id</td><td>Aggregate millions of orders by month and region</td></tr>
<tr><td>Rows touched</td><td>A handful, via an index</td><td>Millions to billions, via scans</td></tr>
<tr><td>Columns touched</td><td>Most columns of a row</td><td>A few columns of a wide table</td></tr>
<tr><td>Writes</td><td>Many small, concurrent transactions</td><td>Bulk loads, append-mostly</td></tr>
<tr><td>Users</td><td>End users via the app, thousands of QPS</td><td>Analysts, dashboards, jobs, tens of QPS</td></tr>
<tr><td>Storage layout</td><td>Row-oriented (B-tree pages)</td><td>Column-oriented, compressed</td></tr>
<tr><td>Examples</td><td>PostgreSQL, MySQL, DynamoDB</td><td>Snowflake, BigQuery, Redshift, ClickHouse</td></tr>
</tbody></table>

<h3>Columnar storage reads only what the query needs</h3>
<p>A row store keeps all columns of a row together on a page, which is perfect for "load order 42". A <strong>column store</strong> keeps each column in its own contiguous chunks. A query that touches 3 of 100 columns reads roughly 3% of the bytes. Columns also compress far better because neighbouring values are similar:</p>
<ul>
<li><strong>Dictionary encoding</strong>: a <code>country</code> column with 200 distinct strings becomes 1-byte codes plus a small dictionary.</li>
<li><strong>Run-length encoding</strong>: sorted data such as <code>date</code> becomes "2026-12-09 × 4,000,000".</li>
<li><strong>Delta and bit-packing</strong>: increasing timestamps store small differences in a few bits each.</li>
<li><strong>Zone maps</strong>: each chunk records min and max per column, so a filter <code>date &gt;= '2026-11-01'</code> skips chunks whose max date is earlier without reading them.</li>
</ul>
<p>Engines then process a column chunk as a tight array (<strong>vectorised execution</strong>), applying the same operation to thousands of values with SIMD instructions instead of interpreting one row at a time.</p>
<pre class="diagram">
 Row store (one page)              Column store (one chunk per column)
┌─────────────────────────────┐    ┌────────┐ ┌────────┐ ┌────────┐
│ 1 | 2026-12-01 | IN | 499 ..│    │id      │ │date    │ │amount  │
│ 2 | 2026-12-01 | US | 120 ..│    │1 2 3 4 │ │12-01 ×3│ │499 120 │
│ 3 | 2026-12-01 | IN |  80 ..│    │...     │ │12-02 ×1│ │80 15 ..│
│ 4 | 2026-12-02 | DE |  15 ..│    └────────┘ └────────┘ └────────┘
└─────────────────────────────┘     read only the columns you need
  read all 100 columns per row
</pre>
<p class="caption">The same rows stored by row and by column; the column layout lets SUM(amount) skip 97 other columns.</p>
<div class="callout example"><p><strong>Worked example:</strong> an <code>orders</code> table has 3 billion rows and 100 columns averaging 8 bytes, about 2.4 TB. Query: total <code>amount</code> per <code>country</code> for last month.</p>
<ul>
<li>Row store full scan: 2.4 TB. At an optimistic 1 GB/s that is 40 minutes.</li>
<li>Column store, 3 columns (<code>date</code>, <code>country</code>, <code>amount</code>): 3 × 8 B × 3 B rows = 72 GB.</li>
<li>Compression of about 5x on these columns: roughly 14 GB.</li>
<li>Partition pruning or zone maps keep one month out of 36: roughly 400 MB.</li>
</ul>
<p>From 2.4 TB to about 0.4 GB is a 6,000x reduction in bytes read; spread across a cluster this returns in seconds. On BigQuery, which bills on-demand queries by the logical (uncompressed) bytes of the columns and partitions scanned, column and partition pruning cut the bill too (here from 2.4 TB to about 2 GB), though compression does not.</p></div>

<h3>Model for questions: star and snowflake schemas</h3>
<p>Warehouses are usually modelled dimensionally (Ralph Kimball's approach). A <strong>fact table</strong> records events or measurements at a chosen <strong>grain</strong> ("one row per order line") with numeric measures and foreign keys. <strong>Dimension tables</strong> describe the who, what, where and when with descriptive attributes used to filter and group.</p>
<pre class="diagram">
              ┌──────────────┐
              │ dim_date     │
              │ date_key, day│
              │ month, year  │
              └──────┬───────┘
┌─────────────┐ ┌────┴─────────────┐ ┌──────────────┐
│ dim_product │ │ fact_order_line  │ │ dim_store    │
│ product_key ├─┤ date_key         ├─┤ store_key    │
│ name, brand │ │ product_key      │ │ city, region │
│ category    │ │ store_key        │ └──────────────┘
└─────────────┘ │ customer_key     │ ┌──────────────┐
                │ quantity, amount ├─┤ dim_customer │
                └──────────────────┘ │ segment, ... │
                                     └──────────────┘
</pre>
<p class="caption">A star schema: one large fact table surrounded by small, denormalised dimension tables.</p>
<p>In a <strong>star schema</strong> dimensions are denormalised (category name sits directly in <code>dim_product</code>), so most queries need one join per dimension. A <strong>snowflake schema</strong> normalises dimensions further (<code>dim_product</code> points to <code>dim_category</code>), saving a little space at the cost of more joins; with columnar compression the space saving rarely matters, so star is the common default. Dimensions that change over time (a customer moves city) use <strong>slowly changing dimension type 2</strong>: a new row with validity dates, so old facts still join to the old city.</p>
<pre><code data-lang="sql">SELECT d.year, d.month, p.category, SUM(f.amount) AS revenue
FROM fact_order_line f
JOIN dim_date d    ON f.date_key = d.date_key
JOIN dim_product p ON f.product_key = p.product_key
WHERE d.year = 2026
GROUP BY d.year, d.month, p.category
ORDER BY revenue DESC;
</code></pre>

<h3>ETL versus ELT</h3>
<p>Classic <strong>ETL</strong> (extract, transform, load) transforms data on a separate server before loading the clean result into an expensive, capacity-limited warehouse. Cloud warehouses separated cheap storage from elastic compute, so the modern default is <strong>ELT</strong>: load raw data first, then transform it inside the warehouse with SQL, typically managed by a tool like dbt that versions models in git and runs tests.</p>
<table><thead><tr><th></th><th>ETL</th><th>ELT</th></tr></thead><tbody>
<tr><td>Where transforms run</td><td>External engine (Spark, Informatica)</td><td>Inside the warehouse (SQL, dbt)</td></tr>
<tr><td>Raw data kept?</td><td>Often not</td><td>Yes, so you can re-transform later</td></tr>
<tr><td>Good for</td><td>Heavy non-SQL processing, PII removal before load</td><td>Fast iteration by analysts, auditability</td></tr>
<tr><td>Risk</td><td>Slow change cycles</td><td>Warehouse bill grows with careless SQL</td></tr>
</tbody></table>
<p>Extraction itself is best done with change data capture from the database log rather than nightly full dumps (see the outbox and CDC lesson in Messaging).</p>

<h3>Warehouse, lake, lakehouse</h3>
<p><strong>Data warehouses</strong> are managed MPP (massively parallel processing) SQL engines. <strong>Snowflake</strong> stores micro-partitioned columnar data in object storage and lets you start independent "virtual warehouses" (compute clusters) against it, so the finance team's heavy job does not slow the dashboards. <strong>BigQuery</strong> is serverless: you never size a cluster, and pay per bytes scanned or for reserved slots. <strong>Redshift</strong> began as a provisioned cluster of nodes; its RA3 nodes and serverless mode now also separate storage from compute.</p>
<p>A <strong>data lake</strong> is cheaper and more open: files in object storage (S3, GCS, ADLS), usually in <strong>Parquet</strong> or ORC columnar formats, partitioned by path such as <code>s3://lake/events/dt=2026-12-09/</code>, and queried by any engine (Spark, Trino, Athena). It applies <strong>schema-on-read</strong>, holds semi-structured and ML data, and costs a few cents per GB-month. The weakness: plain files have no transactions. A job that crashes halfway leaves partial files, concurrent writers clobber each other, and without discipline the lake becomes a "data swamp" nobody trusts.</p>
<p>The <strong>lakehouse</strong> adds a <strong>table format</strong> on top of the lake files: <strong>Delta Lake</strong>, <strong>Apache Iceberg</strong> or <strong>Apache Hudi</strong>. A metadata layer (a transaction log or snapshot manifests) records exactly which Parquet files make up each table version. Commits are atomic swaps of that metadata, which gives ACID transactions, <strong>time travel</strong> (query the table as of yesterday), schema evolution, row-level updates and deletes (needed for GDPR erasure), and file-level statistics for pruning. Warehouses like Snowflake and BigQuery can now read Iceberg tables directly, blurring the line.</p>
<pre class="diagram">
 Sources          Bronze (raw)       Silver (clean)      Gold (marts)
┌──────────┐ CDC ┌──────────────┐   ┌──────────────┐   ┌─────────────┐
│ OLTP DBs │────→│ raw events,  │──→│ deduplicated,│──→│ star schema │
│ Kafka    │────→│ as received, │   │ typed, joined│   │ aggregates  │
│ SaaS APIs│────→│ append-only  │   │ conformed    │   │ BI / ML     │
└──────────┘     └──────────────┘   └──────────────┘   └─────────────┘
                 Parquet + Iceberg/Delta on object storage
</pre>
<p class="caption">The common "medallion" layering in a lakehouse: raw, cleaned, then business-ready tables.</p>

<h3>Orchestration and data quality keep pipelines trustworthy</h3>
<p>Pipelines are DAGs of dependent tasks: load raw orders, then build the silver table, then refresh the revenue mart. An orchestrator such as <strong>Apache Airflow</strong> (or Dagster, Prefect) schedules them, retries failures, tracks history and supports <strong>backfills</strong>: re-running a date range after a bug fix. This only works if every task is <strong>idempotent</strong>, typically by overwriting one date partition rather than appending.</p>
<pre><code data-lang="python">from datetime import datetime
from airflow.sdk import DAG                                  # Airflow 3
from airflow.providers.standard.operators.bash import BashOperator

with DAG("daily_revenue", start_date=datetime(2026, 1, 1),
         schedule="0 2 * * *", catchup=True,
         default_args={"retries": 3}) as dag:
    extract = BashOperator(task_id="load_orders",
        bash_command="load_orders.sh --date {{ ds }}")      # one partition
    transform = BashOperator(task_id="dbt_run",
        bash_command="dbt run --select revenue --vars 'day: {{ ds }}'")
    check = BashOperator(task_id="dbt_test",
        bash_command="dbt test --select revenue")
    extract &gt;&gt; transform &gt;&gt; check      # task dependencies
</code></pre>
<p>Data quality failures are silent: the dashboard still renders, just with wrong numbers. Treat data like code and test it: <strong>freshness</strong> (did today's partition arrive?), <strong>volume</strong> (row count within 20% of last week?), <strong>schema</strong> (did a column disappear?), <strong>validity</strong> (no null order ids, amounts non-negative), <strong>uniqueness</strong> and <strong>referential integrity</strong>. Tools include dbt tests and Great Expectations; on failure, block downstream tasks instead of publishing bad data. Many organisations also adopt <strong>data contracts</strong>: the producing team owns a versioned schema for the events it emits, so a renamed column breaks their CI rather than the CFO's report.</p>

<div class="callout tip"><p><strong>Interview tip:</strong> When a design has analytics requirements, separate them explicitly: "the OLTP database serves the app; CDC streams changes into the lake as Iceberg tables; nightly dbt models build a star schema for BI". Never propose running heavy reports against the primary, and if you must, at least use a read replica.</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> The small-files problem. A streaming job writing a new Parquet file every few seconds per partition produces millions of tiny files; query planning then spends longer listing and opening files than reading data. Aim for files of roughly 128 MB to 1 GB and run periodic compaction (Delta OPTIMIZE, Iceberg rewrite_data_files).</p></div>
`,
      takeaways: [
        "OLTP serves many small indexed transactions; OLAP runs few huge scans over a few columns, so they need different storage.",
        "Columnar storage plus compression, zone maps and partition pruning can cut bytes scanned by thousands of times for analytic queries.",
        "Star schemas put measures in a fact table at a declared grain and descriptive attributes in denormalised dimension tables.",
        "Cloud warehouses made ELT the default: load raw data, transform in SQL with tested, version-controlled models.",
        "A lakehouse table format (Iceberg, Delta, Hudi) adds ACID commits, time travel and deletes to Parquet files on object storage.",
        "Orchestrated tasks must be idempotent partition overwrites, and data quality checks should block bad data from reaching dashboards."
      ],
      quiz: [
        {
          q: "A query sums one numeric column over a 100-column table with 1 billion rows. Why is a columnar warehouse dramatically faster than a row-store database here?",
          options: ["It keeps the whole table in RAM", "It reads only the needed column, which also compresses well", "It uses B-tree indexes on every column", "It caches query results by default"],
          answer: 1,
          explain: "The column store reads about 1% of the bytes and those bytes compress well. B-tree indexes do not help a full aggregation, and result caching only helps repeated identical queries."
        },
        {
          q: "What does a lakehouse table format such as Apache Iceberg add on top of plain Parquet files in S3?",
          options: ["A faster compression codec", "A row-oriented storage layout", "Transactional metadata that defines table versions, enabling atomic commits and time travel", "An in-memory cache layer"],
          answer: 2,
          explain: "Iceberg and Delta keep metadata listing exactly which files form each snapshot, so commits are atomic metadata swaps. The data stays in Parquet."
        },
        {
          q: "In a star schema for an online store, which column most naturally belongs in the fact table?",
          options: ["Order line amount", "Product brand name", "Customer city", "Month name"],
          answer: 0,
          explain: "Facts hold numeric measures at the declared grain plus foreign keys. Brand, city and month name are descriptive attributes that belong in dimension tables."
        },
        {
          q: "A backfill re-runs a daily Airflow task for 30 past dates and the revenue table ends up with doubled numbers for those dates. What design rule was broken?",
          options: ["Tasks should use ELT instead of ETL", "DAGs must not have more than one dependency", "Backfills must run in parallel", "Tasks must be idempotent, for example by overwriting the date partition rather than appending"],
          answer: 3,
          explain: "Appending on re-run duplicates data. Writing each run as an overwrite of its own partition makes re-running safe, which is what backfills rely on."
        }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 3 (column-oriented storage, data warehousing)",
        "Ralph Kimball and Margy Ross, The Data Warehouse Toolkit",
        "Armbrust et al., Delta Lake: High-Performance ACID Table Storage over Cloud Object Stores (2020)",
        "Joe Reis and Matt Housley, Fundamentals of Data Engineering"
      ]
    },
    {
      id: "dat-search",
      title: "Full-text search and search engines",
      minutes: 15,
      level: "Intermediate",
      summary: "How search engines like Elasticsearch turn text into inverted indexes, rank results with TF-IDF and BM25, scale with shards and replicas, stay in sync with the primary database, and extend to vector search.",
      body: `
<p>A user types "running shoes for women" into your store. <code>SELECT * FROM products WHERE description LIKE '%running shoes%'</code> fails on every count: the leading wildcard forces a full table scan, it misses "Shoe" and "Runner", it cannot match words in a different order, and it returns results in arbitrary order rather than by relevance. Full-text search engines solve all four problems with one central data structure, the <strong>inverted index</strong>, plus a scoring model that ranks matches. Nearly every product with a search box (e-commerce, logs, documentation, messaging) relies on this.</p>

<h3>Analysis turns text into terms</h3>
<p>Before anything is indexed, text passes through an <strong>analyzer</strong>, a pipeline of three stages:</p>
<ol>
<li><strong>Character filters</strong>: strip HTML, normalise Unicode, map "&amp;" to "and".</li>
<li><strong>Tokenizer</strong>: split into tokens, for example on whitespace and punctuation. Languages without spaces such as Chinese or Japanese need dictionary or n-gram tokenizers.</li>
<li><strong>Token filters</strong>: lowercase, remove stop words ("the", "for"), <strong>stem</strong> ("running" to "run", "shoes" to "shoe"), fold accents ("café" to "cafe"), add synonyms ("sneaker" for "shoe").</li>
</ol>
<p>The same analyzer must run on the query at search time, otherwise the indexed term "run" will never match the query term "Running". Most relevance bugs are analyzer mismatches.</p>

<h3>The inverted index, built step by step</h3>
<p>An inverted index maps each <strong>term</strong> to a <strong>posting list</strong>: the sorted list of document ids containing it, usually with term frequency and positions. Take three products:</p>
<ul>
<li>Doc 1: "Women's running shoes"</li>
<li>Doc 2: "Trail running jacket"</li>
<li>Doc 3: "Running shoes and running socks"</li>
</ul>
<p>After lowercasing, stop-word removal and stemming, the tokens are: doc 1 = [women, run, shoe]; doc 2 = [trail, run, jacket]; doc 3 = [run, shoe, run, sock] (positions keep a gap where "and" was removed). Inverting gives:</p>
<pre class="diagram">
 Term dictionary        Posting lists  (docId : termFreq : positions)
┌────────┐
│ jacket │──→ [ 2:1:[2] ]
│ run    │──→ [ 1:1:[1],  2:1:[1],  3:2:[0,3] ]
│ shoe   │──→ [ 1:1:[2],  3:1:[1] ]
│ sock   │──→ [ 3:1:[4] ]
│ trail  │──→ [ 2:1:[0] ]
│ women  │──→ [ 1:1:[0] ]
└────────┘
 query "running shoes" → terms [run, shoe]
 AND = intersect [1,2,3] ∩ [1,3] = [1,3]
</pre>
<p class="caption">Each term points to the documents that contain it; a query intersects or unions posting lists.</p>
<p>The term dictionary is sorted (Lucene stores it in a compact finite-state transducer) so lookups and prefix scans are fast. Posting lists are sorted by doc id, which enables two key tricks: <strong>intersection</strong> by walking lists in step, skipping ahead with skip pointers, and <strong>compression</strong> by storing gaps between ids (1, 3, 7, 12 becomes 1, 2, 4, 5) in a few bits each. Positions enable <strong>phrase queries</strong>: "running shoes" as a phrase matches only where <code>shoe</code> appears at position <code>run + 1</code>, which is true in docs 1 and 3.</p>

<h3>Ranking: TF-IDF and BM25</h3>
<p>Matching is half the job; ranking decides whether users find what they want. The classic intuition, <strong>TF-IDF</strong>, multiplies two factors:</p>
<ul>
<li><strong>Term frequency (TF)</strong>: a document mentioning "shoe" five times is probably more about shoes than one mentioning it once.</li>
<li><strong>Inverse document frequency (IDF)</strong>: <code>log(N / df)</code>, where df is the number of documents containing the term. If "run" is in 90% of a sports catalogue it carries little signal; "gore-tex" in 0.1% carries a lot.</li>
</ul>
<p><strong>BM25</strong>, the default in Lucene, Elasticsearch and OpenSearch, refines this in two ways. TF <strong>saturates</strong>: the score grows with term frequency but flattens out (controlled by <code>k1</code>, default 1.2), so repeating a keyword 50 times does not win. And it normalises for <strong>document length</strong> (controlled by <code>b</code>, default 0.75): a match in a 10-word title counts more than in a 5,000-word page.</p>
<pre><code data-lang="text">score(D, Q) = sum over terms t in Q of
    IDF(t) * tf(t,D) * (k1 + 1)
             ------------------------------------------------
             tf(t,D) + k1 * (1 - b + b * len(D) / avgLen)
</code></pre>

<h3>Elasticsearch architecture: shards, replicas, segments</h3>
<p>Elasticsearch (and its fork OpenSearch) wraps the Lucene library in a distributed system. An <strong>index</strong> (roughly a table) is split into a fixed number of <strong>primary shards</strong>, each a complete Lucene index. Each primary has zero or more <strong>replica shards</strong> on other nodes, used for failover and to serve reads. Documents are routed by <code>hash(_id) mod number_of_primary_shards</code>, which is why the primary shard count cannot change without reindexing or a split operation.</p>
<pre class="diagram">
              search "running shoes"
                       │
                ┌──────▼──────┐  coordinator: scatter, then gather
                │ coordinator │  top-k from each shard, merge, fetch
                └──┬───┬───┬──┘
        ┌──────────┘   │   └──────────┐
 ┌──────▼──────┐ ┌─────▼───────┐ ┌────▼────────┐
 │ Node A      │ │ Node B      │ │ Node C      │
 │ P0   R1     │ │ P1   R2     │ │ P2   R0     │
 └─────────────┘ └─────────────┘ └─────────────┘
  P = primary shard, R = replica; each shard is a Lucene index
</pre>
<p class="caption">An index with 3 primaries and 1 replica each; a query fans out to one copy of every shard.</p>
<p>A search runs in two phases: <strong>query</strong> (each shard returns ids and scores of its local top k) and <strong>fetch</strong> (the coordinator merges and fetches the winning documents). Deep pagination is expensive because page 1,000 of 10 results forces every shard to return 10,000 candidates; use <code>search_after</code> cursors instead.</p>
<p>Inside a shard, Lucene writes immutable <strong>segments</strong>. New documents go to an in-memory buffer and a <strong>translog</strong> (write-ahead log for durability). Every <strong>refresh</strong>, by default 1 second, the buffer becomes a new searchable segment: hence <strong>near-real-time</strong> search, where a document is searchable about a second after indexing, not instantly. Background <strong>merges</strong> combine small segments into larger ones and purge deleted documents; an update is really a delete plus a re-insert. For heavy bulk loads, raising the refresh interval to 30 s or more greatly increases indexing throughput.</p>
<div class="callout example"><p><strong>Worked example:</strong> a catalogue of 50 million products at about 2 KB each is roughly 100 GB of source, and often a similar size again once indexed. A common guideline is shards of about 10 to 50 GB, so 5 primary shards of around 20 to 40 GB, each with 1 replica, spread across 3 to 5 nodes. At 2,000 queries per second, each query touches 5 shards, so the cluster serves about 10,000 shard-queries per second; adding replicas (and nodes) scales read throughput, while primaries fix write and data parallelism.</p></div>

<h3>Keeping search in sync with the primary database</h3>
<p>The search index is a <strong>derived view</strong>; the system of record stays in your database. The tempting approach is <strong>dual writes</strong>: the app writes Postgres and then Elasticsearch. It breaks when the second write fails (index silently missing data) or when two concurrent updates reach the two stores in different orders. The robust pattern is <strong>change data capture</strong>: a connector such as Debezium tails the database's write-ahead log, publishes row changes to Kafka, and an indexer consumes them and upserts into Elasticsearch (see the outbox and CDC lesson in Messaging).</p>
<ul>
<li>Use the row's version or log position as an <strong>external version</strong> so a delayed old event cannot overwrite a newer document.</li>
<li>Partition the Kafka topic by primary key so changes to one row stay ordered.</li>
<li>For mapping changes, build a new index from a snapshot plus the CDC stream, then atomically switch an <strong>alias</strong> from <code>products_v7</code> to <code>products_v8</code>: zero-downtime reindexing.</li>
</ul>

<h3>Relevance tuning is a product discipline</h3>
<p>BM25 alone rarely produces the ranking a business wants. Common levers: <strong>field boosts</strong> (a match in the title is worth three times one in the description), <strong>function scores</strong> that blend text relevance with popularity, rating, stock or recency decay, <strong>synonyms</strong> and spelling correction (fuzzy matching by edit distance), and finally <strong>learning to rank</strong>, which trains a model on click and purchase logs to re-rank the top results. Measure changes offline with judged queries (NDCG, precision at k) and online with A/B tests on click-through and conversion; never tune by eyeballing a few queries.</p>
<pre><code data-lang="json">{
  "query": {
    "function_score": {
      "query": { "multi_match": {
        "query": "running shoes",
        "fields": ["title^3", "brand^2", "description"] } },
      "functions": [
        { "field_value_factor": { "field": "sales_30d",
                                  "modifier": "log1p" } },
        { "gauss": { "listed_at": { "scale": "30d" } } }
      ],
      "boost_mode": "multiply"
    }
  },
  "size": 20
}
</code></pre>
<p><strong>Typeahead</strong> is a different problem: it matches prefixes of a few characters on every keystroke with a latency budget of tens of milliseconds, usually ranked by query popularity rather than BM25. It uses edge n-grams, completion suggesters or precomputed tries; see the typeahead case study.</p>

<h3>Vector search and embeddings</h3>
<p>Keyword search fails when users and documents use different words: "cheap flight" versus "budget airfare". An <strong>embedding model</strong> maps text (or images) to a dense vector, say 768 floats, such that semantically similar items are close by cosine similarity. Search becomes "find the k nearest vectors". Exact search compares the query to every vector: at 100 million vectors of 768 dimensions that is about 77 billion multiply-adds per query. Real systems use <strong>approximate nearest neighbour (ANN)</strong> indexes that trade a little recall for orders of magnitude less work. The most popular is <strong>HNSW</strong> (Hierarchical Navigable Small World), a layered proximity graph: search starts at a sparse top layer, greedily walks toward the query, and descends into denser layers, visiting a few thousand nodes instead of millions. Elasticsearch, OpenSearch, pgvector and dedicated vector databases all offer HNSW. Production systems often run <strong>hybrid search</strong>: BM25 and vector results merged (for example by reciprocal rank fusion), because exact keywords such as SKUs and names still matter.</p>
<table><thead><tr><th>Approach</th><th>Strength</th><th>Weakness</th></tr></thead><tbody>
<tr><td>SQL LIKE / trigram index</td><td>No new system, fine for small tables</td><td>No relevance ranking, weak linguistics</td></tr>
<tr><td>Inverted index + BM25</td><td>Exact terms, phrases, filters, facets</td><td>Misses synonyms and paraphrases</td></tr>
<tr><td>Vector ANN (HNSW)</td><td>Semantic similarity, multimodal</td><td>Approximate, memory heavy, poor at exact IDs</td></tr>
<tr><td>Hybrid</td><td>Best overall relevance</td><td>Two indexes, fusion tuning</td></tr>
</tbody></table>

<div class="callout tip"><p><strong>Interview tip:</strong> Say "Elasticsearch is a secondary index fed by CDC, not the source of truth", mention near-real-time refresh (about 1 s staleness) as an accepted trade-off, and size shards explicitly. Interviewers often probe the dual-write problem.</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Over-sharding. Thousands of tiny shards each carry memory and coordination overhead, and every query fans out to all of them. Start with few primaries sized for expected data, use time-based indices with rollover for logs, and add replicas, not primaries, to scale reads.</p></div>
`,
      takeaways: [
        "An analyzer tokenises, lowercases, removes stop words and stems; the same analysis must apply to documents and queries.",
        "An inverted index maps each term to a sorted, compressed posting list of doc ids, frequencies and positions; queries intersect or union lists.",
        "BM25 improves TF-IDF with term-frequency saturation and document-length normalisation and is the Lucene default.",
        "Elasticsearch splits an index into primary shards with replicas; queries scatter-gather, and a 1 s refresh makes search near-real-time.",
        "Keep search in sync via CDC with external versions and alias swaps for reindexing, not via dual writes.",
        "Vector search uses embeddings and ANN indexes like HNSW; hybrid keyword plus vector search usually ranks best."
      ],
      quiz: [
        {
          q: "Documents were indexed with a stemming analyzer, but queries are run with a plain keyword analyzer. What is the most likely symptom?",
          options: ["Indexing becomes much slower", "Queries like Running fail to match documents containing running", "Shards become unbalanced", "Results are returned in random order"],
          answer: 1,
          explain: "The index holds the stemmed lowercase term run while the query searches for the literal term Running, so they never match. Analyzer mismatch is a classic relevance bug."
        },
        {
          q: "Why does a newly indexed Elasticsearch document typically become searchable after about one second rather than immediately?",
          options: ["Replication to replicas takes one second", "The translog is fsynced once per second", "New documents become searchable only when the in-memory buffer is refreshed into a new segment", "The coordinator caches queries for one second"],
          answer: 2,
          explain: "Refresh, by default every second, turns the buffer into a searchable Lucene segment. The translog provides durability, not visibility."
        },
        {
          q: "Which BM25 property stops a product description that repeats running 40 times from dominating the results?",
          options: ["Term-frequency saturation controlled by k1", "Inverse document frequency", "Stop-word removal", "Positional indexing"],
          answer: 0,
          explain: "BM25's TF component flattens as frequency grows, so extra repetitions add little. IDF weights rare terms but does not limit repetition within one document."
        },
        {
          q: "Your service writes to PostgreSQL and then to Elasticsearch in the same request handler. What is the main risk?",
          options: ["PostgreSQL cannot handle the extra latency", "Elasticsearch cannot accept single-document writes", "The two stores can diverge when one write fails or concurrent updates arrive in different orders", "Shard routing will break"],
          answer: 2,
          explain: "Dual writes have no atomicity or ordering guarantee across stores. CDC from the database log with versioned upserts keeps the index eventually consistent."
        },
        {
          q: "What does HNSW provide for vector search?",
          options: ["Exact nearest neighbours in constant time", "Lossless compression of embeddings", "A way to compute embeddings without a model", "Approximate nearest neighbours by greedy search through a layered proximity graph"],
          answer: 3,
          explain: "HNSW is an approximate index: it trades a little recall for visiting only a small fraction of vectors. It does not produce embeddings or compress them."
        }
      ],
      reading: [
        "Manning, Raghavan and Schutze, Introduction to Information Retrieval, ch. 1 to 6",
        "Elasticsearch: The Definitive Guide (concepts of shards, segments and relevance)",
        "Designing Data-Intensive Applications, ch. 3 (full-text search and fuzzy indexes)",
        "Malkov and Yashunin, Efficient and robust approximate nearest neighbor search using HNSW graphs (2016)"
      ]
    },
    {
      id: "dat-probabilistic",
      title: "Probabilistic data structures",
      minutes: 14,
      level: "Advanced",
      summary: "Bloom filters, counting Bloom filters, HyperLogLog, Count-Min Sketch and reservoir sampling: answering membership, cardinality, frequency and sampling questions in kilobytes instead of gigabytes by accepting a small, bounded error.",
      body: `
<p>Some questions are expensive to answer exactly at scale. "Have we already crawled this URL?" over 10 billion URLs needs hundreds of gigabytes for an exact set. "How many unique visitors today?" needs to remember every visitor id. "Which search terms are hottest this hour?" needs a counter per distinct term. <strong>Probabilistic data structures</strong> (also called sketches) answer these with a fixed, tiny amount of memory by accepting a small error whose size you choose up front. They are everywhere in databases, CDNs, stream processors and analytics engines, and are a favourite interview topic because they show you can trade exactness for scale deliberately.</p>

<h3>Bloom filters answer "definitely not" or "probably yes"</h3>
<p>A Bloom filter is a bit array of <code>m</code> bits, all initially 0, plus <code>k</code> independent hash functions that each map an item to a bit position.</p>
<ul>
<li><strong>Add</strong>: hash the item <code>k</code> times and set those <code>k</code> bits to 1.</li>
<li><strong>Query</strong>: hash the item <code>k</code> times. If any bit is 0, the item was <strong>definitely never added</strong>. If all are 1, it was <strong>probably</strong> added: other items may have set those bits by coincidence.</li>
</ul>
<pre class="diagram">
 bit index:   0  1  2  3  4  5  6  7  8  9 10 11
 bits:       [0][1][0][1][0][0][1][0][1][1][0][0]

 add "cat":   hashes → 1, 6, 9   set bits 1, 6, 9
 add "dog":   hashes → 3, 8, 9   set bits 3, 8 (9 already set)
 query "fox": hashes → 1, 3, 8   all 1  → "probably yes" (false +)
 query "eel": hashes → 2, 6, 9   bit 2 is 0 → "definitely no"
</pre>
<p class="caption">Two items set five bits; "fox" was never added but hits only set bits, a false positive.</p>
<p>So there are <strong>no false negatives</strong>, only false positives, and you cannot delete (clearing a bit might erase another item). After inserting <code>n</code> items the false positive rate is approximately:</p>
<pre><code data-lang="text">p  ≈ (1 - e^(-k*n/m))^k
optimal k = (m / n) * ln 2
bits needed m = -n * ln(p) / (ln 2)^2   ≈ 9.6 bits per item for p = 1%
                                         ≈ 14.4 bits per item for p = 0.1%
</code></pre>
<div class="callout example"><p><strong>Worked example:</strong> a web crawler must skip 100 million already-seen URLs. Storing them exactly at about 60 bytes each plus hash-set overhead is 6 to 10 GB. A Bloom filter with p = 1% needs 100M × 9.585 ≈ 958 million bits, about <strong>120 MB</strong>, with k = 9.585 × 0.693 ≈ 7 hash functions. Tightening to p = 0.1% costs 14.4 bits per item, about <strong>180 MB</strong> with k = 10. Each extra "nine" of accuracy costs only about 4.8 more bits per item. A false positive here means skipping one URL that was actually new, an acceptable loss.</p></div>
<pre><code data-lang="python">import hashlib, math

class BloomFilter:
    def __init__(self, n, p):
        self.m = math.ceil(-n * math.log(p) / math.log(2) ** 2)  # bits
        self.k = max(1, round(self.m / n * math.log(2)))         # hashes
        self.bits = bytearray((self.m + 7) // 8)

    def _positions(self, item):
        d = hashlib.sha256(item.encode()).digest()
        h1 = int.from_bytes(d[:8], "big")
        h2 = int.from_bytes(d[8:16], "big") | 1
        # Kirsch-Mitzenmacher: derive k positions from two hashes
        return [(h1 + i * h2) % self.m for i in range(self.k)]

    def add(self, item):
        for pos in self._positions(item):
            self.bits[pos // 8] |= 1 &lt;&lt; (pos % 8)

    def might_contain(self, item):
        return all(self.bits[pos // 8] &amp; (1 &lt;&lt; (pos % 8))
                   for pos in self._positions(item))

seen = BloomFilter(n=100_000_000, p=0.01)   # about 120 MB, k = 7
</code></pre>
<p>A <strong>counting Bloom filter</strong> replaces each bit with a small counter (typically 4 bits): add increments, delete decrements, and "present" means all counters are non-zero. Deletion now works, at roughly 4 times the memory and with a small risk of counter overflow. <strong>Cuckoo filters</strong> are a newer alternative that support deletion with less space at low false positive rates.</p>
<p><strong>Where Bloom filters are used:</strong> LSM-tree databases such as Cassandra, HBase and RocksDB keep one per SSTable in memory, so a read for a key skips every file that definitely does not contain it instead of touching disk (Cassandra exposes the target rate per table as <code>bloom_filter_fp_chance</code>). Akamai found that about three quarters of objects requested from its CDN were "one-hit wonders" never requested again, so it caches an object only on its second request, using a Bloom filter to remember first requests; this saves a lot of disk writes and cache space. Browsers have used them to check URLs against malware lists locally before asking a server.</p>

<h3>HyperLogLog counts distinct items in 12 KB</h3>
<p>Counting unique visitors exactly means storing every id: 100 million distinct 8-byte ids in a hash set is well over 1 GB. <strong>HyperLogLog (HLL)</strong> estimates the count with a fixed few kilobytes.</p>
<p>The intuition: hash each item to a uniformly random bit string. Half of hashes start with <code>1</code>, a quarter with <code>01</code>, one in 2<sup>r</sup> with <code>r-1</code> zeros then a 1. If the longest run of leading zeros you have ever seen is 20, you have probably seen around 2<sup>20</sup>, about a million, distinct items. Duplicates hash identically, so they never change the answer. One observation is very noisy, so HLL splits the stream into <code>m</code> buckets (registers) using the first bits of the hash, tracks the maximum leading-zero rank per register, and combines registers with a <strong>harmonic mean</strong> that dampens outliers, plus corrections for small and large ranges.</p>
<p>The standard error is about <code>1.04 / sqrt(m)</code>. Redis uses m = 16,384 registers of 6 bits each: 16,384 × 6 = 98,304 bits = <strong>12 KB</strong> per key, with a standard error of 1.04 / 128 ≈ <strong>0.81%</strong>, whether you count a thousand or a billion items (small sets use a sparse encoding that is even smaller). HLLs are <strong>mergeable</strong>: the union of two sketches is the register-wise maximum, so you can keep one HLL per day and compute weekly uniques without re-reading raw data. Intersections are not directly supported; estimating them through inclusion-exclusion amplifies the error.</p>
<pre><code data-lang="bash">PFADD   uv:2026-12-10 user:42 user:99 user:42   # duplicate ignored
PFCOUNT uv:2026-12-10                           # about 2
PFMERGE uv:week:50 uv:2026-12-07 uv:2026-12-08 uv:2026-12-09 uv:2026-12-10
PFCOUNT uv:week:50                              # weekly uniques, +/- 0.81%
</code></pre>
<p>The same algorithm powers <code>APPROX_COUNT_DISTINCT</code> in BigQuery, <code>approx_distinct</code> in Trino and Presto, and distinct counts in many metrics systems.</p>

<h3>Count-Min Sketch estimates frequencies and finds heavy hitters</h3>
<p>To count how often each item occurs in a stream with millions of distinct keys, a <strong>Count-Min Sketch (CMS)</strong> uses a 2D array of <code>d</code> rows by <code>w</code> counters, with one hash function per row. To add an item, increment one counter in each row. To estimate its count, read its <code>d</code> counters and take the <strong>minimum</strong>. Collisions only ever add to a counter, so the estimate never undercounts; taking the minimum picks the row with the fewest collisions. With <code>w = ceil(e / ε)</code> and <code>d = ceil(ln(1 / δ))</code>, the overestimate is at most <code>ε × N</code> (N = total events) with probability at least <code>1 - δ</code>.</p>
<div class="callout example"><p><strong>Worked example:</strong> trending searches over 50 million queries per hour. Choose ε = 0.001 and δ = 0.01: w = 2,719 and d = 5, so 13,595 four-byte counters, about <strong>54 KB</strong>. Any estimate is at most 0.001 × 50M = 50,000 too high with 99% probability. A term that is truly trending with 500,000 searches is estimated within 10%, while a hash map of every distinct query string might need gigabytes.</p></div>
<pre><code data-lang="python">import heapq, random

class CountMinSketch:
    def __init__(self, w=2719, d=5):
        self.w, self.d = w, d
        self.table = [[0] * w for _ in range(d)]
        self.seeds = [random.getrandbits(32) for _ in range(d)]

    def _cols(self, item):
        return [hash((s, item)) % self.w for s in self.seeds]

    def add(self, item, count=1):
        for row, col in enumerate(self._cols(item)):
            self.table[row][col] += count

    def estimate(self, item):
        return min(self.table[r][c] for r, c in enumerate(self._cols(item)))

def top_k(stream, k=10):
    cms, heap, in_heap = CountMinSketch(), [], {}
    for item in stream:
        cms.add(item)
        est = cms.estimate(item)
        in_heap[item] = est
        heapq.heappush(heap, (est, item))
        while len(in_heap) &gt; k:              # evict smallest candidates
            c, old = heapq.heappop(heap)
            if in_heap.get(old) == c:
                del in_heap[old]
    return sorted(in_heap.items(), key=lambda kv: -kv[1])
</code></pre>
<p>A CMS plus a small min-heap of the current top candidates gives an approximate <strong>heavy hitters</strong> list in a single pass: the basis of trending topics, top-talker detection in network monitoring, and hot-key detection for caches (see the ad click aggregation and typeahead case studies).</p>

<h3>Reservoir sampling keeps a fair sample of an unknown-length stream</h3>
<p>You want 1,000 log lines chosen uniformly at random from a stream whose length you do not know in advance. <strong>Reservoir sampling (Algorithm R)</strong> keeps the first <code>k</code> items, then for the i-th item (counting from 0) picks a random <code>j</code> in <code>[0, i]</code> and, if <code>j &lt; k</code>, replaces reservoir slot <code>j</code>. Every item ends up in the sample with probability exactly <code>k / n</code>, using <code>O(k)</code> memory. It is used for sampling traces and logs, building test datasets and keeping representative examples per metric.</p>
<pre><code data-lang="python">import random

def reservoir_sample(stream, k):
    sample = []
    for i, item in enumerate(stream):
        if i &lt; k:
            sample.append(item)
        else:
            j = random.randint(0, i)     # inclusive
            if j &lt; k:
                sample[j] = item
    return sample
</code></pre>

<h3>Choosing the right sketch</h3>
<table><thead><tr><th>Structure</th><th>Question</th><th>Error</th><th>Typical memory</th></tr></thead><tbody>
<tr><td>Bloom filter</td><td>Have I seen x?</td><td>False positives only</td><td>About 10 bits per item at 1%</td></tr>
<tr><td>Counting Bloom / cuckoo</td><td>Seen x, with deletes</td><td>False positives only</td><td>Counting: about 4 times a Bloom filter; cuckoo: similar or less at low false positive rates</td></tr>
<tr><td>HyperLogLog</td><td>How many distinct?</td><td>About 0.81% standard error</td><td>12 KB, any cardinality</td></tr>
<tr><td>Count-Min Sketch</td><td>How often x? Top k?</td><td>Overestimates by at most εN</td><td>Tens of KB</td></tr>
<tr><td>Reservoir sample</td><td>Uniform sample of k</td><td>Sampling variance</td><td>k items</td></tr>
</tbody></table>

<div class="callout tip"><p><strong>Interview tip:</strong> Name the error direction, not just "approximate". "A Bloom filter can say yes wrongly but never no wrongly, so I use it as a cheap pre-check before the real lookup" is a much stronger answer than "use a Bloom filter". Same for CMS: "it only overcounts".</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Sizing a Bloom filter for today's n. Once more items are inserted than planned, the false positive rate climbs steeply (at twice the planned n, a 1% filter degrades to roughly 15%). Size for growth, monitor the fill ratio, or use scalable Bloom filters that add new layers as they fill.</p></div>
`,
      takeaways: [
        "A Bloom filter never gives false negatives; size it with m = -n ln p / (ln 2)^2, about 9.6 bits per item at 1% false positives with k about 7.",
        "Counting Bloom filters and cuckoo filters support deletion at extra memory cost.",
        "HyperLogLog estimates distinct counts from leading-zero ranks across registers; Redis uses 12 KB per key for about 0.81% standard error, and sketches merge for unions.",
        "Count-Min Sketch takes the minimum across rows, so it only overestimates, by at most epsilon times N with probability 1 minus delta; pair it with a heap for heavy hitters.",
        "Reservoir sampling keeps a uniform sample of k items from a stream of unknown length in O(k) memory.",
        "LSM databases, CDNs, query engines and stream processors use these sketches to trade a bounded error for huge memory and I/O savings."
      ],
      quiz: [
        {
          q: "A Bloom filter for checking usernames returns not present for alice. What can you conclude?",
          options: ["alice is probably not taken, but you must verify", "alice is definitely not in the set that was added to the filter", "alice is taken, since Bloom filters invert answers", "Nothing, because Bloom filters can give false negatives"],
          answer: 1,
          explain: "If any of the k bits is 0, the item was never added. Bloom filters have false positives only, so the uncertain answer is present, not absent."
        },
        {
          q: "Roughly how much memory does a Bloom filter need for 1 billion items at a 1% false positive rate?",
          options: ["About 12 KB", "About 1.2 MB", "About 1.2 GB", "About 60 GB"],
          answer: 2,
          explain: "About 9.6 bits per item times 1 billion is 9.6 billion bits, roughly 1.2 GB. 60 GB is what storing the raw items might cost; 12 KB is the HyperLogLog figure."
        },
        {
          q: "You keep one HyperLogLog per day of unique visitors. How do you get unique visitors for the whole week?",
          options: ["Add the seven daily estimates", "Average the seven daily estimates", "It is impossible without raw data", "Merge the sketches by taking the register-wise maximum, then estimate"],
          answer: 3,
          explain: "HLL unions are exact at the sketch level: the merged registers equal the registers of a sketch built on all the data. Adding daily counts double-counts repeat visitors."
        },
        {
          q: "Why does a Count-Min Sketch report the minimum of the d counters for an item?",
          options: ["Hash collisions can only increase counters, so the smallest is closest to the truth", "It keeps memory usage minimal", "To guarantee the estimate is never too high", "Because the counters are decremented on reads"],
          answer: 0,
          explain: "Each counter equals the true count plus collisions from other items, so every row overestimates; the minimum is the tightest. It can still be too high, never too low."
        },
        {
          q: "With reservoir sampling of k = 100 items, what is the chance that the 10,000th item of a 10,000-item stream ends up in the final sample?",
          options: ["1/10,000", "1/1,000", "100/10,000", "It depends on the earlier items"],
          answer: 2,
          explain: "When it arrives, it is chosen with probability k/i = 100/10,000, and no later item can evict it. Every item has the same k/n probability, which is the point of the algorithm."
        }
      ],
      reading: [
        "Burton Bloom, Space/Time Trade-offs in Hash Coding with Allowable Errors (1970)",
        "Flajolet et al., HyperLogLog: the analysis of a near-optimal cardinality estimation algorithm (2007)",
        "Cormode and Muthukrishnan, An Improved Data Stream Summary: The Count-Min Sketch and its Applications (2005)",
        "Maggs and Sitaraman, Algorithmic Nuggets in Content Delivery (2015)"
      ]
    },
    {
      id: "dat-geospatial",
      title: "Geospatial indexing and proximity search",
      minutes: 14,
      level: "Intermediate",
      summary: "How to answer find things near me efficiently: why plain latitude and longitude indexes fail, and how geohashes, quadtrees, S2, H3, PostGIS and Redis GEO make proximity search fast.",
      body: `
<p>"Restaurants within 2 km", "drivers near the pickup point", "friends nearby", "stores that deliver to this address": proximity search is at the heart of maps, food delivery, ride hailing, dating and local search. The data is two-dimensional (latitude and longitude on a sphere), but almost every fast index we have, B-trees, hash tables, sorted sets, is one-dimensional. The whole field of geospatial indexing is about mapping 2D locations to keys that one-dimensional indexes can serve, while keeping nearby points close together.</p>

<h3>Why a plain latitude and longitude index is slow</h3>
<p>The naive query is a bounding box. One degree of latitude is about 111 km everywhere; one degree of longitude is about 111 km × cos(latitude), so about 108 km in Bengaluru (12.97° N) and 88 km in San Francisco (37.8° N). A 2 km radius around a point in Bengaluru is roughly ±0.018° in each direction:</p>
<pre><code data-lang="sql">SELECT id, name, lat, lng FROM restaurants
WHERE lat BETWEEN 12.9536 AND 12.9896
  AND lng BETWEEN 77.5761 AND 77.6131;
</code></pre>
<p>A B-tree on <code>(lat, lng)</code> can only use the range on its first column efficiently. The latitude band selects every restaurant in a 4 km strip that wraps <em>around the entire planet</em>, and the database then filters each by longitude. Separate indexes on <code>lat</code> and <code>lng</code> each return a huge strip and must be intersected. With 10 million restaurants worldwide this can mean scanning tens of thousands of rows to return 30. We need a key where nearby points share a prefix or a range.</p>

<h3>Geohash: interleave bits into a string prefix</h3>
<p>A <strong>geohash</strong> recursively halves the world. The first bit says whether the longitude is in the east or west half, the second whether the latitude is in the north or south half, and so on, alternating. Every 5 bits become one base-32 character. Encoding Bengaluru (12.9716, 77.5946):</p>
<pre class="diagram">
 bit 1 lon: [-180,180] mid 0      77.59 ≥ 0     → 1
 bit 2 lat: [-90,90]   mid 0      12.97 ≥ 0     → 1
 bit 3 lon: [0,180]    mid 90     77.59 &lt; 90    → 0
 bit 4 lat: [0,90]     mid 45     12.97 &lt; 45    → 0
 bit 5 lon: [0,90]     mid 45     77.59 ≥ 45    → 1   11001 = 25 → "t"
 bits 6-10: lat 0, lon 1, lat 1, lon 0, lat 0   01100 = 12 → "d"
 ...continuing gives "tdr1v9qtj"
</pre>
<p class="caption">Each bit halves the remaining range, alternating longitude and latitude; five bits form one base-32 character.</p>
<p>The key property: <strong>a shared prefix means a shared cell</strong>. Every point whose geohash starts with <code>tdr1v</code> lies in the same 4.9 km square, so "points in this cell" is a prefix or range scan on an ordinary B-tree or sorted set.</p>
<table><thead><tr><th>Length</th><th>Cell size (about, at equator)</th><th>Typical use</th></tr></thead><tbody>
<tr><td>4</td><td>39 km × 19.5 km</td><td>Metro area</td></tr>
<tr><td>5</td><td>4.9 km × 4.9 km</td><td>Radius searches of 1 to 2 km</td></tr>
<tr><td>6</td><td>1.2 km × 0.61 km</td><td>Neighbourhood, radius of a few hundred m</td></tr>
<tr><td>7</td><td>153 m × 153 m</td><td>Street block</td></tr>
<tr><td>8</td><td>38 m × 19 m</td><td>Building</td></tr>
<tr><td>9</td><td>4.8 m × 4.8 m</td><td>Doorway</td></tr>
</tbody></table>
<h4>The edge case: neighbours across a boundary</h4>
<p>The converse is false: <strong>nearby points do not always share a prefix</strong>. Two points 30 m apart on either side of a cell boundary can differ from the first character. At the extreme, (0.0001, 0.0001) encodes as <code>s00000</code> and (-0.0001, -0.0001) as <code>7zzzzz</code>, despite being 30 m apart. So a proximity query never searches only the query's cell: it searches the cell <strong>plus its 8 neighbours</strong>, which geohash libraries compute directly, then filters candidates by true distance. Cells also shrink in width toward the poles, so precision must be chosen with latitude in mind.</p>

<h3>Quadtree: adapt cell size to density</h3>
<p>Fixed-size cells are a poor fit when density varies wildly: a 4.9 km cell in central Tokyo may hold 10,000 restaurants and one in the Sahara none. A <strong>quadtree</strong> starts with one node for the whole map and recursively splits any node holding more than a threshold (say 100 points) into four quadrants (NW, NE, SW, SE). Dense areas end up with small leaves, sparse areas with large ones.</p>
<pre class="diagram">
 ┌─────────────────────┬─────────────────────┐
 │                     │          │          │
 │                     │    NE.NW │  NE.NE   │
 │         NW          ├────┬─────┼──────────┤
 │      (12 pts)       │ ·· │ ··· │          │
 │                     ├────┼─────┤  NE.SE   │
 │                     │ ···│ ··  │          │
 ├─────────────────────┼────┴─────┴──────────┤
 │         SW          │         SE          │
 │      (40 pts)       │      (85 pts)       │
 └─────────────────────┴─────────────────────┘
  root splits into 4; NE was dense, split again (threshold 100)
</pre>
<p class="caption">A quadtree subdivides only where points are dense, so every leaf holds a bounded number of points.</p>
<ul>
<li><strong>Build</strong>: insert points one by one, splitting leaves that exceed the threshold. For 200 million businesses at 100 per leaf that is about 2 million leaves. Each leaf stores up to 100 ids of 8 bytes plus its bounding box, about 830 bytes, so roughly 1.7 GB, plus about 0.7 million internal nodes at a few dozen bytes each. It fits in RAM on one server and builds in minutes.</li>
<li><strong>Query</strong>: recursively visit only children whose bounding box intersects the search circle; at leaves, filter points by exact distance. For "k nearest", start at the query's leaf and expand to neighbouring leaves until k results are found.</li>
<li><strong>Dynamic updates</strong>: inserting may split a leaf, deleting may merge siblings, and concurrent updates need locking. For business listings that change slowly, most teams rebuild the tree offline periodically and swap it in, or apply small updates incrementally on each replica. For millions of drivers moving every few seconds, the constant restructuring is costly, so fixed grids (geohash or H3 buckets in Redis) are preferred.</li>
</ul>

<h3>S2 and H3: production-grade cell systems</h3>
<p><strong>Google S2</strong> projects the sphere onto the six faces of a cube and orders each face's cells along a <strong>Hilbert curve</strong>, a space-filling curve with better locality than geohash's Z-order curve. Every cell, from a face down to about 1 cm² at level 30, has a 64-bit id, and nearby cells usually have nearby ids. A "region coverer" approximates any circle or polygon with a handful of cells of mixed levels, turning a geometric query into a few id range scans. S2 is used in Google Maps and in MongoDB's 2dsphere index.</p>
<p><strong>Uber H3</strong> tiles the globe with <strong>hexagons</strong> at 16 resolutions (0 to 15); at resolution 9 an average hexagon is about 0.1 km². A hexagon's six neighbours are all at the same distance from its centre (squares have edge and corner neighbours at different distances), which makes smoothing, "k-ring" neighbourhood queries and supply-demand aggregation cleaner. Uber uses it for surge pricing and marketplace analytics (see the ride-hailing case study).</p>

<h3>Off-the-shelf: PostGIS and Redis GEO</h3>
<p>You rarely implement these by hand. <strong>PostGIS</strong> adds geometry and geography types to PostgreSQL with a <strong>GiST</strong> (R-tree style) index; <code>ST_DWithin</code> uses the index for radius queries on the true sphere:</p>
<pre><code data-lang="sql">CREATE TABLE restaurants (
  id bigint PRIMARY KEY, name text, rating real,
  location geography(Point, 4326)            -- WGS84 lon/lat
);
CREATE INDEX restaurants_loc_idx ON restaurants USING GIST (location);

SELECT id, name,
       ST_Distance(location, ST_MakePoint(77.5946, 12.9716)::geography) AS meters
FROM restaurants
WHERE ST_DWithin(location, ST_MakePoint(77.5946, 12.9716)::geography, 2000)
ORDER BY meters
LIMIT 20;
</code></pre>
<p><strong>Redis GEO</strong> stores each member in a sorted set whose score is a 52-bit interleaved geohash, so radius searches become a few range scans in memory, well suited to fast-changing locations:</p>
<pre><code data-lang="bash">GEOADD restaurants 77.5946 12.9716 r:1001 77.6012 12.9780 r:1002
GEOSEARCH restaurants FROMLONLAT 77.5946 12.9716 BYRADIUS 2 km ASC COUNT 20 WITHDIST
GEOADD drivers 77.6100 12.9650 d:77      # re-adding updates the position
</code></pre>
<table><thead><tr><th>Approach</th><th>Strengths</th><th>Weaknesses</th></tr></thead><tbody>
<tr><td>Geohash</td><td>Simple string keys, works on any KV store</td><td>Boundary neighbours, fixed cell size</td></tr>
<tr><td>Quadtree</td><td>Adapts to density, good k-nearest</td><td>In-memory structure, costly frequent updates</td></tr>
<tr><td>S2</td><td>Hilbert locality, precise region covering</td><td>More complex library</td></tr>
<tr><td>H3</td><td>Uniform hexagon neighbours, great for aggregation</td><td>Children do not nest exactly in parents</td></tr>
<tr><td>PostGIS / Redis GEO</td><td>Production-ready, little code</td><td>Scaling is that store's scaling</td></tr>
</tbody></table>

<h3>Worked design: restaurants within 2 km</h3>
<div class="callout example"><p><strong>Worked example:</strong> 10 million restaurants worldwide, 100 million daily users doing about 5 searches each.</p>
<ul>
<li><strong>Load</strong>: 500 million searches per day ≈ 5,800 QPS average, perhaps 15,000 to 20,000 at the dinner peak. Writes (new or edited restaurants) are a few thousand per day: extremely read-heavy.</li>
<li><strong>Index size</strong>: id, geohash and coordinates at about 32 bytes each is 320 MB, which fits in memory on every node. No sharding needed; replicate for throughput and availability.</li>
<li><strong>Cell choice</strong>: a 2 km radius fits inside the 3 × 3 block of precision-5 cells (each 4.9 km), so search the query's cell plus 8 neighbours, then compute exact haversine distance and drop anything beyond 2 km. In very dense cities the 9 cells may hold tens of thousands of candidates, so use precision 6 there (more cells, fewer candidates) or a quadtree.</li>
<li><strong>Ranking and details</strong>: rank by a blend of distance, rating and "open now", then fetch names and photos from a cached business service by id.</li>
</ul></div>
<pre class="diagram">
 client ─→ LB ─→ Search service ─→ Geo index replicas (in-memory
                       │            geohash or quadtree, 320 MB)
                       │                 │ candidate ids
                       ▼                 ▼
                 Business service ←── rank, top 20
                 (cache + DB)  ◀── nightly / CDC updates to index
</pre>
<p class="caption">Location search returns candidate ids; details come from a separately cached business service.</p>
<pre><code data-lang="python">from math import radians, sin, cos, asin, sqrt

def haversine_km(lat1, lon1, lat2, lon2):
    """Great-circle distance between two points on Earth."""
    lat1, lon1, lat2, lon2 = map(radians, (lat1, lon1, lat2, lon2))
    a = (sin((lat2 - lat1) / 2) ** 2
         + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2)
    return 2 * 6371 * asin(sqrt(a))          # Earth radius about 6371 km
</code></pre>

<div class="callout tip"><p><strong>Interview tip:</strong> Always mention the neighbour-cell edge case and the final exact-distance filter; candidates from cells are a superset. Then justify static versus dynamic: "restaurants change rarely, so an in-memory quadtree rebuilt nightly; drivers move every 4 seconds, so geohash buckets in Redis".</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Treating latitude and longitude as a flat grid. Euclidean distance on degrees is wrong away from the equator (a degree of longitude shrinks toward the poles), and argument order bugs (lat, lng versus lng, lat) are endemic: PostGIS and Redis both take longitude first.</p></div>
`,
      takeaways: [
        "B-tree indexes on latitude and longitude can only range-scan one dimension efficiently, so naive bounding-box queries scan huge strips.",
        "Geohash interleaves longitude and latitude bits into a base-32 string where a shared prefix means a shared cell; precision 5 is about 4.9 km and 6 about 1.2 by 0.6 km.",
        "Nearby points can have totally different geohashes across a boundary, so search the cell plus its 8 neighbours and filter by exact distance.",
        "Quadtrees split only dense regions, giving bounded points per leaf; they suit slowly changing data held in memory.",
        "S2 uses a Hilbert curve on cube faces and H3 uses hexagons; PostGIS (GiST, ST_DWithin) and Redis GEO give these capabilities off the shelf.",
        "Fast-moving objects favour fixed grids in an in-memory store; static points favour adaptive trees rebuilt periodically."
      ],
      quiz: [
        {
          q: "Why does an index on (lat, lng) perform poorly for a 2 km radius search?",
          options: ["B-trees cannot store floating point numbers", "Only the latitude range is used efficiently, so the scan covers a strip around the whole planet", "Longitude values are not unique", "Spherical distance cannot be computed in SQL"],
          answer: 1,
          explain: "A composite B-tree narrows by its first column only when that column is a range. The latitude band matches every place in that strip worldwide, and longitude becomes a post-filter."
        },
        {
          q: "Two cafes are 20 m apart but their geohashes share no common prefix. What explains this?",
          options: ["They lie on opposite sides of a cell boundary, so their bits diverge early", "A bug in the encoder", "Geohash only works in the northern hemisphere", "The precision chosen was too high"],
          answer: 0,
          explain: "Shared prefix implies proximity, but proximity does not imply a shared prefix. This is why queries include the 8 neighbouring cells."
        },
        {
          q: "Which structure best adapts to wildly varying density, like central Tokyo versus a desert?",
          options: ["Fixed-precision geohash grid", "Hash table keyed by city name", "B-tree on latitude", "Quadtree that splits nodes over a point threshold"],
          answer: 3,
          explain: "A quadtree subdivides only where there are many points, keeping each leaf bounded. A fixed grid gives huge buckets in dense areas and empty ones elsewhere."
        },
        {
          q: "Why does Uber's H3 use hexagons rather than squares?",
          options: ["Hexagons nest perfectly into larger hexagons", "Hexagons need fewer bits to encode", "All six neighbours of a hexagon are equidistant from its centre, simplifying neighbourhood analysis", "Hexagons align with latitude lines"],
          answer: 2,
          explain: "Squares have edge and diagonal neighbours at different distances; hexagons do not. In fact hexagons do not nest exactly, which is a known H3 trade-off."
        },
        {
          q: "For tracking 1 million drivers who each report location every 4 seconds, which choice is most suitable?",
          options: ["Geohash or H3 buckets in an in-memory store such as Redis GEO", "A quadtree rebuilt from scratch on every update", "A nightly batch job writing to a data warehouse", "Full table scan with haversine on each query"],
          answer: 0,
          explain: "About 250,000 updates per second need cheap O(log n) updates to a fixed grid. Restructuring a tree that often is costly, and batch or full scans are far too stale or slow."
        }
      ],
      reading: [
        "Alex Xu and Sahn Lam, System Design Interview Volume 2, ch. 1 (Proximity Service) and ch. 2 (Nearby Friends)",
        "PostGIS documentation on geography types and ST_DWithin",
        "Uber Engineering blog, H3: Uber's Hexagonal Hierarchical Spatial Index",
        "Google S2 Geometry library documentation"
      ]
    },
    {
      id: "dat-merkle-sync",
      title: "Checksums, Merkle trees and efficient sync",
      minutes: 14,
      level: "Advanced",
      summary: "How hashes detect corruption, how content addressing powers git and dedup, how Merkle trees let replicas find differences in a few round trips, and how rsync and content-defined chunking sync files by sending only what changed.",
      body: `
<p>Three problems keep recurring in distributed storage. Data gets <strong>silently corrupted</strong> by flaky disks, bad RAM or buggy network gear, and nobody notices until a restore fails. <strong>Replicas drift</strong> apart after missed writes, and comparing two copies of a terabyte by sending one to the other is absurd. And users edit a 2 GB file, change a few bytes, and expect sync to finish in a second. All three are solved by the same tool: a <strong>hash</strong> is a short fingerprint of arbitrary data, and clever arrangements of hashes let you verify, compare and transfer data while moving only fingerprints.</p>

<h3>Checksums and hashes: choose by threat model</h3>
<table><thead><tr><th>Function</th><th>Output</th><th>Protects against</th><th>Typical use</th></tr></thead><tbody>
<tr><td>CRC32 / CRC32C</td><td>32 bits</td><td>Accidental bit flips and bursts</td><td>Disk blocks, network frames, Kafka batches, HDFS</td></tr>
<tr><td>xxHash, MurmurHash</td><td>32 to 128 bits</td><td>Nothing adversarial; fast and well distributed</td><td>Hash tables, sharding, dedup hints</td></tr>
<tr><td>MD5, SHA-1</td><td>128, 160 bits</td><td>Accidents only; collisions can be manufactured</td><td>Legacy ETags, git (moving to SHA-256)</td></tr>
<tr><td>SHA-256, BLAKE3</td><td>256 bits</td><td>Deliberate tampering; collisions infeasible</td><td>Content addressing, signatures, Merkle trees</td></tr>
</tbody></table>
<p>Integrity checking is end-to-end: TCP's 16-bit checksum misses some corruptions, so robust systems checksum at the application layer too. HDFS stores a CRC for every 512 bytes and verifies on every read; ZFS keeps each block's checksum in its <em>parent</em> pointer, so a disk returning the wrong block is caught and repaired from a mirror; S3 accepts a checksum on upload and rejects the object if the bytes it received do not match.</p>

<h3>Content-addressable storage: the hash is the address</h3>
<p>In <strong>content-addressable storage (CAS)</strong> an object's key is the hash of its bytes. This gives several properties for free: identical content is stored once (<strong>deduplication</strong>), objects are <strong>immutable</strong> (changing content changes the address), every read is <strong>self-verifying</strong> (re-hash and compare), and objects can be <strong>cached forever</strong> because a given address can never mean different bytes.</p>
<p><strong>Git</strong> is the canonical example. A <em>blob</em> stores file content, a <em>tree</em> lists names mapped to blob and subtree hashes, and a <em>commit</em> points to a root tree, parent commits and metadata. Editing one file creates a new blob, new trees along its path, and a new commit, while every unchanged file and directory is shared by hash with the previous commit. Docker image layers, Bazel remote caches and IPFS work the same way.</p>
<pre><code data-lang="bash">$ echo 'hello' | git hash-object --stdin
ce013625030ba8dba906f756967f9e9ca394464a      # SHA-1 of "blob 6", a NUL byte, then "hello" plus newline
$ git cat-file -p HEAD                         # commit: tree hash, parent hash, author
$ git cat-file -p HEAD^{tree}                  # tree: mode, type, hash, name per entry
</code></pre>

<h3>Merkle trees summarise everything in one root hash</h3>
<p>A <strong>Merkle tree</strong> (hash tree) hashes each data block into a leaf, then repeatedly hashes pairs of child hashes into parents until one <strong>root hash</strong> remains. The root is a fingerprint of the whole dataset: change any byte of any block and the root changes, along with exactly the hashes on that block's path.</p>
<pre class="diagram">
                    root = H(H12 + H34)
                   ┌────────┴────────┐
            H12 = H(H1+H2)     H34 = H(H3+H4)
             ┌─────┴─────┐       ┌─────┴─────┐
          H1=H(B1)  H2=H(B2)  H3=H(B3)  H4=H(B4)
             │         │         │         │
          ┌──▼──┐   ┌──▼──┐   ┌──▼──┐   ┌──▼──┐
          │ B1  │   │ B2  │   │ B3* │   │ B4  │   data blocks
          └─────┘   └─────┘   └─────┘   └─────┘
  B3 changed → H3, H34 and root change; H12 is identical
</pre>
<p class="caption">A four-leaf Merkle tree; a change propagates only along one leaf-to-root path.</p>

<h4>Comparing replicas: anti-entropy repair</h4>
<p>Dynamo-style stores (Cassandra, Riak, the original Amazon Dynamo) use Merkle trees to repair replicas in the background. Each replica builds a tree over the same key ranges; they exchange root hashes. Equal roots mean the ranges are identical and the comparison ends after one message. Otherwise they compare the two children, recurse only into subtrees whose hashes differ, and finally stream just the leaf ranges that disagree.</p>
<div class="callout example"><p><strong>Worked example:</strong> two replicas each hold 1 billion keys. Cassandra long capped repair trees at depth 15 (newer versions allow somewhat deeper trees within a memory budget); at depth 15 there are 32,768 leaves of about 30,500 keys each. If 10 keys differ, the replicas walk at most 10 root-to-leaf paths of 15 levels: a few hundred hashes, on the order of 10 KB of comparison traffic. Then they stream only the 10 differing leaf ranges, about 305,000 keys, instead of shipping or comparing a billion keys. The expensive part is <em>building</em> the trees, which means reading and hashing all the data; that is why repair is scheduled and incremental repair tracks already-repaired data.</p></div>

<h4>Membership proofs in O(log n)</h4>
<p>If a client trusts only the root hash, a server can prove that a block belongs to the dataset by sending the block plus the <strong>sibling hashes</strong> along its path. To prove B3 above, send H4 and H12: the client computes H34 = H(H3 + H4) and root = H(H12 + H34) and compares with the trusted root. For 1 million leaves a proof is 20 hashes, 640 bytes. This powers Certificate Transparency logs, Bitcoin light clients, BitTorrent v2 piece verification and verifiable audit logs.</p>
<pre><code data-lang="python">import hashlib

def H(data):
    return hashlib.sha256(data).digest()

def merkle_root(blocks):
    level = [H(b"leaf:" + b) for b in blocks]        # domain-separate leaves
    while len(level) &gt; 1:
        if len(level) % 2:
            level.append(level[-1])                    # duplicate odd last node
        level = [H(b"node:" + level[i] + level[i + 1])
                 for i in range(0, len(level), 2)]
    return level[0]

def verify(block, proof, root):
    """proof: list of (sibling_hash, sibling_is_left) from leaf up to root."""
    h = H(b"leaf:" + block)
    for sibling, is_left in proof:
        h = H(b"node:" + sibling + h) if is_left else H(b"node:" + h + sibling)
    return h == root
</code></pre>
<p>The different prefixes for leaves and inner nodes prevent an attacker from passing off an inner node as a leaf, a real weakness of naive Merkle trees (RFC 6962 for Certificate Transparency does the same with 0x00 and 0x01 bytes).</p>

<h3>rsync: delta sync with a rolling checksum</h3>
<p>The receiver has an old version of a file, the sender has the new one, and neither has both. Comparing fixed-offset blocks fails as soon as bytes are inserted, because everything after the insertion shifts. The rsync algorithm (Tridgell and Mackerras, 1996) handles shifts:</p>
<ol>
<li>The receiver splits its old file into fixed blocks (for example 8 KB) and sends, per block, a cheap 32-bit <strong>rolling checksum</strong> and a strong hash.</li>
<li>The sender slides a block-sized window over the new file <strong>one byte at a time</strong>. The rolling checksum can be updated in O(1) when the window moves: subtract the byte leaving, add the byte entering. It looks each value up in a hash table of the receiver's weak checksums.</li>
<li>On a weak match it confirms with the strong hash and emits "copy your block i"; otherwise it emits one literal byte and slides on.</li>
</ol>
<pre class="diagram">
 Receiver (old file)                     Sender (new file)
 ┌──────────────────────┐  block sigs   ┌──────────────────────────┐
 │ B0 │ B1 │ B2 │ B3    │──────────────→│ slide window byte by byte│
 └──────────────────────┘ (weak,strong) │ weak hit? → strong check │
          ▲                             └────────────┬─────────────┘
          │  "copy B0", literal bytes, "copy B1" ... │
          └──────────────────────────────────────────┘
 receiver rebuilds the new file from its own blocks plus literals
</pre>
<p class="caption">Only signatures and changed bytes cross the network, even when an insertion shifts the rest of the file.</p>
<p>For a 1 GB file with 8 KB blocks, the signatures are 131,072 × about 20 bytes, roughly 2.6 MB. If someone inserted 1 KB near the start, rsync sends the 2.6 MB of signatures plus about 1 KB of literals and block references, instead of 1 GB.</p>

<h3>Content-defined chunking and deduplication</h3>
<p>Storing files as fixed-size chunks addressed by hash gives dedup, but suffers the same <strong>boundary-shift problem</strong>: insert one byte at the start and every chunk boundary moves, so every chunk hash changes. <strong>Content-defined chunking (CDC)</strong> places boundaries where the content itself says so: slide a small window (say 48 to 64 bytes) through the data with a rolling hash (Rabin fingerprint, or the faster Gear hash used by FastCDC), and cut wherever the hash has 13 chosen bits equal to zero. That happens on average every 2<sup>13</sup> = 8 KB. Since boundaries depend only on nearby bytes, an insertion changes one or two chunks and the boundaries after it re-synchronise. Minimum and maximum sizes (for example 2 KB and 64 KB) prevent degenerate chunks.</p>
<pre><code data-lang="python">import hashlib, random

rng = random.Random(42)
GEAR = [rng.getrandbits(64) for _ in range(256)]   # fixed random table
MIN_SIZE, MAX_SIZE = 2048, 65536
U64 = (1 &lt;&lt; 64) - 1

def chunks(data):
    start, h = 0, 0
    for i, byte in enumerate(data):
        h = ((h &lt;&lt; 1) + GEAR[byte]) &amp; U64          # rolling Gear hash
        size = i - start + 1
        # cut when the top 13 bits are zero (1 in 8192) or chunk is too big
        if (size &gt;= MIN_SIZE and (h &gt;&gt; 51) == 0) or size &gt;= MAX_SIZE:
            yield data[start:i + 1]
            start, h = i + 1, 0
    if start &lt; len(data):
        yield data[start:]

def store(data, chunk_store):
    manifest = []
    for c in chunks(data):
        digest = hashlib.sha256(c).hexdigest()
        chunk_store.setdefault(digest, c)              # each chunk stored once
        manifest.append(digest)
    return manifest                                    # file = list of hashes
</code></pre>
<p>A file becomes a <strong>manifest</strong>: an ordered list of chunk hashes. Syncing a new version means sending the manifest, letting the server reply with the hashes it lacks, and uploading only those chunks. Backup tools such as restic and Borg use CDC to deduplicate across versions and machines. Dropbox famously uses simpler fixed 4 MB blocks hashed with SHA-256, trading some dedup efficiency for simplicity, and syncs at block granularity (see the file sync case study).</p>
<table><thead><tr><th>Technique</th><th>Finds</th><th>Cost</th><th>Used by</th></tr></thead><tbody>
<tr><td>Whole-file hash</td><td>Identical files</td><td>One hash per file</td><td>Simple dedup, ETags</td></tr>
<tr><td>Fixed-size chunks</td><td>Unchanged aligned blocks</td><td>Cheap; breaks on inserts</td><td>Dropbox blocks, block storage</td></tr>
<tr><td>rsync rolling checksum</td><td>Matching blocks at any offset, one pair of files</td><td>Sender CPU scans every offset</td><td>rsync, librsync</td></tr>
<tr><td>Content-defined chunks</td><td>Shared chunks across all files and versions</td><td>Rolling hash on write</td><td>restic, Borg, LBFS</td></tr>
<tr><td>Merkle tree</td><td>Which ranges differ between replicas</td><td>Build cost over all data</td><td>Cassandra, Dynamo, git, ZFS</td></tr>
</tbody></table>

<div class="callout tip"><p><strong>Interview tip:</strong> In any replication or sync design, say how you detect divergence and corruption: "Merkle trees per token range for anti-entropy, checksums verified on every read, and chunk-level hashes so clients upload only new chunks". It shows you think beyond the happy path.</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Using a fast non-cryptographic hash as a content address in a system users can write to. If an attacker can craft two inputs with the same hash, they can overwrite or poison someone else's deduplicated data. Use SHA-256 or BLAKE3 for addressing; use CRC or xxHash only for accidental-corruption checks.</p></div>
`,
      takeaways: [
        "Pick hashes by threat model: CRCs catch accidental corruption, cryptographic hashes like SHA-256 resist deliberate collisions.",
        "Content-addressable storage keys data by its hash, giving dedup, immutability, self-verification and forever-cacheable objects, as in git.",
        "A Merkle tree's root summarises all data; replicas compare roots and recurse only into differing subtrees to find divergent ranges cheaply.",
        "Merkle membership proofs need only log2(n) sibling hashes, about 640 bytes for a million leaves.",
        "rsync matches blocks at any byte offset using an O(1) rolling checksum confirmed by a strong hash, sending only literals for changed regions.",
        "Content-defined chunking cuts boundaries based on content so insertions change only nearby chunks, enabling dedup across versions."
      ],
      quiz: [
        {
          q: "Two Cassandra replicas exchange Merkle tree roots for a token range and the roots are equal. What follows?",
          options: ["They must still compare all leaves to be sure", "The range is identical on both replicas, with overwhelming probability, and no data needs to move", "Only the most recent writes need comparing", "The replicas must rebuild their trees"],
          answer: 1,
          explain: "With a cryptographic-strength hash, equal roots imply identical content except with negligible probability, so comparison stops after one exchange."
        },
        {
          q: "Why does rsync use a rolling checksum rather than only a strong hash like MD5 at every offset?",
          options: ["Rolling checksums are cryptographically stronger", "MD5 cannot hash data smaller than 1 MB", "Rolling checksums need no hash table", "The weak checksum can be updated in O(1) per byte as the window slides, and the strong hash runs only on candidate matches"],
          answer: 3,
          explain: "Computing a strong hash at every byte offset would be prohibitively slow. The cheap rolling sum filters candidates, and the strong hash confirms real matches."
        },
        {
          q: "A backup tool uses fixed 8 KB chunks. A user inserts one byte at the start of a 1 GB file. Roughly how many chunks must be uploaded again?",
          options: ["One", "Two", "Almost all of them", "None"],
          answer: 2,
          explain: "Every boundary shifts by one byte, so nearly every chunk's content and hash changes. Content-defined chunking avoids this because boundaries move with the content."
        },
        {
          q: "How many hashes does a Merkle inclusion proof need for a tree with about 1 million leaves?",
          options: ["About 20", "About 1,000", "About 500,000", "Exactly 1"],
          answer: 0,
          explain: "A proof contains one sibling hash per level, and log2 of a million is about 20. That is why light clients can verify membership cheaply."
        }
      ],
      reading: [
        "Andrew Tridgell and Paul Mackerras, The rsync algorithm (1996)",
        "DeCandia et al., Dynamo: Amazon's Highly Available Key-value Store (2007), section on anti-entropy",
        "Muthitacharoen et al., A Low-bandwidth Network File System (LBFS, 2001)",
        "Pro Git, ch. 10 (Git Internals: objects)"
      ]
    },
    {
      id: "dat-unique-ids",
      title: "Generating unique IDs at scale",
      minutes: 13,
      level: "Intermediate",
      summary: "How to generate unique identifiers across many machines: the limits of auto-increment, UUID v4 versus v7 versus ULID, ticket servers, Twitter Snowflake's bit layout, and how to survive clock skew.",
      body: `
<p>Every tweet, order, message and payment needs an identifier. On one database, <code>AUTO_INCREMENT</code> solves this invisibly. Once you shard the database, generate IDs in many services, create records offline on phones, or need an ID <em>before</em> the row is written (to use as an idempotency key or to put in a Kafka event), you need a strategy. The choice affects index performance, sort order, API design and even security, and "design a unique ID generator" is a classic interview question in its own right.</p>

<h3>What a good ID needs</h3>
<ul>
<li><strong>Uniqueness</strong>: globally and forever, including across data centres and after restarts.</li>
<li><strong>Ordering</strong>: often desirable to sort roughly by creation time ("k-sorted"), so "latest 20 tweets" is a range scan on the primary key and inserts go to the end of the index.</li>
<li><strong>Size</strong>: 64 bits fits a <code>BIGINT</code>, packs densely in indexes and foreign keys; 128 bits doubles that cost in every index that references it.</li>
<li><strong>No coordination</strong>: generating an ID should not require a network call to a central service that can be slow or down.</li>
<li><strong>Throughput</strong>: tens of thousands to millions per second across the fleet.</li>
<li><strong>Opacity</strong> when exposed publicly: sequential IDs leak business volume and invite enumeration.</li>
</ul>

<h3>Auto-increment and where it breaks</h3>
<p>A database sequence gives compact, strictly increasing integers with zero effort. Its limits appear with scale. Every ID requires a round trip to the one primary that owns the counter, so it is a write bottleneck and single point of failure. Separate shards each counting from 1 produce colliding IDs; a classic fix sets <code>auto_increment_increment = N</code> and a different offset per shard (shard 1 issues 1, 5, 9; shard 2 issues 2, 6, 10), but adding a shard later means renumbering the scheme. Sequential IDs also leak information: a competitor who places an order on Monday and another on Tuesday learns your daily order volume from the difference, and <code>/invoices/1002</code> next to <code>/invoices/1001</code> invites enumeration attacks if authorisation is sloppy.</p>

<h3>UUIDs: no coordination at all</h3>
<p>A UUID is 128 bits, written as 36 characters like <code>3f2b8c1e-9d4a-4f6b-8a2e-5c7d9e1f0a3b</code>.</p>
<ul>
<li><strong>UUID v4</strong> has 122 random bits. Collisions are not a practical concern: you would need about 2.7 × 10<sup>18</sup> of them for a 50% chance of a single collision, which is a billion per second for about 86 years. Any machine can generate them offline.</li>
<li>The problem is <strong>index locality</strong>. Random keys insert at random positions in a B-tree. Once the index is larger than memory, most inserts touch a leaf page that is not cached, causing a random read, and pages split in the middle and end up half full. In MySQL InnoDB, where the table itself is clustered by primary key, a random UUID primary key fragments the whole table. Sequential keys instead always append to the rightmost leaf, which stays hot in cache.</li>
<li><strong>UUID v7</strong> (standardised in RFC 9562, 2024) fixes this: the first 48 bits are a Unix timestamp in milliseconds, followed by version bits and 74 random bits. IDs created later sort later, so inserts are nearly sequential while generation remains coordination-free. PostgreSQL 18 (2025) ships a built-in <code>uuidv7()</code> function, and libraries exist for every language.</li>
<li><strong>ULID</strong> predates v7 with the same idea: 48-bit millisecond timestamp plus 80 random bits, encoded as a 26-character Crockford base-32 string that sorts lexicographically, for example <code>01JEW3T7Q5X8KZ4M2N6P9R0SAB</code>.</li>
</ul>

<h3>Ticket servers: a central counter, made redundant</h3>
<p>Flickr's 2010 approach was a dedicated MySQL "ticket server" whose only job is a counter. A table with a single row and a unique <code>stub</code> column is upserted, and the new auto-increment value is the ID:</p>
<pre><code data-lang="sql">CREATE TABLE tickets64 (
  id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  stub CHAR(1) NOT NULL UNIQUE
) ENGINE=InnoDB;

REPLACE INTO tickets64 (stub) VALUES ('a');   -- bumps the counter
SELECT LAST_INSERT_ID();                       -- the new 64-bit ID

-- Two servers for availability: one issues odd, the other even IDs
-- server 1: auto_increment_increment = 2, auto_increment_offset = 1
-- server 2: auto_increment_increment = 2, auto_increment_offset = 2
</code></pre>
<p>It gives compact 64-bit numeric IDs with a simple failure story (if one server dies the other keeps issuing), but it still costs a network round trip per ID and the two servers drift apart, so IDs are not ordered by time across servers. A common refinement is <strong>segment allocation</strong> (hi-lo): each application server reserves a block of, say, 1,000 IDs in one database update and hands them out from memory, cutting database load a thousandfold at the cost of gaps when a server restarts.</p>

<h3>Twitter Snowflake: time, machine, sequence in 64 bits</h3>
<p>In 2010 Twitter needed tens of thousands of roughly time-ordered 64-bit IDs per second without coordination, and designed <strong>Snowflake</strong>. Each ID packs three fields:</p>
<pre class="diagram">
 ┌─┬──────────────────────────────────┬──────────────┬──────────────┐
 │0│ timestamp: ms since custom epoch │  machine id  │   sequence   │
 │ │            41 bits               │   10 bits    │   12 bits    │
 └─┴──────────────────────────────────┴──────────────┴──────────────┘
 bit 63 (sign, unused)        bits 22-62    bits 12-21     bits 0-11
</pre>
<p class="caption">Snowflake layout: the high bits are time, so numeric order is approximately creation order.</p>
<ul>
<li><strong>41-bit timestamp</strong>: milliseconds since a custom epoch (Twitter's is in November 2010). 2<sup>41</sup> ms is about 69.7 years, so choose your epoch at launch, not 1970.</li>
<li><strong>10-bit machine id</strong>: up to 1,024 generators, often split as 5 bits of data centre and 5 bits of worker.</li>
<li><strong>12-bit sequence</strong>: 4,096 IDs per millisecond per generator, about 4 million per second each. If the sequence is exhausted within a millisecond, the generator waits for the next one.</li>
</ul>
<div class="callout example"><p><strong>Worked example:</strong> at 12:00:00 UTC on 10 December 2026, about 508,069,025,343 ms have passed since Twitter's epoch. Machine 37 issuing its 8th ID of that millisecond (sequence 7) produces (508069025343 shifted left 22) OR (37 shifted left 12) OR 7 = <strong>2130995945272397831</strong>, a 19-digit number. A fleet needing 100,000 IDs per second across 50 nodes uses about 2,000 per node per second, far below each node's 4 million capacity. Note that the value exceeds 2<sup>53</sup>, the largest integer JavaScript represents exactly, which is why Twitter's API also returns IDs as strings (<code>id_str</code>).</p></div>
<pre><code data-lang="python">import threading, time

EPOCH_MS = 1288834974657            # custom epoch: Nov 2010 (Twitter's)
MACHINE_BITS, SEQ_BITS = 10, 12
MAX_SEQ = (1 &lt;&lt; SEQ_BITS) - 1
MAX_BACKWARD_MS = 5

class Snowflake:
    def __init__(self, machine_id):
        assert 0 &lt;= machine_id &lt; (1 &lt;&lt; MACHINE_BITS)
        self.machine_id, self.last_ms, self.seq = machine_id, -1, 0
        self.lock = threading.Lock()

    def _now(self):
        return time.time_ns() // 1_000_000

    def _wait_until(self, target_ms):
        now = self._now()
        while now &lt; target_ms:
            time.sleep(0.0001)
            now = self._now()
        return now

    def next_id(self):
        with self.lock:
            now = self._now()
            if now &lt; self.last_ms:                    # clock went backwards
                if self.last_ms - now &gt; MAX_BACKWARD_MS:
                    raise RuntimeError("clock moved backwards, refusing")
                now = self._wait_until(self.last_ms)    # small skew: wait
            if now == self.last_ms:
                self.seq = (self.seq + 1) &amp; MAX_SEQ
                if self.seq == 0:                       # 4096 used this ms
                    now = self._wait_until(self.last_ms + 1)
            else:
                self.seq = 0
            self.last_ms = now
            return (((now - EPOCH_MS) &lt;&lt; (MACHINE_BITS + SEQ_BITS))
                    | (self.machine_id &lt;&lt; SEQ_BITS) | self.seq)
</code></pre>
<h4>Clock skew and machine ids are where it fails</h4>
<p>Snowflake's uniqueness rests on two assumptions. First, <strong>a generator's clock never goes backwards</strong>. NTP corrections, leap second handling and VM migrations can step the wall clock back (see the time and clocks lesson in Distributed systems). If it does, the generator could reissue a timestamp and sequence it already used. Defences: remember the last timestamp and refuse or wait when the clock is behind it (as above), alert on large jumps, configure NTP to slew gradually rather than step, and persist the last timestamp so a restart after a clock rollback does not reuse old values. Second, <strong>machine ids are unique</strong>. Two processes with the same id generate duplicates silently, a real risk when autoscaling clones instances from one config. Assign ids from a coordination service (ZooKeeper sequential nodes, an etcd lease, or a database row claimed at startup) and release them on shutdown.</p>
<p>Also note that ordering is only <strong>roughly</strong> by time across machines: clocks differ by milliseconds, so two IDs from different machines a few ms apart may sort in the opposite order. That is fine for feeds but not for anything needing a strict global order, which requires a single sequencer or consensus.</p>
<p>Variants adjust the bit budget. <strong>Instagram</strong> generated IDs inside each PostgreSQL shard with 41 bits of time, 13 bits of logical shard id and a 10-bit per-shard sequence, so an ID also tells you which shard holds the row. <strong>Sonyflake</strong> uses 10 ms time units and 16 machine bits for a longer lifetime and more machines. <strong>MongoDB ObjectId</strong> is 12 bytes: 4-byte seconds timestamp, 5 random bytes per process, 3-byte counter.</p>

<h3>Comparison</h3>
<table><thead><tr><th>Scheme</th><th>Size</th><th>Time-sortable</th><th>Coordination</th><th>Main drawback</th></tr></thead><tbody>
<tr><td>DB auto-increment</td><td>64 bits</td><td>Strictly, single node</td><td>Every ID hits the DB</td><td>Bottleneck, leaks volume</td></tr>
<tr><td>UUID v4</td><td>128 bits</td><td>No</td><td>None</td><td>Random inserts hurt B-tree indexes</td></tr>
<tr><td>UUID v7 / ULID</td><td>128 bits</td><td>Roughly (ms)</td><td>None</td><td>Twice the size of a BIGINT</td></tr>
<tr><td>Ticket server</td><td>64 bits</td><td>Per server only</td><td>Round trip per ID or block</td><td>Extra service to run</td></tr>
<tr><td>Snowflake</td><td>64 bits</td><td>Roughly (ms)</td><td>Machine id assignment only</td><td>Clock skew, unique machine ids</td></tr>
</tbody></table>

<div class="callout tip"><p><strong>Interview tip:</strong> Start from requirements ("64-bit, roughly time-ordered, 10,000 per second, no single point of failure") and derive Snowflake, then volunteer the two failure modes: clock going backwards and duplicate machine ids. If 128 bits is acceptable, say UUID v7 is the simplest correct answer today.</p></div>
<div class="callout warn"><p><strong>Pitfall:</strong> Exposing Snowflake or auto-increment IDs as security boundaries. Time-based IDs reveal creation time and rough volume, and are guessable. For password reset tokens, invite links or unlisted URLs, use 128 bits of cryptographic randomness, not an ID scheme.</p></div>
`,
      takeaways: [
        "Good IDs are unique forever, ideally roughly time-ordered, compact, generated without coordination and opaque when public.",
        "Auto-increment is simple and compact but bottlenecks on one database, collides across shards and leaks business volume.",
        "UUID v4 needs no coordination but random keys fragment B-tree indexes; UUID v7 and ULID put a millisecond timestamp first for index-friendly inserts.",
        "Ticket servers centralise a counter with odd and even servers for redundancy; reserving ID blocks reduces round trips.",
        "Snowflake packs 41 bits of milliseconds, 10 bits of machine id and 12 bits of sequence into 64 bits, about 4 million IDs per second per node for about 69 years.",
        "Snowflake breaks if a clock goes backwards or two nodes share a machine id, so guard both explicitly."
      ],
      quiz: [
        {
          q: "Why do random UUID v4 primary keys slow down inserts into a large B-tree index compared with UUID v7?",
          options: ["UUID v4 strings are longer than UUID v7", "UUID v4 requires coordination between nodes", "Databases cannot index UUID v4 values", "Random keys insert at random leaf pages, causing cache misses and page splits, while time-ordered keys append to the end"],
          answer: 3,
          explain: "Both are 128 bits. The difference is locality: v7's leading timestamp makes new keys land on the rightmost, cached page instead of scattering across the index."
        },
        {
          q: "In the standard Snowflake layout, how many IDs can one generator produce per millisecond?",
          options: ["4,096", "1,024", "65,536", "2 to the power 41"],
          answer: 0,
          explain: "The sequence field is 12 bits, giving 4,096 values per millisecond. 1,024 is the number of machine ids from the 10-bit field."
        },
        {
          q: "An NTP correction moves a Snowflake node's clock back by 2 seconds. What is the safest behaviour?",
          options: ["Continue normally, since the sequence will prevent duplicates", "Reset the sequence counter to zero", "Refuse to issue IDs or wait until the clock passes the last issued timestamp, and alert", "Switch to a random machine id"],
          answer: 2,
          explain: "Reusing timestamps already issued can repeat timestamp and sequence pairs, creating duplicates. Waiting or refusing preserves uniqueness; the sequence resets every millisecond so it does not help."
        },
        {
          q: "A public API returns Snowflake IDs as JSON numbers and a JavaScript client starts seeing mismatched records. Why?",
          options: ["Snowflake IDs are not unique across data centres", "IDs exceed 2 to the power 53, so JavaScript numbers lose precision and round to nearby values", "JSON cannot encode integers", "The client's clock is skewed"],
          answer: 1,
          explain: "JavaScript numbers are doubles with 53 bits of integer precision; a 19-digit Snowflake ID gets rounded. Returning IDs as strings avoids this."
        }
      ],
      reading: [
        "Alex Xu, System Design Interview Volume 1, ch. 7 (Design a Unique ID Generator in Distributed Systems)",
        "RFC 9562, Universally Unique IDentifiers (UUIDs), 2024",
        "Twitter Engineering blog, Announcing Snowflake (2010)",
        "Flickr Code blog, Ticket Servers: Distributed Unique Primary Keys on the Cheap (2010)"
      ]
    }
  ]
});
