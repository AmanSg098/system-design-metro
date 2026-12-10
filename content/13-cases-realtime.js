window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "cases-realtime",
  order: 13,
  title: "Case studies: real-time, media & location",
  tagline: "Interview-grade designs for systems that push data to users in real time: chat, video, ride-hailing, collaborative editing, leaderboards and file sync.",
  lessons: [
    {
      id: "cs-chat",
      title: "Design a chat app like WhatsApp",
      minutes: 18,
      level: "Advanced",
      summary: "A 1:1 and group messaging system with WebSocket gateways, presence, cross-server routing, per-conversation ordering, receipts, offline delivery and multi-device sync.",
      body: `
<p>Chat looks simple: one person types, another person sees it. The hard part is doing that for hundreds of millions of people who are connected all the time, on flaky mobile networks, with several devices each, while promising that messages arrive <strong>once, in order, and quickly</strong>. Real-time delivery, long-lived connections and durable storage of a huge append-only history are what make this a classic interview question. The concepts behind it (WebSockets, wide-column stores, idempotency, ID generation) are covered in <em>Networking &amp; APIs</em>, <em>Databases &amp; storage</em> and <em>Distributed systems fundamentals</em>; here we put them together.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>1:1 chat and group chat (groups capped at about a thousand members).</li>
<li>Text messages plus media (images, video, documents) sent as references to uploaded blobs.</li>
<li>Delivery states: <strong>sent</strong> (server has it), <strong>delivered</strong> (recipient device has it), <strong>read</strong>.</li>
<li>Online/last-seen presence and typing indicators.</li>
<li>Offline users receive messages when they reconnect, plus a push notification.</li>
<li>Multiple devices per user (phone, desktop, web) that stay in sync.</li>
<li>Message history that survives a device change.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>Low latency: p99 under 300 ms end to end when both users are online in the same region.</li>
<li>No message loss once the sender sees "sent"; no duplicates shown to the user.</li>
<li>Per-conversation ordering: everyone sees a conversation in the same order.</li>
<li>High availability (99.99%); chat is the product, so a gateway crash must not drop messages.</li>
<li>End-to-end encryption, so the server cannot read message content.</li>
</ul>
<h4>Out of scope</h4>
<p>Voice and video calls, stories/status, payments, spam ML, and full-text server-side search (which end-to-end encryption mostly rules out anyway).</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>500 million DAU</strong>, each sending about <strong>40 messages a day</strong>.</p>
<ul>
<li>Messages per day: 500M × 40 = <strong>20 billion</strong>.</li>
<li>Average write rate: 20B / 86,400 s ≈ <strong>230,000 messages/s</strong>. Peak at about 3× gives roughly <strong>700,000 messages/s</strong>.</li>
<li>Deliveries are higher than sends because of groups and multiple devices. If the average message reaches 2.5 devices, that is about 1.75 million deliveries/s at peak, plus a similar number of receipt events.</li>
<li>Storage: about 100 bytes of encrypted text plus about 100 bytes of metadata, so roughly 200 bytes per message. 20B × 200 B = <strong>4 TB/day</strong>, or 12 TB/day with 3× replication, which is about 4.4 PB/year. Media is stored separately in object storage and is far larger.</li>
<li>Concurrent connections: if 50% of DAU are connected at peak, that is <strong>250 million WebSockets</strong>. At a conservative 250,000 connections per gateway host, we need about <strong>1,000 gateway servers</strong>, plus headroom so that losing a zone does not overload the rest. (WhatsApp has publicly described running around 2 million connections on a single tuned Erlang server, so the per-host number depends heavily on the stack.)</li>
</ul>
<p>Two conclusions follow. Message storage is write-heavy and append-only, which suits an LSM-based wide-column store. Connection count, more than CPU, is what sizes the gateway fleet.</p>

<h3>3. API design</h3>
<p>Clients log in and fetch history over HTTPS, then hold one WebSocket per device for real-time traffic. Every frame is a small envelope; in production this would be a compact binary encoding such as Protocol Buffers, shown here as JSON.</p>
<pre><code data-lang="javascript">// client → server: send a message
{ "type": "send", "clientMsgId": "c-7f3a91", "conversationId": "conv_42",
  "ciphertext": "base64...", "mediaRef": null, "sentAt": 1765350000123 }

// server → client: ack (single tick)
{ "type": "ack", "clientMsgId": "c-7f3a91", "messageId": "1765350000123-00017",
  "seq": 88231 }

// server → recipient device: new message
{ "type": "msg", "conversationId": "conv_42", "seq": 88231,
  "messageId": "1765350000123-00017", "from": "u_alice", "ciphertext": "base64..." }

// recipient → server: delivery / read cursor (covers all seq up to N)
{ "type": "receipt", "conversationId": "conv_42", "kind": "read", "upToSeq": 88231 }

// presence and typing (ephemeral, never stored)
{ "type": "typing", "conversationId": "conv_42", "state": "start" }
</code></pre>
<p>REST endpoints cover everything that is not latency-critical:</p>
<ul>
<li><code>GET /v1/conversations?cursor=...</code> returns the inbox sorted by last activity.</li>
<li><code>GET /v1/conversations/{id}/messages?beforeSeq=88000&amp;limit=50</code> pages backwards through history.</li>
<li><code>POST /v1/sync</code> with body <code>{"deviceId": "d1", "cursors": {"conv_42": 88100, ...}}</code> returns everything missed since those cursors.</li>
<li><code>POST /v1/media</code> returns a pre-signed upload URL; the message then carries only the media reference.</li>
</ul>
<p>The <code>clientMsgId</code> is an idempotency key. If the client retries after a dropped connection, the server sees the same ID and returns the original ack instead of storing a duplicate (see <em>Idempotency and delivery semantics</em> in the distributed systems module).</p>

<h3>4. Data model</h3>
<p>The message table is the big one. Access is almost always "the latest N messages of conversation X" or "messages of X after seq S", so the partition key is the conversation and the clustering key is the sequence number. A wide-column store such as Cassandra, ScyllaDB or HBase fits well: fast appends, range scans within a partition and easy horizontal scaling. Discord has written publicly about storing messages in Cassandra and later ScyllaDB, partitioned by channel and a time bucket; Facebook Messenger historically used HBase.</p>
<pre><code data-lang="sql">-- Cassandra-style CQL
CREATE TABLE messages (
  conversation_id text,
  bucket          int,        -- e.g. seq / 10000, bounds partition size
  seq             bigint,     -- per-conversation, strictly increasing
  message_id      text,       -- globally unique (time-ordered)
  sender_id       text,
  ciphertext      blob,
  media_ref       text,
  created_at      timestamp,
  PRIMARY KEY ((conversation_id, bucket), seq)
) WITH CLUSTERING ORDER BY (seq DESC);

CREATE TABLE user_conversations (      -- the inbox
  user_id text, conversation_id text, last_seq bigint, muted boolean,
  PRIMARY KEY (user_id, conversation_id));

CREATE TABLE device_cursors (          -- per-device sync state
  user_id text, device_id text, conversation_id text,
  delivered_seq bigint, read_seq bigint,
  PRIMARY KEY ((user_id, device_id), conversation_id));
</code></pre>
<p>The <code>bucket</code> keeps a busy group's history from becoming one enormous partition. Conversation metadata and group membership (<code>conversation_id → members, role, joined_at</code>) are small and change rarely, so they can live in a relational database or the same wide-column store, with a cache in front. Session and presence data is <strong>ephemeral</strong> and lives in an in-memory store such as Redis: <code>session:{userId} → {deviceId: gatewayId}</code> and <code>presence:{userId} → lastSeen</code> with a TTL.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌────────┐  WebSocket  ┌─────────────┐        ┌──────────────────┐
 │ Alice  │────────────▶│ Gateway G1  │───────▶│   Chat service   │
 │ phone  │◀────────────│ (conn only) │◀───────│ (stateless; seq, │
 └────────┘             └─────────────┘        │  persist, route) │
                                               └──┬──────┬─────┬──┘
 ┌────────┐  WebSocket  ┌─────────────┐  deliver  │      │     │
 │  Bob   │◀────────────│ Gateway G7  │◀──────────┘      │     │
 │ laptop │────────────▶│             │                  ▼     ▼
 └────────┘             └──────┬──────┘   ┌──────────┐ ┌────────────┐
                               │          │ Message  │ │ Session /  │
                    register   └─────────▶│ store    │ │ presence   │
                    session               │ (Cassan- │ │ (Redis)    │
                                          │  dra)    │ └────────────┘
                                          └──────────┘
          offline? ──▶ Push service ──▶ APNs / FCM ──▶ Bob's phone
</pre>
<p class="caption">Gateways hold connections; the chat service orders, persists and routes; Redis knows which gateway each device is on.</p>
<p><strong>Connect.</strong> A device opens a WebSocket through an L4 load balancer to some gateway. The gateway authenticates the token, then writes <code>session:{userId}[deviceId] = G7</code> to Redis and marks the user online. Gateways hold no chat state beyond the socket, so any gateway can serve any user.</p>
<p><strong>Send.</strong> Alice's gateway forwards the frame to the chat service. The chat service (1) checks the <code>clientMsgId</code> for duplicates, (2) assigns the next per-conversation <code>seq</code>, (3) writes the message to the store with quorum, (4) acks Alice with the seq (single tick), and (5) looks up every recipient device in the session store and sends the message to the owning gateways. Those gateways push it down the sockets.</p>
<p><strong>Deliver and receipt.</strong> Bob's device stores the message, then sends <code>receipt delivered upToSeq</code>. The chat service updates Bob's cursor and forwards a receipt to Alice's devices (double tick). Reading the conversation sends a read receipt the same way.</p>
<p><strong>Offline.</strong> If Bob has no live session, the message is already durable. The chat service asks the push service to send an APNs/FCM notification. When Bob reconnects, his client calls <code>/v1/sync</code> with its cursors and pulls whatever it missed.</p>

<h3>6. Deep dives</h3>
<h4>6a. Routing messages across gateway servers</h4>
<p>With a thousand gateways, the sender and recipient are almost never on the same box. There are three common approaches:</p>
<table>
<thead><tr><th>Approach</th><th>How it works</th><th>Trade-off</th></tr></thead>
<tbody>
<tr><td>Session lookup + direct RPC</td><td>Look up the device's gateway in Redis, call that gateway over gRPC</td><td>Simple and fast; stale entries after a gateway crash need handling</td></tr>
<tr><td>Per-gateway queue</td><td>Each gateway consumes its own topic or queue; the chat service publishes to it</td><td>Buffers bursts and survives short gateway pauses; adds a hop</td></tr>
<tr><td>Pub/sub per user</td><td>Gateway subscribes to channel <code>user:{id}</code> when a device connects</td><td>Elegant, but millions of subscriptions strain the broker</td></tr>
</tbody>
</table>
<p>We choose <strong>session lookup plus direct RPC</strong>, with the durable store as the safety net. If the RPC fails or the gateway has died, we do not retry hard: the message is already persisted, so the device will fetch it on reconnect via sync. This is the key design insight. <strong>Real-time push is an optimisation; the store plus per-device cursors is the source of truth.</strong> That is why a gateway crash cannot lose a message.</p>

<h4>6b. Message IDs and ordering</h4>
<p>Wall clocks on different servers disagree, and two people in a group can send at the same instant. Ordering by client timestamp is therefore wrong. We give every conversation a <strong>monotonic sequence number</strong> assigned by a single writer at a time:</p>
<ul>
<li>Route all sends for a conversation to one chat-service partition (consistent hashing on <code>conversation_id</code>), which keeps the counter in memory and persists it, or use an atomic <code>INCR</code> on <code>seq:{conversationId}</code> in Redis backed by the store.</li>
<li>The seq defines the order everyone renders. Gaps tell the client it missed something ("I have 88229 and 88231, fetch 88230").</li>
<li>A separate, globally unique, roughly time-ordered <code>message_id</code> (Snowflake-style, see <em>Unique ID generation</em> in the data module) is used for idempotency, references such as replies, and cross-conversation tooling.</li>
</ul>
<p>Per-conversation ordering is enough. Nobody needs a total order across all of WhatsApp, and avoiding one keeps sequencing horizontally scalable.</p>

<h4>6c. Group fan-out</h4>
<p>For a 500-member group there are two options. <strong>Fan-out on write</strong> copies the message into 500 per-user inboxes. <strong>Fan-out on read</strong> stores it once in the conversation partition and lets each member read from there. Because groups are capped and every member reads the same history, we <strong>store once</strong> and fan out only the <em>notification</em>: the chat service looks up the members' sessions, pushes to online devices, and enqueues push notifications for offline ones, all asynchronously through a queue so a huge group does not slow the sender's ack. Receipts in groups are cursors per member (<code>read_seq</code>), not one row per message per member. "Read by all" is shown when the minimum cursor passes the seq, which turns millions of receipt rows into a few hundred cursor updates.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a 1,000-member group receives 10 messages a minute. Fan-out on write would mean 10,000 inbox writes a minute plus 10,000 delivery receipts and 10,000 read receipts. With store-once and cursors we do 10 message writes, and receipts collapse because one read receipt with <code>upToSeq</code> covers every earlier message.</p>
</div>

<h4>6d. Multi-device sync and end-to-end encryption</h4>
<p>Each device keeps its own <code>delivered_seq</code> per conversation. On reconnect the client sends all its cursors in one <code>/v1/sync</code> call. The server returns the missing messages for conversations whose <code>last_seq</code> is ahead, paged so that a phone that was off for a week does not receive a 50 MB response. Messages sent from Alice's phone are also delivered to Alice's laptop, because her laptop is just another device in the session table.</p>
<p>With end-to-end encryption (the Signal protocol, which WhatsApp publicly adopted), each device has its own identity key. A message is encrypted <strong>separately for each recipient device</strong>, so the sender's client effectively does the device fan-out and the server stores and routes opaque ciphertext. Groups use "sender keys": each sender encrypts a group message once with its own sender key, and only distributing that key (over the pairwise sessions) is per device. The consequences for the design are real: the server cannot search, index or moderate content, and new devices cannot simply download old history unless the user does a device-to-device transfer or uses an encrypted backup. WhatsApp has publicly stated that it deletes messages from its servers once they are delivered and keeps undelivered ones for a limited time, so its "message store" is closer to a delivery queue than an archive.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Gateway crash.</strong> About 250,000 clients reconnect at once. Use jittered exponential backoff on clients and spread reconnects across gateways. Stale Redis session entries expire via TTL and heartbeats; a failed RPC to a dead gateway simply falls back to sync.</li>
<li><strong>Hot conversations.</strong> A giant group or channel concentrates writes on one partition and one sequencer. Bucketing the partition, batching seq allocation and capping group size all help; broadcast channels with millions of followers are better modelled as a feed (see the news feed case study).</li>
<li><strong>Presence storms.</strong> Broadcasting every online/offline change to every contact is quadratic. Send presence only to users who currently have that chat open (subscribe on view), and coalesce updates. "Last seen" is fetched lazily.</li>
<li><strong>Exactly-once is an illusion.</strong> We provide at-least-once delivery from server to device and deduplicate on <code>message_id</code>/<code>seq</code> on the client, which gives effectively-once display.</li>
<li><strong>Cross-region users.</strong> Pin each conversation to a home region for sequencing. Remote participants connect to their local gateways, which forward to the home region, adding perhaps 100 ms but keeping ordering simple.</li>
</ul>
<table>
<thead><tr><th>Decision</th><th>Chosen</th><th>Alternative and why not</th></tr></thead>
<tbody>
<tr><td>Transport</td><td>WebSocket (or MQTT)</td><td>Long polling: more overhead per message and worse battery life</td></tr>
<tr><td>Message store</td><td>Wide-column, partition by conversation</td><td>Sharded SQL: works, but append-heavy load and range scans fit LSM stores better</td></tr>
<tr><td>Ordering</td><td>Per-conversation seq</td><td>Global order or client timestamps: one is unscalable, the other is wrong</td></tr>
<tr><td>Group delivery</td><td>Store once, fan out notifications</td><td>Per-member inbox copies: write amplification for no read benefit</td></tr>
</tbody>
</table>
<div class="callout tip">
<p><strong>Interview tip:</strong> say early that the persisted log plus per-device cursors is the source of truth and the WebSocket push is best-effort. It answers half the follow-ups at once: gateway crashes, offline users, new devices and duplicate retries all become "the client syncs from its cursor".</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> do not store a receipt row per message per recipient. In a busy group that is the largest table in the system. Cursors (<code>delivered_seq</code>, <code>read_seq</code>) give the same information in O(members) rows.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Message edit and delete:</strong> append an edit/tombstone event referencing <code>message_id</code>; clients apply it. History stays append-only.</li>
<li><strong>Media:</strong> upload to object storage through a pre-signed URL, encrypted client-side; the message carries the reference and key; serve through a CDN.</li>
<li><strong>Disappearing messages:</strong> a per-conversation TTL, enforced by clients and by the store's TTL.</li>
<li><strong>Search:</strong> on-device indexes only, because of end-to-end encryption.</li>
<li><strong>Rate limiting and spam:</strong> per-user send limits at the gateway, and limits on forwarding to many chats.</li>
<li><strong>How would you shed load?</strong> Drop typing indicators and presence first, delay read receipts next, and never drop message persistence.</li>
</ul>
`,
      takeaways: [
        "Gateways only hold WebSocket connections; a session store maps each user device to its gateway so the stateless chat service can route messages.",
        "Persist first, then push: the durable message log plus per-device cursors is the source of truth, and real-time delivery is a best-effort optimisation.",
        "Order messages with a per-conversation sequence number from a single sequencer, not with client clocks or a global order.",
        "Partition messages by conversation (plus a bucket) in a wide-column store so appends and recent-history range scans are cheap.",
        "In groups, store each message once and fan out notifications; track receipts as per-member cursors instead of per-message rows.",
        "End-to-end encryption moves device fan-out to the sender's client and rules out server-side search and moderation of content."
      ],
      quiz: [
        { q: "A gateway server crashes while routing a message to Bob. Why is the message not lost in the recommended design?",
          options: ["The gateway replicates its in-memory queue to a standby", "The message was persisted before routing, and Bob's device syncs from its cursor on reconnect", "The sender's client keeps resending until Bob reads it", "Redis pub/sub buffers it until Bob reconnects"],
          answer: 1,
          explain: "Persist-then-push means delivery failures are recovered by the client's sync from its last delivered seq. Sender resends would create duplicates, and pub/sub does not buffer for absent subscribers." },
        { q: "What is the best way to order messages within a group conversation?",
          options: ["Sort by the sender device's timestamp", "Sort by the arrival time at each recipient", "A monotonic per-conversation sequence number assigned by one sequencer", "A single global counter shared by all conversations"],
          answer: 2,
          explain: "Client clocks drift and arrival order differs per device. A global counter would be a scalability bottleneck; per-conversation ordering is all users need." },
        { q: "Why are group read receipts stored as per-member cursors?",
          options: ["Cursors collapse many per-message receipt rows into one value per member, since reading seq N implies reading everything before it", "Cursors are required by the Signal protocol", "Wide-column stores cannot store per-message rows", "Cursors make messages arrive faster"],
          answer: 0,
          explain: "Receipts are monotonic, so 'read up to seq N' carries the same information as N individual receipts at a fraction of the writes and storage." },
        { q: "With 250 million concurrent connections and about 250,000 connections per gateway, roughly how many gateways do you need before headroom?",
          options: ["100", "10,000", "250", "1,000"],
          answer: 3,
          explain: "250,000,000 / 250,000 = 1,000. You would then add headroom so that losing an availability zone does not overload the remaining hosts." }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 5 (Replication) and ch. 11 (Stream Processing)",
        "System Design Interview Vol. 1 (Alex Xu), ch. 12: Design a Chat System",
        "The Signal Protocol documentation: Double Ratchet and Sesame specifications"
      ]
    },
    {
      id: "cs-video-streaming",
      title: "Design a video streaming platform like YouTube or Netflix",
      minutes: 18,
      level: "Advanced",
      summary: "Resumable uploads, a parallel transcoding DAG, adaptive bitrate streaming with HLS/DASH, edge caching with popularity-based placement, view counting and the storage and egress cost math.",
      body: `
<p>Video is the heaviest thing most of the internet carries; video streaming is widely reported to make up the majority of downstream internet traffic. A video platform has two very different halves. The <strong>write path</strong> takes a multi-gigabyte upload, turns it into dozens of encoded versions and checks it, all in minutes. The <strong>read path</strong> streams those versions to millions of screens on networks whose bandwidth changes every few seconds, without buffering. The read path is where the money goes, because bandwidth (egress) costs dominate everything else. This case study draws on the CDN lesson in <em>Scaling the web tier</em>, object storage in <em>Databases &amp; storage</em> and queues and workflows in <em>Messaging &amp; event-driven systems</em>.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Creators upload videos (up to several GB) and can resume an interrupted upload.</li>
<li>The platform transcodes each video into multiple resolutions and codecs, generates thumbnails and runs policy and copyright checks.</li>
<li>Viewers stream with adaptive quality, seek, and start playback quickly.</li>
<li>Metadata: title, description, channel, visibility; view counts and likes.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>Playback start under about 2 seconds; rebuffering ratio well under 1% of watch time.</li>
<li>Very high availability on the read path; the upload path can tolerate minutes of delay.</li>
<li>Durability: an uploaded video is never lost (11 nines, typical of object storage).</li>
<li>Cost efficiency: egress and storage are the dominant costs and must be engineered, not just paid.</li>
</ul>
<h4>Out of scope</h4>
<p>Recommendations, comments, live streaming, ads and DRM licence servers (mentioned briefly at the end).</p>

<h3>2. Capacity estimation</h3>
<p>Assume <strong>100 million DAU</strong> watching an average of <strong>40 minutes a day</strong>, at an average delivered bitrate of about <strong>3 Mbps</strong> (a blend of phones at 1 Mbps and TVs at 8 or more Mbps).</p>
<ul>
<li>Per viewer: 40 × 60 s × 3 Mb/s = 7,200 Mb = <strong>900 MB/day</strong>.</li>
<li>Total egress: 100M × 900 MB = <strong>90 PB/day</strong>.</li>
<li>Average rate: 90 PB / 86,400 s ≈ 1.04 TB/s ≈ <strong>8.3 Tbps</strong>. Evening peaks run at about 2.5× the average, so plan for roughly <strong>20 Tbps</strong>.</li>
</ul>
<p>Uploads: assume <strong>30,000 hours of new video a day</strong> with an average length of 10 minutes.</p>
<ul>
<li>Upload count: 30,000 × 6 = 180,000 videos/day, only about 2 per second. Upload QPS is trivial; upload <em>bytes</em> are not.</li>
<li>Source files at about 10 Mbps: 10 Mb/s × 3,600 s = 4.5 GB per hour of video, so 30,000 × 4.5 GB = <strong>135 TB/day of ingest</strong> (about 1.6 GB/s).</li>
<li>Renditions: an H.264 ladder of 240p to 1080p sums to roughly 10.7 Mbps, about 4.8 GB per hour; a second, more efficient codec (VP9 or AV1) adds about 3 GB. With the original kept, that is about <strong>12 GB per hour of video</strong>, or 30,000 × 12 GB = <strong>360 TB/day</strong>, which is about <strong>130 PB/year</strong>.</li>
<li>Transcoding compute: assume about 20 CPU-hours to encode one hour of source across the full ladder (modern codecs are expensive). 30,000 × 20 = 600,000 CPU-hours/day ÷ 24 ≈ <strong>25,000 cores busy around the clock</strong>.</li>
</ul>
<div class="callout example">
<p><strong>Worked example: where the money goes.</strong> At a heavily negotiated CDN price of about $0.01/GB, 90 PB/day of egress is 90 million GB × $0.01 = <strong>$900,000 a day</strong>, or roughly $27M a month. Storage after one year is 130 PB; at about $20 per TB-month for standard object storage that is about <strong>$2.6M a month</strong>, growing linearly. Egress is roughly 10× storage, and at list cloud egress prices (several cents per GB) it would be far worse. This is why large players build their own edge networks: Netflix's Open Connect appliances and Google Global Cache are publicly documented examples, placed inside ISP networks so that most bytes never cross the paid internet.</p>
</div>

<h3>3. API design</h3>
<h4>Resumable upload</h4>
<pre><code data-lang="http">POST /v1/uploads
{ "fileName": "trip.mov", "sizeBytes": 3221225472, "contentType": "video/quicktime" }
→ 201 { "uploadId": "up_9x2", "chunkSize": 8388608, "expiresAt": "2026-12-11T10:00:00Z" }

PUT /v1/uploads/up_9x2/chunks/17          (body: 8 MB of bytes)
Content-MD5: Q2hlY2sgSW50ZWdyaXR5IQ==
→ 200 { "received": 17 }

GET /v1/uploads/up_9x2                     (after a dropped connection)
→ 200 { "receivedChunks": [0,1,2,...,17], "missing": [18,19,...] }

POST /v1/uploads/up_9x2/complete
{ "title": "Road trip", "visibility": "public" }
→ 202 { "videoId": "v_81jd", "status": "PROCESSING" }
</code></pre>
<p>In practice chunks go straight to object storage through pre-signed multipart-upload URLs, so API servers never proxy gigabytes. 384 chunks of 8 MB cover a 3 GB file; losing the connection costs at most one chunk.</p>
<h4>Playback</h4>
<pre><code data-lang="http">GET /v1/videos/v_81jd
→ 200 { "videoId": "v_81jd", "title": "Road trip", "durationSec": 612,
        "status": "READY", "views": 10482,
        "manifests": { "hls":  "https://cdn.example.com/v_81jd/master.m3u8",
                       "dash": "https://cdn.example.com/v_81jd/manifest.mpd" } }

POST /v1/videos/v_81jd/events
{ "sessionId": "s_3k", "type": "heartbeat", "positionSec": 30, "bitrateKbps": 3000 }
→ 204
</code></pre>

<h3>4. Data model</h3>
<ul>
<li><strong>Video metadata</strong> (sharded relational database or a scalable SQL store, keyed by <code>video_id</code>): <code>video_id, channel_id, title, description, status (UPLOADING | PROCESSING | READY | FAILED | BLOCKED), duration_sec, visibility, created_at</code>. Read-heavy, so a cache sits in front.</li>
<li><strong>Renditions</strong>: <code>(video_id, codec, height) → bitrate_kbps, segment_prefix, storage_tier, bytes</code>. Used to build manifests and to drive storage tiering.</li>
<li><strong>Blobs</strong> in object storage, laid out as <code>/v_81jd/av1/1080/seg_00042.m4s</code>. Segments are immutable, which makes them perfect for CDN caching with long TTLs.</li>
<li><strong>View counts</strong> in a sharded counter store, fed by a stream pipeline (see deep dive 6d).</li>
<li><strong>Watch history</strong> in a wide-column store partitioned by <code>user_id</code> and clustered by time, used for "continue watching".</li>
</ul>

<h3>5. High-level design</h3>
<pre class="diagram">
 WRITE PATH
 ┌─────────┐ chunks  ┌──────────────┐ event ┌───────────────────────┐
 │ Creator │────────▶│ Object store │──────▶│ Transcode orchestrator│
 └────┬────┘ (presig)│  (originals) │       │  (DAG / workflow)     │
      │ API          └──────────────┘       └──────────┬────────────┘
      ▼                                                ▼ tasks
 ┌──────────┐ status ┌──────────────┐ write ┌───────────────────────┐
 │ Upload + │◀───────│ Metadata DB  │◀──────│ Worker fleet: encode, │
 │ meta API │        └──────────────┘       │ package, thumbnails   │
 └──────────┘                               └──────────┬────────────┘
                                                       ▼
 READ PATH                                  ┌───────────────────────┐
 ┌────────┐ manifest  ┌──────────┐  miss    │ Object store          │
 │ Player │──────────▶│ Edge /   │─────────▶│ (renditions, origin)  │
 │ (ABR)  │◀──────────│ ISP cache│  ┌──────▶└───────────────────────┘
 └───┬────┘ segments  └────┬─────┘  │ miss
     │ events              └──▶ Regional mid-tier cache
     ▼
 Kafka ──▶ stream job ──▶ view counters / analytics
</pre>
<p class="caption">Uploads land in object storage and trigger a transcoding workflow; playback is almost entirely served by tiered caches.</p>
<p><strong>Upload flow.</strong> The client creates an upload session, sends chunks directly to object storage, and calls <code>complete</code>. Storage emits an event; the orchestrator creates a workflow for the video and sets status to PROCESSING.</p>
<p><strong>Processing flow.</strong> Workers pull tasks, write renditions and manifests back to object storage, and update the renditions table. When the minimum playable set (say 360p and 720p) is ready, the video can go live; higher resolutions and slower codecs can finish later.</p>
<p><strong>Playback flow.</strong> The player fetches metadata, then the master manifest from the CDN, picks a starting rendition, and downloads segments of a few seconds each. Each segment request hits the nearest edge; on a miss it goes to a regional tier and only then to origin.</p>

<h3>6. Deep dives</h3>
<h4>6a. The transcoding DAG</h4>
<p>Encoding a 2-hour film serially at high quality can take many hours. The fix is to split the work by <strong>time</strong> and by <strong>output</strong>, then run the pieces as a directed acyclic graph:</p>
<pre class="diagram">
 validate ─▶ probe ─▶ split into GOP-aligned chunks (e.g. 10 s each)
                         │
       ┌─────────────────┼──────────────────────┐
       ▼                 ▼                      ▼
  encode chunk×     encode audio          thumbnails,
  rendition         (AAC / Opus)          fingerprint,
  (N×M tasks)            │                moderation
       │                 │                      │
       └────────▶ stitch + package (CMAF) ◀─────┘
                         ▼
             write manifests ─▶ mark READY
</pre>
<p class="caption">A 10-minute video split into 60 chunks across 6 renditions and 2 codecs becomes 720 independent encode tasks.</p>
<p>Splitting must happen on keyframe (GOP) boundaries so chunks can be encoded independently and concatenated. Each task is <strong>idempotent</strong>: its output path is deterministic (<code>v_81jd/av1/1080/chunk_0042</code>), so a retry after a worker dies just overwrites. The orchestrator (a workflow engine such as Temporal or a custom DAG runner on a queue) tracks dependencies and retries. Priority queues let a creator with a large audience jump ahead, and spot or preemptible instances cut compute cost because tasks are short and retryable. Netflix has written publicly about <strong>per-title encoding</strong>, which chooses the bitrate ladder per video: a cartoon needs far fewer bits than a grainy action film at the same perceived quality.</p>

<h4>6b. Adaptive bitrate streaming</h4>
<p>Rather than one file, the player gets a <strong>manifest</strong> listing variants, each split into segments of about 2 to 6 seconds. HLS (Apple) uses <code>.m3u8</code> playlists, DASH (an MPEG standard) uses an XML <code>.mpd</code>, and CMAF lets both reference the same fragmented-MP4 segments, so you store bytes once.</p>
<pre><code data-lang="text">#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=426x240,CODECS="avc1.42c015,mp4a.40.2"
h264/240/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=854x480,CODECS="avc1.4d401e,mp4a.40.2"
h264/480/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.4d401f,mp4a.40.2"
h264/720/index.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2"
h264/1080/index.m3u8
</code></pre>
<p>The client's ABR algorithm chooses the next segment's quality from measured throughput and buffer level: start low for a fast first frame, step up as the buffer fills, and drop down before the buffer empties. All the intelligence is in the client, so the server side is plain static file serving, which is exactly what CDNs are best at.</p>
<table>
<thead><tr><th>Segment length</th><th>Benefit</th><th>Cost</th></tr></thead>
<tbody>
<tr><td>2 s</td><td>Fast adaptation and quick start</td><td>More requests and manifest entries; slightly worse compression</td></tr>
<tr><td>6 s</td><td>Fewer requests, better compression</td><td>Slower reaction to bandwidth drops</td></tr>
</tbody>
</table>

<h4>6c. Edge caching and popularity-based placement</h4>
<p>Video popularity is extremely skewed: a small fraction of titles accounts for most views. That shapes placement:</p>
<ul>
<li><strong>Head content</strong> (new releases, trending) is pushed proactively to edge caches, including appliances inside ISPs, during off-peak hours. Netflix has described filling Open Connect appliances overnight based on predicted demand, which is possible because its catalogue is curated and known in advance.</li>
<li><strong>Torso content</strong> lives in regional mid-tier caches and is pulled to the edge on demand.</li>
<li><strong>Long-tail content</strong> (most user uploads, viewed a handful of times) is served from origin through an <strong>origin shield</strong>, one designated cache layer that collapses concurrent misses so that origin sees one request per segment rather than thousands.</li>
</ul>
<p>A user-generated platform cannot predict demand as well as a curated catalogue, so it relies more on pull-through LRU-style caching plus fast promotion when a video starts trending. Cache hit ratios above 95% on bytes are the goal, because every miss costs both origin egress and latency. Steering sends each client to a healthy edge with spare capacity, using DNS or the API returning a specific edge hostname per session.</p>

<h4>6d. View counting</h4>
<p>Writing <code>UPDATE videos SET views = views + 1</code> for every play would turn a viral video into a hot-row disaster. Instead, players send events to Kafka. A stream job deduplicates by <code>(sessionId, videoId)</code>, applies a validity rule (for example, counted after about 30 seconds of playback), filters obvious bots, and aggregates counts per video per minute. It then adds those deltas to sharded counters; the displayed count is eventually consistent and may lag by seconds or minutes. A nightly batch job reconciles against the raw event log, which allows fraud filtering to correct counts later. The same pattern is examined in depth in the ad click aggregation case study in the next module.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Thundering herd on a new release.</strong> Millions of clients request the same first segments at once. Pre-positioning and request coalescing at the shield prevent origin overload.</li>
<li><strong>Transcoding backlog.</strong> A surge of uploads delays publishing. Autoscale on queue depth, publish once the minimum ladder is ready, and run expensive codecs (AV1) only for videos that get views, because encoding cost pays off only through egress savings.</li>
<li><strong>Storage growth.</strong> Move originals and rarely watched renditions to cold or archive tiers, which can be an order of magnitude cheaper; re-transcode on demand if a cold video becomes popular.</li>
<li><strong>Poison uploads.</strong> Corrupt or malicious files can crash encoders. Validate and probe in a sandbox first, cap retries, and mark the video FAILED with a reason.</li>
<li><strong>Edge failure.</strong> Players retry the next segment from an alternate CDN or edge listed by the API; because segments are immutable, any copy is as good as another.</li>
</ul>
<table>
<thead><tr><th>Decision</th><th>Chosen</th><th>Trade-off</th></tr></thead>
<tbody>
<tr><td>Delivery</td><td>Segmented ABR (HLS/DASH, CMAF)</td><td>Many small objects, but CDN-friendly and adaptive</td></tr>
<tr><td>Encoding</td><td>Chunked parallel DAG</td><td>Fast and retryable; needs keyframe-aligned splitting and stitching</td></tr>
<tr><td>Codecs</td><td>H.264 for everyone, AV1/VP9 for popular titles</td><td>Extra compute and storage in exchange for 30-50% less egress</td></tr>
<tr><td>Views</td><td>Stream aggregation, eventually consistent</td><td>Counts lag slightly; gains a scalable, fraud-filterable pipeline</td></tr>
</tbody>
</table>
<div class="callout tip">
<p><strong>Interview tip:</strong> do the egress arithmetic out loud. Once the interviewer sees that bandwidth costs about 10× storage, choices such as better codecs, edge appliances inside ISPs and popularity-based placement stop looking like gold-plating and start looking like the core of the design.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> streaming one large MP4 per resolution with range requests seems simpler, but it cannot switch quality mid-stream cleanly and caches poorly. Use short, immutable segments.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Live streaming:</strong> ingest via RTMP/SRT, transcode in real time, use 1 to 2 second segments or low-latency HLS; the cache-friendliness argument still holds.</li>
<li><strong>DRM:</strong> encrypt segments (CENC), with keys issued per session by a licence service (Widevine, FairPlay, PlayReady).</li>
<li><strong>Copyright matching:</strong> audio/video fingerprints compared against a reference index during processing.</li>
<li><strong>Offline downloads:</strong> the same segments, with a persistent licence and an expiry.</li>
<li><strong>Multi-region origin:</strong> replicate popular renditions across regions; keep originals in one region plus an archive copy.</li>
</ul>
`,
      takeaways: [
        "Use resumable, chunked uploads that go directly to object storage through pre-signed URLs, so API servers never proxy video bytes.",
        "Transcode as a DAG of small idempotent tasks split by keyframe-aligned time chunks and by rendition; this makes processing fast, parallel and retryable.",
        "Adaptive bitrate streaming puts the intelligence in the player: manifests list renditions, and the client picks each segment's quality from throughput and buffer level.",
        "Egress dwarfs storage cost; tiered caches, edge appliances inside ISPs and popularity-based placement are the main cost levers.",
        "Count views through an event stream with deduplication and aggregation into sharded counters, never by incrementing a row per view."
      ],
      quiz: [
        { q: "Why are videos split into keyframe-aligned chunks before encoding?",
          options: ["To reduce the number of renditions needed", "So chunks can be encoded in parallel on many workers and concatenated without artefacts", "Because CDNs cannot cache files larger than 10 seconds", "To make DRM encryption possible"],
          answer: 1,
          explain: "Each chunk that starts on a keyframe can be encoded independently, turning a long serial job into hundreds of parallel, retryable tasks. Rendition count and DRM are unrelated." },
        { q: "In adaptive bitrate streaming, which component decides the quality of the next segment?",
          options: ["The origin server, based on CPU load", "The CDN edge, based on cache contents", "The transcoding orchestrator", "The client player, based on measured throughput and buffer level"],
          answer: 3,
          explain: "HLS and DASH keep the server side as static file serving; the player measures conditions and selects the variant for each segment." },
        { q: "With 90 PB/day of egress at about $0.01/GB, what is the approximate daily bandwidth cost?",
          options: ["$900,000", "$90,000", "$9,000,000", "$9,000"],
          answer: 0,
          explain: "90 PB is 90 million GB; at $0.01 per GB that is $900,000 per day, roughly $27M per month." },
        { q: "What is the main purpose of an origin shield layer?",
          options: ["To encrypt segments before delivery", "To transcode on the fly for unusual devices", "To collapse concurrent cache misses so the origin sees roughly one request per object", "To count views at the edge"],
          answer: 2,
          explain: "The shield is a single designated cache tier in front of origin; misses from many edges converge there, protecting origin from thundering herds." }
      ],
      reading: [
        "System Design Interview Vol. 1 (Alex Xu), ch. 14: Design YouTube",
        "Netflix Technology Blog posts on per-title encoding and Open Connect",
        "RFC 8216: HTTP Live Streaming"
      ]
    },
    {
      id: "cs-ride-hailing",
      title: "Design a ride-hailing service like Uber",
      minutes: 18,
      level: "Advanced",
      summary: "High-rate driver location ingestion, an in-memory geospatial index, matching and dispatch, the trip state machine, surge pricing and how to guarantee a driver is never assigned twice.",
      body: `
<p>Ride-hailing is a marketplace that changes every few seconds. Supply (drivers) moves continuously, demand (riders) appears anywhere, and the system must connect the two in a few seconds while showing live cars on a map. It combines three hard problems: a <strong>write-heavy stream of locations</strong> that is mostly thrown away, <strong>fast spatial queries</strong> ("available drivers near this point"), and a small but <strong>strongly consistent core</strong> (one driver, one trip, one charge). The geospatial indexing theory is covered in <em>Geospatial indexing</em> in the data module; here we apply it.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Drivers go online/offline and stream their location.</li>
<li>Riders see nearby cars, get an upfront price and ETA, and request a ride.</li>
<li>The system matches a rider to a driver, who can accept or decline within a timeout.</li>
<li>Both sides track the trip live; the trip ends with a fare, payment and receipt.</li>
<li>Either party can cancel, with rules depending on trip state.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>Match within a few seconds; location updates reflected on maps within about 5 s.</li>
<li>A driver is never assigned to two trips, and a rider never gets two drivers for one request.</li>
<li>Highly available per city; one city's failure must not take down another.</li>
<li>Location data can be lossy (the next update arrives in 4 s); trip and payment data cannot.</li>
</ul>
<h4>Out of scope</h4>
<p>Driver onboarding and background checks, ride pooling, food delivery, fraud ML and the map-tile and routing engine internals (treated as a service we call).</p>

<h3>2. Capacity estimation</h3>
<ul>
<li><strong>Location writes:</strong> assume 1 million drivers online at the global peak, each sending a location every 4 s. 1,000,000 / 4 = <strong>250,000 updates/s</strong>. At about 100 bytes each (driver ID, lat, lng, heading, speed, timestamp, status), that is <strong>25 MB/s</strong> of ingress, which is modest in bytes but high in message count.</li>
<li><strong>Location history:</strong> with an average of 400,000 drivers online, 100,000 updates/s × 86,400 s ≈ 8.6 billion points/day × 100 B ≈ <strong>860 GB/day</strong>, kept for trip receipts, disputes and analytics.</li>
<li><strong>Trips:</strong> assume 20 million trips/day, so 20M / 86,400 ≈ 230 requests/s average and about <strong>700/s at peak</strong>. Each request triggers one spatial query, around 10 ETA computations and one or more offers.</li>
<li><strong>Nearby-car views:</strong> say 2 million riders have the app open at peak, refreshing every 5 s, giving <strong>400,000 spatial reads/s</strong>. These can be approximate and cached per cell.</li>
<li><strong>Index memory:</strong> 1M drivers × about 100 bytes = <strong>100 MB</strong>. The live index fits in the RAM of one machine.</li>
</ul>
<p>The arithmetic tells us something important: we shard the location index for <strong>write throughput and failure isolation</strong>, not because of memory. It also tells us that the trip core (hundreds of writes per second) is small enough for a strongly consistent database.</p>

<h3>3. API design</h3>
<pre><code data-lang="http">// Driver app (over a persistent WebSocket; shown as HTTP for clarity)
PUT  /v1/drivers/me/status        { "state": "ONLINE", "vehicleType": "standard" }
POST /v1/drivers/me/locations     { "points": [ { "lat": 12.9716, "lng": 77.5946,
                                    "heading": 90, "speedMps": 8.2, "ts": 1765350000 } ] }
     ← push: { "type": "offer", "tripId": "t_77", "pickup": {...},
               "etaSec": 240, "expiresAt": 1765350015 }
POST /v1/trips/t_77/accept        → 200 { "state": "DRIVER_ASSIGNED" }
POST /v1/trips/t_77/arrived | /start | /complete

// Rider app
POST /v1/quotes   { "pickup": {...}, "dropoff": {...}, "product": "standard" }
  → 200 { "quoteId": "q_19", "fare": 412.50, "currency": "INR",
          "surge": 1.3, "pickupEtaSec": 240, "expiresAt": 1765350120 }
POST /v1/trips    { "quoteId": "q_19", "idempotencyKey": "r-5d1e" }
  → 201 { "tripId": "t_77", "state": "MATCHING" }
GET  /v1/trips/t_77            → current state, driver, vehicle, live ETA
POST /v1/trips/t_77/cancel     → 200 { "state": "CANCELLED", "fee": 0 }
</code></pre>
<p>Driver location points are batched (the app can send 2 to 3 points per message when connectivity is poor). The rider's <code>idempotencyKey</code> ensures that a double-tap or a retry after a timeout cannot create two trips. The <code>quoteId</code> locks in the price the rider saw, for a short TTL.</p>

<h3>4. Data model</h3>
<ul>
<li><strong>Live driver index</strong> (in memory, per city shard): <code>cellId → set of driverIds</code> and <code>driverId → {lat, lng, cellId, state, vehicleType, lastSeen}</code>. Not durable; it rebuilds itself from the update stream within seconds.</li>
<li><strong>Driver status</strong> (strongly consistent DB): <code>driver_id, state (OFFLINE | AVAILABLE | OFFERED | ON_TRIP), current_trip_id, offer_expires_at, version</code>. This is the source of truth for assignment, separate from the lossy location index.</li>
<li><strong>Trips</strong> (relational, partitioned by city): <code>trip_id, rider_id, driver_id, state, pickup, dropoff, quote_id, fare, surge, created_at, version</code>, with a unique partial index ensuring one active trip per rider.</li>
<li><strong>Location history</strong>: Kafka into a wide-column or time-series store keyed by <code>(driver_id, day)</code>, plus per-trip route points used to compute the final fare.</li>
</ul>
<p>Trips and driver status sit in the same city-partitioned database (for example PostgreSQL or a distributed SQL store), so that assigning a driver to a trip is a single local transaction.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌────────────┐ WS ┌──────────┐      ┌────────────────────────────┐
 │ Driver app │───▶│ Location │─────▶│ Kafka: locations by city   │
 └─────▲──────┘    │ gateway  │      └──────┬──────────────┬──────┘
       │ offer     └──────────┘             ▼              ▼
       │                           ┌─────────────────┐ ┌──────────┐
 ┌─────┴──────┐  ┌──────────────┐  │ Geo index svc   │ │ History  │
 │ Push / WS  │◀─│   Dispatch   │─▶│ (in-memory H3,  │ │ store    │
 │ gateway    │  │   service    │  │  shard per city)│ └──────────┘
 └─────┬──────┘  └──┬───────▲───┘  └─────────────────┘
       │            │       │ candidates ranked by
       ▼            │       └── ETA service (road graph + traffic)
 ┌────────────┐  ┌──▼───────────┐   ┌──────────────┐  outbox
 │ Rider app  │─▶│ Trip service │──▶│ Trip + driver│──────────▶ Payments
 └────────────┘  └──────┬───────┘   │ status DB    │
                        ▼           └──────────────┘
                 Pricing / surge ◀── stream job (supply vs demand)
</pre>
<p class="caption">The lossy, high-rate location path (top) is separate from the small, strongly consistent trip path (bottom).</p>
<p><strong>Location flow.</strong> Driver apps hold a WebSocket to a location gateway, which publishes updates to Kafka partitioned by city. The geo index service for that city consumes them and moves the driver between cells when needed. A second consumer writes history.</p>
<p><strong>Request flow.</strong> The rider gets a quote (pricing reads the current surge for the pickup cell, and the ETA service computes pickup and trip times), then creates a trip in state MATCHING. The trip service hands it to dispatch.</p>
<p><strong>Dispatch flow.</strong> Dispatch asks the geo index for available drivers near the pickup, asks the ETA service for road-network ETAs, ranks the candidates, atomically reserves the best one and pushes an offer. On accept, the trip moves to DRIVER_ASSIGNED and the rider's app starts receiving that driver's location.</p>

<h3>6. Deep dives</h3>
<h4>6a. The geospatial index</h4>
<p>A naive <code>WHERE lat BETWEEN ... AND lng BETWEEN ...</code> on a database with 250,000 updates per second fails on both sides: index maintenance cost on writes and two-dimensional range scans on reads. We need a cell-based index:</p>
<table>
<thead><tr><th>Option</th><th>Idea</th><th>Strengths</th><th>Weaknesses</th></tr></thead>
<tbody>
<tr><td>Geohash</td><td>Interleave lat/lng bits into a string prefix</td><td>Simple; works in any KV store or Redis GEO</td><td>Cells distort with latitude; neighbours can have very different prefixes at boundaries</td></tr>
<tr><td>Quadtree</td><td>Recursively split dense areas into 4</td><td>Adapts to density (Manhattan vs. countryside)</td><td>Rebalancing as drivers move; more complex to shard</td></tr>
<tr><td>H3 hexagons</td><td>Hierarchical hexagonal grid (open-sourced by Uber)</td><td>Every neighbour is equidistant; easy k-ring searches; clean multi-resolution</td><td>Hexagons do not subdivide perfectly into children</td></tr>
</tbody>
</table>
<p>We choose <strong>H3 at resolution 9</strong> (cells averaging about 0.1 km², edges of roughly 200 m) for driver lookup and a coarser resolution for surge. A search starts with the pickup cell plus its first ring (7 cells) and expands ring by ring until it has enough candidates, for example 10 available drivers, or reaches a radius cap.</p>
<pre><code data-lang="python">def nearby_available(pickup_lat, pickup_lng, want=10, max_k=5):
    origin = h3.latlng_to_cell(pickup_lat, pickup_lng, 9)
    found = []
    for k in range(0, max_k + 1):
        for cell in h3.grid_ring(origin, k):          # cells exactly k steps away
            for d in cell_index.get(cell, ()):
                info = drivers[d]
                if info.state == "AVAILABLE" and now() - info.last_seen &lt; 15:
                    found.append(d)
        if len(found) &gt;= want:
            break
    return found  # then rank by road ETA, not straight-line distance
</code></pre>
<p>Each update is O(1): if the driver's cell has not changed, overwrite the position; if it has, remove the driver from the old cell's set and add them to the new one. Drivers whose <code>lastSeen</code> is older than about 15 to 30 seconds are treated as gone. Sharding is by city (or by groups of resolution-5 cells for very large cities), with a replica per shard to serve the 400,000 map reads per second.</p>

<h4>6b. The trip state machine</h4>
<pre class="diagram">
 REQUESTED ─▶ MATCHING ──offer accepted──▶ DRIVER_ASSIGNED
                 │  ▲                            │
     no drivers  │  └──declined / timeout        ▼ driver at pickup
                 ▼     (try next candidate)  DRIVER_ARRIVED
             NO_MATCH                            │ rider picked up
                                                 ▼
   CANCELLED ◀── (rider or driver, before start) IN_PROGRESS
                                                 │ dropoff
                                                 ▼
                                   COMPLETED ─▶ PAID
</pre>
<p class="caption">Every transition is a conditional update on the trip's current state and version.</p>
<p>Encoding the trip as an explicit state machine with versioned transitions makes illegal moves impossible: you cannot "start" a CANCELLED trip, and two concurrent cancel and accept calls cannot both win. Every transition emits an event (via the transactional outbox pattern from the messaging module) that drives notifications, analytics and payments.</p>

<h4>6c. No double assignment</h4>
<p>Two dispatchers, working on two different riders, may pick the same nearby driver at the same moment. The geo index is eventually consistent and cannot arbitrate. Arbitration happens in the driver status store with a <strong>compare-and-set</strong>:</p>
<pre><code data-lang="sql">-- Reserve the driver for this offer (one statement, atomic)
UPDATE driver_status
   SET state = 'OFFERED', current_trip_id = :trip_id,
       offer_expires_at = now() + interval '15 seconds', version = version + 1
 WHERE driver_id = :driver_id AND state = 'AVAILABLE';
-- 1 row updated  → we hold the driver; push the offer
-- 0 rows updated → someone else got them; try the next candidate

-- On accept, in the same transaction:
UPDATE trips SET state = 'DRIVER_ASSIGNED', driver_id = :driver_id, version = version + 1
 WHERE trip_id = :trip_id AND state = 'MATCHING';
UPDATE driver_status SET state = 'ON_TRIP'
 WHERE driver_id = :driver_id AND current_trip_id = :trip_id AND state = 'OFFERED';
</code></pre>
<p>A sweeper returns drivers from OFFERED to AVAILABLE when <code>offer_expires_at</code> passes, so a crashed dispatcher cannot strand a driver. If the rider cancels while an offer is outstanding, the trip's conditional update fails for the accept, and the driver is released. Using a Redis lock with a TTL instead is tempting, but without fencing tokens a paused process can act on an expired lock (see <em>Concurrency control and locking</em> in the architecture module). The database CAS gives us the fencing for free.</p>
<p>An alternative used by large operators is <strong>batched matching</strong>: collect requests and drivers in a city for a second or two, then solve an assignment problem that minimises total pickup time. It gives better global outcomes than greedy nearest-driver matching, at the cost of a small added delay. Atomic reservation is still required at the end.</p>

<h4>6d. ETA, pricing and surge (briefly)</h4>
<p>ETAs come from a routing engine over the road graph (with precomputation such as contraction hierarchies for speed), adjusted with live speeds derived from the driver GPS stream and an ML correction. Straight-line distance is a poor proxy: across a river, the nearest driver can be 15 minutes away. Pricing is <code>base + per_km × distance + per_min × duration</code>, multiplied by surge. Surge is computed by a stream job every minute or so per coarse cell, from the ratio of demand (requests and app opens) to available supply, smoothed over time and capped. The quote stores the price and its expiry so that the rider pays what they agreed to.</p>
<h4>Payments handoff</h4>
<p>At request time, the payment service places an authorisation hold. On COMPLETED, the trip service writes the final fare and a <code>TripCompleted</code> event in one transaction (outbox), and the payment service captures the charge using <code>trip_id</code> as the idempotency key, so a redelivered event cannot charge twice. Driver payouts are batched later. The full design is in the payment system case study.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Geo index node dies.</strong> This is less scary than it sounds: the state is soft. A replacement consumes the city's Kafka partition from a few seconds back and is complete again within one update interval (about 4 s).</li>
<li><strong>Hot cities and events.</strong> A stadium emptying concentrates requests in a few cells. Split big cities across several shards, cache nearby-car responses per cell for a second or two, and let surge damp demand.</li>
<li><strong>Driver loses connectivity mid-trip.</strong> The app buffers GPS points and uploads them later; the fare is computed from the reconciled route. The trip state lives on the server, so a reinstall does not lose it.</li>
<li><strong>Offer storms.</strong> Declines and timeouts cascade into many sequential offers. Cap attempts, widen the radius, then return NO_MATCH so that the rider is not left waiting indefinitely.</li>
<li><strong>Region outage.</strong> Trip data is replicated to a standby region; on failover, active trips continue (drivers and riders already know each other), and new matching resumes once the index warms up.</li>
</ul>
<table>
<thead><tr><th>Data</th><th>Consistency</th><th>Why</th></tr></thead>
<tbody>
<tr><td>Driver locations</td><td>Best-effort, lossy, eventually consistent</td><td>Next update in 4 s; durability buys nothing</td></tr>
<tr><td>Driver status and trips</td><td>Strong (single leader, CAS)</td><td>Double assignment is a real-world failure</td></tr>
<tr><td>Surge multipliers</td><td>Eventually consistent, minute-level</td><td>Approximate by nature</td></tr>
<tr><td>Payments</td><td>Strong, idempotent</td><td>Money</td></tr>
</tbody>
</table>
<div class="callout tip">
<p><strong>Interview tip:</strong> explicitly split the system into the "firehose" (locations, lossy, in memory) and the "ledger" (trips, assignments and payments, strongly consistent). Interviewers want to see that you do not pay for strong consistency on 250,000 writes a second that nobody needs to keep.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> storing every location update in a relational table with a spatial index. The write amplification of a B-tree or R-tree at that rate is enormous, and nothing needs the durable copy in real time.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Pooling:</strong> matching becomes a routing problem with detour constraints for existing passengers.</li>
<li><strong>Driver destination mode:</strong> filter candidates by heading towards a chosen destination.</li>
<li><strong>Scheduled rides:</strong> a job scheduler that starts matching a few minutes before pickup.</li>
<li><strong>Safety:</strong> share the live trip with contacts; detect long unexpected stops from the location stream.</li>
<li><strong>Location spoofing:</strong> compare GPS with speed and heading plausibility and with cell or Wi-Fi signals.</li>
</ul>
`,
      takeaways: [
        "One million drivers updating every 4 seconds is 250,000 writes per second, but only about 100 MB of live state, so the geo index is in-memory and sharded by city for throughput and isolation.",
        "Use a cell-based spatial index (geohash, quadtree or H3) and search by expanding rings around the pickup cell, then rank candidates by road-network ETA.",
        "Keep the lossy location firehose separate from the strongly consistent trip and driver-status core.",
        "Prevent double assignment with an atomic compare-and-set on driver status, plus offer expiry so crashed dispatchers cannot strand drivers.",
        "Model the trip as an explicit state machine with versioned transitions, and hand off to payments through an outbox event with the trip ID as idempotency key."
      ],
      quiz: [
        { q: "Why is the driver location index sharded by city even though it fits in one machine's memory?",
          options: ["Because H3 requires one shard per city", "For write throughput and failure isolation, since 250,000 updates per second and a single point of failure are the real constraints", "Because riders can only request rides within their own city", "To make location data durable"],
          answer: 1,
          explain: "The live index is only about 100 MB. Sharding spreads the update rate and limits the blast radius of a failure; durability is deliberately not a goal for location data." },
        { q: "Two dispatchers pick the same driver at the same moment. What prevents a double assignment?",
          options: ["The geo index removes the driver from its cell on the first read", "Kafka partition ordering", "Riders are matched in order of request time", "A conditional update that sets the driver to OFFERED only if the driver is currently AVAILABLE"],
          answer: 3,
          explain: "The geo index is eventually consistent and cannot arbitrate. An atomic compare-and-set in the strongly consistent status store lets exactly one dispatcher win." },
        { q: "What happens when a geo index node crashes?",
          options: ["A replacement replays recent updates from the stream and is complete again within one update interval", "All active trips in that city are cancelled", "Drivers must log in again to re-register", "It is restored from last night's backup"],
          answer: 0,
          explain: "Location state is soft: every driver resends within about 4 seconds, so rebuilding from the Kafka partition is fast and no backup is needed." },
        { q: "Why rank nearby candidates by road ETA rather than straight-line distance?",
          options: ["Straight-line distance is too expensive to compute", "H3 cannot compute distances", "Road topology (rivers, one-way streets, highways) can make the geometrically nearest driver much slower to arrive", "It reduces the number of offers sent"],
          answer: 2,
          explain: "Geometric distance is cheap, but riders care about pickup time, which depends on the road graph and traffic." }
      ],
      reading: [
        "System Design Interview Vol. 2 (Xu and Lam), ch. 1: Proximity Service and ch. 2: Nearby Friends",
        "H3 documentation: hierarchical hexagonal geospatial indexing system",
        "Designing Data-Intensive Applications, ch. 7 (Transactions)"
      ]
    },
    {
      id: "cs-collab-editor",
      title: "Design a collaborative editor like Google Docs",
      minutes: 18,
      level: "Advanced",
      summary: "Real-time co-editing with operational transformation or CRDTs, per-document session servers, a WebSocket operation stream, snapshots and version history, live cursors, offline edits and permissions.",
      body: `
<p>When two people type into the same paragraph at the same moment, both expect to see each other's words appear instantly, and both expect the final document to be identical on every screen. Locking ("Alice is editing, please wait") would kill the experience, and last-writer-wins would silently delete someone's work. Collaborative editors solve this with <strong>concurrent operations that are merged automatically and converge</strong>. The algorithms that make this work, operational transformation (OT) and conflict-free replicated data types (CRDTs), are the heart of this case study. Consistency models and logical clocks from <em>Distributed systems fundamentals</em> are useful background.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Multiple users edit the same rich-text document at the same time and see each other's changes within a fraction of a second.</li>
<li>Live presence: who is in the document, their cursors and selections.</li>
<li>Version history: browse and restore earlier versions; see who changed what.</li>
<li>Offline editing that merges when the user reconnects.</li>
<li>Sharing with roles: owner, editor, commenter, viewer; link sharing.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>Convergence: all replicas reach the same document once all operations are delivered.</li>
<li>Intention preservation: an insert lands where the user meant it, even if text before it changed concurrently.</li>
<li>Local edits appear instantly (optimistic); remote edits arrive with p99 under about 500 ms.</li>
<li>No acknowledged edit is ever lost.</li>
</ul>
<h4>Out of scope</h4>
<p>Spreadsheet formula engines, comments and suggestions UI details, export to other formats, and full-text search across documents.</p>

<h3>2. Capacity estimation</h3>
<ul>
<li>Assume <strong>50 million DAU</strong> and <strong>5 million concurrently open document sessions</strong> at peak.</li>
<li>Most sessions are reading or idle. If 10% are actively typing at any moment and clients batch keystrokes into one operation every 200 to 500 ms (about 2 ops/s), that is 500,000 × 2 = <strong>1 million ops/s</strong> at peak.</li>
<li>Each op is about 100 bytes, so roughly <strong>100 MB/s</strong> into the operation log. At peak rates that would be 8.6 TB/day; the daily average is lower, and old operations are compacted into snapshots.</li>
<li>Documents: say 2 billion documents averaging 50 KB of snapshot = <strong>100 TB</strong>, plus history.</li>
<li>Fan-out is small: most documents have 1 to 3 simultaneous editors. Products typically cap simultaneous editors (often at around 100) and degrade extra users to view-only.</li>
<li>Session servers: if one host handles about 50,000 connections, 5M sessions need about <strong>100 hosts</strong> plus headroom.</li>
</ul>
<p>The load is many small, independent, latency-sensitive streams rather than one big one, which is ideal for partitioning by document.</p>

<h3>3. API design</h3>
<p>REST handles documents and sharing; a WebSocket per open document carries operations and presence.</p>
<pre><code data-lang="javascript">// REST
// POST /v1/docs                           → { docId, rev: 0 }
// GET  /v1/docs/{docId}?rev=latest        → { snapshot, rev: 4120, acl: "editor" }
// GET  /v1/docs/{docId}/history?before=4120 → [{ rev, author, ts, summary }]
// POST /v1/docs/{docId}/permissions       { principal: "bob@x.com", role: "commenter" }

// WebSocket: client → server
{ "type": "op", "docId": "d_5", "opId": "alice-dev1-318", "baseRev": 4120,
  "ops": [ { "retain": 57 }, { "insert": "quick " }, { "retain": 812 } ] }
{ "type": "cursor", "docId": "d_5", "rev": 4121, "anchor": 63, "head": 63 }

// server → client
{ "type": "ack", "opId": "alice-dev1-318", "rev": 4121 }
{ "type": "op", "rev": 4122, "author": "bob", "ops": [ { "retain": 10 }, { "delete": 4 } ] }
{ "type": "presence", "users": [ { "id": "bob", "color": "#2a7", "anchor": 12 } ] }
</code></pre>
<p>Operations use a retain/insert/delete form that walks the whole document, so every op says exactly where it applies relative to a known revision (<code>baseRev</code>). The <code>opId</code> makes resends after a reconnect idempotent.</p>

<h3>4. Data model</h3>
<ul>
<li><strong>Documents</strong> (relational): <code>doc_id, owner_id, title, created_at, latest_rev, latest_snapshot_rev</code>.</li>
<li><strong>Operation log</strong> (append-only; a wide-column store or sharded SQL): primary key <code>(doc_id, rev)</code> with <code>op_id, author_id, ops_blob, created_at</code>. The uniqueness of <code>(doc_id, rev)</code> means that two servers can never both write revision 4121.</li>
<li><strong>Snapshots</strong> (object storage): the full document at revision N, written every few hundred ops or when the doc goes idle. Loading a document = latest snapshot + ops after it.</li>
<li><strong>ACLs</strong> (relational): <code>(doc_id, principal_id) → role</code>, plus link-sharing settings, cached at the session server.</li>
<li><strong>Presence</strong>: in the session server's memory only; never persisted.</li>
</ul>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌───────┐ WS ┌───────────────┐ route by docId ┌──────────────────────┐
 │ Alice │───▶│ Edge / WS LB  │───────────────▶│ Session server S3    │
 └───────┘    └───────────────┘                │ owns d_5 (lease)     │
 ┌───────┐ WS        ▲                         │ in-memory doc + rev  │
 │  Bob  │───────────┘                         │ transform, sequence, │
 └───────┘                                     │ broadcast, presence  │
                                               └───┬──────────┬───────┘
           ┌───────────────────┐ lease/lookup      │ append   │ snapshot
           │ Coordination svc  │◀──────────────────┘ ops      ▼
           │ (docId → server)  │                ┌─────────┐ ┌────────┐
           └───────────────────┘                │ Op log  │ │ Object │
           ┌───────────────────┐                │ (docId, │ │ store  │
           │ Doc + ACL service │◀── join check  │  rev)   │ └────────┘
           └───────────────────┘                └─────────┘
</pre>
<p class="caption">All editors of one document talk to the same session server, which acts as the single sequencer for that document.</p>
<p><strong>Join.</strong> The client asks the router where document <code>d_5</code> lives. The coordination service (for example etcd or ZooKeeper) holds a lease mapping it to session server S3, or assigns one by consistent hashing if none exists. S3 checks the ACL, loads the snapshot and subsequent ops if the document is not already in memory, and sends the client the current state and revision.</p>
<p><strong>Edit.</strong> The client applies its edit locally at once, then sends it with <code>baseRev</code>. S3 transforms it against any ops committed since <code>baseRev</code>, assigns the next revision, appends it to the op log (durably), acks the author and broadcasts the transformed op to the other editors.</p>
<p><strong>Snapshot.</strong> Every 500 ops or after 30 seconds of idleness, S3 writes a snapshot asynchronously so that loads stay fast and old ops can be compacted.</p>

<h3>6. Deep dives</h3>
<h4>6a. Operational transformation, with a worked example</h4>
<p>OT keeps operations as plain index-based edits and, when two were made concurrently, <strong>transforms</strong> one against the other so that it still has the intended effect.</p>
<div class="callout example">
<p><strong>Worked example:</strong> the document is <code>abc</code> at revision 10.</p>
<ul>
<li>Alice inserts <code>X</code> at position 1, producing <code>aXbc</code> locally. Her op is <code>ins(1, "X")</code>, base 10.</li>
<li>Bob, concurrently, inserts <code>Y</code> at position 2, producing <code>abYc</code> locally. His op is <code>ins(2, "Y")</code>, base 10.</li>
<li>The server receives Alice's op first and commits it as revision 11. The document is now <code>aXbc</code>.</li>
<li>Bob's op arrives with base 10, but revision 11 has happened since. Transform it: Alice inserted 1 character at position 1, which is before 2, so Bob's position shifts to 3. The result, <code>ins(3, "Y")</code>, is committed as revision 12, giving <code>aXbYc</code>.</li>
<li>Alice receives revision 12, <code>ins(3, "Y")</code>, applies it to <code>aXbc</code> and gets <code>aXbYc</code>.</li>
<li>Bob receives revision 11, <code>ins(1, "X")</code>. His client transforms it against his own pending op (position 1 is before 2, so it is unchanged), applies it to <code>abYc</code> and gets <code>aXbYc</code>.</li>
</ul>
<p>Both converge on <code>aXbYc</code>, and both characters are where their authors meant them to be. Without the transform, Bob's op applied at position 2 would have produced <code>aXYbc</code> on the server, the wrong place.</p>
</div>
<pre><code data-lang="python">def transform_insert(op, other):
    """Shift insert op so it applies after concurrent insert other.
    Ties at the same position are broken by site id so every replica agrees."""
    pos, text, site = op
    opos, otext, osite = other
    if pos &lt; opos or (pos == opos and site &lt; osite):
        return (pos, text, site)            # other is after us: unchanged
    return (pos + len(otext), text, site)   # other is before us: shift right
</code></pre>
<p>Full OT also needs insert-vs-delete and delete-vs-delete rules, plus rich-text attributes. Decentralised OT is notoriously hard to get right, but with a <strong>central server that sequences every op</strong> (the Jupiter approach, which Google Docs descends from), each client only ever transforms against one linear server history, which keeps things tractable. The client keeps one op in flight and buffers further local edits until the ack arrives.</p>

<h4>6b. The CRDT alternative</h4>
<p>A sequence CRDT (such as RGA, or the structures in the Yjs and Automerge libraries) avoids index arithmetic altogether. Every character gets a globally unique ID such as <code>(site, counter)</code>, and an insert says "put X after the character with ID a1" rather than "at position 1". Deletes leave tombstones so that later inserts can still refer to the deleted ID.</p>
<p>In our example, <code>a</code>, <code>b</code> and <code>c</code> have IDs <code>s0:1</code>, <code>s0:2</code> and <code>s0:3</code>. Alice inserts <code>X</code> after <code>s0:1</code>; Bob inserts <code>Y</code> after <code>s0:2</code>. Applying both in any order yields <code>aXbYc</code>, with no transform needed. If both had inserted after <code>s0:1</code>, a deterministic rule (for example, higher Lamport timestamp first, with site ID as a tie-breaker) orders the siblings identically on every replica.</p>
<table>
<thead><tr><th>Aspect</th><th>OT (central server)</th><th>CRDT</th></tr></thead>
<tbody>
<tr><td>Needs a central sequencer</td><td>Yes, in practice</td><td>No; works peer-to-peer and offline</td></tr>
<tr><td>Metadata overhead</td><td>Small: plain positions</td><td>IDs per character plus tombstones (modern libraries compress runs)</td></tr>
<tr><td>Long offline merges</td><td>Transform across many ops; can be slow and fragile</td><td>Natural: merge is just applying the ops</td></tr>
<tr><td>Correctness proofs</td><td>Hard; many published algorithms were later found to be flawed</td><td>Convergence follows from the data type's properties</td></tr>
<tr><td>Used by</td><td>Google Docs lineage</td><td>Yjs/Automerge-based editors; Figma has described a CRDT-inspired design with a central server</td></tr>
</tbody>
</table>
<p><strong>Our choice:</strong> a central session server per document in both cases, because it also gives us access control, durable ordering and a simple history. For a text-first product with mostly online users, OT with server sequencing is proven. If offline-first or peer-to-peer sync matters, a CRDT library behind the same session-server architecture is a strong modern choice. The rest of the design stays the same.</p>

<h4>6c. Session servers, failover and durability</h4>
<p>Routing every editor of a document to one server makes that server the single writer, but single writers fail. The safeguards:</p>
<ul>
<li><strong>Leases with fencing.</strong> S3 holds a lease on <code>d_5</code> with an epoch number. If S3 stalls and the lease expires, S7 takes over with a higher epoch. The op log's unique <code>(doc_id, rev)</code> key means two owners can never commit the same revision, so history cannot fork; making each append conditional on the current epoch rejects a late write from the old owner outright.</li>
<li><strong>Ack after durable append.</strong> The author gets an ack only after the op is in the log. On failover, S7 rebuilds from the snapshot plus the log; clients reconnect, compare revisions, and resend unacked ops, which are deduplicated by <code>opId</code>.</li>
<li><strong>Load balance</strong> by moving cold documents off busy servers; a document with no connections is evicted from memory after a snapshot.</li>
</ul>

<h4>6d. Presence, offline edits and permissions</h4>
<p><strong>Cursors</strong> are just positions, so they must be transformed by incoming ops exactly like edits, or Bob's cursor drifts when Alice types above it. Presence updates are throttled to about one every 50 to 100 ms per user, are never persisted, and are dropped first under load.</p>
<p><strong>Offline edits</strong> are stored locally (for example in IndexedDB) with their <code>baseRev</code>. On reconnect the client sends them; the server transforms them against everything that happened since. A few minutes offline is fine; days offline on a busy document means transforming against thousands of ops and can produce surprising merges. Many products therefore limit offline editing windows or warn the user.</p>
<p><strong>Permissions</strong> are checked on join and cached in the session. Viewers receive the op stream but their op messages are rejected; commenters can only send comment ops. When an owner revokes access, the ACL service notifies the session server, which demotes or disconnects the socket immediately rather than waiting for the token to expire.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Hot documents.</strong> A company-wide doc opened by 5,000 people overloads one session server's broadcast. Cap editors, serve extra viewers from a read-only fan-out tier that subscribes to the op stream, and batch broadcasts.</li>
<li><strong>Op log growth.</strong> Compact old ops into snapshots, while keeping coarser history checkpoints (for example, one per editing session) for the version-history UI.</li>
<li><strong>Large documents.</strong> Loading a 50 MB document on every join is slow. Use lazy loading by section and incremental snapshots.</li>
<li><strong>Split brain.</strong> Two servers both believing they own a document is prevented by lease epochs plus the unique revision key; without fencing, edits fork silently.</li>
<li><strong>Undo.</strong> Undo must be per user ("undo my last change") and is itself a new op, transformed like any other; it cannot rewind the shared history.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> walk through a two-user concurrent insert example on the whiteboard. It proves you understand why naive index-based merging breaks, and it naturally leads to the OT-versus-CRDT trade-off the interviewer wants to discuss.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> saving the whole document on every keystroke with last-writer-wins. It loses concurrent edits, multiplies write volume by document size, and makes version history impossible to reason about.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Comments and suggestions:</strong> anchors attached to ranges, transformed like cursors; suggestions are ops held in a pending layer.</li>
<li><strong>Named versions and diffs:</strong> diff two snapshots and attribute changes to authors using the op log.</li>
<li><strong>Multi-region:</strong> pin each document's session server near most of its editors; remote editors pay extra latency but keep a single sequencer.</li>
<li><strong>Search:</strong> index snapshots asynchronously, respecting ACLs at query time.</li>
<li><strong>End-to-end encrypted documents:</strong> the server can only relay and store ciphertext ops, which pushes you towards CRDTs because the server cannot transform what it cannot read.</li>
</ul>
`,
      takeaways: [
        "Concurrent edits must converge and preserve intent; locking and last-writer-wins both fail this requirement.",
        "OT transforms index-based operations against concurrent ones; with a central server sequencing every op, clients transform against one linear history.",
        "CRDTs give characters unique IDs and insert relative to them, so concurrent ops commute and offline or peer-to-peer merges are natural, at the cost of metadata and tombstones.",
        "Route all editors of a document to one session server holding a fenced lease, append ops durably to a log keyed by document and revision, and snapshot periodically.",
        "Cursors and presence are ephemeral, throttled and transformed like edits; permissions are checked on join and enforced per op."
      ],
      quiz: [
        { q: "The document is 'abc'. Alice inserts X at position 1 and Bob concurrently inserts Y at position 2. The server applies Alice's op first. What must Bob's op become?",
          options: ["Insert Y at position 2", "Insert Y at position 3", "Insert Y at position 1", "It must be rejected and retried by Bob"],
          answer: 1,
          explain: "Alice's insert of one character before Bob's position shifts Bob's index by one, giving 'aXbYc'. Keeping position 2 would put Y before b." },
        { q: "What is the main reason a CRDT handles long offline editing more gracefully than OT?",
          options: ["CRDTs compress the document better", "CRDTs use timestamps from a central clock", "Operations reference unique element IDs, so they commute and merging is just applying them", "CRDTs prevent concurrent edits"],
          answer: 2,
          explain: "Inserts relative to IDs do not depend on positions that other edits shift, so no transformation across a long history is needed." },
        { q: "Why does the op log use (doc_id, rev) as a unique key?",
          options: ["So a stale session server with an expired lease cannot write a conflicting revision", "To make range scans by author efficient", "Because snapshots are stored by revision", "To support full-text search"],
          answer: 0,
          explain: "The unique key acts as a fence: if two servers ever think they own a document, only one can write a given revision." },
        { q: "Bob's cursor is at position 40 and Alice inserts 5 characters at position 10. What should happen to Bob's cursor as displayed to others?",
          options: ["It stays at 40", "It is hidden until Bob moves", "It moves to position 10", "It is transformed to 45, like any other position"],
          answer: 3,
          explain: "Cursors are positions in the document and must be transformed by concurrent ops, otherwise they drift away from the text they point at." }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 5 (Replication: handling write conflicts)",
        "Nichols et al., High-latency, low-bandwidth windowing in the Jupiter collaboration system (1995)",
        "Shapiro et al., Conflict-free Replicated Data Types (2011)"
      ]
    },
    {
      id: "cs-leaderboard",
      title: "Design a real-time gaming leaderboard",
      minutes: 16,
      level: "Intermediate",
      summary: "Real-time rankings with Redis sorted sets, sharding beyond one node, rank around a player, tie-breaking, daily and weekly boards, durability and recovery, and when to approximate.",
      body: `
<p>Every competitive game, fitness app and coding contest wants to answer two questions instantly: "who is on top?" and "where am I?". With a few thousand players a SQL <code>ORDER BY score DESC</code> works. With 200 million players and scores changing thousands of times a second, computing a rank means counting everyone ahead of you, and a relational table cannot do that cheaply on every request. The classic answer is an in-memory <strong>sorted set</strong>, and the interesting part of the interview is everything around it: sharding, ties, time windows, durability and when exact ranks stop being worth the cost. Background is in <em>Redis and Memcached</em> in the caching module and in <em>Probabilistic data structures</em> in the data module.</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Game servers report results; players' scores update in real time.</li>
<li>Show the top N (for example, the top 100) of a leaderboard.</li>
<li>Show a player's own rank and the players just above and below them.</li>
<li>Multiple boards: all-time, daily, weekly or seasonal, and per region or per friend group.</li>
<li>Past boards remain viewable (for example, "last week's winners").</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>A score update is visible in rank queries within about a second.</li>
<li>Rank and top-N reads with p99 under 50 ms.</li>
<li>Scores are never lost; the leaderboard can be rebuilt after a total cache failure.</li>
<li>Scores come only from trusted game servers, never directly from clients.</li>
</ul>
<h4>Out of scope</h4>
<p>Matchmaking, anti-cheat detection itself and reward payout (we only emit an event when a period closes).</p>

<h3>2. Capacity estimation</h3>
<ul>
<li><strong>Players:</strong> 200 million registered and 25 million DAU.</li>
<li><strong>Writes:</strong> each DAU plays about 10 matches a day, giving 250M score updates/day. 250M / 86,400 ≈ <strong>2,900 updates/s</strong> on average; launch events and season starts can spike to about 5×, so roughly <strong>15,000/s</strong>. Each update touches 3 boards (daily, weekly, all-time), giving about 45,000 sorted-set writes/s at peak.</li>
<li><strong>Reads:</strong> say 20 leaderboard views per DAU a day = 500M/day ≈ 5,800/s average and about <strong>30,000/s at peak</strong>. Top-N reads are identical for everyone and can be cached for a second.</li>
<li><strong>Memory:</strong> a sorted-set entry costs on the order of 100 bytes including the skip list, the hash table and a short member ID. The all-time board with 200M members is roughly <strong>20 GB</strong>; a daily board with 25M active players is about 2.5 GB.</li>
</ul>
<p>One Redis node can handle on the order of 100,000 simple operations per second, and sorted-set operations are O(log N), so throughput alone fits a single primary with replicas. The 20 GB all-time board is where we feel pressure: snapshotting forks, full resyncs to replicas and restart times all grow with dataset size. Sharding is a choice to make deliberately, not by default.</p>

<h3>3. API design</h3>
<pre><code data-lang="http">// Server-to-server (game servers only, mutual TLS)
POST /v1/scores
{ "matchId": "m_88f1", "userId": "u_981", "gameId": "g42",
  "points": 150, "finishedAt": "2026-12-10T19:04:11Z" }
→ 202 { "accepted": true }            // idempotent on matchId

// Player-facing
GET /v1/leaderboards/g42:weekly:2026-W50/top?limit=100
→ 200 { "entries": [ { "rank": 1, "userId": "u_17", "name": "Kai", "score": 98210 }, ... ],
        "asOf": "2026-12-10T19:04:12Z" }

GET /v1/leaderboards/g42:weekly:2026-W50/users/u_981/around?radius=5
→ 200 { "rank": 1205, "score": 4870, "total": 24871102,
        "neighbours": [ { "rank": 1200, "userId": "u_5", "score": 4890 }, ... ] }
</code></pre>
<p>The board ID encodes game, period type and period, so a client can ask for any current or past board using the same endpoint.</p>

<h3>4. Data model</h3>
<p><strong>Redis (serving layer):</strong> one sorted set per board, keyed like <code>lb:{g42}:weekly:2026-W50</code>, with member = user ID and score = points. Player display names and avatars live in a separate hash or profile cache so that sorted-set members stay small.</p>
<p><strong>Durable store (source of truth):</strong> a relational or wide-column database with:</p>
<pre><code data-lang="sql">CREATE TABLE match_results (           -- append-only, dedup by match
  match_id   text PRIMARY KEY,
  user_id    text NOT NULL,
  game_id    text NOT NULL,
  points     int  NOT NULL,
  finished_at timestamptz NOT NULL
);
CREATE TABLE board_scores (            -- current totals per board
  board_id text, user_id text, score bigint, updated_at timestamptz,
  PRIMARY KEY (board_id, user_id)
);
CREATE TABLE board_history (           -- frozen final standings
  board_id text, rank int, user_id text, score bigint,
  PRIMARY KEY (board_id, rank)
);
</code></pre>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌─────────────┐ result  ┌───────────────┐ txn  ┌───────────────────┐
 │ Game server │────────▶│ Score service │─────▶│ DB: match_results │
 └─────────────┘         │ (validate,    │      │     board_scores  │
                         │  dedupe)      │      └─────────┬─────────┘
                         └───────────────┘                │ outbox/CDC
                                                          ▼
 ┌────────┐  ┌────────────────┐  ZREVRANGE  ┌─────────────────────┐
 │ Player │─▶│ Leaderboard API│────────────▶│ Redis sorted sets   │
 │  app   │◀─│ + 1 s top-N    │  ZREVRANK   │ (primary + replica) │
 └────────┘  │   cache        │             └──────────▲──────────┘
             └────────────────┘     ZADD absolute total │
                                       ┌───────────────┴───┐
         period close ──▶ archiver ──▶ │ Board updater     │
         (board_history)               │ (Kafka consumer)  │
                                       └───────────────────┘
</pre>
<p class="caption">The database records every result once; Redis is a rebuildable, rank-optimised view of it.</p>
<p><strong>Write path.</strong> A game server posts a match result. The score service validates it and, in one transaction, inserts into <code>match_results</code> (a duplicate <code>match_id</code> is a no-op) and upserts the new totals in <code>board_scores</code> for each affected board. A change event goes out through the outbox to Kafka. The board updater consumes it and does <code>ZADD</code> with the <em>absolute</em> new total.</p>
<p><strong>Read path.</strong> Top-N requests are served from a one-second cache in the API tier, so 30,000 requests a second become one Redis call per board per second per API host. Rank and around-me queries go to Redis replicas.</p>

<h3>6. Deep dives</h3>
<h4>6a. Why a sorted set, and how to use it</h4>
<p>It helps to compare the alternatives before committing:</p>
<table>
<thead><tr><th>Approach</th><th>Update</th><th>Rank query</th><th>Verdict</th></tr></thead>
<tbody>
<tr><td>SQL table with an index on score</td><td>O(log N)</td><td>O(N): count all rows with a higher score</td><td>Fine for thousands of players, not for millions</td></tr>
<tr><td>SQL plus a nightly batch that precomputes ranks</td><td>O(log N)</td><td>O(1) lookup</td><td>Ranks are hours stale, which fails the real-time requirement</td></tr>
<tr><td>Redis sorted set</td><td>O(log N)</td><td>O(log N)</td><td>Real-time, battle-tested, simple to operate</td></tr>
<tr><td>Custom order-statistic tree service</td><td>O(log N)</td><td>O(log N)</td><td>Same complexity as Redis, but you own all the operational work</td></tr>
</tbody>
</table>
<p>A B-tree index can find your score quickly, but it does not know how many entries lie above it without walking them. The sorted set's skip list stores that count on each link. A Redis sorted set is a hash table (member to score) plus a skip list ordered by score, with span counts that make rank lookups O(log N).</p>
<pre><code data-lang="text">ZADD      lb:{g42}:weekly:2026-W50 4870 u_981     # set absolute score, O(log N)
ZINCRBY   lb:{g42}:weekly:2026-W50 150 u_981      # add to score, O(log N)
ZREVRANK  lb:{g42}:weekly:2026-W50 u_981          # 0-based rank, highest first → 1204
ZREVRANGE lb:{g42}:weekly:2026-W50 0 99 WITHSCORES      # top 100
ZREVRANGE lb:{g42}:weekly:2026-W50 1199 1209 WITHSCORES # 5 above, 5 below
ZCOUNT    lb:{g42}:weekly:2026-W50 (4870 +inf     # players strictly ahead
ZCARD     lb:{g42}:weekly:2026-W50                # total players
# Redis 6.2+ deprecates ZREVRANGE in favour of ZRANGE ... REV (both still work)
</code></pre>
<p>"Around me" is two calls: <code>ZREVRANK</code> to find rank r, then <code>ZREVRANGE r-5 r+5</code>, clamped at 0. Both are O(log N + M).</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> <code>ZINCRBY</code> is not idempotent. If the consumer crashes after incrementing but before committing its Kafka offset, the replay double-counts. Either deduplicate on <code>matchId</code> before incrementing, or, as here, compute the total in the database (where the <code>match_id</code> primary key deduplicates) and write it to Redis with an idempotent <code>ZADD</code>. For scores that only grow, <code>ZADD ... GT</code> also ignores stale, out-of-order events.</p>
</div>

<h4>6b. Ties</h4>
<p>Redis orders equal scores by member name, which is arbitrary for users. Decide what the product wants:</p>
<ul>
<li><strong>Shared rank</strong> ("1, 2, 2, 4" competition ranking): rank = <code>ZCOUNT key (score +inf</code> + 1, the number of players with a strictly higher score plus one.</li>
<li><strong>Earlier achiever wins:</strong> fold time into the score. Redis scores are 64-bit floating-point numbers, exact for integers up to 2<sup>53</sup>. Store <code>score × 2<sup>32</sup> + (2<sup>32</sup> − 1 − secondsSinceSeasonStart)</code>. This leaves 21 bits for the points (up to about 2 million) and 32 bits for time (about 136 years of seconds); a larger score always wins, and with equal points the earlier finisher sorts higher. Decode on read.</li>
</ul>
<div class="callout example">
<p><strong>Worked example:</strong> two players both reach 4,870 points, A at second 1,000 of the season and B at second 5,000. A's composite score is 4870 × 4,294,967,296 + (4,294,967,295 − 1,000); B's ends in (4,294,967,295 − 5,000). A's is 4,000 larger, so A ranks first, and both still rank below anyone with 4,871 points, since one point is worth 4.29 billion.</p>
</div>

<h4>6c. Sharding beyond one node</h4>
<table>
<thead><tr><th>Strategy</th><th>Top-N</th><th>A player's rank</th><th>Problems</th></tr></thead>
<tbody>
<tr><td>Partition by score range (shard 0: 0 to 999, shard 1: 1,000 to 4,999, ...)</td><td>Read the highest shard only</td><td>ZCARD of all higher shards + local ZREVRANK</td><td>Uneven, shifting distribution; players move between shards as scores rise (non-atomic remove plus add)</td></tr>
<tr><td>Partition by hash of user ID</td><td>Scatter: top N from each shard, merge</td><td>Scatter: sum of <code>ZCOUNT key (score +inf</code> (strictly higher) across shards, plus one</td><td>Every rank query touches every shard</td></tr>
<tr><td>Separate boards by region or bracket</td><td>Local</td><td>Local</td><td>No single global ranking</td></tr>
</tbody>
</table>
<p>We choose <strong>hash partitioning</strong> with a small number of shards (say 8). Writes spread evenly and never move between shards. Top-N is a merge of 8 × 100 entries, cached for a second. A rank query fans out 8 <code>ZCOUNT</code> calls in parallel, each O(log N); at 30,000 reads/s that is 240,000 cheap operations per second across 8 primaries and their replicas, which is comfortable. Score-range partitioning is attractive when nearly all reads are "top N", but its rebalancing pain usually outweighs the benefit. Note that in Redis Cluster, multi-key commands and Lua scripts need all their keys in one slot, which is what the hash tag (the <code>{g42}</code> in the key) does; but a shared tag also pins every key of game g42 to one node, which defeats sharding. So give each hash shard its own tag (for example <code>lb:{g42:s3}:weekly:2026-W50</code>) so shards spread across nodes, while a shard's daily, weekly and all-time keys still share a slot for <code>ZUNIONSTORE</code>; cross-shard merging happens in the API tier.</p>

<h4>6d. Periodic boards, durability and recovery</h4>
<p>Each result updates every board it belongs to: <code>lb:{g42}:daily:2026-12-10</code>, <code>lb:{g42}:weekly:2026-W50</code> and <code>lb:{g42}:alltime</code>. Daily keys get an <code>EXPIRE</code> of a few days. When a period closes, an archiver copies the final standings into <code>board_history</code> (the top 10,000 exactly, and each player's final rank, which a batch job can compute by sorting the database table) and emits a "period closed" event for rewards. Weekly boards can alternatively be built from dailies with <code>ZUNIONSTORE</code>, which trades fewer writes for a periodic heavy computation.</p>
<p>Durability: Redis runs with replicas and AOF persistence, but the real guarantee is that the database holds every result. If a shard is lost entirely, a rebuild job streams <code>board_scores</code> and issues pipelined <code>ZADD</code> calls. At about 1 million entries per second with pipelining, 200M entries take roughly 3 to 4 minutes; meanwhile the API serves from the replica or shows "ranks updating".</p>

<h4>6e. Approximate rank for the long tail</h4>
<p>Exact rank 87,345,112 of 200 million is not meaningfully different from "top 44%". If memory or cost matters, keep an exact sorted set only for the top 100,000 and, for everyone else, maintain a <strong>score histogram</strong> (for example, 10,000 buckets of counts). A player's approximate rank is the sum of the counts in higher buckets plus an interpolated position within their own bucket. That costs kilobytes instead of gigabytes, updates in O(1), and is exactly how many games show "you are in the top 3%". Streaming quantile sketches (t-digest, KLL) are the general form of the same idea.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Season start or event spike:</strong> Kafka absorbs bursts; the board updater batches with pipelining. Rank visibility may lag by a second or two, which is acceptable.</li>
<li><strong>Hot key:</strong> a single global board is one key on one node. Read replicas and the top-N cache handle reads; writes are bounded at about 45,000/s, well within one node.</li>
<li><strong>Cheating:</strong> scores come only from authoritative game servers with mTLS; outlier detection can freeze a score and remove the member with <code>ZREM</code>.</li>
<li><strong>Cache and database divergence:</strong> a periodic reconciliation job compares samples of <code>board_scores</code> with Redis and repairs differences.</li>
<li><strong>Friend leaderboards:</strong> for a few hundred friends, fetch scores with <code>ZMSCORE</code> on the global board and sort in the API; do not maintain a sorted set per user.</li>
</ul>
<div class="callout tip">
<p><strong>Interview tip:</strong> begin by explaining why <code>SELECT COUNT(*) WHERE score &gt; mine</code> does not scale (it is an O(N) scan per rank query), then introduce the sorted set. Then point out that Redis is a <em>view</em> rebuilt from a durable log. Interviewers look for both the data-structure insight and the durability story.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Multiple metrics:</strong> kills, wins and time each get their own board; composite rankings are computed in the score service.</li>
<li><strong>Decay:</strong> "trending" boards where old points fade; recompute periodically or use time-bucketed boards summed with weights.</li>
<li><strong>Push updates:</strong> notify a player when someone overtakes them by diffing their rank on each update of their neighbourhood (expensive; limit to opted-in players).</li>
<li><strong>Multi-region:</strong> regional boards locally, a global board aggregated asynchronously from regional totals.</li>
</ul>
`,
      takeaways: [
        "A sorted set (hash table plus skip list) gives O(log N) score updates, rank lookups and range reads; SQL ORDER BY with COUNT is O(N) per rank query.",
        "Make the database the source of truth, deduplicate results by match ID, and write absolute totals to Redis with ZADD so replays are idempotent.",
        "Decide tie semantics explicitly: shared competition rank via ZCOUNT, or encode earlier-achiever-wins into the score within the 53-bit exact-integer limit of doubles.",
        "Shard by user hash and scatter-gather for rank, or by score range for cheap top-N; keep shards few and cache top-N for about a second.",
        "Keep exact ranks only where they matter (the top tens of thousands) and show percentile ranks from a histogram for the long tail."
      ],
      quiz: [
        { q: "Why is ZADD with an absolute total preferred over ZINCRBY in a Kafka consumer?",
          options: ["ZADD is faster than ZINCRBY", "ZINCRBY does not exist in Redis Cluster", "ZADD stores data durably", "Replaying an event after a crash with ZADD sets the same value again, while ZINCRBY double-counts"],
          answer: 3,
          explain: "At-least-once consumers will replay events. An absolute write is idempotent; an increment is not unless separately deduplicated." },
        { q: "With hash-partitioned leaderboard shards, how do you compute one player's exact global rank?",
          options: ["Sum the counts of strictly higher scores (ZCOUNT with an exclusive minimum) across all shards and add one", "ZREVRANK on the player's own shard", "Read the top 100 of each shard", "It cannot be computed exactly"],
          answer: 0,
          explain: "Players ahead of you can be on any shard, so you count strictly higher scores on every shard in parallel; your own shard's rank is only a local rank." },
        { q: "Why can't you simply multiply score by 10^10 and add a timestamp to break ties for scores up to 10 million?",
          options: ["Redis forbids negative scores", "ZREVRANGE ignores the fractional part", "Redis scores are doubles, exact only up to 2^53, and 10^7 times 10^10 exceeds that", "Timestamps cannot be stored in sorted sets"],
          answer: 2,
          explain: "Doubles lose integer precision beyond about 9 times 10^15, so composite scores must fit the bit budget or ties will silently break incorrectly." },
        { q: "What is a good way to show rank to a player around position 90 million of 200 million?",
          options: ["Always compute the exact rank with ZREVRANK across shards", "An approximate percentile from a score histogram", "Hide the rank entirely", "Compute it nightly with SQL"],
          answer: 1,
          explain: "Exact long-tail ranks carry little value; a histogram gives a cheap, accurate-enough percentile with O(1) updates." }
      ],
      reading: [
        "System Design Interview Vol. 2 (Xu and Lam), ch. 10: Real-time Gaming Leaderboard",
        "Redis documentation: Sorted sets",
        "Pugh, Skip Lists: A Probabilistic Alternative to Balanced Trees (1990)"
      ]
    },
    {
      id: "cs-file-sync",
      title: "Design a file sync service like Dropbox or Google Drive",
      minutes: 18,
      level: "Advanced",
      summary: "Desktop and mobile sync with a file watcher, block chunking and deduplication, separate block and metadata services, a cursor-based sync protocol, conflict copies, long-poll notifications, versioning, sharing and storage math.",
      body: `
<p>A file sync service promises something deceptively simple: put a file in a folder on one machine and it appears, identical, on all your other machines and on the machines of anyone you share it with, even if you edit it on a plane. Behind that are hard problems: moving only the bytes that changed in a 2 GB file, never corrupting or losing a version, detecting and surfacing conflicting edits, and notifying hundreds of millions of idle devices without melting the servers. The building blocks are object storage (<em>Databases &amp; storage</em>), Merkle-style hashing (<em>Merkle trees and anti-entropy sync</em> in the data module) and long polling (<em>Real-time communication</em> in the networking module).</p>

<h3>1. Requirements</h3>
<h4>Functional</h4>
<ul>
<li>Clients on desktop, mobile and web upload, download and sync files and folders automatically.</li>
<li>Changes propagate to a user's other devices within seconds.</li>
<li>Files of any size (up to, say, 50 GB) upload resumably and efficiently.</li>
<li>Version history: restore a previous version or a deleted file for 30 days or longer.</li>
<li>Sharing: folders shared with other users (view or edit), and shareable links.</li>
<li>Offline edits sync when the device comes back online; conflicts are never silently lost.</li>
</ul>
<h4>Non-functional</h4>
<ul>
<li>Durability is paramount: losing a user's file is the worst possible failure (target 11 nines).</li>
<li>Consistency of metadata: every device eventually sees the same tree; a file is never visible before all its bytes are stored.</li>
<li>Bandwidth efficiency: upload only new data; skip data the server already has.</li>
<li>Scale to hundreds of millions of users and exabytes of data.</li>
</ul>
<h4>Out of scope</h4>
<p>Real-time co-editing of documents (see the collaborative editor case study), full-text search across file contents, and previews and thumbnails beyond a brief mention.</p>

<h3>2. Capacity estimation</h3>
<ul>
<li><strong>Users:</strong> 100 million users with an average of 4 GB stored each = <strong>400 PB logical</strong>.</li>
<li><strong>Deduplication and compression:</strong> identical blocks across versions and users (installers, shared photos, unchanged parts of files) plus compression save perhaps a third, so about <strong>270 PB unique</strong>.</li>
<li><strong>Physical storage:</strong> with 3× replication that is about 810 PB of disk. With erasure coding (for example Reed-Solomon 6+3, a 1.5× overhead) it is about <strong>400 PB</strong>, which halves the disk bill. This is why large providers erasure-code cold data; Dropbox has written publicly about moving its storage off a public cloud into its own erasure-coded system, Magic Pocket.</li>
<li><strong>Block count:</strong> 270 PB / 4 MB per block ≈ <strong>67 billion blocks</strong>. At about 100 bytes per index entry (a 32-byte SHA-256 hash plus location and reference count), the block index is about <strong>7 TB</strong>, so it needs a sharded key-value store.</li>
<li><strong>Change rate:</strong> 25 million DAU each changing about 20 files a day = 500M commits/day ≈ <strong>5,800 metadata commits/s</strong>, with peaks around 15,000/s.</li>
<li><strong>Upload bandwidth:</strong> if the average change uploads 1 MB of new blocks after deduplication, that is 500 TB/day ≈ <strong>5.8 GB/s</strong> of ingress on average.</li>
<li><strong>Notification connections:</strong> 50 million online devices, each holding a long poll that times out after about 90 seconds, generate 50M / 90 ≈ <strong>560,000 reconnects/s</strong> even when nothing changes. At about 100,000 held connections per notification server, that is 500 servers.</li>
</ul>
<p>Metadata operations are small but numerous and must be strongly consistent per folder tree; block bytes are huge but immutable and content-addressed. The design should separate the two.</p>

<h3>3. API design</h3>
<pre><code data-lang="http">// 1. Propose a new version: metadata only
POST /v1/commit
{ "namespaceId": "ns_12", "path": "/reports/q4.xlsx", "parentRev": 17,
  "size": 9437184, "blocks": ["9f2c...a1", "c41d...07", "0b7e...5e"] }
→ 200 { "status": "need_blocks", "missing": ["c41d...07"] }

// 2. Upload only the missing blocks (content-addressed, idempotent)
PUT /v1/blocks/c41d...07          (body: up to 4 MB, server verifies SHA-256)
→ 201

// 3. Re-commit: now all blocks exist
POST /v1/commit   { ...same body... }
→ 200 { "status": "ok", "rev": 18, "journalId": 90211 }
// or 409 { "status": "conflict", "currentRev": 18 }

// Other devices
GET /v1/notify?cursors=ns_12:90210,ns_40:5521      (long poll, up to ~90 s)
→ 200 { "changes": true }
GET /v1/delta?namespaceId=ns_12&amp;cursor=90210
→ 200 { "entries": [ { "path": "/reports/q4.xlsx", "rev": 18,
          "blocks": ["9f2c...a1","c41d...07","0b7e...5e"], "deleted": false } ],
        "cursor": 90211, "hasMore": false }
GET /v1/blocks/c41d...07           → 4 MB of bytes (via pre-signed URL / CDN)
</code></pre>
<p>Uploading blocks <em>before</em> committing metadata guarantees that no device ever sees a file version whose bytes are not stored. Because blocks are addressed by their hash, uploads are naturally idempotent and resumable at block granularity.</p>

<h3>4. Data model</h3>
<p>Metadata lives in a strongly consistent, sharded relational store (MySQL or PostgreSQL shards, or a distributed SQL database), <strong>sharded by namespace</strong>. A namespace is a user's root folder or a shared folder, so a single commit only ever touches one shard.</p>
<pre><code data-lang="sql">CREATE TABLE file_journal (            -- append-only history per namespace
  namespace_id bigint, journal_id bigint,  -- journal_id increases per namespace
  path text, rev int, block_list bytea, size bigint, mtime timestamptz,
  is_deleted boolean, modified_by bigint,
  PRIMARY KEY (namespace_id, journal_id));

CREATE TABLE files_latest (            -- current tree, one row per path
  namespace_id bigint, path text, rev int, journal_id bigint,
  PRIMARY KEY (namespace_id, path));

CREATE TABLE mounts (                  -- which namespaces a user sees, and where
  user_id bigint, namespace_id bigint, mount_path text, role text,
  PRIMARY KEY (user_id, namespace_id));
</code></pre>
<p>The <strong>block index</strong> (<code>sha256 → storage location, size, refcount</code>) lives in a sharded key-value store, partitioned by hash. Block <strong>bytes</strong> live in object storage, either a cloud service or an in-house erasure-coded store. A device's sync position is simply the last <code>journal_id</code> it has applied per namespace, which acts as a cursor.</p>

<h3>5. High-level design</h3>
<pre class="diagram">
 ┌────────────────────────┐ hash, upload ┌──────────────┐  ┌────────┐
 │ Client                 │─────────────▶│ Block service│─▶│ Object │
 │ watcher → indexer      │◀─────────────│ (verify,     │  │ store  │
 │ (chunk + SHA-256)      │   download   │  dedupe)     │  └────────┘
 │ local DB: path→blocks  │              └──────┬───────┘
 └──┬─────────────────▲───┘                     ▼
    │ commit / delta  │ long poll        ┌──────────────┐
    ▼                 │                  │ Block index  │
 ┌──────────────┐  ┌──┴─────────────┐    │ (sharded KV) │
 │ Metadata svc │  │ Notification   │    └──────────────┘
 │ (commit,     │  │ service        │
 │  conflicts)  │  │ (held polls by │
 └──┬───────────┘  │  namespace)    │
    │ txn          └──▲─────────────┘
    ▼                 │ "ns_12 changed"
 ┌──────────────┐     │
 │ Metadata DB  │─────┘ (outbox / CDC)
 │ by namespace │
 └──────────────┘
</pre>
<p class="caption">Block bytes and metadata take separate paths; the notification service only says "something changed", never what changed.</p>
<p><strong>Local change.</strong> The OS file watcher (FSEvents, inotify, ReadDirectoryChangesW) reports that <code>q4.xlsx</code> changed. The indexer waits for the file to stop changing, splits it into blocks, hashes each one, and compares the block list with the local database. It commits the new block list; the metadata service replies with the hashes it does not have; the client uploads those to the block service and re-commits.</p>
<p><strong>Server commit.</strong> In one transaction on the namespace's shard, the metadata service checks that <code>parentRev</code> is still current, appends a <code>file_journal</code> row with the next <code>journal_id</code>, updates <code>files_latest</code>, increments block reference counts, and writes an outbox event.</p>
<p><strong>Remote devices.</strong> The notification service, holding long polls keyed by namespace, wakes every device subscribed to <code>ns_12</code>. Each device calls <code>/delta</code> from its cursor, downloads any blocks it does not already have locally, writes the file to a temporary path, verifies the hashes and atomically renames it into place.</p>

<h3>6. Deep dives</h3>
<h4>6a. Chunking and deduplication</h4>
<p>Uploading a whole 2 GB video project because one byte changed would be absurd. Splitting files into blocks and addressing them by hash gives three wins: <strong>delta upload</strong> (only changed blocks are sent), <strong>deduplication</strong> (a block the server already has is never stored twice), and <strong>resumability</strong> (an interrupted upload resumes at the next missing block).</p>
<table>
<thead><tr><th>Chunking</th><th>How</th><th>Strength</th><th>Weakness</th></tr></thead>
<tbody>
<tr><td>Fixed-size (e.g. 4 MB)</td><td>Cut every 4 MB</td><td>Simple, fast, predictable index size</td><td>Inserting 1 byte at the start shifts every boundary, so every block looks new</td></tr>
<tr><td>Content-defined (rolling hash)</td><td>Cut where a rolling hash (Rabin, Gear/FastCDC) matches a pattern; blocks average a target size</td><td>Insertions only change nearby blocks</td><td>More CPU; variable block sizes</td></tr>
<tr><td>Fixed blocks plus rsync-style delta inside a block</td><td>Send a binary diff of a changed block against the old version</td><td>Tiny uploads for small edits</td><td>Needs the old version on both sides; more complex</td></tr>
</tbody>
</table>
<p>Dropbox has publicly described using 4 MB blocks identified by SHA-256 hashes. We choose fixed 4 MB blocks for simplicity, plus content-defined chunking as an optimisation for large files that users commonly insert into. Real user files (documents, photos, videos) are mostly either rewritten wholesale or appended to, so fixed blocks capture much of the benefit.</p>
<div class="callout warn">
<p><strong>Pitfall: cross-user deduplication leaks information.</strong> If uploading a file is instant because "the server already has those blocks", an attacker can test whether anyone has a specific file. Mitigations include deduplicating only within a user or team, always uploading the first copy per user before linking, or proof-of-ownership protocols. This is a real trade-off between storage savings and privacy, and it is worth raising in an interview.</p>
</div>

<h4>6b. The sync protocol and cursors</h4>
<p>Each namespace has a monotonically increasing journal. A device's state is just "applied up to <code>journal_id</code> 90210 in <code>ns_12</code>". This has several useful properties:</p>
<ul>
<li><strong>Catch-up is uniform:</strong> a device that was off for a month uses the same <code>/delta</code> call as one that missed one change, paged with <code>hasMore</code>.</li>
<li><strong>Notifications can be lossy:</strong> a missed "something changed" ping is harmless because the next delta call catches up from the cursor.</li>
<li><strong>Ordering is per namespace,</strong> which is all users need, and keeps commits on a single shard.</li>
</ul>
<p>If a cursor is too old (the journal has been compacted past it), the server returns "reset" and the client does a full listing and reconciles with its local database, which is slower but correct.</p>

<h4>6c. Conflict handling</h4>
<p>Alice and Bob both edit <code>q4.xlsx</code> at revision 17, Bob while offline. Alice commits first and the file becomes revision 18. Bob's commit arrives with <code>parentRev: 17</code>, so the server returns a conflict. The server cannot merge arbitrary binary files, so the client:</p>
<ol>
<li>Renames Bob's local version to <code>q4 (Bob's conflicted copy 2026-12-10).xlsx</code> and commits it as a new file.</li>
<li>Downloads revision 18 as <code>q4.xlsx</code>.</li>
<li>Lets the humans reconcile.</li>
</ol>
<p>This "conflicted copy" behaviour, familiar from Dropbox, is deliberately conservative: it never loses data. Alternatives such as last-writer-wins lose edits silently; automatic merging only works for formats the service understands, which is why collaborative document editors use OT or CRDTs instead. Folder-level conflicts (Alice renames a folder that Bob is adding files to) are resolved by the server applying operations in journal order and the client re-mapping paths, with conflicted copies as the last resort.</p>

<h4>6d. Notifications: long polling versus WebSockets</h4>
<p>Most devices are idle most of the time; they only need a wake-up call. Long polling (the device asks "anything new since cursor X?" and the server holds the request open until something changes or about 90 seconds pass) is simple, works through corporate proxies and firewalls, and keeps the notification service nearly stateless. Dropbox's public API exposes exactly this kind of long-poll endpoint. WebSockets cut the reconnect overhead and allow server push of small payloads, but every connection becomes stateful infrastructure. Either way, the notification carries no data; it just triggers <code>/delta</code>. A namespace with 10,000 member devices (a large company shared folder) is a fan-out hotspot, so the notification service should coalesce bursts of commits into one wake-up per device every few seconds.</p>

<h4>6e. Versioning, garbage collection and sharing</h4>
<p>Every commit adds a journal row, and old rows are the version history. Restoring a version is a <em>new</em> commit that reuses the old block list, which costs no new storage. Deleting a file is a journal row with <code>is_deleted</code>. When an old version passes its retention window (for example, 30 or 180 days depending on plan), it is removed and the reference counts of its blocks are decremented. Blocks reaching zero are garbage-collected after a grace period, because a concurrent commit might be about to reference them again. GC must be extremely careful: deleting a block still in use is unrecoverable data loss, so production systems typically mark, wait, re-verify and only then delete.</p>
<p>Sharing a folder turns it into its own namespace, which is then mounted into each member's tree via the <code>mounts</code> table with a role (viewer or editor). Commits check the role; the metadata service fans out notifications to every device of every member. Shareable links map a random token to <code>(namespace, path, permission, expiry)</code>, and downloads through them are served from pre-signed URLs.</p>

<h3>7. Bottlenecks, failure modes and trade-offs</h3>
<ul>
<li><strong>Metadata hot shard:</strong> a giant shared namespace with thousands of active editors concentrates commits on one shard. Split very large team spaces into multiple namespaces and batch commits from the same client.</li>
<li><strong>Thundering reconnects:</strong> after a notification-tier deploy, 50 million devices reconnect. Use jittered backoff on clients, roll deploys slowly, and shed load by lengthening poll intervals.</li>
<li><strong>Partial failures:</strong> block uploaded but commit lost is harmless (unreferenced blocks are GC'd); commit without blocks is impossible by protocol design.</li>
<li><strong>Corruption:</strong> verify SHA-256 on upload, on download and in background scrubbing of storage; erasure coding repairs bad fragments.</li>
<li><strong>Client bugs at scale:</strong> a sync bug can delete files on millions of machines. Keep server-side version history and soft deletes so any mass deletion is reversible, and roll client updates out gradually.</li>
</ul>
<table>
<thead><tr><th>Decision</th><th>Chosen</th><th>Alternative</th></tr></thead>
<tbody>
<tr><td>Data split</td><td>Separate block and metadata services</td><td>Whole files in object storage: simple, but no delta sync or dedup</td></tr>
<tr><td>Chunking</td><td>Fixed 4 MB blocks with SHA-256</td><td>Content-defined chunking: better for insertions, more CPU</td></tr>
<tr><td>Conflicts</td><td>Conflicted copies</td><td>Last-writer-wins: simpler but silently loses edits</td></tr>
<tr><td>Notifications</td><td>Long poll plus cursor-based delta</td><td>WebSockets: lower overhead, more stateful infrastructure</td></tr>
<tr><td>Redundancy</td><td>Erasure coding for most data</td><td>3× replication: faster reads and repairs, double the disk</td></tr>
</tbody>
</table>
<div class="callout tip">
<p><strong>Interview tip:</strong> draw the commit flow in this order: hash locally, ask which blocks are missing, upload them, then commit metadata. Then explain why this order matters. It shows you understand both bandwidth efficiency and the invariant that metadata never points at missing data.</p>
</div>

<h3>8. Extensions and follow-up questions</h3>
<ul>
<li><strong>Selective sync and smart sync:</strong> keep placeholders locally and fetch blocks on open, using the same block API.</li>
<li><strong>LAN sync:</strong> peers on the same network exchange blocks directly, verified by hash.</li>
<li><strong>Previews and search:</strong> asynchronous workers consume commit events to build thumbnails and text indexes.</li>
<li><strong>Client-side encryption:</strong> encrypting blocks with user keys breaks cross-user deduplication and server-side previews, which is a classic trade-off.</li>
<li><strong>Quotas:</strong> charge logical bytes per user, even though dedup means physical bytes are lower.</li>
</ul>
`,
      takeaways: [
        "Separate content-addressed, immutable block storage from a strongly consistent metadata service sharded by namespace.",
        "Upload missing blocks before committing metadata, so no device ever sees a version whose bytes are not stored, and uploads stay idempotent and resumable.",
        "Sync is a per-namespace journal plus per-device cursors; notifications only wake devices, and the delta call from the cursor is the source of truth.",
        "On a stale parent revision, create a conflicted copy rather than merging or overwriting; never lose user data silently.",
        "Dedup and erasure coding drive the storage bill down, but cross-user dedup leaks information and garbage collection must be conservative."
      ],
      quiz: [
        { q: "Why does the client upload missing blocks before the final metadata commit?",
          options: ["Because metadata commits are slower than block uploads", "So that no device can ever see a file version that references blocks the server does not have", "To let the server compress blocks first", "Because the block service assigns the revision number"],
          answer: 1,
          explain: "Committing metadata last preserves the invariant that every committed version is fully downloadable. Revision numbers come from the metadata service." },
        { q: "With fixed-size 4 MB blocks, what happens when a user inserts one byte at the beginning of a 1 GB file?",
          options: ["Only the first block changes", "No blocks change because hashes ignore offsets", "The upload is rejected as a conflict", "Every block boundary shifts, so nearly all blocks hash differently and must be uploaded"],
          answer: 3,
          explain: "Fixed boundaries move with the inserted byte. Content-defined chunking avoids this by placing boundaries based on content." },
        { q: "A device misses a long-poll notification because its connection dropped. What is the effect?",
          options: ["None in the long run: its next delta call from its saved cursor returns every change it missed", "It permanently misses that change", "The server must replay the notification from a queue", "It must re-download the entire account"],
          answer: 0,
          explain: "Notifications are hints. The cursor-based journal is the source of truth, so delivery of the ping does not need to be reliable." },
        { q: "Two users edit the same spreadsheet file offline; the second commit has a stale parent revision. What does the design do?",
          options: ["Keeps the later mtime and discards the other", "Merges the binary files automatically", "Saves the second version as a conflicted copy alongside the current version", "Rejects the edit and deletes the local file"],
          answer: 2,
          explain: "The service cannot merge arbitrary binary formats, and last-writer-wins silently loses work, so it keeps both versions for the user to reconcile." }
      ],
      reading: [
        "System Design Interview Vol. 1 (Alex Xu), ch. 15: Design Google Drive",
        "Muthitacharoen, Chen and Mazieres, A Low-bandwidth Network File System (LBFS, 2001)",
        "Dropbox Tech Blog posts on Magic Pocket and the sync engine rewrite"
      ]
    }
  ]
});
