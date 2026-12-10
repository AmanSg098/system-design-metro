window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "messaging",
  order: 7,
  title: "Messaging & event-driven systems",
  tagline: "How services talk asynchronously: queues, logs like Kafka, event-driven design, event sourcing, the outbox pattern and sagas.",
  lessons: [
    {
      id: "msg-queues-basics",
      title: "Message queues: why and how asynchronous processing works",
      minutes: 15,
      level: "Beginner",
      summary: "Why systems hand work to a broker instead of doing it inline, and the mechanics that make queues reliable: acks, visibility timeouts, redelivery, dead-letter queues and ordering.",
      body: `
<p>A user uploads a profile photo. Your API must store the original, generate four thumbnail sizes, run a content-moderation model and update a search index. Done inline, the upload request takes 4 seconds, fails if the moderation service is down, and a viral moment with 50x normal traffic melts the thumbnail workers <em>and</em> the API with them. The fix used by almost every large system is to <strong>accept the work quickly, write it down durably, and process it later</strong>. That "write it down" component is a <strong>message broker</strong>, and the pattern is asynchronous processing.</p>

<h3>Why go asynchronous: three concrete wins</h3>
<ul>
<li><strong>Decoupling.</strong> The producer only needs to know the queue name and message format, not who processes it, how many workers exist, or whether they are up right now. Teams can deploy, scale and fail independently.</li>
<li><strong>Buffering spikes (load levelling).</strong> If uploads arrive at 2,000/s for ten minutes but workers can sustain 500/s, the queue absorbs the difference: a backlog of about 1,500/s × 600 s = 900,000 messages builds up, and if traffic then drops to near zero it drains in about 30 minutes (longer if normal traffic keeps arriving). Without the queue you would need 4x the worker capacity, idle most of the day, or you would drop requests.</li>
<li><strong>Retries without user pain.</strong> A transient failure (a 503 from the moderation API) becomes "try again in 30 seconds" instead of an error shown to the user.</li>
</ul>
<p>The cost is that the user no longer gets the final result in the response. You return <code>202 Accepted</code> and the client polls, receives a push notification, or simply sees thumbnails appear later. Async also adds a component to operate, and makes debugging and consistency harder (covered later in this module).</p>

<h3>Producers, consumers and brokers</h3>
<p>A <strong>producer</strong> publishes messages; a <strong>broker</strong> (RabbitMQ, Amazon SQS, ActiveMQ, Kafka) stores them durably; a <strong>consumer</strong> receives and processes them. Two delivery topologies matter:</p>
<pre class="diagram">
 POINT-TO-POINT QUEUE (each message → exactly one consumer)

 Producer A ─┐                        ┌─▶ Worker 1  (gets m1, m4)
             ├──▶ [ m5 m4 m3 m2 m1 ] ─┼─▶ Worker 2  (gets m2)
 Producer B ─┘        queue           └─▶ Worker 3  (gets m3, m5)

 PUBLISH / SUBSCRIBE (each message → every subscription)

                                  ┌─▶ [queue: thumbnails] ─▶ Thumb svc
 Upload svc ──▶ (photo.uploaded) ─┼─▶ [queue: moderation] ─▶ Mod svc
                     topic        └─▶ [queue: search]     ─▶ Indexer
</pre>
<p class="caption">A queue load-balances work across competing consumers; a topic copies each message to every subscriber.</p>
<p>In practice the two compose: a pub/sub topic fans out to one queue per subscribing service, and each queue is consumed by a pool of competing workers. In AWS this is SNS → SQS; in RabbitMQ a <em>fanout</em> or <em>topic exchange</em> bound to several queues.</p>

<h3>Acknowledgements: the heart of reliability</h3>
<p>The broker must not forget a message just because it handed it to a consumer: the consumer may crash halfway. So delivery is two-phase: <em>deliver</em>, then <em>acknowledge</em> (ack) once processing has succeeded. Only on ack does the broker delete the message.</p>
<ul>
<li><strong>Ack after processing</strong> gives <strong>at-least-once</strong> delivery: a crash after the work but before the ack means the message is delivered again. Your handler must therefore be <strong>idempotent</strong> (see "Idempotency &amp; delivery semantics" in the Distributed systems module).</li>
<li><strong>Ack before processing</strong> (auto-ack) gives <strong>at-most-once</strong>: a crash loses the message. Acceptable for metrics samples, not for payments.</li>
</ul>
<p>RabbitMQ tracks unacked messages per channel: if the consumer's channel or connection closes, its unacked messages are requeued. A <em>prefetch</em> (QoS) limit such as <code>basic.qos(prefetch_count=20)</code> caps how many unacked messages a consumer may hold, which is also your first backpressure knob.</p>

<h4>Visibility timeout (the SQS model)</h4>
<p>SQS has no long-lived connection to watch, so it uses a lease. <code>ReceiveMessage</code> hides the message from other consumers for the <strong>visibility timeout</strong> (default 30 s, max 12 h). If the consumer calls <code>DeleteMessage</code> before it expires, the message is gone. If not (crash, or just slow) it becomes visible again and another worker receives it.</p>
<pre class="diagram">
 t=0s   Worker A receives m1      m1 invisible (timeout 30s)
 t=12s  Worker A crashes          nobody deletes m1
 t=30s  timeout expires           m1 visible again
 t=31s  Worker B receives m1      receiveCount=2; processes, deletes
</pre>
<p class="caption">A visibility timeout turns a consumer crash into a delayed redelivery.</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> set the timeout shorter than your real processing time and a healthy-but-slow worker's message reappears and gets processed twice, in parallel. Set the timeout comfortably above your worst-case processing time (AWS's guidance for Lambda consumers is at least 6x the function timeout), or extend it with <code>ChangeMessageVisibility</code> as a heartbeat for long jobs.</p>
</div>

<h3>Redelivery, poison messages and dead-letter queues</h3>
<p>Some messages will never succeed: malformed JSON, a reference to a deleted user, an image format that crashes the decoder. Such a <strong>poison message</strong> fails, is redelivered, fails again, forever, burning worker time and (in ordered queues) blocking everything behind it.</p>
<p>The standard defence is a <strong>dead-letter queue (DLQ)</strong>: after N failed attempts, the broker moves the message aside. SQS does it with a <em>redrive policy</em> (<code>maxReceiveCount</code>, e.g. 5); RabbitMQ with a <code>x-dead-letter-exchange</code> argument plus a delivery limit on quorum queues (since RabbitMQ 4.0 the default limit is 20 redeliveries, after which the message is dead-lettered, or dropped if no dead-letter exchange is set). Then:</p>
<ul>
<li><strong>Alert</strong> on DLQ depth greater than zero. A silent DLQ is a data-loss bug with extra steps.</li>
<li>Keep the error reason and stack trace with the message (headers or a side table).</li>
<li>Build a <strong>redrive</strong> tool to replay DLQ messages after you fix the bug.</li>
<li>Distinguish <em>transient</em> errors (timeouts, 503: retry with backoff) from <em>permanent</em> ones (validation error: dead-letter immediately, no point retrying 5 times).</li>
</ul>

<h3>Ordering guarantees: FIFO vs best effort</h3>
<p>Most queues are <strong>best-effort ordered</strong>: messages usually come out roughly in the order they went in, but with many workers, retries and redelivery, m2 can finish before m1. SQS Standard explicitly offers "best-effort ordering" and at-least-once delivery with occasional duplicates, in exchange for nearly unlimited throughput.</p>
<p><strong>FIFO</strong> queues guarantee order, but only <em>within a group</em>. SQS FIFO uses a <code>MessageGroupId</code>: messages with the same group (say <code>user-42</code>) are delivered strictly in order, and while any message of a group is in flight no other consumer receives messages from that group; different groups proceed in parallel. SQS FIFO also deduplicates within a 5-minute window using a <code>MessageDeduplicationId</code>. Throughput is lower: about 300 API calls/s per queue, or 3,000 messages/s with batching (high-throughput mode raises this substantially).</p>
<p>Global ordering across all messages means one consumer at a time, which caps throughput at one worker's speed. Almost always the real requirement is "order per entity" (per account, per order, per chat), and that is the partitioning idea you will see again with Kafka.</p>

<table>
<thead><tr><th>Property</th><th>RabbitMQ (classic/quorum queues)</th><th>Amazon SQS Standard</th><th>Amazon SQS FIFO</th></tr></thead>
<tbody>
<tr><td>Delivery</td><td>At-least-once with manual acks</td><td>At-least-once, rare duplicates</td><td>No broker-introduced duplicates; sends deduplicated within 5 min (AWS calls this exactly-once processing), but a message not deleted before its visibility timeout is redelivered</td></tr>
<tr><td>Ordering</td><td>FIFO per queue with one consumer; weaker with many</td><td>Best effort</td><td>Strict per message group</td></tr>
<tr><td>Routing</td><td>Rich: direct, topic, fanout, headers exchanges</td><td>None (pair with SNS/EventBridge)</td><td>None</td></tr>
<tr><td>Ops</td><td>You run it (or use a managed service)</td><td>Fully managed, scales automatically</td><td>Fully managed, throughput limits</td></tr>
<tr><td>Retention</td><td>Until consumed</td><td>Up to 14 days</td><td>Up to 14 days</td></tr>
</tbody>
</table>

<h3>Worked example: an image-thumbnail pipeline</h3>
<div class="callout example">
<p><strong>Worked example:</strong> a photo app receives about 5 million uploads per day, peaking at 3x average in the evening.</p>
<ul>
<li>Average rate: 5,000,000 / 86,400 ≈ 58 uploads/s; peak ≈ 175/s.</li>
<li>A thumbnail job (download from object storage, decode, resize to 4 sizes, upload) takes about 400 ms of one CPU core. One 8-core worker handles about 8 / 0.4 = 20 jobs/s.</li>
<li>Average needs 3 workers; peak needs 9. With a queue you can run 5 workers and let a burst queue up: at peak the backlog grows by ~75 msg/s, so a 2-hour evening peak builds ~540k messages that drain overnight. If the product needs thumbnails within 1 minute, autoscale on queue depth instead.</li>
<li>Message size: keep it small. Send <code>{"photoId": "p_8f3a", "bucket": "uploads", "key": "u42/p_8f3a.jpg", "sizes": [64,256,512,1024]}</code>, not the image bytes (queues cap message size, SQS at 1 MiB and for years only 256 KB, and brokers handle large payloads poorly). This is the "claim check" pattern.</li>
</ul>
</div>
<pre><code data-lang="python">import json, boto3
sqs = boto3.client("sqs")
QUEUE = "https://sqs.us-east-1.amazonaws.com/123456789012/thumbnails"

while True:
    resp = sqs.receive_message(QueueUrl=QUEUE, MaxNumberOfMessages=10,
                               WaitTimeSeconds=20,      # long polling
                               VisibilityTimeout=60)
    for msg in resp.get("Messages", []):
        job = json.loads(msg["Body"])
        try:
            if already_done(job["photoId"]):           # idempotency check
                pass
            else:
                make_thumbnails(job)                    # writes deterministic keys
                mark_done(job["photoId"])
            sqs.delete_message(QueueUrl=QUEUE,
                               ReceiptHandle=msg["ReceiptHandle"])
        except PermanentError:
            send_to_dlq(msg, reason="bad image")        # do not retry
            sqs.delete_message(QueueUrl=QUEUE,
                               ReceiptHandle=msg["ReceiptHandle"])
        except Exception:
            pass   # no delete: message reappears after 60 s; after 5 tries
                   # the redrive policy moves it to the DLQ
</code></pre>
<p>Note what makes this safe: thumbnails are written to deterministic keys (<code>thumbs/p_8f3a/256.jpg</code>) so reprocessing overwrites rather than duplicates; long polling (<code>WaitTimeSeconds=20</code>) avoids paying for empty receives; and the DLQ catches the corrupt JPEG that crashes the decoder every time.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> whenever you put a queue in a design, say four things out loud: the delivery guarantee (almost always at-least-once), how consumers stay idempotent, what happens to poison messages (DLQ plus alert), and whether ordering matters and at what granularity. That covers 90% of the follow-up questions.</p>
</div>
`,
      takeaways: [
        "Queues decouple producers from consumers, absorb traffic spikes and turn transient failures into retries instead of user-facing errors.",
        "A queue gives each message to one of many competing consumers; pub/sub gives each message to every subscriber, often via one queue per subscriber.",
        "Acking after processing gives at-least-once delivery, so every consumer must be idempotent.",
        "Visibility timeouts and connection-based requeueing turn consumer crashes into redeliveries; size the timeout well above p99 processing time.",
        "Poison messages need a dead-letter queue with a retry cap, alerting and a redrive tool.",
        "Strict ordering is usually only needed per entity; FIFO groups or partitions give that without serialising the whole system."
      ],
      quiz: [
        { q: "An SQS consumer takes 45 seconds to process a message but the visibility timeout is 30 seconds. What happens?", options: ["SQS extends the timeout automatically", "The message becomes visible again and another worker may process it concurrently", "The message is moved to the dead-letter queue immediately", "The first worker's DeleteMessage call fails and the message is lost"], answer: 1, explain: "When the timeout expires the message reappears and can be received again, producing duplicate parallel processing. SQS does not extend automatically; you must call ChangeMessageVisibility or raise the timeout." },
        { q: "Which acknowledgement strategy provides at-least-once delivery?", options: ["Auto-ack on delivery", "Ack before starting processing", "Ack after processing has succeeded", "Never ack and rely on retention"], answer: 2, explain: "Acking after success means a crash before the ack causes redelivery, so nothing is lost but duplicates are possible. Acking on or before delivery gives at-most-once." },
        { q: "A message with malformed JSON fails every time it is processed. What is the best handling?", options: ["Retry it indefinitely with exponential backoff", "Increase the visibility timeout", "Switch the queue to FIFO", "Classify it as a permanent error and move it to a dead-letter queue with an alert"], answer: 3, explain: "It is a poison message; retrying cannot fix it. Dead-lettering preserves it for inspection and redrive while unblocking the queue. FIFO would make it worse by blocking its group." },
        { q: "You need all events for a given bank account processed in order, across millions of accounts, at high throughput. What fits best?", options: ["Order per account using a FIFO message group or partition key of the account ID", "A single global FIFO queue with one consumer", "SQS Standard with more workers", "Pub/sub fan-out to one queue per account"], answer: 0, explain: "Per-key ordering keeps each account sequential while different accounts proceed in parallel. A global FIFO serialises everything; Standard queues do not guarantee order; a queue per account does not scale operationally." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 11 (Stream Processing: messaging systems)", "Enterprise Integration Patterns (Hohpe & Woolf): Message Channel, Dead Letter Channel, Claim Check", "Amazon SQS Developer Guide: visibility timeout and dead-letter queues"]
    },
    {
      id: "msg-kafka",
      title: "Kafka and log-based brokers",
      minutes: 18,
      level: "Intermediate",
      summary: "How a partitioned, replicated, append-only log delivers huge throughput, per-key ordering, replay and exactly-once processing, and how to size and configure it.",
      body: `
<p>Traditional queues delete a message once it is acknowledged. That is fine for jobs, but it means a new consumer cannot read yesterday's events, a buggy consumer cannot rewind and reprocess, and every message costs per-message bookkeeping in the broker. Around 2010 LinkedIn built <strong>Kafka</strong> (open-sourced in 2011) around a different idea: the broker is an <strong>append-only log</strong>, consumers just remember a position in it, and messages are kept for a retention period regardless of who has read them. That one change gives you replay, many independent readers and throughput in the millions of messages per second per cluster. Kafka, Amazon Kinesis, Azure Event Hubs, Redpanda and Apache Pulsar are all log-based brokers.</p>

<h3>Topics, partitions and offsets</h3>
<p>A <strong>topic</strong> (say <code>orders</code>) is split into <strong>partitions</strong>. Each partition is an ordered, immutable sequence of records; each record gets a monotonically increasing <strong>offset</strong> within its partition. Partitions are the unit of parallelism, ordering and replication.</p>
<pre class="diagram">
 topic "orders" (3 partitions)          producer: partition =
                                          hash(key) mod 3
 P0 │ 0 │ 1 │ 2 │ 3 │ 4 │ 5 │ 6 │ ← append
 P1 │ 0 │ 1 │ 2 │ 3 │ ← append
 P2 │ 0 │ 1 │ 2 │ 3 │ 4 │ 5 │ ← append

  consumer group "billing": committed offset P0=4, P1=2, P2=6
  consumer group "analytics": committed offset P0=1, P1=0, P2=3
</pre>
<p class="caption">Each consumer group tracks its own offsets, so groups read the same data independently.</p>
<p>A consumer reads sequentially from an offset and periodically <strong>commits</strong> its position, the offset of the next record it will read (stored in the internal <code>__consumer_offsets</code> topic). Rewinding is just seeking to an older offset. Reading does not delete anything.</p>

<h4>Segments and retention</h4>
<p>On disk each partition is a directory of <strong>segment</strong> files (1 GB by default, plus offset and time indexes). Only the newest, <em>active</em> segment is written to. Retention deletes whole old segments once they exceed <code>retention.ms</code> (default 7 days) or <code>retention.bytes</code>. Alternatively <code>cleanup.policy=compact</code> keeps only the latest record per key, which turns a topic into a durable changelog of current state (used for <code>__consumer_offsets</code> itself and for Kafka Streams state). Newer Kafka releases support tiered storage, which offloads old segments to object storage, making months of retention cheap.</p>

<h3>Consumer groups and rebalancing</h3>
<p>Consumers with the same <code>group.id</code> form a <strong>consumer group</strong>. Kafka assigns each partition to exactly one consumer in the group, so the group shares the work like competing consumers, while each partition is still processed in order. Consequences:</p>
<ul>
<li>Max useful parallelism in a group = number of partitions. Twelve partitions and fifteen consumers leaves three idle.</li>
<li>Different groups (billing, analytics, search-indexer) each get every message: that is pub/sub for free.</li>
<li>When consumers join, leave or miss heartbeats (<code>session.timeout.ms</code>) or take too long between polls (<code>max.poll.interval.ms</code>, default 5 minutes), the group <strong>rebalances</strong>: partitions are reassigned.</li>
</ul>
<p>Older "eager" rebalancing stopped the whole group while partitions moved, which is why a rolling deploy of 50 consumers could cause minutes of zero progress. The <strong>cooperative-sticky</strong> assignor moves only the partitions that must move, <strong>static membership</strong> (<code>group.instance.id</code>) lets a restarting pod reclaim its partitions without a rebalance, and the newer consumer rebalance protocol (KIP-848, generally available since Kafka 4.0 but opt-in via <code>group.protocol=consumer</code>; <code>classic</code> is still the default) moves assignment to the broker and rebalances incrementally with no group-wide barrier. After a rebalance a consumer resumes from the last committed offset, so anything processed but not committed is reprocessed: at-least-once again.</p>

<h3>Ordering per partition, and choosing a key</h3>
<p>Kafka guarantees order <strong>only within a partition</strong>. The default partitioner hashes the record key (murmur2) modulo partition count, so all records with the same key land in the same partition in order. Key choice is therefore a design decision:</p>
<ul>
<li>Key by <code>orderId</code>: all events for one order are ordered; load spreads well.</li>
<li>Key by <code>customerId</code>: all of a customer's orders are ordered relative to each other, but a giant B2B customer becomes a <strong>hot partition</strong>.</li>
<li>No key: records are spread (sticky batching), with no ordering relation at all.</li>
</ul>
<div class="callout warn">
<p><strong>Pitfall:</strong> adding partitions to an existing topic changes <code>hash(key) mod N</code>, so a key's new records go to a different partition than its old ones and per-key ordering breaks across the change. Over-provision partitions up front instead of growing later.</p>
</div>

<h3>Replication: ISR, acks and min.insync.replicas</h3>
<p>Each partition has a <strong>replication factor</strong> (typically 3). One replica is the <strong>leader</strong> that serves writes and reads; <strong>followers</strong> fetch from it. Followers that are caught up (within <code>replica.lag.time.max.ms</code>, default 30 s) form the <strong>in-sync replica set (ISR)</strong>. Only ISR members can be elected leader (unless you enable unclean leader election, which can lose data). Cluster metadata and leader election now run on Kafka's built-in Raft quorum, <strong>KRaft</strong>, which replaced ZooKeeper (removed in Kafka 4.0); see "Consensus" in the Distributed module.</p>
<table>
<thead><tr><th>Producer acks</th><th>Write is acknowledged when</th><th>Risk</th></tr></thead>
<tbody>
<tr><td><code>acks=0</code></td><td>Sent on the socket</td><td>Silent loss on any failure</td></tr>
<tr><td><code>acks=1</code></td><td>Leader has written it</td><td>Loss if the leader dies before followers copy it</td></tr>
<tr><td><code>acks=all</code> (default since Kafka 3.0)</td><td>All current ISR members have it</td><td>Safe, if the ISR is big enough</td></tr>
</tbody>
</table>
<p>The catch: if the ISR shrinks to just the leader, <code>acks=all</code> means "the leader has it". So pair it with <code>min.insync.replicas=2</code> on a replication factor 3 topic: writes are rejected (<code>NotEnoughReplicas</code>) unless at least two replicas have them. This tolerates one broker failure with no loss and no unavailability, which is the standard durable configuration.</p>

<h3>Why Kafka is fast</h3>
<ul>
<li><strong>Sequential IO.</strong> Appends and in-order reads are sequential, which disks and SSDs do at hundreds of MB/s, versus random IO at a fraction of that.</li>
<li><strong>The page cache.</strong> Kafka leaves caching to the OS; consumers reading near the tail are served from memory.</li>
<li><strong>Zero-copy.</strong> Records are stored in the same binary format the wire uses, so brokers send file data to sockets with <code>sendfile()</code>, skipping copies into user space. (With TLS enabled the broker must encrypt in user space, so this optimisation is lost.)</li>
<li><strong>Batching and compression.</strong> Producers accumulate records per partition (<code>linger.ms</code>, <code>batch.size</code>) and compress whole batches (lz4, zstd). Waiting 5–10 ms for a batch can multiply throughput several times.</li>
</ul>
<p>A single partition commonly sustains roughly 10 MB/s or more of writes; a modest cluster handles millions of small messages per second. The trade-off is latency: end-to-end latency is typically a few to tens of milliseconds, not microseconds.</p>

<h3>Exactly-once semantics</h3>
<p>Two mechanisms, building on each other:</p>
<ul>
<li><strong>Idempotent producer</strong> (<code>enable.idempotence=true</code>, the default in the Java client since Kafka 3.0; librdkafka-based clients such as confluent-kafka-python still default to false, so set it explicitly): the broker assigns a producer ID and the producer numbers every batch per partition. A retried batch with a sequence number already written is dropped, so network retries no longer create duplicates.</li>
<li><strong>Transactions</strong> (<code>transactional.id</code>): a producer can atomically write to several partitions <em>and</em> commit consumer offsets in one transaction. Consumers with <code>isolation.level=read_committed</code> never see aborted records. This makes a <strong>consume → transform → produce</strong> loop exactly-once; Kafka Streams enables it with one setting.</li>
</ul>
<p>The boundary matters: this is exactly-once <em>within Kafka</em>. If your consumer charges a credit card or writes to Postgres, you are back to at-least-once delivery plus an idempotent side effect (see the inbox pattern in the outbox lesson).</p>

<pre><code data-lang="python">from confluent_kafka import Producer, Consumer

producer = Producer({"bootstrap.servers": "kafka:9092",
                     "acks": "all", "enable.idempotence": True,
                     "linger.ms": 10, "compression.type": "zstd"})
# key = order id → all events for this order go to one partition, in order
producer.produce("orders", key="ord-1001",
                 value='{"type":"OrderPlaced","total":59.90}')
producer.flush()

consumer = Consumer({"bootstrap.servers": "kafka:9092",
                     "group.id": "billing",
                     "enable.auto.commit": False,      # commit after work
                     "auto.offset.reset": "earliest",
                     "partition.assignment.strategy": "cooperative-sticky"})
consumer.subscribe(["orders"])
while True:
    msg = consumer.poll(1.0)
    if msg is None or msg.error():
        continue
    handle_idempotently(msg.key(), msg.value())   # dedupe on event id
    consumer.commit(message=msg, asynchronous=False)
</code></pre>

<h3>Kafka vs RabbitMQ vs SQS vs Pulsar</h3>
<table>
<thead><tr><th>Aspect</th><th>Kafka</th><th>RabbitMQ</th><th>SQS</th><th>Pulsar</th></tr></thead>
<tbody>
<tr><td>Model</td><td>Partitioned log, consumer offsets</td><td>Smart broker, queues and exchanges</td><td>Managed queue with leases</td><td>Log on BookKeeper, brokers stateless</td></tr>
<tr><td>Replay</td><td>Yes, within retention</td><td>No for classic and quorum queues; yes with RabbitMQ Streams (3.9+)</td><td>No</td><td>Yes, plus tiered storage</td></tr>
<tr><td>Ordering</td><td>Per partition</td><td>Per queue</td><td>FIFO per group or none</td><td>Per partition / key</td></tr>
<tr><td>Throughput</td><td>Very high</td><td>Moderate (tens of thousands/s per queue)</td><td>High, managed</td><td>Very high</td></tr>
<tr><td>Best for</td><td>Event streams, CDC, analytics, many readers</td><td>Task queues, complex routing, per-message acks</td><td>Simple AWS job queues, zero ops</td><td>Multi-tenant, geo-replication, queue + stream</td></tr>
</tbody>
</table>

<h3>Worked example: sizing partitions</h3>
<div class="callout example">
<p><strong>Worked example:</strong> a click-tracking topic must handle 200 MB/s at peak (about 400,000 events/s of 500 bytes). Benchmarks show one partition handles about 20 MB/s of producer writes, and one consumer instance can process about 8 MB/s because it enriches events against a cache.</p>
<ul>
<li>Producer side: 200 / 20 = 10 partitions.</li>
<li>Consumer side: 200 / 8 = 25 partitions (each needs its own consumer to keep up).</li>
<li>Partitions = max(10, 25) = 25; add headroom for 2x growth over two years and to avoid re-partitioning later: about <strong>50 partitions</strong>.</li>
<li>Storage: 200 MB/s × 86,400 s ≈ 17 TB/day peak-equivalent; with 3 days retention and replication factor 3, plan for up to about 155 TB raw (less at average load), a strong case for tiered storage.</li>
</ul>
<p>Do not go to 5,000 partitions "just in case": each partition adds open files, replication traffic, longer leader failover and more rebalance work. Tens to low hundreds per topic is typical.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you choose Kafka, immediately state the partition key and why ("keyed by rideId so each ride's events are ordered"), the replication settings (RF 3, acks=all, min ISR 2), and that consumers are at-least-once and idempotent. Choosing classic Kafka consumer groups for a simple job queue with per-message retries is often a smell; SQS or RabbitMQ fits better. (Kafka 4.2 made <strong>share groups</strong>, KIP-932 "Queues for Kafka", production-ready: consumers share partitions and acknowledge or release individual records, but per-partition ordering is not preserved.)</p>
</div>
`,
      takeaways: [
        "Kafka is a partitioned, replicated append-only log; consumers track offsets, so data can be replayed and read by many groups independently.",
        "Ordering is guaranteed only within a partition, and the key determines the partition, so the key choice decides what is ordered and where hot spots appear.",
        "Within a consumer group each partition goes to one consumer, so partition count caps parallelism; rebalances reassign partitions and cause reprocessing of uncommitted work.",
        "Durable writes need replication factor 3, acks=all and min.insync.replicas=2.",
        "Throughput comes from sequential IO, the page cache, zero-copy transfer and batched, compressed writes.",
        "Idempotent producers and transactions give exactly-once within Kafka; external side effects still need idempotent consumers."
      ],
      quiz: [
        { q: "A topic has 8 partitions and a consumer group has 12 consumers. What happens?", options: ["Each partition is shared by 1.5 consumers on average", "Kafka creates 4 extra partitions automatically", "8 consumers get one partition each and 4 sit idle", "The group is rejected until consumers equal partitions"], answer: 2, explain: "Within a group each partition is assigned to exactly one consumer, so parallelism is capped at the partition count. Extra consumers are idle standbys." },
        { q: "With replication factor 3, acks=all and min.insync.replicas=2, two brokers holding a partition fail. What happens to writes to that partition?", options: ["They succeed with only the leader acknowledging", "They are rejected with NotEnoughReplicas until another replica catches up", "They are silently buffered on the broker", "They are routed to another partition"], answer: 1, explain: "With only one in-sync replica left, the minimum of 2 is not met, so the broker refuses acks=all writes. That favours durability over availability, which is the point of the setting." },
        { q: "Why does adding partitions to a keyed topic risk breaking ordering?", options: ["The mapping hash(key) mod N changes, so a key's new records can land in a different partition than its older ones", "Kafka rewrites all existing records into new partitions", "Consumer offsets are reset to zero", "Replication factor drops during the change"], answer: 0, explain: "Existing data stays where it is, but new records for the same key may go to another partition, so a consumer can see them out of order relative to the old records." },
        { q: "A service consumes from Kafka and charges customers through a payment API. Kafka transactions are enabled. Is the charge exactly-once?", options: ["Yes, read_committed guarantees it", "Yes, the idempotent producer deduplicates the API calls", "Only if auto-commit is enabled", "No, exactly-once covers Kafka reads and writes only; the external call needs its own idempotency key"], answer: 3, explain: "Kafka's exactly-once covers consume-transform-produce within Kafka. A side effect in an external system can still be repeated after a crash, so it must be idempotent." },
        { q: "Which factor contributes most to Kafka's high throughput?", options: ["Storing each message as a separate file", "Sequential appends with batching, compression and zero-copy reads", "Acknowledging and deleting each message individually", "Keeping all data in the JVM heap"], answer: 1, explain: "Kafka's design leans on sequential disk IO, the OS page cache, sendfile zero-copy and batched compressed writes. Per-message deletion and heap caching are what it avoids." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 11 (Partitioned logs)", "Kafka: The Definitive Guide (Shapira et al.), ch. 4-6", "Jay Kreps, 'The Log: What every software engineer should know about real-time data's unifying abstraction'"]
    },
    {
      id: "msg-patterns",
      title: "Messaging patterns: fan-out, retries, backpressure and lag",
      minutes: 16,
      level: "Intermediate",
      summary: "The everyday patterns built on queues and logs: competing consumers, fan-out, request-reply, priorities, delays, batching, backpressure, lag monitoring and retry topics.",
      body: `
<p>Once a broker is in place, the same handful of problems shows up in every team: how to spread work over many workers, how to send one event to several services, what to do when a downstream API is down for an hour, how to stop a fast producer from drowning a slow consumer, and how to know you are falling behind. These are solved problems with names; knowing the names lets you design faster and discuss trade-offs precisely. Most come from <em>Enterprise Integration Patterns</em> (Hohpe &amp; Woolf) and still apply to RabbitMQ, SQS, Kafka and cloud event buses alike.</p>

<h3>Work queues (competing consumers)</h3>
<p>Many identical workers read from one queue; each message goes to exactly one of them. Throughput scales roughly linearly with workers until the downstream dependency (database, API) saturates. This is the default for background jobs: sending email, transcoding video, generating PDFs. Scale workers on <strong>queue depth or age of the oldest message</strong>, not CPU: a queue of 50,000 emails with workers at 20% CPU (waiting on SMTP) still needs more workers. Tools like KEDA autoscale Kubernetes deployments directly from SQS depth or Kafka lag.</p>

<h3>Fan-out (publish/subscribe)</h3>
<p>One event, many independent reactions. <code>OrderPlaced</code> should trigger a confirmation email, a loyalty-points update and an analytics record. The publisher should not know the list. Implementations: SNS topic → one SQS queue per subscriber; RabbitMQ fanout exchange → one queue per service; Kafka topic → one consumer group per service. Each subscriber gets its own queue or offset, so a slow analytics consumer never delays email.</p>

<h3>Request-reply over queues</h3>
<p>Sometimes you want a response but still want the broker's buffering and load balancing (for example an RPC to a pool of GPU workers). The requester includes a <strong>reply-to</strong> address and a <strong>correlation ID</strong>; the worker publishes its result to that address with the same ID.</p>
<pre class="diagram">
 Client ─(1) {corrId: c7, replyTo: "replies.c3"}─▶ [requests]
                                                       │
                                                       ▼
                                                    Worker
                                                       │ (2) result,
                                                       ▼     corrId c7
 Client ◀─(3) match corrId c7 ─── [replies.c3] ◀───────┘
 (waits with a timeout; ignores replies with unknown corrIds)
</pre>
<p class="caption">Correlation IDs match replies to requests; each client owns a reply queue.</p>
<p>Use it sparingly. It combines the latency of messaging with the coupling of RPC, and the requester still needs a timeout and a plan for late or duplicate replies. If the caller really blocks on the answer, plain HTTP or gRPC is usually simpler. Request-reply shines when the work is long and the reply can be processed asynchronously.</p>

<h3>Priority queues</h3>
<p>Password-reset emails should not wait behind a 2-million-message marketing blast. Options:</p>
<ul>
<li><strong>Broker priorities:</strong> RabbitMQ classic queues support <code>x-max-priority</code> (keep levels small, e.g. 0–5); quorum queues, since RabbitMQ 4.0, support just two levels, normal and high. SQS and Kafka have no per-message priority.</li>
<li><strong>Separate queues per priority</strong> (portable and the most common): <code>email-critical</code>, <code>email-bulk</code>, with dedicated workers or weighted polling (check critical first, or poll 4:1).</li>
</ul>
<p>Watch for <strong>starvation</strong>: strict priority means bulk mail never goes out during a busy day. Weighted or reserved capacity avoids it.</p>

<h3>Delayed and scheduled messages</h3>
<p>"Send a reminder if the cart is still abandoned in 1 hour" or "retry in 5 minutes". SQS supports <code>DelaySeconds</code> up to 15 minutes per message; RabbitMQ has a delayed-message exchange plugin or a TTL plus dead-letter trick; Kafka has no native delay. For delays of hours or days, or for millions of timers, store them in a database table indexed by <code>due_at</code> and have a scheduler poll and publish when due (or use a durable timer service like EventBridge Scheduler or a workflow engine). The "Distributed job scheduler" case study goes deeper.</p>

<h3>Batching</h3>
<p>Per-message overhead (a network round trip, an fsync, a DB transaction) dominates small messages. Batching amortises it: SQS <code>SendMessageBatch</code> and <code>ReceiveMessage</code> take up to 10 messages; Kafka producers batch by <code>linger.ms</code>; consumers can insert 500 rows in one <code>INSERT</code> instead of 500. The trade-off is latency (you wait to fill the batch) and failure granularity: if one record in a batch is bad, you need partial-failure handling so you do not retry the 499 good ones forever.</p>

<h3>Backpressure and flow control</h3>
<p>A queue hides a speed mismatch; it does not remove it. If producers outrun consumers for long enough, something gives: broker memory or disk, message age (SLA breach), or retention (Kafka deletes data the consumer has not read yet). Backpressure means slowing the producer down instead of letting the system fail somewhere unexpected.</p>
<ul>
<li><strong>Consumer-side limits:</strong> RabbitMQ <code>prefetch_count</code>, Kafka <code>max.poll.records</code> and <code>pause()</code>/<code>resume()</code> on partitions while a local buffer drains.</li>
<li><strong>Bounded queues:</strong> RabbitMQ <code>x-max-length</code> with overflow <code>reject-publish</code>; memory and disk alarms that block publishers.</li>
<li><strong>Producer-side:</strong> Kafka producers block when <code>buffer.memory</code> is full; the API in front of them should then shed load with <code>429</code> or <code>503</code> rather than queue unbounded in-process.</li>
<li><strong>Rate-limit the consumer to protect downstream:</strong> if the payment provider allows 100 calls/s, consumers must not exceed it no matter how deep the queue gets.</li>
</ul>

<h3>Consumer lag: the one metric to watch</h3>
<p>For Kafka, <strong>lag</strong> per partition = log-end offset minus the group's committed offset. Sum it per group. But a raw number is ambiguous: 100,000 messages of lag is 1 second at 100k msg/s and about 33 minutes at 50 msg/s. Better signals:</p>
<ul>
<li><strong>Time lag:</strong> age of the oldest unprocessed message (SQS exposes <code>ApproximateAgeOfOldestMessage</code>).</li>
<li><strong>Lag trend:</strong> alert when lag grows steadily for 10+ minutes, not on a single spike.</li>
<li><strong>Per-partition lag:</strong> one stuck partition (a poison message, a hot key) hides inside a healthy total.</li>
</ul>
<div class="callout example">
<p><strong>Worked example:</strong> a group consuming <code>payments</code> shows lag rising from 0 to 360,000 over 30 minutes while producers write 1,000 msg/s. Lag grows by 360,000 / 1,800 s = 200 msg/s, so consumers are processing only about 800 msg/s. The newest message now waits behind 360,000 others, about 360,000 / 800 = 7.5 minutes of time lag, and that grows by roughly 15 seconds every minute. Retention is 24 hours, so data loss is days away, but the business SLA (payments confirmed within 2 minutes) is already broken. Action: add consumers (if partitions allow) or find the slow dependency. Lag tells you <em>that</em> you are behind; traces tell you <em>why</em>.</p>
</div>

<h3>Retry topics with exponential backoff</h3>
<p>In SQS, a failed message simply reappears after its visibility timeout. In Kafka, a consumer in a regular consumer group cannot "skip and come back" within a partition (share groups, production-ready since Kafka 4.2, add per-record redelivery but give up ordering): either it blocks the partition retrying (everything behind waits) or it moves on and the message is lost. The common solution, popularised by Uber's engineering blog, is a chain of <strong>retry topics</strong> with increasing delays, ending in a dead-letter topic.</p>
<pre class="diagram">
 orders ─▶ main consumer ── fail ──▶ orders.retry.1m ─▶ retry consumer
                                          (waits until ts + 1m)
                                               │ fail
                                               ▼
                                     orders.retry.10m ─▶ retry consumer
                                               │ fail
                                               ▼
                                     orders.retry.1h  ─▶ retry consumer
                                               │ fail
                                               ▼
                                     orders.dlt (alert, manual redrive)
</pre>
<p class="caption">Failed records move to progressively slower retry topics, so the main partition keeps flowing.</p>
<p>Each retry consumer checks a header holding the earliest retry time and pauses that partition until it arrives. Add <strong>jitter</strong> to backoff so a recovering dependency is not hit by synchronized retries (see "Resilience patterns" in the Architecture module). Spring Kafka offers this as <code>@RetryableTopic</code>.</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> retry topics break per-key ordering. If <code>OrderPlaced</code> for order 42 goes to the retry topic and <code>OrderCancelled</code> for order 42 succeeds on the main topic, the cancel is applied first. When ordering matters, either block the partition (and alert fast) or park all later events of the same key until the failed one is resolved.</p>
</div>

<h3>Ordering vs parallelism</h3>
<p>Every ordering guarantee costs parallelism. The spectrum:</p>
<table>
<thead><tr><th>Approach</th><th>Ordering</th><th>Parallelism</th><th>Typical use</th></tr></thead>
<tbody>
<tr><td>Single queue, single consumer</td><td>Total order</td><td>1 worker</td><td>Small, strictly sequential ledgers</td></tr>
<tr><td>Partition / message group by key</td><td>Per key</td><td>Number of partitions or groups</td><td>Orders, accounts, rides</td></tr>
<tr><td>Per-key parallel consumer within a partition</td><td>Per key</td><td>Number of distinct in-flight keys</td><td>High fan-in topics with slow handlers</td></tr>
<tr><td>Unordered competing consumers</td><td>None</td><td>Unlimited</td><td>Independent jobs (thumbnails, emails)</td></tr>
</tbody>
</table>
<p>Two practical escapes from the trade-off: make handlers <strong>order-insensitive</strong> (carry a version number and ignore stale updates, "last write by version wins"), or make the key finer (<code>orderId</code> rather than <code>customerId</code>) so ordering applies only where it truly matters.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when an interviewer asks "what if the downstream is slow or down?", walk the chain: bounded prefetch on consumers, retries with exponential backoff and jitter, retry topics or visibility timeouts, a DLQ with alerting, lag-based autoscaling, and load shedding at the edge when queues pass a threshold.</p>
</div>
`,
      takeaways: [
        "Competing consumers scale background work; autoscale them on queue depth or message age rather than CPU.",
        "Fan-out gives each subscriber its own queue, consumer group or offset so a slow subscriber never delays the others.",
        "Queues hide speed mismatches but do not remove them; backpressure through prefetch limits, bounded queues and load shedding keeps failures predictable.",
        "Monitor consumer lag in time and per partition, and alert on sustained growth.",
        "Retry topics with exponential backoff keep Kafka partitions flowing but can break per-key ordering.",
        "Ordering always costs parallelism; order per key, or make handlers tolerate reordering with versions."
      ],
      quiz: [
        { q: "Email workers sit at 15% CPU while the queue holds 80,000 messages and is growing. What should drive autoscaling?", options: ["CPU utilisation, since it is low", "Queue depth or age of the oldest message", "Memory usage of the broker", "Number of producer instances"], answer: 1, explain: "Workers are I/O-bound waiting on SMTP, so CPU says nothing about backlog. Depth or message age directly measures whether consumers keep up." },
        { q: "Why do Kafka consumers commonly use retry topics instead of retrying in place?", options: ["Kafka cannot store a message twice", "Retrying in place is forbidden by the protocol", "Retrying in place blocks every later message in the partition", "Retry topics guarantee ordering"], answer: 2, explain: "A partition is consumed in order, so a message stuck in retry blocks everything behind it. Retry topics unblock the partition at the cost of ordering." },
        { q: "A consumer group shows a total lag of 50,000 messages. What extra information best tells you whether this is a problem?", options: ["The time lag and its trend, per partition", "The number of brokers in the cluster", "The replication factor of the topic", "The producer's compression codec"], answer: 0, explain: "50,000 messages can be one second or one hour of delay. Time lag and whether it is growing, broken down per partition to spot one stuck partition, tell you if the SLA is at risk." },
        { q: "Password-reset emails sit behind a large marketing batch on SQS. What is the most practical fix?", options: ["Switch to SQS FIFO", "Raise the visibility timeout", "Add more producers", "Use separate queues for critical and bulk email with dedicated or weighted consumers"], answer: 3, explain: "SQS has no per-message priority, so separate queues with prioritised consumption is the standard approach. FIFO and visibility timeouts do not change priority." }
      ],
      reading: ["Enterprise Integration Patterns (Hohpe & Woolf): Competing Consumers, Request-Reply, Correlation Identifier", "Uber Engineering: 'Building Reliable Reprocessing and Dead Letter Queues with Apache Kafka'", "Designing Data-Intensive Applications, ch. 11 (Messaging systems)"]
    },
    {
      id: "msg-event-driven",
      title: "Event-driven architecture",
      minutes: 16,
      level: "Intermediate",
      summary: "Designing systems around facts that happened: commands vs events, notification vs state transfer, choreography vs orchestration, schemas, versioning and the pitfalls that come with it.",
      body: `
<p>In a request-driven system the checkout service calls payments, then inventory, then email, then loyalty, and it must know all four, wait for all four and fail if any is down. Every new feature that cares about orders ("send a fraud signal", "update the recommendations model") means editing checkout. <strong>Event-driven architecture (EDA)</strong> inverts this: checkout announces a fact, <code>OrderPlaced</code>, and any service that cares subscribes. The producer does not know or wait for its consumers. This gives looser coupling and better resilience, at the price of harder reasoning about "what happens when", eventual consistency and new kinds of operational debt.</p>

<h3>Commands vs events: who owns the decision</h3>
<table>
<thead><tr><th></th><th>Command</th><th>Event</th></tr></thead>
<tbody>
<tr><td>Grammar</td><td>Imperative: <code>ReserveStock</code>, <code>ChargeCard</code></td><td>Past tense: <code>StockReserved</code>, <code>OrderPlaced</code></td></tr>
<tr><td>Intent</td><td>Asks one specific receiver to do something</td><td>States a fact that already happened</td></tr>
<tr><td>Receivers</td><td>Exactly one handler</td><td>Zero, one or many subscribers</td></tr>
<tr><td>Can be rejected?</td><td>Yes (out of stock, card declined)</td><td>No; you can only react to it</td></tr>
<tr><td>Coupling</td><td>Sender depends on the receiver's API</td><td>Receivers depend on the sender's event schema</td></tr>
</tbody>
</table>
<p>The distinction is about <strong>ownership</strong>. A command means the sender decides what should happen next; an event means each receiver decides. Both travel over the same brokers; naming them correctly prevents designs where an "event" called <code>SendWelcomeEmail</code> is really a command in disguise, coupling the producer to the email service anyway.</p>

<h3>Event notification vs event-carried state transfer</h3>
<p>Martin Fowler distinguishes several flavours of "event-driven". The two you choose between daily:</p>
<pre class="diagram">
 EVENT NOTIFICATION (thin event)
 Orders ──{OrderPlaced, orderId: 981}──▶ Shipping
                                            │ GET /orders/981
 Orders ◀───────────────────────────────────┘ (callback for details)

 EVENT-CARRIED STATE TRANSFER (fat event)
 Orders ──{OrderPlaced, orderId: 981, items:[...], address:{...},
           total: 59.90, customerTier: "gold"}──▶ Shipping
                                   (keeps a local copy, no callback)
</pre>
<p class="caption">Thin events trigger a callback; fat events carry the state the consumer needs.</p>
<table>
<thead><tr><th>Aspect</th><th>Event notification</th><th>Event-carried state transfer</th></tr></thead>
<tbody>
<tr><td>Payload</td><td>ID and type</td><td>Full relevant state</td></tr>
<tr><td>Runtime coupling</td><td>Consumer calls producer; producer must be up</td><td>None; consumer works if producer is down</td></tr>
<tr><td>Load on producer</td><td>N subscribers → N callbacks per event</td><td>None beyond publishing</td></tr>
<tr><td>Freshness</td><td>Callback sees the latest state</td><td>Consumer sees state as of the event</td></tr>
<tr><td>Schema coupling</td><td>Small</td><td>Larger; payload becomes a public contract</td></tr>
</tbody>
</table>
<p>A useful middle ground: include the fields most consumers need plus a version number, and let rare consumers call back for the rest. (The other two flavours Fowler lists, event sourcing and CQRS, get their own lesson next.)</p>

<h3>Choreography vs orchestration</h3>
<p>When a business process spans services, someone must coordinate it.</p>
<pre class="diagram">
 CHOREOGRAPHY (each service reacts to events)

 Order ──OrderPlaced──▶ Payment ──PaymentCaptured──▶ Inventory
   ▲                                                    │
   └──────── OrderShipped ◀── Shipping ◀──StockReserved─┘

 ORCHESTRATION (a coordinator sends commands)

                        ┌─ ChargeCard ─────▶ Payment
                        │◀ CardCharged ──────┘
 Order ──▶ Orchestrator ┼─ ReserveStock ───▶ Inventory
                        │◀ StockReserved ────┘
                        └─ CreateShipment ─▶ Shipping
</pre>
<p class="caption">Choreography spreads the flow across services; orchestration puts it in one place.</p>
<table>
<thead><tr><th></th><th>Choreography</th><th>Orchestration</th></tr></thead>
<tbody>
<tr><td>Where the flow lives</td><td>Implicit, across subscribers</td><td>Explicit, in one component</td></tr>
<tr><td>Coupling</td><td>Low; add a subscriber without touching others</td><td>Orchestrator knows every participant</td></tr>
<tr><td>Visibility</td><td>Hard: "what state is order 981 in?"</td><td>Easy: ask the orchestrator</td></tr>
<tr><td>Change a step order</td><td>Edit several services</td><td>Edit one workflow</td></tr>
<tr><td>Good for</td><td>Simple flows, broadcast reactions (email, analytics)</td><td>Multi-step business transactions with compensation</td></tr>
</tbody>
</table>
<p>Real systems mix them: orchestrate the core transaction (payment, stock, shipment) and choreograph the side effects (notifications, analytics, search). The "Sagas" lesson builds both versions in detail.</p>

<h3>Event schemas and a schema registry</h3>
<p>Once ten teams consume <code>OrderPlaced</code>, its schema is a public API, and a producer renaming <code>total</code> to <code>amount</code> breaks ten consumers at 3 a.m. Treat schemas as contracts:</p>
<ul>
<li><strong>Use a schema language:</strong> Avro, Protobuf or JSON Schema. Avro and Protobuf are compact binary formats with well-defined evolution rules (in DDIA's example record, 32 bytes in Avro and 33 in Protobuf versus 81 bytes of compact JSON).</li>
<li><strong>Use a schema registry</strong> (Confluent Schema Registry, AWS Glue Schema Registry, Apicurio). Producers register the schema and embed only a small schema ID in each message (Confluent's wire format is one magic byte plus a 4-byte ID); consumers fetch and cache the schema by ID.</li>
<li><strong>Enforce compatibility at registration time</strong>, so an incompatible change fails in CI rather than in production.</li>
</ul>
<table>
<thead><tr><th>Mode</th><th>Guarantee</th><th>Upgrade order</th></tr></thead>
<tbody>
<tr><td>BACKWARD (Confluent default)</td><td>Consumers on the new schema can read data written with the previous one</td><td>Upgrade consumers first</td></tr>
<tr><td>FORWARD</td><td>Consumers on the previous schema can read data written with the new one</td><td>Upgrade producers first</td></tr>
<tr><td>FULL</td><td>Both directions</td><td>Any order</td></tr>
<tr><td>*_TRANSITIVE</td><td>Same, checked against all past versions, not just the last</td><td>Needed if consumers replay old data</td></tr>
</tbody>
</table>
<p>The safe moves in practice: <strong>add optional fields with defaults</strong>, never rename or change a field's type, never reuse a Protobuf field number (mark it <code>reserved</code>), and remove fields only after all consumers stop reading them.</p>
<pre><code data-lang="json">{
  "type": "record", "name": "OrderPlaced", "namespace": "shop.orders.v1",
  "fields": [
    {"name": "eventId",    "type": "string"},
    {"name": "occurredAt", "type": {"type": "long", "logicalType": "timestamp-millis"}},
    {"name": "orderId",    "type": "string"},
    {"name": "customerId", "type": "string"},
    {"name": "totalCents", "type": "long"},
    {"name": "currency",   "type": "string", "default": "USD"},
    {"name": "couponCode", "type": ["null", "string"], "default": null}
  ]
}
</code></pre>

<h3>Versioning events</h3>
<p>Every event should carry an <strong>envelope</strong> of metadata, independent of its payload: a unique <code>eventId</code> (for dedup), <code>type</code> and <code>version</code>, <code>occurredAt</code>, <code>source</code>, plus <code>correlationId</code> (the whole business flow) and <code>causationId</code> (the event that caused this one). The CNCF <em>CloudEvents</em> spec standardises the core ones (<code>id</code>, <code>source</code>, <code>type</code>, <code>time</code>, plus <code>dataschema</code> for versioning); correlation and causation IDs go in extension attributes. For evolution:</p>
<ul>
<li><strong>Additive change:</strong> same event type, new optional field. Old consumers ignore it.</li>
<li><strong>Breaking change:</strong> a new type or version (<code>OrderPlaced.v2</code>, or a new topic). Dual-publish v1 and v2 during the migration, track which consumers still read v1, then retire it.</li>
<li><strong>Translate at the edge:</strong> if an external partner's format changes, a small adapter service maps it to your internal event so the change does not ripple inward.</li>
</ul>

<div class="callout example">
<p><strong>Worked example:</strong> an online retailer processes about 2 million orders a day. Moving from synchronous calls to an <code>OrderPlaced</code> event cut checkout p99 latency from about 1.8 s (five sequential downstream calls) to about 300 ms (one DB write plus one publish), and a 20-minute outage of the loyalty service no longer failed any checkouts: loyalty simply caught up from its backlog of ~28,000 events when it recovered. The cost: the order-confirmation page could no longer show "points earned" immediately, so the UI was changed to "points will appear shortly".</p>
</div>

<h3>Pitfalls of event-driven systems</h3>
<ul>
<li><strong>Event spaghetti.</strong> After two years nobody can say what happens when an order is placed: 14 subscribers, some emitting further events, some in cycles. Keep an event catalogue (AsyncAPI documents, a registry with owners) and draw the flows for critical processes.</li>
<li><strong>Debugging.</strong> There is no stack trace across a broker. Propagate <code>correlationId</code> and trace context (W3C <code>traceparent</code> in message headers) and use distributed tracing (see "Observability" in the Reliability module).</li>
<li><strong>Eventual consistency in the UX.</strong> A user places an order and the "My orders" page, built from a projection, does not show it yet. Fixes: read-your-writes by returning the created resource and rendering it optimistically, routing the user's next read to the source of truth, or explicit "processing" states.</li>
<li><strong>Duplicates and reordering.</strong> Every consumer must be idempotent and tolerate out-of-order events (version numbers per entity help).</li>
<li><strong>Lost events from dual writes.</strong> Writing to the database and publishing to the broker separately will eventually lose or invent events; the outbox lesson solves this.</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not make everything an event. Use synchronous calls when the caller needs the answer to continue (price lookup, authorization check), and events when the producer does not care who reacts or when. Saying "the payment authorization is a synchronous call, the confirmation email and analytics are events" shows judgement.</p>
</div>
`,
      takeaways: [
        "Commands ask one receiver to do something and can be rejected; events state facts and let each subscriber decide how to react.",
        "Thin notification events keep schemas small but create callbacks and runtime coupling; fat events remove the coupling but make the payload a public contract.",
        "Choreography keeps services decoupled but hides the flow; orchestration makes the flow explicit and is better for multi-step transactions.",
        "Use a schema registry with enforced compatibility and only make additive changes; breaking changes get a new event version with a migration period.",
        "Every event needs an envelope with a unique id, type, version, timestamps and correlation id for dedup and tracing.",
        "Plan for event spaghetti, cross-service debugging and eventual consistency in the UI from day one."
      ],
      quiz: [
        { q: "Which message is best modelled as an event rather than a command?", options: ["ChargeCard", "ReserveStock", "PaymentCaptured", "SendWelcomeEmail"], answer: 2, explain: "PaymentCaptured is a past-tense fact that any number of services may react to. The others ask a specific service to do something and can be rejected, so they are commands." },
        { q: "A schema subject uses BACKWARD compatibility. Which change will the registry accept?", options: ["Adding a new optional field with a default value", "Renaming the field total to amount", "Changing totalCents from long to string", "Adding a new required field without a default"], answer: 0, explain: "A new reader can fill in a missing optional field from its default when reading old data. Renames, type changes and required fields without defaults break readers of old data." },
        { q: "What is the main advantage of event-carried state transfer over event notification?", options: ["Smaller messages", "Consumers can act without calling back to the producer, so they keep working when it is down", "Consumers always see the latest state", "No schema management is required"], answer: 1, explain: "Fat events carry the data consumers need, removing runtime dependency and callback load. They are larger, may be slightly stale, and need careful schema management." },
        { q: "Support cannot tell which step an order is stuck in, because the flow is spread across six services reacting to each other's events. What change most directly helps?", options: ["Switch the broker from RabbitMQ to Kafka", "Make all events thinner", "Increase the number of partitions", "Move the core flow into an orchestrator that records each step's state"], answer: 3, explain: "This is the main weakness of choreography. An orchestrator owns the workflow state, so 'where is order 981?' is a single query. Changing brokers or partitions does not add visibility." }
      ],
      reading: ["Martin Fowler, 'What do you mean by Event-Driven?'", "Building Event-Driven Microservices (Adam Bellemare), ch. 3-4", "Designing Data-Intensive Applications, ch. 4 (Encoding and Evolution)", "Building Microservices, 2nd ed. (Sam Newman), ch. 4 and 6"]
    },
    {
      id: "msg-event-sourcing-cqrs",
      title: "Event sourcing and CQRS",
      minutes: 17,
      level: "Advanced",
      summary: "Storing state as an append-only sequence of events, rebuilding it with snapshots and projections, separating read and write models with CQRS, and knowing when the complexity pays off.",
      body: `
<p>A normal database stores <em>current state</em>: the <code>accounts</code> row says the balance is 120. How did it get there? Which deposit was reversed last Tuesday? What was the balance at month end? With update-in-place, that history is gone unless you built audit tables on the side. <strong>Event sourcing</strong> flips the model: the source of truth is the <strong>sequence of events</strong> that happened (<code>AccountOpened</code>, <code>MoneyDeposited</code>, <code>MoneyWithdrawn</code>), and current state is derived by replaying them. Accountants have worked this way for centuries: a ledger is never edited, only appended to, and the balance is a sum. <strong>CQRS</strong> (Command Query Responsibility Segregation) is the companion idea of using separate models for writes and reads; event sourcing is almost always paired with CQRS, while CQRS is also common on its own.</p>

<h3>The event store</h3>
<p>Events are grouped into <strong>streams</strong>, one per aggregate (one bank account, one order). The store supports two essential operations: append events to a stream, and read a stream in order. Appends use <strong>optimistic concurrency</strong>: the writer states the version it based its decision on, and the append fails if someone else appended first.</p>
<pre><code data-lang="sql">CREATE TABLE events (
  stream_id    TEXT        NOT NULL,   -- e.g. 'account-7781'
  version      INT         NOT NULL,   -- 1, 2, 3 ... per stream
  event_type   TEXT        NOT NULL,   -- 'MoneyDeposited'
  schema_ver   INT         NOT NULL DEFAULT 1,
  payload      JSONB       NOT NULL,
  metadata     JSONB       NOT NULL,   -- correlationId, userId, ...
  global_pos   BIGSERIAL,              -- order across all streams
  recorded_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (stream_id, version)     -- the concurrency check
);
-- Append: INSERT with version = expected + 1.
-- A unique-key violation means a concurrent writer won: reload and retry.
</code></pre>
<p>You can build this on Postgres (as above), use a purpose-built store like EventStoreDB, or use a framework (Axon, Marten). Kafka is a poor primary event store for aggregates: it cannot efficiently read "all events for account 7781" or enforce an expected version per stream. It is excellent for <em>distributing</em> events after they are stored.</p>

<h3>Rebuilding state: a bank account</h3>
<p>The aggregate loads its stream, applies each event to rebuild state, validates a command against that state, and emits new events. Business rules live in command handling; <code>apply</code> must be pure and never fail, because past events are facts.</p>
<pre><code data-lang="python">class Account:
    def __init__(self):
        self.balance, self.version, self.closed = 0, 0, False

    # --- state is rebuilt by applying past events (pure, never fails)
    def apply(self, e):
        if e.type == "AccountOpened":   self.balance = 0
        elif e.type == "MoneyDeposited": self.balance += e.data["amount"]
        elif e.type == "MoneyWithdrawn": self.balance -= e.data["amount"]
        elif e.type == "AccountClosed":  self.closed = True
        self.version = e.version

    # --- commands validate against current state and return NEW events
    def withdraw(self, amount):
        if self.closed:
            raise ValueError("account closed")
        if amount &gt; self.balance:
            raise ValueError("insufficient funds")
        return [Event("MoneyWithdrawn", {"amount": amount})]

def handle_withdraw(store, account_id, amount):
    acct = Account()
    snap = store.load_snapshot(account_id)          # optional shortcut
    if snap:
        acct.balance, acct.version, acct.closed = snap.balance, snap.version, snap.closed
    for e in store.read_stream(account_id, after=acct.version):
        acct.apply(e)
    new_events = acct.withdraw(amount)
    # fails with ConcurrencyError if another writer appended meanwhile
    store.append(account_id, new_events, expected_version=acct.version)
</code></pre>
<p>Replaying <code>Opened → Deposited 100 → Deposited 50 → Withdrawn 30</code> yields a balance of 120 at version 4. If two withdrawals of 100 race, both read version 4, both pass validation, but only one append at version 5 succeeds; the other reloads, sees a balance of 20 and is rejected. No locks, no lost update.</p>

<h3>Snapshots</h3>
<p>A busy merchant account with 2 million events cannot be replayed on every command. A <strong>snapshot</strong> stores the derived state at some version (say every 500 events); loading means "latest snapshot, then the events after it", so at most ~500 events are applied. Snapshots are a cache: they can be deleted and rebuilt from events at any time, and must be invalidated if the <code>apply</code> logic changes. Most aggregates have tens of events and never need one; add snapshots when load time measurably hurts.</p>

<h3>Projections and CQRS</h3>
<p>An event stream is great for writes and terrible for queries like "all accounts with a balance over 10,000 in London". So you build <strong>projections</strong> (also called read models or materialized views): consumers that subscribe to the event stream and maintain query-optimised tables. That is CQRS: the <strong>write model</strong> (aggregates and the event store) enforces invariants; one or more <strong>read models</strong> answer queries, each shaped for its screen or API.</p>
<pre class="diagram">
             COMMAND SIDE                          QUERY SIDE
 ┌────────┐  Withdraw(7781, 30)   ┌──────────────┐
 │ Client │──────────────────────▶│ Command      │
 └───┬────┘                       │ handler +    │
     │                            │ Account agg. │
     │                            └──────┬───────┘
     │                                   │ append (expected version)
     │                            ┌──────▼───────┐   publish /
     │                            │ Event store  │── subscribe ─┐
     │                            │ (append-only)│              │
     │                            └──────────────┘              ▼
     │                                         ┌─────────────────────┐
     │                                         │ Projectors          │
     │                                         └──┬─────────┬──────┬─┘
     │                                            ▼         ▼      ▼
     │  GET /accounts/7781/statement       [Postgres] [Elastic] [Redis]
     └────────────────────────────────────▶ statement  search   balance
                                           view       view     cache
</pre>
<p class="caption">Commands go through the aggregate into the event store; projectors build read models that serve queries.</p>
<ul>
<li><strong>Projections are disposable.</strong> Need a new report? Write a new projector and replay the history from event 1. Found a bug in one? Drop the table and rebuild.</li>
<li><strong>Projectors track a checkpoint</strong> (the last <code>global_pos</code> processed) and must be idempotent, because they will reprocess after crashes. Caveat for the Postgres table above: a sequence value is assigned at insert, not commit, so a slow transaction can commit position 1001 after 1002 is visible, and a projector that has already checkpointed past 1002 skips it. Purpose-built stores avoid this; on Postgres, read only up to a safe high-water mark (or serialize appends).</li>
<li><strong>Read models are eventually consistent.</strong> Lag is typically milliseconds to seconds; the UI must cope (return the new version from the command and let the client wait or poll until the read model reaches it).</li>
<li><strong>Rebuild time matters:</strong> replaying 500 million events at 20,000 events/s takes about 7 hours. Plan for it with parallel replay per stream partition and blue-green read models.</li>
</ul>
<p>CQRS without event sourcing is common and much simpler: the write side updates a normalized SQL schema and a CDC pipeline (see the next lesson) feeds a denormalized search index or cache. That is CQRS too.</p>

<h3>Handling schema changes: upcasting</h3>
<p>Events are immutable and stored forever, yet the code evolves. Suppose <code>MoneyDeposited</code> v1 stored <code>{"amount": 100}</code> in dollars and v2 stores <code>{"amountCents": 10000, "currency": "USD"}</code>. Options:</p>
<ul>
<li><strong>Upcasting</strong> (most common): when reading, a chain of small functions converts old versions to the current shape before <code>apply</code> sees them: v1 → v2 sets <code>amountCents = amount * 100</code> and <code>currency = "USD"</code>. The stored bytes never change; the domain code only knows the latest version.</li>
<li><strong>Weak schema / tolerant reader:</strong> make new fields optional with defaults so old events still parse.</li>
<li><strong>Copy-and-transform migration:</strong> rewrite the whole store into a new one. A last resort; it breaks the "never modify history" promise and is operationally heavy.</li>
</ul>
<div class="callout warn">
<p><strong>Pitfall:</strong> personal data in immutable events collides with GDPR's right to erasure. The usual answer is <strong>crypto-shredding</strong>: encrypt personal fields with a per-user key stored elsewhere, and delete the key to make the data unreadable. Design this in from the start; it is very hard to retrofit.</p>
</div>

<h3>When to use it, and when not</h3>
<table>
<thead><tr><th>Good fit</th><th>Poor fit</th></tr></thead>
<tbody>
<tr><td>Audit is a requirement: ledgers, payments, trading, medical records</td><td>CRUD apps where history has no business value</td></tr>
<tr><td>Temporal queries: "what did we know at 17:00 on the 31st?"</td><td>Teams new to the pattern on a tight deadline</td></tr>
<tr><td>Many different read shapes over the same data</td><td>Heavy ad-hoc querying and reporting on the write side</td></tr>
<tr><td>Complex domains with rich behaviour (DDD aggregates)</td><td>Data that must be hard-deleted or frequently corrected in place</td></tr>
</tbody>
</table>
<div class="callout info">
<p><strong>Real world:</strong> core banking ledgers, LMAX's exchange, and many payment platforms are event-sourced in spirit or in fact, because "show me every change and who made it" is the product. Equally, many teams report regret after event-sourcing an entire system; the common advice is to apply it to the one or two bounded contexts where history is valuable and use plain state elsewhere.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> propose event sourcing only when the requirements mention audit, history or replay, and immediately name the costs: eventual consistency of read models, schema evolution with upcasters, snapshots for long streams, and GDPR. Mentioning optimistic concurrency on the stream version shows you know how the write side actually stays correct.</p>
</div>
`,
      takeaways: [
        "Event sourcing stores the sequence of domain events as the source of truth and derives current state by replaying them.",
        "Appends use optimistic concurrency on the stream version, so concurrent commands cannot both succeed against stale state.",
        "Snapshots are a disposable cache to bound replay time for long streams; most aggregates do not need them.",
        "CQRS separates the write model that enforces rules from read models shaped for queries; projections are eventually consistent and can be rebuilt from history.",
        "Old event versions are converted on read with upcasters, because stored events are never modified.",
        "Use event sourcing where audit, history or temporal queries are real requirements, not as a default for every service."
      ],
      quiz: [
        { q: "Two withdrawal commands for the same account both load the stream at version 12 and pass validation. What prevents both from being applied?", options: ["A distributed lock on the account row", "The projector rejects the second event", "The append with expected version 12 succeeds for one writer; the other fails, reloads and revalidates", "Kafka's idempotent producer drops the duplicate"], answer: 2, explain: "The event store enforces a unique (stream, version), so only one append at version 13 succeeds. The loser retries against the new state, where the rule may now reject it." },
        { q: "What is true of snapshots in an event-sourced system?", options: ["They are a derived cache that can be discarded and rebuilt from the events", "They replace the events, which can then be deleted", "They are required for every aggregate", "They must be written in the same transaction as every event"], answer: 0, explain: "Events remain the source of truth; snapshots only shorten replay and can be regenerated, for example after the apply logic changes." },
        { q: "A team needs a new dashboard showing deposits per branch for the last three years. In an event-sourced system with CQRS, what is the natural approach?", options: ["Add columns to the event store table and backfill them", "Query the event store directly with a full scan for each page load", "Modify historical events to include the branch total", "Write a new projector and replay the event history into a new read model"], answer: 3, explain: "Read models are derived and disposable, so a new view is built by replaying history through a new projector. Events are never modified, and scanning the store per request does not scale." },
        { q: "MoneyDeposited v1 stored amount in dollars; v2 stores amountCents and currency. How is this usually handled?", options: ["Rewrite all stored v1 events in place", "An upcaster converts v1 events to v2 shape when they are read", "Delete v1 events and rely on snapshots", "Reject v1 events during replay"], answer: 1, explain: "Upcasting transforms old versions on read so domain code only handles the latest shape, while the immutable stored history is preserved." }
      ],
      reading: ["Designing Data-Intensive Applications, ch. 11 (Event sourcing; State, streams and immutability) and ch. 12", "Martin Fowler, 'Event Sourcing' and 'CQRS'", "Greg Young, 'Versioning in an Event Sourced System'", "Implementing Domain-Driven Design (Vaughn Vernon), appendix A"]
    },
    {
      id: "msg-outbox-cdc",
      title: "Transactional outbox, CDC and the inbox pattern",
      minutes: 16,
      level: "Advanced",
      summary: "Why writing to a database and publishing to a broker separately loses data, and how the transactional outbox, change data capture and the inbox pattern make event publishing reliable end to end.",
      body: `
<p>An order service must do two things when a customer checks out: insert the order into its database and publish <code>OrderPlaced</code> so payment, inventory and email can react. These are two different systems with no shared transaction. Whatever order you do them in, a crash or timeout between them leaves the world inconsistent: an order nobody ships, or a shipment for an order that does not exist. This is the <strong>dual-write problem</strong>, and it is one of the most common sources of silent data bugs in microservice systems. It happens rarely per request but constantly at scale: at 1,000 orders/s, a failure window that hits one request in a million still fires about 86 times a day.</p>

<h3>The dual-write problem, step by step</h3>
<pre class="diagram">
 Option A: commit DB, then publish
 t0  BEGIN; INSERT order 981; COMMIT          ✔ order saved
 t1  process crashes / broker timeout         ✘ event never sent
     → order exists, payment never charged, nothing ships

 Option B: publish, then commit DB
 t0  publish OrderPlaced(981)                 ✔ consumers react
 t1  INSERT order 981 → constraint violation  ✘ rollback
     → card charged and stock reserved for an order that never existed

 Option C: publish inside the DB transaction
 t0  BEGIN; INSERT order 981
 t1  publish OrderPlaced(981)                 ✔ already visible
 t2  COMMIT fails (deadlock, failover)        ✘ same as B
</pre>
<p class="caption">No ordering of two independent writes is safe; one can always succeed without the other.</p>
<p>Distributed transactions (XA / two-phase commit across the DB and broker) technically solve it, but most brokers do not support XA, and 2PC brings blocking and availability problems (see "Distributed transactions" in the Distributed module). The practical solutions all share one idea: <strong>make only one write atomic, and derive the other from it.</strong></p>

<h3>The transactional outbox</h3>
<p>Write the event into an <code>outbox</code> table <em>in the same local transaction</em> as the business change. Either both commit or neither does. A separate <strong>relay</strong> then reads the outbox and publishes to the broker, retrying until it succeeds.</p>
<pre><code data-lang="sql">CREATE TABLE outbox (
  id            BIGSERIAL PRIMARY KEY,        -- gives a stable order
  event_id      UUID        NOT NULL UNIQUE,  -- consumers dedupe on this
  aggregate_type TEXT       NOT NULL,         -- 'order' → topic name
  aggregate_id  TEXT        NOT NULL,         -- '981'   → partition key
  event_type    TEXT        NOT NULL,         -- 'OrderPlaced'
  payload       JSONB       NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at  TIMESTAMPTZ                   -- NULL until relayed
);

BEGIN;
  INSERT INTO orders (id, customer_id, total_cents, status)
       VALUES (981, 'c-42', 5990, 'PLACED');
  INSERT INTO outbox (event_id, aggregate_type, aggregate_id, event_type, payload)
       VALUES (gen_random_uuid(), 'order', '981', 'OrderPlaced',
               '{"orderId":981,"customerId":"c-42","totalCents":5990}');
COMMIT;   -- atomic: both rows or neither
</code></pre>
<h4>The relay: polling publisher</h4>
<p>The simplest relay polls:</p>
<pre><code data-lang="sql">-- every ~100 ms, in a loop
SELECT id, event_id, aggregate_type, aggregate_id, event_type, payload
  FROM outbox
 WHERE published_at IS NULL
 ORDER BY id
 LIMIT 500
   FOR UPDATE SKIP LOCKED;
-- publish each row (key = aggregate_id), wait for broker acks, then:
UPDATE outbox SET published_at = now() WHERE id = ANY(:published_ids);
</code></pre>
<ul>
<li><strong>At-least-once, never at-most-once.</strong> If the relay crashes after publishing but before marking rows, it republishes them. Consumers must deduplicate on <code>event_id</code>.</li>
<li><strong>Ordering.</strong> Publishing in <code>id</code> order with the aggregate ID as the partition key keeps per-aggregate order. Caveat: <code>BIGSERIAL</code> values are assigned at insert, not commit, so a slow transaction can commit id 1001 after id 1002 is already relayed. Per-aggregate order still holds in practice (one aggregate's writes are serialized by its row lock); for strict global order use CDC, which reads in commit order.</li>
<li><strong>Cost.</strong> Polling adds steady DB load and ~100 ms of latency. Batches of 500 every 100 ms give up to about 5,000 events/s from one relay. Keep the table small by deleting published rows (or use time-partitioned tables and drop old partitions).</li>
</ul>

<h3>Change data capture: tail the database log</h3>
<p>Every serious database already writes a durable, ordered log of committed changes for replication: MySQL's <strong>binlog</strong>, PostgreSQL's <strong>write-ahead log (WAL)</strong> via logical decoding, MongoDB change streams, DynamoDB Streams. <strong>Change data capture (CDC)</strong> reads that log and turns each committed row change into an event. <strong>Debezium</strong>, running on Kafka Connect, is the most widely used open-source CDC tool: it takes an initial snapshot, then streams every insert, update and delete with <code>before</code> and <code>after</code> images, in commit order.</p>
<pre class="diagram">
 ┌──────────────┐ 1 txn: orders + outbox ┌───────────────────┐
 │ Order service│───────────────────────▶│ PostgreSQL        │
 └──────────────┘                        │ orders │ outbox   │
                                         └────────┬──────────┘
                                                  │ WAL via logical
                                                  ▼ replication slot
                                         ┌───────────────────┐
                                         │ Debezium          │
                                         │ (outbox router)   │
                                         └────────┬──────────┘
                                                  │ key = aggregate_id
                                                  ▼
                                   Kafka topic "order.events"
                        ┌─────────────────────────┼─────────────────┐
                        ▼                         ▼                 ▼
                    Payment               Inventory           Email
</pre>
<p class="caption">Outbox plus CDC: one local transaction, events relayed from the WAL in commit order with no polling.</p>
<p>Two ways to use CDC:</p>
<table>
<thead><tr><th></th><th>CDC on business tables</th><th>CDC on an outbox table</th></tr></thead>
<tbody>
<tr><td>Events look like</td><td>Row changes: <code>orders</code> row 981 updated</td><td>Domain events: <code>OrderPlaced</code></td></tr>
<tr><td>Contract</td><td>Your internal schema leaks to consumers</td><td>Explicit, versioned event schema</td></tr>
<tr><td>Code changes</td><td>None in the service</td><td>Service writes outbox rows</td></tr>
<tr><td>Best for</td><td>Replicating to a warehouse, search index or cache you own</td><td>Integration events between services and teams</td></tr>
</tbody>
</table>
<div class="callout warn">
<p><strong>Pitfall:</strong> a PostgreSQL logical replication slot retains WAL until its consumer confirms it. If Debezium is down for a day on a busy database, retained WAL can fill the disk and take the primary down. Monitor slot lag (<code>pg_replication_slots</code>) and cap retention with <code>max_slot_wal_keep_size</code>. Also plan for failover: before PostgreSQL 17, logical slots were not synchronized to standbys, so a promoted replica has no slot; PostgreSQL 17 added failover slots.</p>
</div>

<h3>Listen to yourself</h3>
<p>An alternative that avoids the outbox table: the service <em>only</em> publishes the event, then consumes its own event to update its database, exactly as any other subscriber would. The broker becomes the single atomic write. The cost is that the service cannot read its own write immediately (the API must return before its database reflects the change) and it cannot validate against current state at write time without extra machinery. It fits well with event sourcing, where the event log <em>is</em> the database, and poorly with request flows that need to reject invalid commands synchronously.</p>

<h3>The inbox pattern: exactly-once effects on the consumer</h3>
<p>The outbox guarantees events are published at least once; duplicates still arrive (relay retries, consumer rebalances, redelivery). The <strong>inbox</strong> (or idempotent consumer) pattern records processed message IDs in the consumer's database <em>in the same transaction</em> as the side effect:</p>
<pre><code data-lang="python">def on_order_placed(msg):
    with db.transaction() as tx:
        inserted = tx.execute(
            "INSERT INTO inbox (message_id, received_at) VALUES (%s, now()) "
            "ON CONFLICT (message_id) DO NOTHING", [msg.event_id]).rowcount
        if inserted == 0:
            return                      # duplicate: already processed
        tx.execute("UPDATE stock SET reserved = reserved + %s "
                   "WHERE sku = %s", [msg.qty, msg.sku])
    consumer.commit(msg)                # ack only after the DB commit
</code></pre>
<p>Because the dedup record and the effect commit together, a crash either loses both (the message is redelivered and processed) or keeps both (the redelivery is skipped). Delivery is at-least-once; the <em>effect</em> is exactly-once. Expire inbox rows after a window longer than any possible redelivery (for example 7 days).</p>

<div class="callout example">
<p><strong>Worked example:</strong> a marketplace handles about 3,000 orders/s across 30 pods (about 100/s each) using "commit, then publish". The gap between commit and publish averages about 5 ms, so at any instant each pod has 100 × 0.005 = 0.5 orders committed but not yet published. A pod that is hard-killed (OOM kill, node failure, a deploy that exceeds its grace period) loses those on average. If that happens about 100 times a day across the fleet, roughly 50 orders a day are saved but never announced: no payment captured, nothing shipped, and nobody notices until a customer complains or a reconciliation job runs. With an outbox, the same kill loses nothing: the event row committed with the order, and the relay publishes it seconds later. The new operational duties are monitoring relay or connector health, outbox backlog and replication slot lag.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> any time your design says "save to the DB and publish an event", an experienced interviewer will ask what happens if the service crashes in between. Answer: transactional outbox, relayed by a poller or CDC (Debezium on the WAL or binlog), at-least-once delivery, and idempotent consumers using an inbox table keyed by event ID.</p>
</div>
`,
      takeaways: [
        "Writing to a database and a broker as two separate steps will eventually lose or invent events, whichever order you choose.",
        "The transactional outbox writes the event in the same local transaction as the state change, and a relay publishes it afterwards.",
        "Relays give at-least-once publishing, so every event needs a unique id and consumers must deduplicate.",
        "CDC tools like Debezium read the binlog or WAL in commit order; use them on an outbox table for integration events and on business tables for replication into systems you own.",
        "Watch replication slot lag: an unconsumed slot retains WAL and can fill the primary's disk.",
        "The inbox pattern records processed message ids in the same transaction as the side effect, making effects exactly-once over at-least-once delivery."
      ],
      quiz: [
        { q: "A service commits an order to its database and then publishes OrderPlaced. Which failure causes an inconsistency?", options: ["The database commit takes 50 ms", "The process crashes after the commit but before the publish", "Two consumers read the event", "The broker has replication factor 3"], answer: 1, explain: "The order exists but no event is ever sent, so downstream services never react. This is the dual-write problem; the outbox removes it by making the event part of the same transaction." },
        { q: "What delivery guarantee does an outbox relay provide?", options: ["At-least-once: a crash between publishing and marking rows causes republishing", "At-most-once", "Exactly-once without consumer changes", "No guarantee unless the broker supports XA"], answer: 0, explain: "The relay marks rows only after the broker acks, so a crash in between republishes them. Nothing is lost, but duplicates are possible, so consumers dedupe on event_id." },
        { q: "Why is CDC on an outbox table usually preferred over CDC on raw business tables for events consumed by other teams?", options: ["It is faster to read the WAL for small tables", "Raw tables cannot be captured by Debezium", "Outbox events carry an explicit, versioned contract instead of leaking the internal table schema", "It removes the need for idempotent consumers"], answer: 2, explain: "Raw row changes couple every consumer to your internal schema. Outbox rows are deliberate domain events, so you can refactor tables freely. Consumers still need dedup either way." },
        { q: "In the inbox pattern, what makes processing effectively exactly-once?", options: ["Committing the broker offset before processing", "Using a FIFO queue", "Enabling Kafka transactions on the producer", "Inserting the message id and applying the side effect in the same database transaction"], answer: 3, explain: "The dedup record and the effect commit atomically, so a redelivered message is either fully processed once or skipped. Committing offsets first would risk loss; producer transactions do not cover the consumer's database." }
      ],
      reading: ["Microservices Patterns (Chris Richardson), ch. 3 (Transactional outbox, Polling publisher, Transaction log tailing)", "Designing Data-Intensive Applications, ch. 11 (Change data capture)", "Debezium documentation: Outbox Event Router", "Gunnar Morling, 'Reliable Microservices Data Exchange With the Outbox Pattern'"]
    },
    {
      id: "msg-saga",
      title: "Sagas: transactions across services",
      minutes: 18,
      level: "Advanced",
      summary: "How to keep a multi-service business transaction consistent without distributed locks: local transactions with compensations, choreography vs orchestration, persisted state machines, semantic locks and failing compensations.",
      body: `
<p>Placing an order touches four services, each with its own database: Order, Payment, Inventory and Shipping. In a monolith this would be one ACID transaction. Across services there is no shared transaction, and two-phase commit is usually off the table: it needs every participant to support it, holds locks while waiting for a coordinator, and blocks if the coordinator dies (see "Distributed transactions" in the Distributed module). The <strong>saga</strong> pattern, described by Garcia-Molina and Salem in 1987 for long-lived database transactions, is the standard answer: split the business transaction into a <strong>sequence of local transactions</strong>, and for each step define a <strong>compensating transaction</strong> that semantically undoes it if a later step fails.</p>

<h3>The order saga, step by step</h3>
<table>
<thead><tr><th>Step</th><th>Service</th><th>Local transaction</th><th>Compensation</th></tr></thead>
<tbody>
<tr><td>T1</td><td>Order</td><td>Create order with status <code>PENDING</code></td><td>Mark order <code>REJECTED</code></td></tr>
<tr><td>T2</td><td>Inventory</td><td>Reserve 2 units of SKU-77</td><td>Release the reservation</td></tr>
<tr><td>T3</td><td>Payment</td><td>Authorize 59.90 on the card</td><td>Void the authorization</td></tr>
<tr><td>T4 (pivot)</td><td>Order</td><td>Mark order <code>APPROVED</code>, capture payment</td><td>None: point of no return</td></tr>
<tr><td>T5</td><td>Shipping</td><td>Create shipment (retried until it succeeds)</td><td>None: must eventually succeed</td></tr>
</tbody>
</table>
<p>Richardson's terminology is useful: steps before the <strong>pivot</strong> are <em>compensatable</em>; the pivot is the go/no-go decision; steps after it are <em>retriable</em> and must be designed to always eventually succeed. Order steps so that the ones most likely to fail come early and cheap: reserving stock before charging the card means an out-of-stock item never touches the customer's card.</p>
<p>If T3 fails (card declined), the saga runs the compensations of completed steps <strong>in reverse</strong>: C2 releases the stock, C1 rejects the order. Note the semantics: a saga is atomic in the business sense ("either all steps happen or the effects are undone") but <strong>not isolated</strong>: other transactions can see the intermediate state (stock reserved, order pending) while the saga runs. This is ACD without the I, and it is the source of most saga bugs.</p>

<h3>Choreography-based saga</h3>
<p>Each service listens for the previous service's event, does its local transaction and publishes its own event. Failure events trigger compensations upstream.</p>
<pre class="diagram">
 HAPPY PATH
 Order ─OrderCreated─▶ Inventory ─StockReserved─▶ Payment
                                                     │
 Order ◀───────────── PaymentAuthorized ─────────────┘
   │ (status APPROVED)
   └─OrderApproved─▶ Shipping

 FAILURE (card declined)
 Payment ─PaymentFailed─▶ Inventory (release stock)
                     └──▶ Order     (status REJECTED)
</pre>
<p class="caption">In a choreographed saga the flow emerges from services reacting to each other's events.</p>
<p>No central component, and adding a step is a new subscriber. But the flow is implicit, every service must know which failure events concern it, cyclic dependencies appear (Order listens to Payment, Payment to Order), and answering "where is order 981 stuck?" means correlating logs across four services. It works well for two or three steps.</p>

<h3>Orchestration-based saga</h3>
<p>A dedicated <strong>orchestrator</strong> (often living in the Order service) sends commands to each participant and reacts to replies. Participants know nothing about the saga; they just expose command handlers.</p>
<pre class="diagram">
 ┌───────────────┐                              ┌───────────┐
 │               │ ── ReserveStock ───────────▶ │ Inventory │
 │  CreateOrder  │ ◀─ Reserved / Failed ─────── │           │
 │  saga         │                              └───────────┘
 │  orchestrator │                              ┌───────────┐
 │               │ ── AuthorizePayment ───────▶ │ Payment   │
 │  (one state   │ ◀─ Authorized / Declined ─── │           │
 │  row per      │                              └───────────┘
 │  order)       │                              ┌───────────┐
 │               │ ── CreateShipment ─────────▶ │ Shipping  │
 │               │ ◀─ Created / Failed ──────── │           │
 └───────────────┘                              └───────────┘
</pre>
<p class="caption">The orchestrator issues commands and records each reply, so the whole flow lives in one place.</p>
<p>The orchestrator is a <strong>state machine</strong>:</p>
<pre class="diagram">
 STARTED ─▶ RESERVING_STOCK ─ok─▶ AUTHORIZING ─ok─▶ APPROVED ─▶ SHIPPING
                 │ fail               │ fail                       │ ok
                 ▼                    ▼                            ▼
             REJECTED ◀─ok─ RELEASING_STOCK                    COMPLETED
</pre>
<p class="caption">Saga states and transitions; failures move into compensating states.</p>

<h3>Persisting the orchestrator</h3>
<p>The orchestrator will crash mid-saga, so its state must be durable and every transition must be atomic with the command it sends:</p>
<ul>
<li>Store one row per saga instance: <code>saga_id</code>, <code>type</code>, <code>state</code>, <code>payload</code> (order details, reservation ID, authorization ID) and a <code>version</code> for optimistic locking.</li>
<li>In one local transaction: update the state and insert the next command into an <strong>outbox</strong> (previous lesson). Never "update state, then send" as two steps.</li>
<li>Consume replies through an <strong>inbox</strong> so a duplicated <code>StockReserved</code> reply does not advance the saga twice.</li>
<li>Every step has a <strong>timeout</strong>. If Payment does not answer in 30 s the outcome is unknown, not failed: retry the same command with the same idempotency key, or query the participant, before deciding to compensate.</li>
<li>Participants must be idempotent and must handle a compensation arriving for a step they never saw (for example a <code>ReleaseStock</code> whose <code>ReserveStock</code> was lost): treat it as a no-op success and record it, so a late <code>ReserveStock</code> is then rejected.</li>
</ul>

<h3>Living without isolation: semantic locks and friends</h3>
<p>Because intermediate states are visible, concurrent sagas can interfere. A customer cancels an order while its creation saga is still authorizing payment; or two sagas both read a credit limit before either commits. Countermeasures from the saga literature:</p>
<ul>
<li><strong>Semantic lock:</strong> a status flag at the application level. The order is <code>PENDING</code> until the saga completes; a <code>cancel</code> request seeing <code>PENDING</code> either fails fast ("try again shortly") or is queued until the saga finishes. The flag is released by the final step or the compensation.</li>
<li><strong>Commutative updates:</strong> design operations so order does not matter (debit and credit are commutative; "set balance to X" is not).</li>
<li><strong>Pessimistic view:</strong> reorder steps to reduce business risk from dirty reads, e.g. move an update that others could act on prematurely into a retriable step after the pivot.</li>
<li><strong>Reread value:</strong> before overwriting, verify the record has not changed since the saga read it (optimistic check), and abort and restart otherwise.</li>
</ul>

<h3>When compensations fail</h3>
<p>Compensation is a business action, not a rollback, and it can fail too: the refund API is down, or the card was closed yesterday.</p>
<ul>
<li><strong>Compensations must be retriable and idempotent.</strong> Retry with exponential backoff, potentially for hours. Model them so they can always eventually succeed (releasing stock should never be rejected).</li>
<li><strong>Some effects cannot be undone.</strong> An email that was sent stays sent; the compensation is a follow-up "your order was cancelled" email. Put irreversible steps after the pivot.</li>
<li><strong>Escalate, do not loop.</strong> After N attempts, move the saga to a <code>COMPENSATION_FAILED</code> state, alert, and create a task for a human (refund by bank transfer). Every large payments system has such an operations queue.</li>
<li><strong>Never compensate a compensation.</strong> That way lies infinite regress; drive compensations forward to completion instead.</li>
</ul>

<h3>Tools</h3>
<p>Hand-rolling a persistent state machine with outbox, inbox and timers is real work. Workflow engines do it for you:</p>
<ul>
<li><strong>Temporal</strong> (and Cadence, its Uber predecessor): write the saga as ordinary code; the engine persists every step's result in an event history and replays it after a crash ("durable execution"). Timers and retries are built in.</li>
<li><strong>AWS Step Functions:</strong> state machines in JSON (Amazon States Language) with retries, catch blocks and waits; Standard workflows can run for up to a year.</li>
<li><strong>Camunda</strong> (Zeebe engine): BPMN diagrams that business analysts can read, popular in banking and insurance.</li>
</ul>
<pre><code data-lang="python"># Temporal-style orchestration: compensations registered as steps succeed
@workflow.defn
class OrderSaga:
    @workflow.run
    async def run(self, order):
        compensations = []
        try:
            res = await workflow.execute_activity(
                reserve_stock, order, start_to_close_timeout=timedelta(seconds=30))
            compensations.append((release_stock, res.reservation_id))

            auth = await workflow.execute_activity(
                authorize_payment, order, start_to_close_timeout=timedelta(seconds=30),
                retry_policy=RetryPolicy(maximum_attempts=3))
            compensations.append((void_authorization, auth.auth_id))

            await workflow.execute_activity(approve_and_capture, args=[order, auth.auth_id],
                start_to_close_timeout=timedelta(seconds=30))   # pivot
        except ActivityError:
            for fn, arg in reversed(compensations):
                await workflow.execute_activity(fn, arg,          # retried until done
                    start_to_close_timeout=timedelta(seconds=30),
                    retry_policy=RetryPolicy(maximum_attempts=0))  # 0 = unlimited
            raise
        # retriable steps after the pivot: shipping is retried until it succeeds
        await workflow.execute_activity(create_shipment, order,
            start_to_close_timeout=timedelta(minutes=5))
</code></pre>

<h3>Saga vs two-phase commit</h3>
<table>
<thead><tr><th>Aspect</th><th>Two-phase commit</th><th>Saga</th></tr></thead>
<tbody>
<tr><td>Consistency</td><td>Atomic and isolated</td><td>Eventually consistent; no isolation</td></tr>
<tr><td>Locks</td><td>Held across the network until commit</td><td>Only short local locks per step</td></tr>
<tr><td>Coordinator failure</td><td>Participants can block in doubt</td><td>Resume from persisted saga state</td></tr>
<tr><td>Participant support</td><td>All must implement XA/prepare</td><td>Any service with an API</td></tr>
<tr><td>Undo</td><td>Automatic rollback</td><td>Hand-written compensations</td></tr>
<tr><td>Fits</td><td>Within one database or tightly coupled cluster</td><td>Long-running, cross-service business flows</td></tr>
</tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> suppose a retailer runs about 200,000 order sagas a day, and about 4% fail at stock reservation and 2% at payment. Stock failures cost one local write and a rejection; payment failures add a reservation release. That is about 12,000 failed sagas and roughly 16,000 compensating steps a day (a rejection for every failure plus a stock release for each payment failure), all automatic. With a 15-minute reservation hold, at peak (say 10 orders/s) up to 10 × 900 = 9,000 orders' reservations could be in a <code>PENDING</code> semantic-lock state at once in the worst case where every saga runs to the full hold (most finish in seconds, so typically far fewer), which the inventory team must count as "reserved, not sold" in available-stock calculations. Payment authorization timeouts (unknown outcome) are retried with the same idempotency key rather than compensated, which avoids voiding authorizations that actually succeeded.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> when a design spans services and needs "all or nothing", say: saga, orchestrated, persisted state machine, outbox for commands, idempotent participants, compensations in reverse order, semantic lock on the order status, and a pivot step before irreversible actions. Then name a tool (Temporal or Step Functions) rather than claiming you would build it from scratch.</p>
</div>
`,
      takeaways: [
        "A saga is a sequence of local transactions, each with a compensating transaction that semantically undoes it if a later step fails.",
        "Sagas are atomic in the business sense but not isolated; semantic locks, commutative updates and rereads manage the visible intermediate states.",
        "Put likely-to-fail and reversible steps before the pivot, and irreversible or always-succeeding steps after it.",
        "Choreography suits short flows; orchestration with a persisted state machine, outbox and inbox suits multi-step business transactions.",
        "Compensations must be idempotent and retried to completion, with escalation to humans when they truly cannot succeed.",
        "Workflow engines like Temporal, Step Functions and Camunda provide durable state, timers and retries so you do not hand-roll the orchestrator."
      ],
      quiz: [
        { q: "In the order saga, payment authorization fails after stock was reserved and the order created. What should happen?", options: ["Retry the payment indefinitely", "Release the stock reservation, then mark the order rejected", "Roll back all databases with two-phase commit", "Mark the order rejected and leave the stock reserved"], answer: 1, explain: "Compensations for completed steps run in reverse order: release the reservation, then reject the order. Leaving stock reserved leaks inventory, and 2PC is not available across these services." },
        { q: "Which ACID property do sagas give up?", options: ["Atomicity", "Durability", "Isolation", "Consistency of each local transaction"], answer: 2, explain: "Each step commits locally, so other transactions can see intermediate states such as a pending order. Business-level atomicity is preserved through compensations." },
        { q: "The orchestrator sends AuthorizePayment and gets no reply within 30 seconds. What is the safest next action?", options: ["Retry the same command with the same idempotency key or query the payment service for the outcome", "Immediately compensate by releasing stock and rejecting the order", "Mark the saga as completed", "Send a new AuthorizePayment with a fresh idempotency key"], answer: 0, explain: "A timeout means the outcome is unknown; the authorization may have succeeded. Retrying idempotently or querying resolves it. Compensating blindly can leave a live authorization, and a fresh key risks a double charge." },
        { q: "A refund compensation keeps failing because the customer's card was closed. What is the right design?", options: ["Compensate the compensation by re-charging the card", "Retry it forever every second", "Silently drop it after three attempts", "Retry with backoff, then move the saga to a compensation-failed state and escalate to a human workflow"], answer: 3, explain: "Some compensations cannot succeed automatically. Bounded retries followed by escalation keeps the system honest; dropping it loses money and compensating a compensation leads to infinite regress." }
      ],
      reading: ["Hector Garcia-Molina and Kenneth Salem, 'Sagas' (1987)", "Microservices Patterns (Chris Richardson), ch. 4 (Managing transactions with sagas)", "Designing Data-Intensive Applications, ch. 9 (Atomic commit and two-phase commit)", "Temporal documentation: Saga pattern"]
    }
  ]
});
