window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "architecture",
  order: 8,
  title: "Architecture & resilience patterns",
  tagline: "How to carve a system into services, keep them talking safely, protect them from overload and failure, and migrate between architectures without downtime.",
  lessons: [
    {
      id: "arc-monolith-microservices",
      title: "Monoliths, modular monoliths and microservices",
      minutes: 16,
      level: "Intermediate",
      summary: "The spectrum from monolith to microservices, what each really costs, and how domain-driven design finds service boundaries that hold up.",
      body: `
<p>Every system starts with a choice about how to package its code: one deployable unit, or many. That choice decides how fast teams can ship independently, how failures spread, how data stays consistent, and how much operational machinery you must run. Most of the pain people blame on "the monolith" or "microservices" actually comes from <em>bad boundaries</em>, not from the packaging. This lesson walks the spectrum, prices each option honestly, and shows how to find boundaries that survive contact with real requirements.</p>

<h3>The spectrum: four ways to package a system</h3>
<ul>
<li><strong>Monolith</strong>: one codebase, one build, one deployable process (often scaled horizontally behind a load balancer), usually one database. Calls between features are in-process function calls taking nanoseconds, and a single ACID transaction can touch any table.</li>
<li><strong>Modular monolith</strong>: still one deployable, but the code is split into modules with enforced boundaries (separate packages, public interfaces, no reaching into another module's tables). Shopify famously runs a very large modular Rails monolith and enforces boundaries with tooling rather than network hops.</li>
<li><strong>Service-oriented architecture (SOA)</strong>: the 2000s enterprise style. Coarse-grained services, often sharing a database and talking through a central Enterprise Service Bus (ESB) that held routing and transformation logic. The "smart pipes" became a bottleneck owned by a central team.</li>
<li><strong>Microservices</strong>: many small, independently deployable services, each owning its data, communicating over "dumb pipes" (HTTP/gRPC, or a message broker such as those in the Messaging module). Each service is owned end to end by one team.</li>
</ul>

<pre class="diagram">
 Monolith              Modular monolith        Microservices
┌──────────────┐      ┌──────────────────┐    ┌──────┐  ┌──────┐
│ orders       │      │┌──────┐┌───────┐ │    │Orders│  │Users │
│ users        │      ││Orders││ Users │ │    └──┬───┘  └──┬───┘
│ payments     │      │└──────┘└───────┘ │       │ HTTP/gRPC│
│ (tangled)    │      │┌────────┐        │    ┌──▼───┐  ┌──▼───┐
└──────┬───────┘      ││Payments│        │    │Paymnt│  │Catalg│
       ▼              │└────────┘        │    └──┬───┘  └──┬───┘
   ┌───────┐          └────────┬─────────┘       ▼         ▼
   │  DB   │                   ▼               ┌───┐     ┌───┐
   └───────┘               ┌──────┐            │DB │     │DB │
                           │  DB  │            └───┘     └───┘
                           └──────┘          (one DB per service)
</pre>
<p class="caption">Same features, three packagings: tangled, modular in one process, and split across processes with private databases.</p>

<h3>What microservices buy, and what they cost</h3>
<p>Microservices are an <em>organisational scaling</em> tool first and a technical one second. Their main benefit is that 30 teams can deploy 30 times a day without coordinating. The price is that every in-process call becomes a network call that can be slow, fail, or partially succeed.</p>
<table>
<thead><tr><th>Dimension</th><th>Monolith / modular monolith</th><th>Microservices</th></tr></thead>
<tbody>
<tr><td>Deploy independence</td><td>One release train; one bad change blocks everyone</td><td>Each team deploys alone, many times a day</td></tr>
<tr><td>Scaling</td><td>Scale the whole thing, even if only search is hot</td><td>Scale only the hot service; pick hardware per service</td></tr>
<tr><td>Consistency</td><td>Local ACID transactions across any tables</td><td>No cross-service transactions; sagas and eventual consistency</td></tr>
<tr><td>Latency</td><td>Function call: well under a microsecond</td><td>Network hop: roughly 0.5 to 2 ms in-datacenter, plus serialization</td></tr>
<tr><td>Failure modes</td><td>Process up or down</td><td>Partial failures, timeouts, cascading failures</td></tr>
<tr><td>Operations</td><td>One pipeline, one dashboard</td><td>Service discovery, tracing, per-service CI/CD, on-call per team</td></tr>
<tr><td>Refactoring boundaries</td><td>Move code with an IDE</td><td>Move code plus data plus API contracts; slow and risky</td></tr>
</tbody>
</table>
<p>Note the last row. Getting a boundary wrong inside a monolith costs an afternoon; getting it wrong between services costs a quarter. That is why "monolith first" (Martin Fowler's advice) is a sensible default for a new product whose domain is still moving.</p>

<h3>Conway's law: your architecture will mirror your org chart</h3>
<p>Melvin Conway observed in 1968 that systems end up shaped like the communication structure of the organisation that builds them. Three teams building a compiler produce a three-pass compiler. In practice: if two services are owned by one team, they tend to merge in all but name; if one service is owned by three teams, it becomes a coordination bottleneck. The <strong>inverse Conway manoeuvre</strong> deliberately designs team boundaries first so that the desired architecture falls out. A useful rule: one service, one owning team; a team may own several services, but a service never has several owners.</p>

<h3>Finding boundaries with domain-driven design</h3>
<p>Domain-driven design (DDD) gives the vocabulary for drawing boundaries along the business rather than along technical layers ("the database service", "the validation service" are classic anti-patterns).</p>
<ul>
<li><strong>Ubiquitous language</strong>: the precise terms the business uses. If "order" means a cart to sales but a shipment to the warehouse, you have found two models.</li>
<li><strong>Bounded context</strong>: a boundary inside which one model and one language are consistent. "Product" in the Catalog context has descriptions and images; "Product" in the Inventory context has SKU, bin location and quantity. Each context owns its own model. Bounded contexts are the best first guess for service boundaries.</li>
<li><strong>Aggregate</strong>: a cluster of objects treated as one unit for changes, with a single root (for example <code>Order</code> with its <code>OrderLines</code>). All invariants inside an aggregate are enforced in one transaction; references to other aggregates are by ID only. An aggregate must never be split across services, because then its invariants would need a distributed transaction.</li>
<li><strong>Context map</strong>: how contexts relate (customer/supplier, shared kernel, anti-corruption layer; see the Migration patterns lesson).</li>
</ul>
<p>Good boundaries have <strong>high cohesion and low coupling</strong>: things that change together live together. A quick test is to look at your last 50 pull requests. If most features touch Orders and Payments together, splitting them will turn every feature into a coordinated multi-service release.</p>

<h3>Database per service</h3>
<p>A service that shares tables with another is not independent: a column rename breaks both, and either can corrupt the other's invariants. The rule is that each service owns its data and others access it only through its API or its published events. Consequences you must design for:</p>
<ul>
<li><strong>No joins across services.</strong> Either call the other service, or keep a local read-only copy fed by events (a CQRS read model).</li>
<li><strong>No distributed ACID transactions.</strong> Multi-service workflows use sagas with compensating actions and the transactional outbox (covered in the Messaging module).</li>
<li><strong>Reporting</strong> moves to a data warehouse fed by change data capture, rather than querying production databases directly.</li>
</ul>
<p>"Own your data" does not require a separate database server per service; separate schemas with separate credentials on a shared cluster is a common, cheaper starting point.</p>

<h3>Worked example: splitting an e-commerce monolith</h3>
<div class="callout example">
<p><strong>Worked example:</strong> A retailer runs a Django monolith: 400k lines, 60 engineers in 8 teams, one PostgreSQL database with 300 tables. Deploys happen twice a week and take 90 minutes of test suite; a bug in the recommendations widget took checkout down last Black Friday. Peak is roughly 2,000 requests/s, 90% of which are catalog browsing and search.</p>
</div>
<ol>
<li><strong>Map the domain.</strong> Event storming with the business yields bounded contexts: Catalog, Search, Cart, Ordering, Payments, Inventory, Shipping, Customer accounts, Recommendations.</li>
<li><strong>Modularise first.</strong> Inside the monolith, enforce module boundaries and stop cross-module table access. This alone surfaces hidden coupling (Ordering was writing directly to inventory tables).</li>
<li><strong>Extract by value and risk.</strong> First extract Recommendations: it is read-only, failure-tolerant (a fallback can show bestsellers), and it caused the outage. Next Search, which accounts for most traffic and wants different hardware (Elasticsearch, memory-heavy). Payments goes third, because PCI-DSS scope shrinks dramatically when card handling lives in one small, isolated service.</li>
<li><strong>Keep the core together.</strong> Cart, Ordering and Inventory reservations change together in almost every feature and share invariants ("don't sell stock you don't have"). They stay in the modular monolith for now.</li>
<li><strong>Replace joins with events.</strong> Ordering publishes <code>OrderPlaced</code>; Shipping and Recommendations consume it via the outbox pattern rather than reading the orders table.</li>
</ol>
<p>Result after a year: 4 services plus a smaller monolith, not 40 microservices. Checkout no longer fails when recommendations fail, search scales on its own, and the payments team deploys daily. This incremental extraction uses the strangler fig pattern described in the Migration patterns lesson.</p>

<h3>When NOT to use microservices</h3>
<ul>
<li>Small team (under roughly 10 to 20 engineers): the coordination problem microservices solve does not exist yet, but the operational cost does.</li>
<li>The domain is unclear or changing quickly (early start-up): boundaries will be wrong, and wrong boundaries are expensive across a network.</li>
<li>No platform maturity: without automated CI/CD, centralised logging, tracing and on-call, you get a <strong>distributed monolith</strong>, which has the coupling of a monolith plus the failure modes of a distributed system.</li>
<li>Strong consistency across most operations: if nearly every request must update several entities atomically, they belong in one service.</li>
</ul>

<div class="callout warn">
<p><strong>Pitfall: the distributed monolith.</strong> Symptoms: services must be deployed in lockstep, one request fans out into 15 synchronous calls, services share a database, and a single slow service takes everything down. If you see these, you have paid for microservices without getting their benefits.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> Don't jump straight to "microservices". Say what the boundaries are and why (team ownership, scaling profile, data ownership, failure isolation), name which data each service owns, and say how cross-service consistency works. Mentioning that a modular monolith would be a fine start for a small team shows judgment.</p>
</div>
`,
      takeaways: [
        "Microservices mainly solve an organisational problem: letting many teams deploy independently; they cost latency, partial failures and operational overhead.",
        "A modular monolith gives most of the code-boundary benefits with in-process calls and local transactions, and is a strong default for small teams.",
        "Use DDD bounded contexts as candidate service boundaries, and never split an aggregate across services.",
        "Each service owns its data; replace cross-service joins with API calls or event-fed read models and cross-service transactions with sagas.",
        "Conway's law means team structure and service boundaries must be designed together: one service, one owning team.",
        "Lockstep deploys, shared databases and long synchronous call chains signal a distributed monolith."
      ],
      quiz: [
        { q: "Which situation most strongly argues for keeping two capabilities in the same service?", options: ["They are written in different languages", "They share invariants that must be enforced in one transaction and change together in most features", "One of them has much higher traffic than the other", "They are owned by different teams"], answer: 1,
          explain: "Shared invariants and co-change mean splitting would require distributed transactions and lockstep releases. Different traffic profiles and different owners are arguments for splitting, not for keeping together." },
        { q: "What is the main reason for the database-per-service rule?", options: ["Each database becomes smaller and therefore faster", "It is required by Kubernetes", "Shared tables couple services so that schema changes and invariants cannot be managed independently", "It removes the need for backups"], answer: 2,
          explain: "Independence is the point: if two services share tables, neither can change its schema or protect its invariants alone. Performance is a side effect at best." },
        { q: "A 6-person start-up with an evolving product asks whether to start with 12 microservices. What is the best advice?", options: ["Start with a modular monolith and extract services when team size or scaling needs justify it", "Yes, microservices scale better from day one", "Use SOA with an enterprise service bus instead", "Use one service per database table"], answer: 0,
          explain: "With a small team and a changing domain, boundaries will likely be wrong and are cheap to fix in a modular monolith but expensive across a network." },
        { q: "In DDD, what is a bounded context?", options: ["A single database transaction", "A Kubernetes namespace", "The set of services that one request touches", "A boundary within which a single domain model and its language are consistent"], answer: 3,
          explain: "A bounded context scopes a model: 'Product' can mean different things in Catalog and Inventory. It is a logical boundary, not an infrastructure construct." }
      ],
      reading: ["Building Microservices (2nd ed.), Sam Newman, ch. 1-3", "Domain-Driven Design Distilled, Vaughn Vernon", "Monolith to Microservices, Sam Newman"]
    },
    {
      id: "arc-service-discovery-mesh",
      title: "Service discovery, sidecars and the service mesh",
      minutes: 14,
      level: "Intermediate",
      summary: "How services find each other when instances come and go every minute, and how sidecars and a service mesh move networking concerns out of application code.",
      body: `
<p>In a static world you would hard-code <code>orders.internal:8080</code> and move on. In a cloud deployment, instances are created by autoscalers, replaced on every deploy, and killed when a node fails; an individual pod may live only minutes and its IP address changes each time. Service discovery answers "where are the healthy instances of service X right now?", and a service mesh goes further, standardising how every call is encrypted, retried, routed and measured. Both are essential plumbing for anything beyond a handful of services.</p>

<h3>The service registry is the source of truth for locations</h3>
<p>A <strong>service registry</strong> is a highly available database of service name → list of healthy instances (IP, port, metadata such as zone and version). Instances get in either by <strong>self-registration</strong> (the instance calls the registry on startup and sends heartbeats) or <strong>third-party registration</strong> (the platform, such as Kubernetes, registers pods as it schedules them). The registry must itself be replicated and strongly or at least carefully consistent, which is why Consul and etcd use Raft (see the consensus lesson in Distributed systems).</p>

<h4>Client-side discovery</h4>
<p>The caller queries the registry, caches the instance list, and picks an instance itself using a load-balancing algorithm (round robin, least requests, zone-aware). Netflix Eureka with the Ribbon client library is the classic example. Pros: no extra hop, smart per-request balancing. Cons: every language needs a discovery library, and logic is duplicated across stacks.</p>
<h4>Server-side discovery</h4>
<p>The caller sends the request to a stable address (a load balancer or virtual IP); the load balancer consults the registry and forwards. AWS ALB with target groups and the Kubernetes <code>Service</code> are examples. Pros: clients are dumb and language-agnostic. Cons: an extra hop and a component that must scale and stay available.</p>

<pre class="diagram">
 Client-side discovery              Server-side discovery
┌────────┐ 1.lookup ┌──────────┐    ┌────────┐       ┌──────────┐
│ Caller │─────────▶│ Registry │    │ Caller │──────▶│   LB /   │
│ +lib   │◀─────────│          │    └────────┘  1.   │ kube-    │
└───┬────┘ 2.list   └────▲─────┘                    │ proxy    │
    │ 3.call chosen      │ register/                └────┬─────┘
    ▼                    │ heartbeat         2.lookup    │ 3.forward
 ┌──────┐ ┌──────┐ ┌─────┴┐                 ┌──────────┐ ▼
 │inst A│ │inst B│ │inst C│                 │ Registry │ inst A/B/C
 └──────┘ └──────┘ └──────┘                 └──────────┘
</pre>
<p class="caption">Client-side discovery puts balancing in the caller; server-side discovery puts it in a proxy in front of the instances.</p>

<h3>Common implementations</h3>
<table>
<thead><tr><th>System</th><th>Model</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>Kubernetes Services + DNS</td><td>Server-side (kube-proxy iptables/IPVS) plus DNS</td><td><code>orders.shop.svc.cluster.local</code> resolves to a stable ClusterIP; endpoints update as pods pass readiness probes</td></tr>
<tr><td>Consul</td><td>Either; DNS and HTTP API</td><td>Raft-replicated catalog, agent-run health checks, multi-datacenter, works outside Kubernetes</td></tr>
<tr><td>Eureka</td><td>Client-side</td><td>AP design: favours availability, may serve stale lists during partitions ("self-preservation mode")</td></tr>
<tr><td>etcd / ZooKeeper</td><td>Building block</td><td>Ephemeral keys or nodes vanish when a session dies; you build discovery on top</td></tr>
<tr><td>Plain DNS (e.g. Route 53)</td><td>Client resolves name</td><td>Simple, but TTLs and client caching make changes slow to propagate</td></tr>
</tbody>
</table>
<div class="callout warn">
<p><strong>Pitfall: DNS caching.</strong> Many runtimes cache DNS longer than the TTL (older JVMs cached forever by default when a security manager was installed). If discovery is DNS-based, verify that your clients actually re-resolve, or you will keep sending traffic to terminated instances.</p>
</div>

<h3>Health checks decide who receives traffic</h3>
<ul>
<li><strong>Liveness</strong>: "is the process stuck?" Failing it causes a restart. Keep it trivial; never check dependencies here, or a database blip will restart your entire fleet.</li>
<li><strong>Readiness</strong>: "should I receive traffic right now?" Failing removes the instance from the registry or endpoints without killing it (warming caches, draining during shutdown, overloaded).</li>
<li><strong>Active vs passive</strong>: active checks poll an endpoint every few seconds; passive checks (outlier detection) eject an instance after, say, 5 consecutive 5xx responses observed on real traffic. Using both catches failures faster.</li>
</ul>
<p>Detection time matters: with a 10 s check interval and a threshold of 3 failures, a dead instance keeps receiving traffic for up to about 30 s. Outlier detection plus client retries covers that gap.</p>

<h3>The sidecar pattern</h3>
<p>A <strong>sidecar</strong> is a helper process deployed alongside each application instance (in Kubernetes, a second container in the same pod, sharing its network namespace). The app talks to <code>localhost</code>; the sidecar handles the cross-cutting work: TLS, retries, metrics, log shipping, config reloading. The win is that these concerns are implemented once, in one language, and upgraded independently of the hundreds of services written in Go, Java, Python and Node.</p>

<h3>A service mesh is sidecars plus a control plane</h3>
<p>A <strong>service mesh</strong> puts a proxy (most commonly Envoy; Linkerd uses its own Rust micro-proxy) next to every service instance and intercepts all inbound and outbound traffic. It has two layers:</p>
<ul>
<li><strong>Data plane</strong>: the proxies that actually carry requests. They do load balancing, retries, timeouts, circuit breaking, mTLS, and emit metrics and trace spans.</li>
<li><strong>Control plane</strong> (Istio's istiod, Linkerd's control plane, Consul): watches the registry and the operators' policy, computes config, and pushes it to every proxy (Envoy uses the xDS APIs). It also acts as a certificate authority, issuing short-lived workload certificates.</li>
</ul>
<pre class="diagram">
                ┌──────────────── Control plane ────────────────┐
                │  config + routing rules │ cert authority (CA) │
                └──────┬────────────────────────────┬───────────┘
                 push config / certs          push config / certs
                       ▼                            ▼
   ┌─── Pod: checkout ─────────┐        ┌─── Pod: payments ─────────┐
   │ ┌─────────┐   ┌─────────┐ │  mTLS  │ ┌─────────┐   ┌─────────┐ │
   │ │   app   │──▶│  Envoy  │─┼───────▶┼─│  Envoy  │──▶│   app   │ │
   │ └─────────┘   └─────────┘ │        │ └─────────┘   └─────────┘ │
   └───────────────────────────┘        └───────────────────────────┘
                 Data plane: every request passes through proxies
</pre>
<p class="caption">The control plane configures; the data plane proxies carry every byte between services.</p>

<h4>What a mesh gives you</h4>
<ul>
<li><strong>mTLS everywhere</strong>: both sides present certificates tied to workload identity (SPIFFE IDs like <code>spiffe://cluster/ns/shop/sa/payments</code>), so traffic is encrypted and you can write policies such as "only checkout may call payments". This is the backbone of zero-trust networking (see the Security module).</li>
<li><strong>Resilience policy as config</strong>: timeouts, retries with budgets, outlier detection (see the Resilience lesson), without code changes.</li>
<li><strong>Traffic splitting</strong>: send 1% of traffic to <code>payments v2</code>, or route requests with header <code>x-beta: true</code> to a canary; mirror traffic to a shadow version.</li>
<li><strong>Uniform observability</strong>: request rate, error rate and latency for every service pair, plus distributed-trace spans (apps must still forward trace headers).</li>
</ul>
<pre><code data-lang="yaml"># Istio: send 95% of traffic to v1 and 5% to v2, with a 2 s timeout and retries
# (subsets v1 and v2 are defined in a matching DestinationRule)
apiVersion: networking.istio.io/v1
kind: VirtualService
metadata:
  name: payments
spec:
  hosts: ["payments"]
  http:
  - timeout: 2s
    retries: { attempts: 2, perTryTimeout: 800ms, retryOn: "5xx,reset" }
    route:
    - destination: { host: payments, subset: v1 }
      weight: 95
    - destination: { host: payments, subset: v2 }
      weight: 5
</code></pre>

<h3>The costs of a mesh are real</h3>
<table>
<thead><tr><th>Cost</th><th>Rough magnitude</th></tr></thead>
<tbody>
<tr><td>Latency</td><td>Two extra proxy hops per call; typically around 1 ms or less added at p50, more at p99 under load</td></tr>
<tr><td>Resources</td><td>Each sidecar commonly uses tens of MB of memory and a fraction of a CPU core; with 2,000 pods that is many nodes' worth</td></tr>
<tr><td>Complexity</td><td>New failure modes (bad config push breaks all traffic), certificate rotation, upgrades of thousands of proxies</td></tr>
<tr><td>Debuggability</td><td>"Is it my app or the proxy?" adds a layer to every investigation</td></tr>
</tbody>
</table>
<p>Newer designs reduce the per-pod cost: Istio's ambient mode uses a per-node proxy for mTLS and optional shared waypoint proxies for layer 7 features; Cilium does some of this work in eBPF in the kernel. A gRPC library with built-in xDS support ("proxyless mesh") is another option.</p>

<div class="callout example">
<p><strong>Worked example:</strong> A company with 25 services in three languages needs encryption between all services for a compliance audit. Implementing TLS, certificate rotation and authorisation in three codebases would take each team weeks. A mesh delivers mTLS with automatic 24-hour certificate rotation as a platform change. With 300 pods, sidecars at roughly 50 MB each cost about 15 GB of RAM, around two mid-size nodes, which is far cheaper than the engineering time. A company with 4 services in one language would be better served by a shared library.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> When you draw microservices, say how they find each other ("Kubernetes Services with DNS" is a fine answer) and where timeouts, retries and mTLS live. Proposing a mesh is reasonable at dozens of polyglot services; for a small system, say a shared client library is enough.</p>
</div>
`,
      takeaways: [
        "A service registry maps service names to currently healthy instances; instances register themselves or are registered by the platform.",
        "Client-side discovery avoids a hop but needs a library per language; server-side discovery keeps clients simple at the cost of a proxy hop.",
        "Liveness checks restart stuck processes; readiness checks remove instances from rotation; never put dependency checks in liveness.",
        "A service mesh is a data plane of proxies next to every instance plus a control plane that pushes config and certificates.",
        "Meshes deliver mTLS, retries, traffic splitting and uniform metrics without code changes, but add latency, memory and operational complexity."
      ],
      quiz: [
        { q: "Why should a liveness probe NOT check whether the database is reachable?", options: ["Liveness probes cannot open network connections", "A database outage would make every instance fail liveness and be restarted, adding a restart storm to the outage", "Databases do not support health checks", "It would make readiness probes redundant"], answer: 1,
          explain: "Restarting the app does not fix the database. Dependency problems should affect readiness or be handled with circuit breakers, not trigger mass restarts." },
        { q: "In a service mesh, which component actually carries the request bytes between services?", options: ["The control plane", "The certificate authority", "The data plane proxies such as Envoy", "The service registry"], answer: 2,
          explain: "The control plane computes and distributes config and certificates; the sidecar proxies in the data plane sit in the request path." },
        { q: "What is a key disadvantage of client-side discovery compared with server-side discovery?", options: ["Every client language needs a discovery and load-balancing library", "It always adds an extra network hop", "It cannot do health checking", "It only works with DNS"], answer: 0,
          explain: "Client-side discovery avoids the extra hop but pushes logic into each client, so polyglot organisations must maintain several libraries." },
        { q: "A team wants to send 5% of traffic to a new version of a service without changing application code. What mesh feature do they use?", options: ["mTLS", "Outlier detection", "Sidecar injection", "Weighted traffic splitting in the routing configuration"], answer: 3,
          explain: "Weighted routes (for example an Istio VirtualService) let the proxies split traffic between versions; the other features do not control version routing." }
      ],
      reading: ["Building Microservices (2nd ed.), Sam Newman, ch. 5 and 6", "Istio documentation: Architecture", "Envoy documentation: What is Envoy"]
    },
    {
      id: "arc-rate-limiting",
      title: "Designing a rate limiter",
      minutes: 22,
      level: "Intermediate",
      summary: "Why and where to rate limit, the five classic algorithms and their trade-offs, and how to build an accurate distributed limiter on Redis that works across regions.",
      body: `
<p>A rate limiter caps how many requests a client may make in a period: 100 requests per minute per API key, 5 login attempts per 15 minutes per account, 10 SMS per hour per phone number. Without one, a single buggy script in a retry loop, a scraper, or a credential-stuffing botnet can consume all your capacity and take the service down for everyone. Rate limiting is also how APIs enforce paid tiers and how you protect expensive downstream resources (an SMS provider that charges per message, a GPU inference fleet). This lesson is a compact case study: requirements, algorithms, and a production-grade distributed design.</p>

<h3>Requirements</h3>
<ul>
<li><strong>Functional</strong>: limit requests by a key (user ID, API key, IP, or a combination with endpoint); support multiple rules per request (per-second burst plus per-day quota); return a clear rejection with retry information; rules configurable without deploys.</li>
<li><strong>Non-functional</strong>: very low added latency (under about 1 ms at p50 when co-located); highly available, so a limiter outage must not become an API outage; accurate enough (small overshoot under races is acceptable for most rules, not for billing quotas); scale to the whole API's peak traffic.</li>
<li><strong>Out of scope</strong>: volumetric DDoS mitigation at the network layer, which is handled at the edge (see the Security module's DDoS lesson).</li>
</ul>

<h3>Capacity estimation</h3>
<p>Assume a public API with 1 million active API keys and a peak of 50,000 requests/s.</p>
<ul>
<li><strong>Token bucket state</strong>: two numbers per key (tokens, last refill timestamp). With Redis key and hash overhead, roughly 100 bytes per key: 1M × 100 B ≈ 100 MB. Trivial.</li>
<li><strong>Sliding window log state</strong> for a 100 per minute limit: up to 100 timestamps per key, each sorted-set entry roughly 50 to 100 bytes: 1M × 100 × ~64 B ≈ 6.4 GB. Two orders of magnitude more.</li>
<li><strong>Throughput</strong>: 50,000 limiter checks/s (more if each request evaluates two rules). A single Redis core can do on the order of 100k simple operations/s, and Lua scripts cost more, so we shard across a small Redis Cluster (say 4 to 6 primaries) for headroom and failure isolation.</li>
</ul>

<h3>Where to rate limit</h3>
<table>
<thead><tr><th>Layer</th><th>Typical keys and rules</th><th>Notes</th></tr></thead>
<tbody>
<tr><td>Client / SDK</td><td>Self-throttle to the published limit</td><td>Polite, reduces 429s, but never trusted for enforcement</td></tr>
<tr><td>Edge / API gateway</td><td>Per IP, per API key, per route</td><td>Rejects abuse before it costs anything; Kong, Envoy, cloud API gateways support this natively</td></tr>
<tr><td>Service</td><td>Per tenant, per business action</td><td>Knows domain context ("3 password resets per hour per account"), protects its own dependencies</td></tr>
</tbody>
</table>
<p>Most real systems use at least two layers: coarse limits at the gateway, precise business limits in the service.</p>

<h3>The five classic algorithms</h3>
<h4>1. Token bucket</h4>
<p>A bucket holds up to <em>capacity</em> tokens and is refilled at <em>rate</em> tokens per second. Each request removes one token (or <em>cost</em> tokens for expensive calls); if the bucket is empty, reject. Capacity sets the allowed burst, rate sets the sustained throughput. With capacity 20 and rate 5/s, an idle client can fire 20 requests instantly, then 5 per second. You don't need a timer: store tokens and last-refill time, and on each request add <code>elapsed × rate</code> lazily. Used by AWS API Gateway and Stripe, among many others.</p>
<pre class="diagram">
   refill: 5 tokens/s
          │
          ▼
     ┌─────────┐   capacity = 20
     │ ● ● ● ● │
     │ ● ● ● ● │   request arrives ──▶ token? ──yes──▶ forward, tokens-1
     └────┬────┘                         │
          │                              no
          ▼                              ▼
     take 1 token                  reject: 429
</pre>
<p class="caption">Token bucket: bursts up to the capacity, sustained throughput equal to the refill rate.</p>

<h4>2. Leaky bucket</h4>
<p>Requests enter a FIFO queue of fixed size and are processed ("leak out") at a constant rate; if the queue is full, new requests are dropped. Output is perfectly smooth, which suits protecting a downstream that cannot absorb bursts (a payment provider allowing 50 calls/s). The cost: bursts are delayed rather than served, so latency grows with queue depth. NGINX's <code>limit_req</code> module is a leaky-bucket implementation.</p>
<pre class="diagram">
 requests ──▶ ┌───┬───┬───┬───┬───┐ ──▶ processed at a fixed
 (bursty)     │ r │ r │ r │ r │   │     rate, e.g. 50/s
              └───┴───┴───┴───┴───┘
              queue full? ──▶ drop new request (429 or 503)
</pre>
<p class="caption">Leaky bucket: a bounded queue drained at a constant rate turns bursty input into smooth output.</p>

<h4>3. Fixed window counter</h4>
<p>Divide time into windows (for example each calendar minute), keep a counter per key per window, and reject once it exceeds the limit. In Redis it is two commands: <code>INCR rl:key:202612101403</code> then <code>EXPIRE</code> on first increment. Cheap and simple, but it has the <strong>boundary problem</strong>: a client can send the full limit at the end of one window and again at the start of the next.</p>
<pre class="diagram">
 limit 100/min
        window 14:00            │         window 14:01
 ───────────────────────────────┼──────────────────────────────▶
                    100 requests│100 requests
                     at 14:00:59│at 14:01:00
                       └────────┴────────┘
                  200 requests in about 2 seconds
</pre>
<p class="caption">Fixed windows allow up to twice the limit across a window boundary.</p>

<h4>4. Sliding window log</h4>
<p>Store the timestamp of every accepted request (a Redis sorted set scored by time). On each request, delete entries older than now minus the window, count what remains, and accept if under the limit. Perfectly accurate, but memory grows with the limit (the 6.4 GB figure above), and each check is several operations.</p>

<h4>5. Sliding window counter</h4>
<p>A clever approximation: keep only the counters for the current and previous fixed windows, and weight the previous window by how much of it still overlaps the sliding window.</p>
<p><code>estimate = current_count + previous_count × (1 − elapsed_fraction_of_current_window)</code></p>
<div class="callout example">
<p><strong>Worked example:</strong> Limit 100 per minute. The previous minute (14:00) saw 84 requests. It is now 14:01:15, so we are 25% into the current window, which has 36 requests so far. Estimate = 36 + 84 × (1 − 0.25) = 36 + 63 = 99. 99 is under 100, so the request is allowed and the current counter becomes 37. The next request at the same moment gives 37 + 63 = 100, which reaches the limit and is rejected. The approximation assumes the previous window's requests were evenly spread; Cloudflare reported that in their traffic only a tiny fraction of requests (about 0.003%) were wrongly allowed or limited.</p>
</div>

<h4>Comparing the algorithms</h4>
<table>
<thead><tr><th>Algorithm</th><th>Memory per key</th><th>Bursts</th><th>Accuracy</th><th>Best for</th></tr></thead>
<tbody>
<tr><td>Token bucket</td><td>2 numbers</td><td>Allowed up to capacity</td><td>Exact for its model</td><td>General API limits; the default choice</td></tr>
<tr><td>Leaky bucket</td><td>Queue of N</td><td>Smoothed, adds delay</td><td>Exact output rate</td><td>Protecting rate-sensitive downstreams</td></tr>
<tr><td>Fixed window</td><td>1 counter</td><td>Up to 2× at boundaries</td><td>Low</td><td>Coarse daily or monthly quotas</td></tr>
<tr><td>Sliding window log</td><td>1 entry per request</td><td>None beyond limit</td><td>Exact</td><td>Low limits that must be exact (login attempts)</td></tr>
<tr><td>Sliding window counter</td><td>2 counters</td><td>Slight</td><td>Very good approximation</td><td>High-volume per-minute limits</td></tr>
</tbody>
</table>

<h3>High-level design of a distributed limiter</h3>
<p>Each gateway instance cannot keep counts in local memory alone: with 20 gateway instances behind a load balancer, a client would get 20 times its limit. State must be shared, so the limiter middleware calls a central Redis Cluster, and rules are loaded from a config store and cached in each gateway.</p>
<pre class="diagram">
 client ──▶ ┌──────────┐   ┌──────────────────────┐ allowed ┌─────────┐
            │   Load   │──▶│ API gateway instance │────────▶│ backend │
            │ balancer │   │  + limiter middleware│         │ service │
            └──────────┘   └───┬──────────────▲───┘         └─────────┘
                    EVALSHA    │              │ rules (cached,
                    token_bucket              │ refreshed every 10 s)
                               ▼              │
                      ┌──────────────────┐  ┌─┴────────────┐
                      │  Redis Cluster   │  │ rules config │
                      │ (sharded by key) │  │    store     │
                      └──────────────────┘  └──────────────┘
          rejected ──▶ 429 + Retry-After + RateLimit headers
</pre>
<p class="caption">Gateways share counters in Redis; rules are pulled from a config store and cached locally.</p>

<h3>Deep dive: race conditions and the atomic Lua script</h3>
<p>The naive implementation reads the count, checks it, then writes it back. Two gateway instances can both read 99, both decide "under 100", and both write 100: the client got 101 requests through. Under concurrency the overshoot grows. Fixes: use an atomic primitive (<code>INCR</code> returns the new value, which works for fixed windows), or run the whole read-check-write as a Lua script, which Redis executes atomically with no other command interleaved.</p>
<pre><code data-lang="lua">-- KEYS[1]: bucket key, e.g. "rl:{key_abc}:api"
-- ARGV[1]: capacity, ARGV[2]: refill rate (tokens/s), ARGV[3]: cost
local capacity = tonumber(ARGV[1])
local rate     = tonumber(ARGV[2])
local cost     = tonumber(ARGV[3])

-- use the Redis server clock so gateway clock skew does not matter
local t   = redis.call("TIME")
local now = t[1] * 1000 + math.floor(t[2] / 1000)   -- milliseconds

local state  = redis.call("HMGET", KEYS[1], "tokens", "ts")
local tokens = tonumber(state[1]) or capacity
local ts     = tonumber(state[2]) or now

-- lazy refill based on elapsed time, capped at capacity
tokens = math.min(capacity, tokens + math.max(0, now - ts) / 1000 * rate)

local allowed = 0
if tokens &gt;= cost then
  tokens  = tokens - cost
  allowed = 1
end

redis.call("HSET", KEYS[1], "tokens", tokens, "ts", now)
-- idle buckets expire once they would be full again anyway
redis.call("PEXPIRE", KEYS[1], math.ceil(capacity / rate * 1000) + 1000)

-- ms until enough tokens (cost) are available (for Retry-After)
local wait = 0
if allowed == 0 then wait = math.ceil((cost - tokens) / rate * 1000) end
return { allowed, math.floor(tokens), wait }
</code></pre>
<p>Load the script once with <code>SCRIPT LOAD</code> and call it with <code>EVALSHA</code> so only the hash travels per request. In Redis Cluster, every key used by a script must live in the same hash slot; the <code>{key_abc}</code> hash tag ensures a client's keys co-locate when a rule uses several.</p>

<h3>Deep dive: failure handling and performance</h3>
<ul>
<li><strong>Fail open or closed?</strong> If Redis is unreachable, most APIs <em>fail open</em> (allow the request, log loudly), because a limiter outage should not become a total outage. Security-sensitive limits such as login attempts may <em>fail closed</em>. Set a tight timeout (for example 20 ms) on the Redis call either way.</li>
<li><strong>Local pre-filter</strong>: keep an in-process token bucket per key in each gateway for obvious abusers, so a client sending 10,000 requests/s does not generate 10,000 Redis calls.</li>
<li><strong>Batching</strong>: at extreme scale, gateways can count locally and sync to Redis every 100 ms, accepting a small, bounded overshoot in exchange for far fewer round trips.</li>
</ul>

<h3>Deep dive: multi-region limits</h3>
<p>A centralised counter in one region adds a cross-region round trip (roughly 60 to 150 ms) to every request, which is unacceptable. Options:</p>
<ul>
<li><strong>Split the quota</strong>: each of 3 regions enforces a third of the global limit, or a share proportional to its recent traffic. Simple, but a client pinned to one region only gets a third.</li>
<li><strong>Local enforcement with asynchronous sync</strong>: each region enforces against its local Redis and periodically broadcasts its counts to other regions, which add them in. The global limit is eventually consistent and can be exceeded briefly by about (sync interval × rate × regions).</li>
<li><strong>Sticky home region</strong>: route each API key to a home region so its counter lives in one place; cross-region only on failover.</li>
</ul>
<p>Most products accept slight overshoot on global limits; billing quotas are then reconciled from usage logs afterwards rather than enforced to the request.</p>

<h3>API: telling clients what happened</h3>
<p>Reject with <strong>HTTP 429 Too Many Requests</strong> and tell the client when to retry. <code>Retry-After</code> is standard (seconds or an HTTP date). The <code>X-RateLimit-*</code> headers are a widespread but non-standard convention (GitHub, Twitter/X). The IETF HTTPAPI working group is standardising <code>RateLimit</code> and <code>RateLimit-Policy</code> header fields, but as of late 2026 that specification is still an Internet-Draft, not an RFC, and its syntax differs from the <code>X-RateLimit-*</code> style shown below.</p>
<pre><code data-lang="http">HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 12
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1796906472

{"error": "rate_limited", "message": "100 requests per minute exceeded"}
</code></pre>
<p>Include the remaining-count headers on successful responses too, so well-behaved clients can slow down before they hit the wall.</p>

<h3>Rules configuration</h3>
<pre><code data-lang="yaml"># rules.yaml: loaded by gateways, cached, refreshed without deploys
rules:
  - name: free-tier-burst
    match: { plan: free }
    key: api_key
    algorithm: token_bucket
    capacity: 20          # burst
    refill_per_second: 1  # about 60/min sustained
  - name: pro-tier-burst
    match: { plan: pro }
    key: api_key
    algorithm: token_bucket
    capacity: 200
    refill_per_second: 20
  - name: login-attempts
    match: { route: "POST /v1/sessions" }
    key: [ip, username]
    algorithm: sliding_window_log
    limit: 5
    window: 15m
    on_store_failure: fail_closed
</code></pre>

<div class="callout warn">
<p><strong>Pitfall: limiting by IP alone.</strong> Thousands of users can share one IP behind a corporate NAT or mobile carrier gateway, while attackers rotate through thousands of IPs. Prefer authenticated identities (API key, user ID) and use IP limits only as a coarse outer layer.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> State the rule shape first (key, limit, window, burst), pick token bucket as a sensible default and justify it, then cover the three things interviewers probe: atomicity (Lua or INCR), what happens when Redis is down (fail open vs closed), and multi-region behaviour. Mention 429 with Retry-After.</p>
</div>
`,
      takeaways: [
        "Rate limiting protects capacity, enforces fairness and paid tiers, and shields expensive downstreams; enforce at the gateway and in services, never trust the client.",
        "Token bucket allows bursts up to capacity with a sustained refill rate in two numbers per key and is the usual default.",
        "Fixed windows allow up to 2x the limit at boundaries; the sliding window counter fixes this with a weighted estimate using two counters.",
        "Distributed limiters need atomic read-check-write, done with Redis INCR or a Lua script, or concurrent gateways will overshoot.",
        "Decide explicitly whether to fail open or closed when the limiter store is down, and accept bounded overshoot for multi-region limits.",
        "Reject with HTTP 429, Retry-After and remaining-quota headers so clients can back off correctly."
      ],
      quiz: [
        { q: "Limit 50 per minute with a sliding window counter. The previous window had 40 requests, the current window has 18, and we are 40% into the current window. What is the estimate?", options: ["58", "42", "34", "24"], answer: 1,
          explain: "18 + 40 x (1 - 0.4) = 18 + 24 = 42, so the request is allowed. 58 would ignore the weighting; 24 is just the weighted part." },
        { q: "Why is a GET-then-SET counter in Redis unsafe for a distributed rate limiter?", options: ["Redis cannot store integers", "GET is slower than INCR", "Two gateways can read the same value and both allow requests, overshooting the limit", "SET does not support expiry"], answer: 2,
          explain: "The read-modify-write is not atomic across clients. INCR or a Lua script makes the check and update a single atomic operation." },
        { q: "Which algorithm best protects a downstream payment provider that rejects anything above a steady 50 calls per second?", options: ["Leaky bucket", "Fixed window counter", "Token bucket with a large capacity", "No limiter, rely on retries"], answer: 0,
          explain: "The leaky bucket emits requests at a constant rate, smoothing bursts. A token bucket with a large capacity deliberately lets bursts through." },
        { q: "The limiter's Redis cluster is unreachable. For a general public API rate limit, what is the usual choice?", options: ["Fail closed: reject all requests", "Fail open: allow requests and alert, because a limiter outage should not become an API outage", "Queue all requests until Redis returns", "Switch to fixed windows in Redis"], answer: 1,
          explain: "General limits usually fail open with a tight timeout. Security-sensitive limits like login attempts may fail closed instead." },
        { q: "What is the main drawback of a sliding window log compared with a sliding window counter?", options: ["It is less accurate", "It allows 2x bursts at window boundaries", "It cannot be implemented in Redis", "Memory grows with the number of requests allowed per window"], answer: 3,
          explain: "The log stores one timestamp per accepted request, so memory scales with the limit; it is exact, not less accurate." }
      ],
      reading: ["System Design Interview Vol. 1, Alex Xu, ch. 4 (Design a rate limiter)", "Stripe engineering blog: Scaling your API with rate limiters", "Cloudflare blog: How we built rate limiting capable of scaling to millions of domains", "IETF draft: RateLimit header fields for HTTP"]
    },
    {
      id: "arc-resilience",
      title: "Resilience patterns: timeouts, retries, circuit breakers and load shedding",
      minutes: 20,
      level: "Advanced",
      summary: "How one slow dependency turns into a full outage, and the patterns (timeouts, backoff with jitter, retry budgets, circuit breakers, bulkheads, fallbacks, load shedding, backpressure) that stop it.",
      body: `
<p>In a distributed system, dependencies fail all the time, and the most dangerous failure is not a crash but <em>slowness</em>. A crashed service returns errors in milliseconds; a slow one holds your threads, connections and memory hostage while you wait. Without defences, a single degraded database three hops away can exhaust every upstream service's resources and turn a partial problem into a total outage. The patterns in this lesson, popularised by Michael Nygard's <em>Release It!</em> and Netflix's Hystrix, are how production systems contain failure.</p>

<h3>Worked example: anatomy of a cascading failure</h3>
<div class="callout example">
<p><strong>Worked example:</strong> A checkout service runs 20 instances with 200 worker threads each (4,000 threads total) and handles 1,000 requests/s. Each request calls Inventory, Pricing and Recommendations; normally each call takes about 50 ms. At 12:00, the Recommendations database starts a heavy compaction and its latency jumps to 10 s.</p>
</div>
<ol>
<li>By Little's law, in-flight requests = arrival rate × time in system. Checkout requests now take over 10 s, so 1,000/s × 10 s = 10,000 concurrent requests are needed, but only 4,000 threads exist. Within about 4 seconds every thread is blocked waiting on Recommendations.</li>
<li>Checkout now fails <em>all</em> requests, including payments that never needed recommendations. Its own callers (the API gateway, mobile clients) start timing out.</li>
<li>Clients and the gateway each retry 3 times (4 attempts each). Recommendations, already struggling, now receives up to 4 × 4 = 16 times the traffic and gets slower still.</li>
<li>Checkout's liveness checks time out because no thread is free to answer them. The orchestrator restarts instances, cutting capacity further, and cold instances arrive with empty caches.</li>
</ol>
<p>A non-critical widget took down revenue. Each pattern below breaks a specific link in this chain; we return to the example at the end.</p>
<pre class="diagram">
 clients ──retry x3──▶ gateway ──retry x3──▶ checkout (4,000 threads)
                                              │         │         │
                                          inventory  pricing    recs
                                           50 ms     50 ms   10 s
 threads blocked on recs ──▶ checkout saturated ──▶ gateway saturated
                 retries multiply load on the sick service ──▶ worse
</pre>
<p class="caption">A slow leaf dependency exhausts upstream resources while retries amplify its load.</p>

<h3>Timeouts, and propagating deadlines</h3>
<p>Every network call needs a timeout; many client libraries default to none or to very long values. Choose it from the dependency's latency distribution: if Pricing's p99 is 120 ms, a timeout of about 250 to 300 ms catches real failures without cutting off normal slow requests. Set both a connect timeout (short, around 100 ms within a datacenter) and a request timeout.</p>
<p>Per-hop timeouts are not enough in deep call chains. If the user-facing budget is 1 s and service A has used 700 ms, service B should not start a 500 ms call whose answer will arrive after the caller gave up. <strong>Deadline propagation</strong> passes the absolute deadline (or remaining budget) along with the request; gRPC carries the deadline in its <code>grpc-timeout</code> header, and its libraries propagate it to downstream calls made with the incoming request's context. Each hop computes <code>remaining = deadline − now</code>, uses it as its timeout, and refuses to start work if it is already non-positive. This prevents "zombie" work that nobody is waiting for.</p>

<h3>Retries with exponential backoff and jitter</h3>
<p>Many failures are transient (a dropped connection, a node restarting, a leader election), so a retry often succeeds. Rules for safe retries:</p>
<ul>
<li>Retry only <strong>idempotent</strong> operations, or make them idempotent with an idempotency key (see the idempotency lesson in Distributed systems).</li>
<li>Retry only retryable errors: timeouts, connection resets, 503, 429 (honouring Retry-After). Never retry 400 or 403.</li>
<li><strong>Back off exponentially</strong> (100 ms, 200 ms, 400 ms...) so a struggling service gets breathing room.</li>
<li><strong>Add jitter</strong>. Without it, thousands of clients that failed at the same moment retry at the same moment, producing synchronised waves. AWS's analysis found "full jitter" (a random sleep between 0 and the backoff ceiling) spreads load best.</li>
</ul>
<pre><code data-lang="python">import random
import time

class RetryableError(Exception):
    pass

def call_with_retries(fn, max_attempts=4, base=0.1, cap=2.0, deadline=None):
    """Retry fn with capped exponential backoff and full jitter."""
    for attempt in range(max_attempts):
        try:
            return fn()
        except RetryableError:
            if attempt == max_attempts - 1:
                raise                      # out of attempts
            ceiling = min(cap, base * (2 ** attempt))
            sleep = random.uniform(0, ceiling)   # full jitter
            # never sleep past the caller's deadline
            if deadline is not None and time.monotonic() + sleep &gt;= deadline:
                raise
            time.sleep(sleep)
</code></pre>

<h3>Retry storms and retry budgets</h3>
<p>Retries multiply across layers. If the gateway, checkout and the inventory client each make up to 3 retries (4 attempts), a failing database at the bottom receives up to 4 × 4 × 4 = 64 times the original load, exactly when it is least able to handle it. Defences:</p>
<ul>
<li><strong>Retry at one layer</strong>, usually the one closest to the failure or the outermost one, not at every hop.</li>
<li><strong>Retry budgets</strong>: cap retries as a fraction of total traffic, for example retries may add at most 10% to requests sent. Google's SRE book describes per-client budgets like this, and Envoy supports retry budgets natively. When the dependency is healthy, the budget is never hit; when it is broken, retries are automatically throttled to 1.1× load instead of 4×.</li>
<li>Honour server push-back: on 429 or 503 with <code>Retry-After</code>, wait at least that long.</li>
</ul>

<h3>Circuit breakers fail fast when a dependency is sick</h3>
<p>A circuit breaker wraps calls to a dependency and tracks failures. When the failure rate crosses a threshold, it <em>opens</em> and immediately rejects calls for a cool-down period, without touching the network, typically returning a fallback. After the cool-down it goes <em>half-open</em> and lets a few trial requests through; success closes it, failure re-opens it.</p>
<pre class="diagram">
             failure rate ≥ 50% over last 100 calls
  ┌──────────┐ ──────────────────────────────▶ ┌───────────┐
  │  CLOSED  │                                 │   OPEN    │
  │  normal  │                                 │ fail fast │
  └──────────┘                                 └───────────┘
       ▲                                         │       ▲
       │ trials succeed          30 s cool-down  │       │ trial fails
       │                                         ▼       │
       │                                 ┌─────────────┐ │
       └─────────────────────────────────│  HALF-OPEN  │─┘
                                         │ allow a few │
                                         └─────────────┘
</pre>
<p class="caption">Circuit breaker states: closed passes calls, open rejects instantly, half-open probes for recovery.</p>
<pre><code data-lang="python">import time

class CircuitBreaker:
    """Minimal sketch; real libraries use rolling windows and are thread-safe."""
    def __init__(self, threshold=5, open_seconds=30):
        self.state, self.failures = "CLOSED", 0
        self.threshold, self.open_seconds = threshold, open_seconds
        self.opened_at = 0.0

    def call(self, fn, fallback):
        if self.state == "OPEN":
            if time.monotonic() - self.opened_at &lt; self.open_seconds:
                return fallback()              # fail fast: no network call
            self.state = "HALF_OPEN"           # cool-down over: probe
        try:
            result = fn()
        except Exception:
            self.failures += 1
            if self.state == "HALF_OPEN" or self.failures &gt;= self.threshold:
                self.state, self.opened_at = "OPEN", time.monotonic()
            return fallback()
        self.state, self.failures = "CLOSED", 0
        return result
</code></pre>
<p>Production breakers (Resilience4j, Polly, Envoy outlier detection) trip on a failure <em>rate</em> over a sliding window with a minimum call count, count slow calls as failures, and keep one breaker per dependency (sometimes per host).</p>

<h3>Bulkheads isolate resources</h3>
<p>Ships have watertight compartments so one breach does not sink the vessel. In software, a <strong>bulkhead</strong> gives each dependency its own bounded pool: 20 concurrent calls for Recommendations, 50 for Inventory, rather than one shared pool of 200 threads. When Recommendations hangs, only its 20 slots fill; the other 180 keep serving checkout. The same idea applies at larger scale: separate connection pools per downstream, separate instance pools for premium and free customers, and <strong>cell-based architecture</strong> where each cell serves a subset of customers so a bad deploy or poison request affects only one cell.</p>

<h3>Fallbacks and graceful degradation</h3>
<p>When a call fails or a breaker is open, return something useful instead of an error: cached or stale data, a static default (bestsellers instead of personalised recommendations), a reduced feature (hide the reviews widget), or an asynchronous path ("we'll email your receipt"). Decide per dependency whether it is <strong>critical</strong> (payment authorisation: fail the request) or <strong>optional</strong> (recommendations: degrade silently). Make fallbacks simple and well tested; a fallback that itself calls a struggling service just moves the problem.</p>

<h3>Load shedding and admission control</h3>
<p>Every server has a throughput ceiling. Past it, accepting more work makes latency grow for <em>everyone</em> until all requests time out, so goodput drops toward zero. <strong>Load shedding</strong> rejects excess work early and cheaply (a fast 503) so the work that is accepted completes in time.</p>
<ul>
<li><strong>Concurrency limits</strong>: cap in-flight requests per instance; adaptive limiters (such as Netflix's concurrency-limits library) adjust the cap from observed latency, like TCP congestion control.</li>
<li><strong>Queue-time checks</strong>: if a request waited in the queue longer than its deadline, drop it without processing.</li>
<li><strong>Priority</strong>: shed best-effort traffic (prefetches, analytics, batch) before critical traffic (checkout, login).</li>
</ul>

<h3>Backpressure pushes the problem upstream, deliberately</h3>
<p>Backpressure means a consumer signals its producer to slow down instead of buffering unboundedly. Unbounded queues hide overload until memory runs out; bounded queues force a decision. Mechanisms include TCP flow control windows, pull-based consumers (Kafka consumers fetch at their own pace), reactive streams demand signals, and HTTP 429 or 503 responses with Retry-After. The rule: every queue must be bounded, and you must decide what happens when it is full (block, drop, or reject).</p>

<h3>Health endpoints that help rather than hurt</h3>
<p>Expose a cheap liveness endpoint (<code>/healthz</code>: process responsive) and a readiness endpoint (<code>/readyz</code>: able to take traffic). Serve them from a reserved thread or event loop so a saturated worker pool doesn't make the instance look dead and trigger restarts. A readiness endpoint may report "not ready" when the instance is overloaded, shedding load to its peers, but be careful: if every instance reports not ready at once, the load balancer has nowhere to send traffic. Many load balancers "fail open" and use all instances when all are unhealthy for exactly this reason.</p>

<h3>Back to the example: how each pattern stops the cascade</h3>
<table>
<thead><tr><th>Pattern</th><th>Effect on the 12:00 incident</th></tr></thead>
<tbody>
<tr><td>Timeout of 300 ms on Recommendations</td><td>In-flight work = 1,000/s × 0.35 s ≈ 350 threads instead of 10,000; checkout keeps capacity</td></tr>
<tr><td>Bulkhead of 20 concurrent calls per instance</td><td>At most 400 threads ever wait on Recommendations; 3,600 stay free</td></tr>
<tr><td>Circuit breaker</td><td>After a few seconds of failures, calls fail in microseconds and the sick database gets relief</td></tr>
<tr><td>Fallback to cached bestsellers</td><td>Users see a slightly less personal page instead of an error</td></tr>
<tr><td>Retry budget of 10%, retries at one layer</td><td>Load on Recommendations rises at most 1.1× instead of up to 16×</td></tr>
<tr><td>Liveness on a reserved thread</td><td>No restart storm; instances stay warm</td></tr>
<tr><td>Load shedding in Recommendations</td><td>It serves what it can within deadlines and recovers faster</td></tr>
</tbody>
</table>

<div class="callout warn">
<p><strong>Pitfall: untested resilience.</strong> Timeouts left at library defaults, breakers with thresholds nobody tuned, and fallbacks that have never run are common. Verify them with fault injection and chaos experiments (see the incidents and chaos lesson in Reliability).</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> When your design has synchronous calls between services, say out loud: "every call has a timeout from a propagated deadline, retries are limited to idempotent calls with jittered backoff and a budget, and optional dependencies sit behind circuit breakers with fallbacks." Then name which dependencies are critical and which degrade.</p>
</div>
`,
      takeaways: [
        "Slow dependencies are more dangerous than dead ones because they hold threads and connections; by Little's law, latency multiplies the resources in use.",
        "Every remote call needs a timeout based on the dependency's latency distribution, and deadlines should propagate through the call chain.",
        "Retry only idempotent, transient failures, with exponential backoff, full jitter, a retry budget, and at one layer to avoid multiplicative retry storms.",
        "Circuit breakers fail fast when a dependency is unhealthy and probe for recovery in the half-open state; bulkheads cap the resources any one dependency can consume.",
        "Graceful degradation, load shedding and bounded queues with backpressure keep the system serving its most important work under overload.",
        "Liveness checks must stay cheap and independent of dependencies, or they turn overload into restart storms."
      ],
      quiz: [
        { q: "Three layers each retry failed calls up to 3 times (4 attempts each). Roughly how much load can reach the bottom dependency when it fails?", options: ["3x", "12x", "64x", "4x"], answer: 2,
          explain: "Attempts multiply across layers: 4 x 4 x 4 = 64. This is why retries should happen at one layer and be capped by a budget." },
        { q: "Why add jitter to exponential backoff?", options: ["To de-synchronise clients that failed together so their retries do not arrive in waves", "To make each retry faster", "To guarantee that the retry succeeds", "To avoid needing idempotency keys"], answer: 0,
          explain: "Without jitter, clients that failed at the same moment retry at the same moments, creating synchronised load spikes. Jitter spreads them out; it does not remove the need for idempotency." },
        { q: "What does a circuit breaker do in the half-open state?", options: ["Rejects all calls for a fixed time", "Passes all calls normally", "Retries every call three times", "Lets a limited number of trial calls through to test whether the dependency has recovered"], answer: 3,
          explain: "Half-open is the probing state: success closes the breaker, failure re-opens it. Rejecting everything describes the open state." },
        { q: "A service has one shared pool of 200 threads for all downstream calls. One dependency hangs. Which pattern most directly keeps the other dependencies' calls working?", options: ["Exponential backoff", "A bulkhead: separate bounded pools per dependency", "Increasing the thread pool to 2,000", "A liveness probe"], answer: 1,
          explain: "Bulkheads cap how many resources one dependency can hold. A bigger pool only delays exhaustion, and backoff does not free blocked threads." },
        { q: "Service A received a request with 1,000 ms budget and has used 850 ms. It needs to call B, whose normal latency is 300 ms. With deadline propagation, what should happen?", options: ["Call B with a 300 ms timeout anyway", "Call B with no timeout", "Call B with a remaining budget of about 150 ms, or skip the call and use a fallback since it will likely not finish", "Retry B three times in parallel"], answer: 2,
          explain: "The caller gives up after 1,000 ms, so work beyond the remaining 150 ms is wasted. Propagated deadlines prevent zombie work." }
      ],
      reading: ["Release It! (2nd ed.), Michael Nygard, ch. 4-5 (Stability antipatterns and patterns)", "Site Reliability Engineering (Google), ch. 21-22 (Handling overload, Addressing cascading failures)", "AWS Architecture Blog: Exponential Backoff and Jitter", "Amazon Builders' Library: Timeouts, retries, and backoff with jitter"]
    },
    {
      id: "arc-concurrency-locking",
      title: "Concurrency control and distributed locking",
      minutes: 17,
      level: "Advanced",
      summary: "How race conditions cause double bookings and lost updates, and when to use atomic updates, pessimistic locks, optimistic versioning, or distributed locks with fencing tokens.",
      body: `
<p>Web applications are massively concurrent: hundreds of app servers, each running many threads, all reading and writing the same rows. Code that is perfectly correct when run once becomes wrong when two copies interleave. The classic symptoms are <strong>double booking</strong> (two people get the last seat on a flight), <strong>lost updates</strong> (two editors save a product page and one change silently disappears) and <strong>overselling</strong> (inventory goes negative). These bugs rarely show up in testing and then appear under peak load, exactly when they cost the most. This lesson covers the toolbox, from the simplest fix to distributed locks, and how to pick.</p>

<h3>The read-modify-write race</h3>
<p>Almost every race in a web app is the same shape: read a value, decide something in application code, write a new value based on what was read. Between the read and the write, another request does the same.</p>
<pre class="diagram">
 time ──▶
 A: SELECT stock → 1 ── "1 &gt; 0 ok" ── UPDATE stock = 0 ──▶ sold
 B:     SELECT stock → 1 ── "1 &gt; 0 ok" ── UPDATE stock = 0 ──▶ sold
                                       result: 2 sold, 1 in stock
</pre>
<p class="caption">Both requests read stock = 1 before either writes, so both sell the last item.</p>
<p>Database transactions alone do not prevent this. At the default isolation level of PostgreSQL and MySQL (Read Committed and Repeatable Read respectively), both transactions can read 1 and both commit. Stricter isolation (Serializable, or Repeatable Read in PostgreSQL, which aborts a transaction that updates a row changed concurrently) detects the conflict, at the price of aborts and retries (see the ACID transactions lesson in Databases).</p>

<h3>Fix 1: let the database do it atomically</h3>
<p>The cheapest and most robust fix is to move the decision into a single conditional statement, so the check and the write happen atomically under the row lock the database takes anyway:</p>
<pre><code data-lang="sql">-- Decrement only if stock remains; check rows affected in the app
UPDATE products
SET    stock = stock - 1
WHERE  id = 42 AND stock &gt; 0;
-- 1 row updated: you got it.  0 rows: sold out.

-- Double booking prevented by a constraint, not by code
CREATE UNIQUE INDEX one_booking_per_seat ON bookings (event_id, seat_id);
</code></pre>
<p>A unique constraint is the ultimate safety net: no matter how buggy the application logic, the database will reject the second booking of a seat. Reach for these before any explicit locking.</p>

<h3>Fix 2: pessimistic locking with SELECT ... FOR UPDATE</h3>
<p>When the decision involves logic you cannot express in one statement (check the user's balance, apply a discount, call a pricing function), lock the rows first. <code>SELECT ... FOR UPDATE</code> takes a row-level write lock held until the transaction ends; any other transaction trying to lock the same rows waits.</p>
<pre><code data-lang="sql">BEGIN;
SELECT balance FROM accounts WHERE id = 7 FOR UPDATE;   -- others now wait
-- application checks balance &gt;= 100, computes fees ...
UPDATE accounts SET balance = balance - 100 WHERE id = 7;
INSERT INTO ledger (account_id, amount) VALUES (7, -100);
COMMIT;                                                 -- lock released
</code></pre>
<ul>
<li><strong>Keep the lock short.</strong> Never hold a row lock while calling an external API; a 2 s payment call under lock caps that row at about 0.5 updates per second.</li>
<li><strong>Deadlocks</strong>: transaction 1 locks A then B, transaction 2 locks B then A. Databases detect this and abort one; avoid it by always locking in a consistent order (for example by ascending ID).</li>
<li><strong>NOWAIT and SKIP LOCKED</strong>: <code>FOR UPDATE NOWAIT</code> fails immediately instead of waiting; <code>FOR UPDATE SKIP LOCKED</code> skips locked rows, which is the standard way to build a job queue on PostgreSQL where many workers each grab a different pending job.</li>
</ul>

<h3>Fix 3: optimistic concurrency with a version column</h3>
<p>Optimistic concurrency control assumes conflicts are rare. Nothing is locked while the user works; instead, every row carries a version number, and the write succeeds only if the version is unchanged since it was read. This is a <strong>compare-and-set (CAS)</strong>.</p>
<pre><code data-lang="sql">-- 1. Read (no lock); the editor may keep this open for minutes
SELECT id, title, price, version FROM products WHERE id = 42;
--    returns version = 17

-- 2. Write only if nobody else changed it meanwhile
UPDATE products
SET    title = 'Trail shoe X2', price = 89.00, version = version + 1
WHERE  id = 42 AND version = 17;
-- 0 rows updated: someone else saved first. Reload, merge or show a conflict.
</code></pre>
<p>The same idea appears everywhere: HTTP <code>ETag</code> with <code>If-Match</code> (the server returns 412 Precondition Failed on mismatch), DynamoDB conditional writes, Redis <code>WATCH</code>/<code>MULTI</code>, and etcd transactions comparing a key's revision. JPA and Hibernate implement it with a <code>@Version</code> field.</p>
<p>Optimistic locking shines for long "think time" edits and low contention. Under high contention it degrades: if 1,000 users try to update the same row at once, each round one wins and 999 retry, wasting work. For a hot row, pessimistic locking or an atomic statement is better.</p>

<h3>Distributed locks: when there is no single database row</h3>
<p>Sometimes the thing to protect is not a row: ensuring only one worker runs the nightly billing job, only one process refreshes an expensive cache entry, or only one instance talks to a legacy system that breaks on concurrent sessions. That needs a lock service shared by all processes.</p>
<h4>Single-instance Redis lock</h4>
<pre><code data-lang="bash"># Acquire: set only if absent (NX), auto-expire after 30 s (PX)
SET lock:billing-job 9f2c1e7a NX PX 30000     # OK = acquired, nil = held by someone
</code></pre>
<pre><code data-lang="lua">-- Release safely: delete only if we still own it (value is our random token)
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
</code></pre>
<p>The expiry prevents a crashed holder from locking everyone out forever; the random token prevents a client from deleting a lock that expired and was re-acquired by someone else.</p>

<h4>Why expiry-based locks are not safe on their own</h4>
<p>Client 1 acquires the lock with a 30 s TTL, then pauses: a 40 s stop-the-world GC, a VM migration, or a slow network. The lock expires, client 2 acquires it and starts writing. Client 1 wakes up, still believing it holds the lock, and writes too. Both are in the critical section. No lock service can prevent this by itself, because the paused client cannot know it was paused.</p>

<h4>The Redlock controversy</h4>
<p>Redlock, proposed by Redis's creator, acquires the lock on a majority of 5 independent Redis masters to survive single-node failures. Martin Kleppmann's 2016 critique argued that it is unsafe for correctness because it relies on bounded clock drift, network delay and process pauses, and offers no fencing token; Salvatore Sanfilippo published a rebuttal. The practical consensus: Redis locks, including Redlock, are fine for <em>efficiency</em> (avoid duplicate work occasionally done twice), but when a double holder would corrupt data, use fencing tokens with a consensus-based store.</p>

<h3>Fencing tokens make locks safe</h3>
<p>The lock service hands out a <strong>monotonically increasing token</strong> with every grant. The client sends the token with every write, and the protected resource remembers the highest token it has seen and rejects anything older.</p>
<pre class="diagram">
 lock svc       client 1           client 2          storage
    │ tok=33 ──▶ │                    │                  │
    │            │ ... GC pause ...   │                  │
    │ (lease expires)                 │                  │
    │ tok=34 ───────────────────────▶ │ write(34) ─────▶ │ ok, max=34
    │            │ wakes: write(33) ───────────────────▶ │ REJECT
    │            │                    │                  │ 33 &lt; 34
</pre>
<p class="caption">The storage layer rejects the stale holder because its token is older than one it has already seen.</p>
<p>ZooKeeper provides natural tokens (the zxid or the sequence number of an ephemeral sequential znode), and etcd provides the key's revision number. Both are built on consensus (Zab and Raft; see the consensus lesson), so a granted lock is durable and linearizable. The catch: the resource must check the token, which means you need control over it (your own database table can store <code>last_token</code> and use a conditional update).</p>

<h3>Leases: locks with a heartbeat</h3>
<p>A <strong>lease</strong> is a lock granted for a limited time that the holder must keep renewing. etcd leases with keep-alive and ZooKeeper ephemeral nodes (deleted when the client's session times out) are the standard implementations. Leases also underpin leader election: Kubernetes controllers renew a Lease object through the API server, and Kafka before 4.0 elected its controller with a ZooKeeper ephemeral node (Kafka now uses its own Raft-based KRaft quorum). Pick the lease duration as a trade-off: short (5 to 15 s) means fast failover but more risk of losing the lease during a GC pause or network blip; long means slower recovery after a crash. A holder should stop work when it cannot renew before expiry, minus a safety margin for clock drift.</p>

<h3>Choosing the right tool</h3>
<table>
<thead><tr><th>Situation</th><th>Use</th><th>Why</th></tr></thead>
<tbody>
<tr><td>Decrement a counter, claim an item if available</td><td>Atomic conditional UPDATE</td><td>No locks to manage, one round trip</td></tr>
<tr><td>Something must never be duplicated (a seat, a username)</td><td>Unique constraint</td><td>Database guarantees it regardless of app bugs</td></tr>
<tr><td>Multi-step logic on hot rows, short transaction</td><td>SELECT ... FOR UPDATE</td><td>Serialises contenders without wasted retries</td></tr>
<tr><td>User edits with think time, low contention</td><td>Optimistic version column or ETag</td><td>No locks held for minutes; conflicts detected at save</td></tr>
<tr><td>Avoid duplicate background work, rare double run is harmless</td><td>Redis SET NX PX</td><td>Fast, simple, good enough for efficiency</td></tr>
<tr><td>Mutual exclusion where a double holder corrupts data</td><td>etcd or ZooKeeper lease plus fencing tokens</td><td>Consensus-backed, and fencing handles paused clients</td></tr>
</tbody>
</table>

<div class="callout example">
<p><strong>Worked example:</strong> A concert has 2,000 seats and 50,000 fans arrive at 10:00. Optimistic locking on a shared "available seats" row would make almost every attempt conflict. Instead, each seat is its own row, and a hold is one conditional statement: <code>UPDATE seats SET status = 'held', holder = 991, hold_until = now() + interval '10 minutes' WHERE seat_id = 'A-14' AND (status = 'available' OR hold_until &lt; now())</code>. Exactly one request gets "1 row updated"; the others get 0 and pick another seat. Expired holds are released implicitly by the time check. The ticket booking case study builds on this design.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall: in-process locks in a distributed app.</strong> A <code>synchronized</code> block or mutex protects only one process. With 20 app servers, it prevents nothing. Push the concurrency control down to the shared data store.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> When a design involves scarce resources (seats, inventory, coupons, usernames), say explicitly how you prevent double allocation. "Conditional update plus a unique constraint" is usually the strongest answer; reach for distributed locks only when there is no single store, and mention fencing tokens if you do.</p>
</div>
`,
      takeaways: [
        "Most web races are read-modify-write: the check happens in app code and another request writes in between.",
        "Prefer atomic conditional updates and unique constraints; they push correctness into the database with no locks to manage.",
        "Pessimistic locking (SELECT FOR UPDATE) suits short multi-step transactions on contended rows; keep locks brief and lock in a consistent order.",
        "Optimistic concurrency (version column, compare-and-set, ETag with If-Match) suits low contention and long user think time, but wastes work under heavy contention.",
        "Expiry-based distributed locks can have two holders after a process pause; Redis locks are for efficiency, while correctness needs consensus-backed leases plus fencing tokens."
      ],
      quiz: [
        { q: "An UPDATE ... WHERE id = 42 AND version = 17 returns 0 rows affected. What does this mean?", options: ["The row was deleted by the database", "Another writer changed the row since it was read, so this write must be retried or surfaced as a conflict", "The transaction deadlocked", "The version column overflowed"], answer: 1,
          explain: "In optimistic concurrency a zero row count means the compare-and-set failed because the version moved on. The application should reload and retry or report the conflict." },
        { q: "1,000 requests per second all try to update the same inventory row. Which approach is the poorest fit?", options: ["An atomic UPDATE ... SET stock = stock - 1 WHERE stock > 0", "SELECT FOR UPDATE in a short transaction", "Optimistic locking with a version column and retries", "Moving the counter into a single atomic Redis DECR with reconciliation"], answer: 2,
          explain: "Under heavy contention optimistic locking makes most attempts fail and retry, wasting work. Atomic updates or brief pessimistic locks serialise contenders efficiently." },
        { q: "Why does a fencing token prevent a paused former lock holder from corrupting data?", options: ["The storage rejects writes carrying a token lower than the highest it has already seen", "The token makes the lock never expire", "The token pauses the garbage collector", "The token is encrypted so others cannot forge it"], answer: 0,
          explain: "Tokens increase with each grant, so a stale holder's token is older than the new holder's, and the resource refuses it. Expiry still happens; the fencing check is what makes it safe." },
        { q: "What is the main reason to release a Redis lock with a compare-and-delete script instead of a plain DEL?", options: ["DEL is slower", "DEL does not work on keys with an expiry", "Lua scripts make the lock survive Redis restarts", "Your lock may have expired and been acquired by another client, and a plain DEL would remove their lock"], answer: 3,
          explain: "Checking that the stored value is your own random token ensures you only delete the lock you still own." }
      ],
      reading: ["Designing Data-Intensive Applications, Martin Kleppmann, ch. 7 (Transactions) and ch. 8 (The truth is defined by the majority)", "Martin Kleppmann: How to do distributed locking (2016)", "PostgreSQL documentation: Explicit Locking", "Redis documentation: Distributed Locks with Redis"]
    },
    {
      id: "arc-compute-platforms",
      title: "Compute platforms: VMs, containers, Kubernetes and serverless",
      minutes: 17,
      level: "Intermediate",
      summary: "What bare metal, VMs, containers, Kubernetes, serverless functions and edge functions each give you, what they cost, and how to choose for a given workload.",
      body: `
<p>Once you know what services you need, you must decide what they run <em>on</em>. The choice shapes how fast you can scale, how much you pay at idle and at peak, how much of the platform you operate yourself, and which limits you will hit. The options form a ladder: each step up abstracts more of the machine away, trading control for convenience. Knowing the mechanics of each step lets you pick deliberately rather than by fashion.</p>

<h3>The abstraction ladder</h3>
<pre class="diagram">
 Bare metal       VMs              Containers        Functions (FaaS)
┌──────────┐   ┌──────────┐     ┌──────────┐      ┌──────────────┐
│   app    │   │ app│ app │     │app│app│app│     │ your handler │
│          │   │ OS │ OS  │     ├───┴───┴───┤     ├──────────────┤
│    OS    │   ├──────────┤     │ runtime   │     │ provider runs│
│          │   │hypervisor│     │ host OS   │     │ everything   │
├──────────┤   ├──────────┤     ├───────────┤     │ below, incl. │
│ hardware │   │ hardware │     │ hardware  │     │ scaling      │
└──────────┘   └──────────┘     └───────────┘     └──────────────┘
 you manage everything  ───────────────────▶  you manage only code
</pre>
<p class="caption">Each step shares more of the stack and hands more operational work to the platform.</p>

<h4>Bare metal</h4>
<p>A physical server dedicated to you. No virtualisation overhead, direct access to all cores, local NVMe and NICs, predictable performance with no noisy neighbours. Used for large databases, latency-critical trading systems, HPC and GPU training, and by companies big enough to run their own fleet economically. Downsides: provisioning takes minutes to weeks, you handle hardware failures, and capacity is bought in big chunks.</p>

<h4>Virtual machines</h4>
<p>A hypervisor (KVM, Xen, Hyper-V; AWS Nitro offloads much of it to dedicated hardware) slices one machine into isolated VMs, each with its own kernel. Strong isolation, any OS, boot in tens of seconds, rented by the second. EC2, Compute Engine and Azure VMs are the backbone of the cloud. You still patch the OS, configure the runtime and build autoscaling (see the Autoscaling lesson in Scaling).</p>

<h4>Containers</h4>
<p>A container is a process isolated by Linux <strong>namespaces</strong> (its own view of PIDs, network, filesystem mounts) and limited by <strong>cgroups</strong> (CPU and memory quotas), sharing the host kernel. An image packages the app with its dependencies in layers, so "works on my machine" becomes "works everywhere". Containers start in roughly a second or less and weigh megabytes rather than gigabytes, so you can pack dozens per host. Isolation is weaker than a VM because the kernel is shared, which is why multi-tenant platforms often run containers inside lightweight microVMs (AWS Firecracker, used by Lambda and Fargate) or sandboxes like gVisor.</p>

<h3>Kubernetes: a control loop for desired state</h3>
<p>Running thousands of containers across hundreds of hosts needs an orchestrator to place them, restart them, connect them and roll out new versions. Kubernetes is the de facto standard. Its central idea is <strong>declarative desired state</strong>: you tell the API server "I want 6 replicas of checkout v42", the state is stored in etcd, and controllers continuously reconcile reality toward it. If a node dies, the controller notices 4 replicas instead of 6 and schedules 2 more.</p>
<ul>
<li><strong>Pod</strong>: the smallest unit, one or more containers sharing a network namespace and volumes (the app plus a sidecar, for example). Pods are disposable and get a new IP when recreated.</li>
<li><strong>Deployment</strong>: manages a ReplicaSet of identical pods and performs rolling updates (create new pods, wait for readiness, remove old ones) and rollbacks.</li>
<li><strong>Service</strong>: a stable virtual IP and DNS name in front of a changing set of pods, selected by labels. This is Kubernetes' built-in service discovery.</li>
<li><strong>Ingress</strong> (or its successor, the Gateway API): layer 7 routing from outside the cluster, by host and path, with TLS termination, implemented by a controller such as Envoy Gateway, Traefik or a vendor NGINX controller. The Ingress API is frozen and the community ingress-nginx controller was retired in March 2026, so new clusters should prefer the Gateway API.</li>
<li><strong>HorizontalPodAutoscaler (HPA)</strong>: adjusts replica count to keep a metric (CPU utilisation, or custom metrics like queue depth) near a target. A cluster autoscaler adds nodes when pods cannot be scheduled.</li>
<li>Also: <strong>ConfigMaps/Secrets</strong> for configuration, <strong>StatefulSets</strong> for pods needing stable identity and storage, <strong>namespaces</strong> for team isolation, and resource <strong>requests/limits</strong> used for scheduling.</li>
</ul>
<pre class="diagram">
 internet ──▶ Ingress (shop.example.com/api/checkout)
                 │
                 ▼
        Service "checkout" (stable ClusterIP + DNS)
          │              │               │   selects label app=checkout
          ▼              ▼               ▼
     ┌─────────┐    ┌─────────┐     ┌─────────┐
     │  Pod 1  │    │  Pod 2  │     │  Pod 3  │  ◀── Deployment keeps
     │ node A  │    │ node B  │     │ node C  │      N replicas;
     └─────────┘    └─────────┘     └─────────┘      HPA sets N
</pre>
<p class="caption">Ingress routes external traffic to a Service, which load-balances across pods managed by a Deployment.</p>
<pre><code data-lang="yaml">apiVersion: apps/v1
kind: Deployment
metadata: { name: checkout }
spec:
  replicas: 3
  selector: { matchLabels: { app: checkout } }
  template:
    metadata: { labels: { app: checkout } }
    spec:
      containers:
      - name: app
        image: registry.example.com/checkout:1.42.0
        ports: [{ containerPort: 8080 }]
        resources:
          requests: { cpu: "500m", memory: "512Mi" }   # used for scheduling
          limits:   { memory: "512Mi" }               # OOM-killed above this
        readinessProbe: { httpGet: { path: /readyz, port: 8080 } }
        livenessProbe:  { httpGet: { path: /healthz, port: 8080 } }
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata: { name: checkout }
spec:
  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: checkout }
  minReplicas: 3
  maxReplicas: 30
  metrics:
  - type: Resource
    resource: { name: cpu, target: { type: Utilization, averageUtilization: 65 } }
</code></pre>
<p>Kubernetes is powerful but not free: upgrades every few months, networking (CNI), ingress, observability and security policy all need ownership. Managed offerings (EKS, GKE, AKS) run the control plane, but a team of roughly 2 or more platform engineers is common once a company has dozens of services.</p>

<h3>Serverless functions (FaaS)</h3>
<p>With AWS Lambda, Google Cloud Run functions (formerly Cloud Functions) or Azure Functions, you upload a handler and the provider runs it in response to events (HTTP requests, queue messages, file uploads, schedules), scaling from zero to thousands of concurrent instances and billing per invocation and per unit of execution time. No servers, no idle cost, built-in scaling.</p>
<h4>Cold starts</h4>
<p>When no warm instance is available, the platform must create a sandbox, load your code and initialise the runtime. For small Node.js or Python functions this typically adds around 100 to 500 ms; for JVM functions with large frameworks it can be several seconds. Mitigations: keep packages small, initialise lazily, use provisioned concurrency (pre-warmed instances you pay for), or snapshot-based start (Lambda SnapStart, originally for Java and since extended to Python and .NET).</p>
<h4>Limits that shape designs</h4>
<ul>
<li>Maximum execution time (30 minutes for standard Lambda functions since November 2026, up from the long-standing 15 minutes), so long jobs must be split, orchestrated with a workflow service, or moved to containers.</li>
<li>Payload limits (6 MB for synchronous Lambda invocations), memory caps (up to 10 GB), ephemeral local disk.</li>
<li>Account concurrency limits (Lambda's default is 1,000 concurrent executions per region, raisable).</li>
<li>Stateless instances and connection storms: 1,000 concurrent functions each opening a database connection can exhaust PostgreSQL. Use a connection pooler such as RDS Proxy or PgBouncer.</li>
</ul>

<h3>Worked example: serverless vs containers cost</h3>
<div class="callout example">
<p><strong>Worked example:</strong> Using Lambda's published list prices of about $0.20 per million requests and about $0.0000167 per GB-second (prices vary by region and change over time), a function with 512 MB memory and 200 ms average duration costs 0.5 GB × 0.2 s = 0.1 GB-s per call.</p>
<ul>
<li><strong>Spiky internal tool, 10 million calls/month</strong>: 10M × 0.1 = 1M GB-s ≈ $16.70, plus $2 of requests ≈ $19/month, with zero cost on idle nights. Two always-on small VMs for redundancy would cost more and sit idle most of the day. Serverless wins.</li>
<li><strong>Steady API at 500 requests/s</strong>: 500 × 2.59M seconds/month ≈ 1.3 billion calls. Compute: 1.3B × 0.1 = 130M GB-s ≈ $2,160; requests ≈ $260; total ≈ $2,420/month before any API gateway charges. The same load needs about 500 × 0.2 = 100 concurrent requests in flight; assuming most of the 200 ms is spent waiting on I/O rather than burning CPU, a few container instances with 4 vCPUs each, at roughly $100 to $150/month apiece, comfortably handle it for a few hundred dollars. Containers win by several times.</li>
</ul>
<p>The rule of thumb: serverless is cheapest for low, spiky or unpredictable traffic; for sustained high utilisation, paying for provisioned capacity is cheaper.</p>
</div>

<h3>Edge functions</h3>
<p>Edge platforms (Cloudflare Workers, Lambda@Edge, CloudFront Functions, Fastly Compute) run small functions in CDN points of presence close to users. Cloudflare Workers use V8 isolates rather than containers, so cold starts are on the order of milliseconds. Good fits: authentication token checks, redirects and rewrites, A/B test assignment, geolocation-based routing, header manipulation and lightweight personalisation of cached pages. Constraints: tight CPU time and memory limits, restricted runtime APIs, and your database is still far away, so an edge function that makes three round trips to a central region is slower than one origin call (see the CDN lesson in Scaling).</p>

<h3>Choosing a platform</h3>
<table>
<thead><tr><th>Platform</th><th>Best for</th><th>Avoid when</th></tr></thead>
<tbody>
<tr><td>Bare metal</td><td>Big databases, HPC, steady massive load, special hardware</td><td>You need elasticity or have a small ops team</td></tr>
<tr><td>VMs</td><td>Legacy apps, stateful systems, full OS control</td><td>You have many small services to pack efficiently</td></tr>
<tr><td>Managed containers (Cloud Run, Fargate, App Runner)</td><td>Stateless services without running a cluster</td><td>You need deep networking or scheduling control</td></tr>
<tr><td>Kubernetes</td><td>Dozens or hundreds of services, portability, platform team</td><td>A handful of services and no one to own the cluster</td></tr>
<tr><td>Serverless functions</td><td>Event glue, spiky or low traffic, scheduled jobs</td><td>Sustained high load, long jobs, strict p99 latency</td></tr>
<tr><td>Edge functions</td><td>Request manipulation close to users</td><td>Logic that needs heavy compute or many database calls</td></tr>
</tbody>
</table>

<div class="callout warn">
<p><strong>Pitfall: memory limits and the JVM.</strong> If a container's memory limit is 512 MiB but the runtime sizes its heap from the host's 64 GB, the kernel OOM-kills the pod under load. Modern JVMs and runtimes are container-aware, but always set heap limits explicitly and set requests equal to limits for memory.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> You rarely need to name the platform, but when you do, tie it to the workload: "the image-resize step is bursty and event-driven, so a function triggered by the upload event; the API is steady traffic on containers with an HPA on CPU." That shows you understand the cost model, not just the buzzwords.</p>
</div>
`,
      takeaways: [
        "The compute ladder runs bare metal, VMs, containers, orchestrated containers, functions and edge functions, each trading control for less operational work.",
        "Containers are namespaced, cgroup-limited processes sharing the host kernel: fast and dense, but with weaker isolation than VMs.",
        "Kubernetes reconciles declared desired state: Deployments manage pods, Services give stable discovery, Ingress routes external traffic and HPA scales replicas.",
        "Serverless removes idle cost and scales to zero, but brings cold starts, execution and payload limits, and connection storms to databases.",
        "Serverless is usually cheapest for spiky or low traffic and more expensive than containers for sustained high utilisation; do the arithmetic."
      ],
      quiz: [
        { q: "What makes a container different from a virtual machine?", options: ["Containers cannot run Linux", "Containers are isolated processes sharing the host kernel, while each VM runs its own kernel on a hypervisor", "Containers always run on bare metal", "VMs start faster than containers"], answer: 1,
          explain: "Namespaces and cgroups isolate container processes on a shared kernel, which makes them lighter and faster to start but less isolated than VMs." },
        { q: "Which Kubernetes object gives a changing set of pods a stable virtual IP and DNS name?", options: ["Deployment", "HorizontalPodAutoscaler", "ConfigMap", "Service"], answer: 3,
          explain: "A Service selects pods by label and provides a stable address. Deployments manage replicas; the HPA changes their count." },
        { q: "A function runs 300 ms with 1 GB memory at 2 million calls per month. Ignoring free tiers, how many GB-seconds is that?", options: ["600,000", "60,000", "6,000,000", "2,000,000"], answer: 0,
          explain: "1 GB x 0.3 s = 0.3 GB-s per call, and 0.3 x 2,000,000 = 600,000 GB-s." },
        { q: "For a steady API at a few hundred requests per second around the clock, why is serverless often more expensive than containers?", options: ["Serverless cannot handle that many requests", "Cold starts are billed at a premium", "Per-invocation and per-GB-second pricing exceeds the cost of always-on capacity at high, steady utilisation", "Containers do not charge for CPU"], answer: 2,
          explain: "Serverless pricing favours idle and spiky load. At sustained high utilisation, provisioned capacity amortises far better." }
      ],
      reading: ["Kubernetes documentation: Concepts (Pods, Deployments, Services, Ingress)", "Kubernetes Up and Running (3rd ed.), Burns, Beda, Hightower, Evenson", "AWS Lambda documentation: Quotas and Lambda execution environment", "Borg, Omega, and Kubernetes (ACM Queue, 2016)"]
    },
    {
      id: "arc-migration-patterns",
      title: "Migration and integration patterns",
      minutes: 18,
      level: "Advanced",
      summary: "Patterns for evolving a live system without a big-bang rewrite: strangler fig, anti-corruption layer, branch by abstraction, parallel runs, dark launches, BFFs and container helper patterns, plus a zero-downtime billing extraction plan.",
      body: `
<p>Most architecture work is not greenfield design; it is changing a system that is already serving customers and making money. The big-bang rewrite ("freeze features for 18 months, then switch over") has a famously poor track record: the old system keeps changing, the new one misses undocumented behaviour, and the cut-over day becomes a gamble. The patterns here make change <strong>incremental, reversible and observable</strong>: each step ships to production on its own, can be rolled back, and is verified against real traffic before users depend on it.</p>

<h3>Strangler fig: replace a system one route at a time</h3>
<p>Named by Martin Fowler after a vine that grows around a host tree until it replaces it. Put a routing facade (an API gateway or reverse proxy) in front of the legacy system. Build new functionality in new services, and move existing capabilities across one at a time by changing routing rules. The legacy system shrinks until it can be switched off.</p>
<pre class="diagram">
  Phase 1               Phase 2                 Phase 3
 clients               clients                 clients
    │                     │                       │
 ┌──▼───┐              ┌──▼───┐                ┌──▼───┐
 │facade│              │facade│                │facade│
 └──┬───┘              └┬────┬┘                └┬────┬┘
    │ all          /orders│    │/billing   /orders│    │/billing
    ▼                     ▼    ▼                  ▼    ▼
 ┌────────┐       ┌────────┐ ┌───────┐     ┌───────┐ ┌───────┐
 │ legacy │       │ legacy │ │billing│     │orders │ │billing│
 │monolith│       │(less)  │ │  svc  │     │  svc  │ │  svc  │
 └────────┘       └────────┘ └───────┘     └───────┘ └───────┘
</pre>
<p class="caption">The facade routes capabilities to new services one by one until the monolith can be retired.</p>
<p>The facade is also the rollback switch: if the new billing service misbehaves, one routing change sends traffic back. The hard part is rarely the routing; it is the <em>data</em>, which is why the worked example below spends most of its steps there.</p>

<h3>Anti-corruption layer: keep the old model out of the new one</h3>
<p>Legacy systems have their own models and quirks: a <code>CUST_FLG</code> column with five magic values, amounts stored as strings, a "customer" that is really a billing account. If the new service talks to the legacy one directly, those concepts leak in and the new design slowly turns into the old one. An <strong>anti-corruption layer (ACL)</strong>, a DDD pattern, is a translation boundary: adapters and translators convert between the legacy model and the new bounded context's model in both directions. It can be a module inside the new service or a small dedicated service. It also contains the blast radius of legacy changes to one place.</p>

<h3>Branch by abstraction: migrate inside the codebase</h3>
<p>When the thing to replace is deep inside a codebase rather than behind a URL (an ORM, a payment library, an internal module), routing cannot help. Instead:</p>
<ol>
<li>Introduce an abstraction (interface) in front of the old implementation and move all callers onto it.</li>
<li>Build the new implementation behind the same interface, merged to the main branch continuously but switched off.</li>
<li>Switch callers over gradually with a feature flag, per call site or per percentage of traffic.</li>
<li>Delete the old implementation, and optionally the abstraction.</li>
</ol>
<p>Unlike a long-lived feature branch, the code is always integrated and deployable, so there is no "merge hell" at the end.</p>

<h3>Parallel run and shadow traffic: prove equivalence before switching</h3>
<p>In a <strong>parallel run</strong>, both old and new implementations process the same input; the old result is returned to the user, and the new result is compared and discrepancies logged. GitHub's open-source Scientist library popularised this for refactors ("use the control, try the candidate, compare"). A <strong>shadow</strong> (or mirroring) setup does the same at the network level: the proxy copies a sample of live requests to the new service and discards its responses. Envoy and Istio support request mirroring natively.</p>
<p>Two essentials: the shadow path must have <strong>no side effects</strong> (it must not charge cards, send emails or write to shared tables; use a dry-run mode or stubbed outbound calls), and it must not hurt the primary path (run comparisons asynchronously, with their own timeouts and capacity).</p>

<h3>Dark launches and feature flags</h3>
<p>A <strong>dark launch</strong> deploys a feature to production and exercises it with real traffic while hiding it from users. Facebook famously dark-launched its chat backend in 2008 by having pages silently generate chat traffic for weeks before the UI existed, finding scaling bottlenecks without users noticing. Feature flags then separate <em>deploy</em> (code is in production) from <em>release</em> (users see it), enabling internal-only exposure, then 1%, 10%, 50%, 100%, with an instant kill switch (see the deployment lesson in Reliability).</p>

<h3>Backend for frontend (BFF)</h3>
<p>A single general-purpose API tends to serve every client badly: mobile apps want small payloads and few round trips on slow networks, the web app wants richer data, and partners want a stable contract. A <strong>BFF</strong> is a thin backend per client type, owned by the team building that client, which aggregates calls to downstream services and shapes responses for that client. SoundCloud is commonly credited with the pattern. During a migration, BFFs are useful because the client contract stays stable while downstream calls are switched from the monolith to new services. The risk is duplicated business logic across BFFs; keep them to aggregation and shaping, with business rules in the domain services.</p>
<pre class="diagram">
  iOS app      Android app       Web app        Partners
     └─────┬───────┘                │               │
           ▼                        ▼               ▼
     ┌───────────┐           ┌───────────┐   ┌────────────┐
     │mobile BFF │           │  web BFF  │   │ public API │
     └─────┬─────┘           └─────┬─────┘   └─────┬──────┘
           └───────────┬───────────┴───────────────┘
                       ▼
       orders svc · catalog svc · billing svc · users svc
</pre>
<p class="caption">Each client family gets a backend shaped for it; domain logic stays in shared services.</p>

<h3>Sidecar, ambassador and adapter</h3>
<p>Brendan Burns and David Oppenheimer described three single-node container patterns where a helper container sits beside the main one in the same pod:</p>
<table>
<thead><tr><th>Pattern</th><th>What the helper does</th><th>Example</th></tr></thead>
<tbody>
<tr><td>Sidecar</td><td>Extends or enhances the main container</td><td>Log shipper, config reloader, mesh proxy (see the discovery lesson)</td></tr>
<tr><td>Ambassador</td><td>Proxies the app's <em>outbound</em> connections, hiding the outside world's complexity</td><td>App talks to localhost:6379; the ambassador shards across a Redis cluster, or routes to legacy vs new backends</td></tr>
<tr><td>Adapter</td><td>Normalises the app's <em>output</em> to a standard interface</td><td>Converts a legacy app's custom metrics or logs into Prometheus or a standard log format</td></tr>
</tbody>
</table>
<p>In migrations, ambassadors and adapters let you modernise an old application's integration points (observability, connection routing, TLS) without changing its code.</p>

<h3>Choosing among the patterns</h3>
<table>
<thead><tr><th>Pattern</th><th>Use it to</th><th>Watch out for</th></tr></thead>
<tbody>
<tr><td>Strangler fig</td><td>Move capabilities behind a URL boundary</td><td>Shared data; long-lived "half migrated" state</td></tr>
<tr><td>Anti-corruption layer</td><td>Integrate with legacy without inheriting its model</td><td>Becoming a dumping ground for logic</td></tr>
<tr><td>Branch by abstraction</td><td>Replace internals without long-lived branches</td><td>Forgetting to delete the old path and flags</td></tr>
<tr><td>Parallel run / shadow</td><td>Prove the new path matches the old on real data</td><td>Side effects, extra load, noisy diffs</td></tr>
<tr><td>Dark launch / flags</td><td>Load-test and release gradually</td><td>Flag debt; untested flag combinations</td></tr>
<tr><td>BFF</td><td>Keep client contracts stable, tailor responses</td><td>Duplicated business logic</td></tr>
</tbody>
</table>

<h3>Worked plan: extracting billing from a monolith with zero downtime</h3>
<div class="callout example">
<p><strong>Worked example:</strong> A SaaS monolith handles 40,000 customers. Billing code (subscriptions, invoices, payment attempts) is spread across 60 files and 9 tables, and the monthly invoice run takes 6 hours and locks tables that the rest of the app needs. Goal: a separate Billing service with its own database, no downtime, and the ability to roll back at every step.</p>
</div>
<ol>
<li><strong>Find the seam (weeks 1 to 3).</strong> Inventory every caller of billing code and every reader and writer of the 9 tables. Introduce a <code>BillingPort</code> interface in the monolith and route all callers through it (branch by abstraction). Replace direct joins against billing tables from other modules with calls through the port. Ship; behaviour is unchanged.</li>
<li><strong>Build the service with an ACL (weeks 3 to 8).</strong> The new service models Subscription, Invoice and PaymentAttempt cleanly; an ACL translates the legacy columns (amounts as strings, status codes) on the way in.</li>
<li><strong>Copy and sync the data.</strong> Backfill history into the new database, then keep it current with change data capture from the monolith's billing tables (see the outbox and CDC lesson in Messaging). The monolith remains the single source of truth; the new database is a read-only replica in a new shape. Run nightly reconciliation counting rows and summing amounts per customer.</li>
<li><strong>Parallel run.</strong> For every invoice the monolith calculates, the port also asks the new service to calculate it in dry-run mode and logs differences. Fix discrepancies (proration rounding, tax edge cases) until the diff rate is zero over a full monthly cycle. No customer sees the new results yet.</li>
<li><strong>Move reads.</strong> Behind a flag, serve "view invoices" and "billing history" from the new service: internal staff first, then 1%, 10%, 100% of customers. Rollback is flipping the flag.</li>
<li><strong>Move writes, cohort by cohort.</strong> This is the risky step: the source of truth changes. For a cohort (say 500 small customers), the facade routes their billing writes to the new service, CDC for that cohort stops, and the service publishes events that a reverse sync writes back into the legacy tables, so remaining legacy reports and rollback still work. Charges use idempotency keys so a retried or duplicated request can never charge twice. Expand cohorts over several billing cycles, leaving the largest customers until last.</li>
<li><strong>Strangle and clean up.</strong> When all cohorts are migrated and a full cycle has passed cleanly, route all <code>/billing/*</code> traffic to the service at the facade, delete the billing code from the monolith, stop the reverse sync, and archive then drop the old tables after the retention period.</li>
</ol>
<p>Every step is independently deployable and reversible; the only irreversible actions (deleting code and tables) come last, after weeks of evidence.</p>

<div class="callout warn">
<p><strong>Pitfall: dual writes from application code.</strong> Writing to both the old and new databases from the app in one request seems simple but loses consistency on partial failures (one write succeeds, the other times out). Keep one source of truth per record at any moment and propagate with CDC or an outbox.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> For "how would you migrate X?" questions, structure the answer as: put a seam in front (facade or abstraction), sync the data with one source of truth, verify with a parallel run, shift traffic gradually behind flags, and keep a rollback at each step. Interviewers are listening for incremental, reversible, observable.</p>
</div>
`,
      takeaways: [
        "Big-bang rewrites rarely go well; migrate incrementally so each step ships alone, is observable and can be rolled back.",
        "The strangler fig puts a routing facade in front of the legacy system and moves capabilities across one route at a time.",
        "An anti-corruption layer translates between legacy and new models so old concepts do not leak into the new bounded context.",
        "Branch by abstraction replaces internals behind an interface and flags, avoiding long-lived branches.",
        "Parallel runs and shadow traffic prove equivalence on real data before users depend on the new path, as long as the shadow has no side effects.",
        "Data is the hard part: keep a single source of truth, sync with CDC, move writes in cohorts, and avoid dual writes from application code."
      ],
      quiz: [
        { q: "What is the main purpose of an anti-corruption layer?", options: ["To encrypt traffic between legacy and new systems", "To translate between the legacy model and the new service's model so legacy concepts do not leak in", "To route requests by URL to old or new systems", "To rate limit calls to the legacy system"], answer: 1,
          explain: "An ACL is a translation boundary from DDD. URL routing is the strangler fig facade's job, not the ACL's." },
        { q: "During a shadow-traffic test of a new payment service, what is the most important rule?", options: ["The shadow must return its responses to users", "The shadow must run on the same hosts as production", "Shadow traffic must be 100% of production traffic", "The shadow path must have no side effects such as charging cards or sending emails"], answer: 3,
          explain: "Shadowed requests are duplicates of real ones; any side effect would happen twice. Responses from the shadow are compared and discarded, never returned." },
        { q: "Which pattern replaces an internal library deep in a codebase without a long-lived feature branch?", options: ["Branch by abstraction", "Backend for frontend", "Strangler fig", "Ambassador"], answer: 0,
          explain: "Branch by abstraction puts an interface in front of the old implementation, builds the new one on the main branch behind it, and switches with flags." },
        { q: "Why is moving writes the riskiest step when extracting a service?", options: ["Writes are slower than reads", "Reads cannot be feature-flagged", "The source of truth changes, so consistency, idempotency and rollback must be handled carefully", "Writes require a service mesh"], answer: 2,
          explain: "Moving reads is easy to reverse; moving writes changes which system owns the data. That is why it is done in cohorts with idempotency keys and a reverse sync for rollback." }
      ],
      reading: ["Monolith to Microservices, Sam Newman, ch. 3-4", "Martin Fowler: StranglerFigApplication", "Domain-Driven Design, Eric Evans, ch. 14 (Maintaining model integrity)", "Design Patterns for Container-based Distributed Systems, Burns and Oppenheimer (HotCloud 2016)"]
    }
  ]
});
