# Corrections log

Accuracy matters more than anything in a free course people learn from. Every module was reviewed line by line
(text, diagrams, code, arithmetic and quiz answer keys) against primary sources: RFCs, official documentation and
the original papers. This log lists the substantive fixes. Found something wrong? Please open an issue.

## Review of December 2026

**Foundations, networking, interview**
- Latency table: 2009-era figures were up to 4× off for current hardware (sequential reads from memory, NVMe/SATA SSD and HDD) and are now given as ranges, with the classic figures noted. "UTF-8 non-Latin characters" corrected to non-ASCII.
- Tail latency: corrected the "a backend's p99 becomes the user's median" claim (with fan-out of 100, about 63% of requests hit at least one p99-slow call).
- HSTS: the browser upgrades to HTTPS itself; it does not "refuse" HTTP.
- TCP: the cold 1 MB fetch double-counted round trips; it now totals 9 RTTs (about 675 ms).
- HTTP: a repeated DELETE returning 404 is still idempotent (RFC 9110). Clients should retry 5xx only for idempotent or idempotency-key-protected requests.
- REST: RateLimit headers are an IETF draft, not a standard; X-RateLimit-* is the common convention.
- GraphQL DataLoader example fixed for node-postgres's `{ rows }` result.
- Interview framework: the 60-minute time budget added up to 68 minutes; it now totals 50 to 60. The idempotency note now inserts an in-progress row first to stop concurrent retries.

**Scaling and caching**
- The capacity example treated a throughput measured at 70% CPU as if it were 100%; it was recomputed (about 12 instances, 18 across 3 zones).
- Read replicas are X-axis scaling of the database (reads only); the claim that only Z-axis scales writes is qualified, since Y-axis splits also spread writes.
- CDN: stale-while-revalidate, stale-if-error and purge-propagation claims are qualified.
- Multi-region: anycast routes to the nearest site in BGP terms, not always the geographically closest.
- Cache hit math: 50 lookups at 99% hits gives a miss on about 39% of pages, not "most".
- Redis: the default policy is `noeviction`; added the LRM policies from Redis 8.6. The Redis Cluster slot for the example key is 15880 (CRC16), not 5474. Memcached also supports per-key TTL.
- The XFetch code could compute log(0); fixed.

**Databases**
- Isolation levels: PostgreSQL REPEATABLE READ prevents phantoms but allows write skew; InnoDB behaviour with mixed plain and locking reads is spelled out; SERIALIZABLE in PostgreSQL uses SSI.
- The covering-index example now includes every column the query reads, so the plan really is an index-only scan. Skip scan added (MySQL 8.0.13+, PostgreSQL 18).
- Consistent hashing: going from 4 to 5 nodes adds 25% capacity, not 20%. The vnode balance claim is now given as a standard deviation, and the code uses `bisect_left` to match the diagram.
- Discord moved from MongoDB to Cassandra in 2015 (not 2017), then to ScyllaDB.
- S3: strong read-after-write consistency covers object operations and LIST, not bucket configuration. The maximum object size is about 50 TB since December 2025.
- MySQL semi-sync falls back to async after a timeout (10 s by default).

**Distributed systems and messaging**
- DynamoDB was described as leaderless or PA. Its writes go through a Multi-Paxos leader per partition (DynamoDB paper, USENIX ATC 2022); the PACELC table and the quorum lessons are fixed.
- Linearizability diagram redrawn so the forbidden read really shows the "someone already saw the new value" rule.
- The hybrid logical clock receive rule now matches the HLC paper. The gossip convergence bound is log2 N + ln N.
- The fencing-token SQL used `<` and rejected the lock holder's own later writes; it now uses `<=`.
- Cassandra hinted handoff doesn't count toward the consistency level (except ANY).
- Kafka: ZooKeeper was removed in 4.0 (KRaft). KIP-848 rebalancing is GA but opt-in. Share groups (KIP-932) are production-ready in 4.2. librdkafka still defaults `enable.idempotence` to false.
- Queues: backlog arithmetic recomputed. Corrections on SQS FIFO exactly-once, RabbitMQ per-channel unacked tracking, and the quorum-queue delivery limit (20 since 4.0).
- The CQRS / event sourcing relationship was stated backwards. Added the BIGSERIAL gap caveat for event-store readers.

**Architecture and reliability**
- AWS Lambda's maximum timeout is 30 minutes since November 2026 (it was 15).
- Kubernetes ingress-nginx was retired in March 2026; the Gateway API is now recommended. Istio uses `networking.istio.io/v1`.
- Retry amplification across a 4-deep call chain is 4×4 = 16×, not 4×.
- PostgreSQL REPEATABLE READ also aborts the lost-update race shown, not only SERIALIZABLE.
- The Sloth SLO YAML was invalid; it now uses a valid `prometheus/v1` spec.
- Schema migrations: adding a nullable column with no default has always been instant in PostgreSQL. The NOT NULL pattern is CHECK ... NOT VALID, then SET NOT NULL; PostgreSQL 18 supports NOT NULL ... NOT VALID directly.

**Security and data**
- OAuth: PKCE is required for public clients and recommended for all clients (RFC 9700). The implicit and password grants are deprecated.
- SameSite=Lax by default applies to Chromium-based browsers only, so set it explicitly. CORS is not a server-side protection and does not stop CSRF.
- GDPR erasure deadline: one month, extendable by two further months (Art. 12(3)). The row-level security USING and WITH CHECK semantics are corrected.
- BigQuery bills logical bytes, so compression doesn't reduce the bill; pruning does. Airflow examples updated to Airflow 3 imports.
- A reservoir-sampling quiz question had two correct options; fixed. The cuckoo filter memory comparison is corrected.
- `uuidv7()` is built into PostgreSQL 18.

**Case studies**
- URL shortener: a `Cache-Control: private` header contradicted CDN caching of redirects; it now uses `public, s-maxage`.
- Photo sharing: a lifecycle rule can't see the database; it now uses a staging prefix and tags. A presigned PUT signs an exact length, while a POST policy enforces a size range.
- Leaderboard: one Redis hash tag for all shards would put them on a single node; each shard now gets its own tag.
- Chat: group "sender keys" are per-sender, not one shared group key. Ride-hailing: H3 resolution 9 edge length is about 200 m.
- Payments: the idempotent response is now stored in the same transaction as the state change. PCI DSS v4.x scope is spelled out (Level 1 merchants need a Report on Compliance).
- Ticket booking: corrected PostgreSQL lock-waiting behaviour; checkout extension is a conditional update.
- Key-value store: durability tolerates W−1 replica losses. Today's DynamoDB is distinguished from the Dynamo paper.
- Job scheduler: added a sweeper for crashes between commit and enqueue. Ad clicks: ReplacingMergeTree needs FINAL or argMax to avoid double counting, and the transactional sink requires `read_committed` consumers.
- All capacity estimates in all 18 case studies were recomputed, and every quiz answer key was re-checked.
