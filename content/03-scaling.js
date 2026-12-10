window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "scaling",
  order: 3,
  title: "Scaling the web tier",
  tagline: "How to grow the request-serving layer from one box to many regions: stateless services, load balancers, gateways, CDNs, autoscaling and multi-region deployments.",
  lessons: [
    {
      id: "scl-vertical-horizontal",
      title: "Vertical vs horizontal scaling",
      minutes: 14,
      level: "Beginner",
      summary: "Why you eventually stop buying bigger machines and start adding more of them, and what you must change in your app (state!) to make that possible.",
      body: `
<p>Every successful system hits the same wall: one server can no longer keep up. CPU sits at 95%, p99 latency climbs from 80 ms to 2 s, and a single hardware fault takes the whole product down. You have exactly two levers. You can make the machine bigger (<strong>vertical scaling</strong>, "scale up") or you can add more machines and spread the work (<strong>horizontal scaling</strong>, "scale out"). Choosing between them, and preparing your application so that the second option is even possible, is the foundation of everything else in this module.</p>

<h3>Vertical scaling is simple, fast, and has a hard ceiling</h3>
<p>Vertical scaling means moving to a machine with more CPU cores, more RAM, faster disks or a faster NIC. On a cloud provider it is often a stop, resize, start operation measured in minutes. Nothing in your code changes: no distributed coordination, no new failure modes, no network hops between components. For many workloads, especially relational databases, it is the right first move.</p>
<p>But it has three limits:</p>
<ul>
  <li><strong>A ceiling.</strong> The largest general-purpose cloud instances top out at a few hundred vCPUs and a few TB of RAM (high-memory instances go to roughly 32 TB). Past that there is nothing to buy.</li>
  <li><strong>Non-linear cost.</strong> Within an instance family price is roughly linear, but the very largest boxes and specialised hardware carry a premium, and you pay for peak capacity 24 hours a day.</li>
  <li><strong>A single point of failure.</strong> One machine is one failure domain. A kernel panic, a host failure or a resize window is a full outage.</li>
</ul>

<h3>Horizontal scaling trades simplicity for near-unlimited capacity</h3>
<p>Horizontal scaling puts N identical servers behind a load balancer. Capacity grows roughly linearly with N, a dead node removes only 1/N of capacity, and you can use cheap commodity instances and add or remove them with demand. The price is complexity: you now need a load balancer, service discovery, health checks, deployments across a fleet, and above all <strong>application servers that do not care which one serves a given request</strong>.</p>

<pre class="diagram">
 Vertical (scale up)            Horizontal (scale out)

 ┌──────────────┐               ┌───────────────┐
 │   clients    │               │    clients    │
 └──────┬───────┘               └───────┬───────┘
        ▼                               ▼
 ┌──────────────┐               ┌───────────────┐
 │  ONE BIG BOX │               │ load balancer │
 │  96 vCPU     │               └─┬─────┬─────┬─┘
 │  768 GB RAM  │                 ▼     ▼     ▼
 └──────────────┘               ┌───┐ ┌───┐ ┌───┐
                                │app│ │app│ │app│  ← stateless,
                                └─┬─┘ └─┬─┘ └─┬─┘    identical
                                  └─────┼─────┘
                                        ▼
                                 shared state (DB,
                                 cache, object store)
</pre>
<p class="caption">Scale-up keeps one failure domain; scale-out needs a balancer and pushes state to shared stores.</p>

<table>
  <thead><tr><th>Dimension</th><th>Vertical</th><th>Horizontal</th></tr></thead>
  <tbody>
    <tr><td>Code changes</td><td>None</td><td>App must be stateless; needs LB, discovery</td></tr>
    <tr><td>Upper limit</td><td>Largest instance available</td><td>Practically unbounded for the stateless tier</td></tr>
    <tr><td>Fault tolerance</td><td>Single point of failure</td><td>Losing one node costs 1/N capacity</td></tr>
    <tr><td>Elasticity</td><td>Resize needs restart, coarse steps</td><td>Add or remove nodes in minutes, fine-grained</td></tr>
    <tr><td>Best fit</td><td>Databases, early-stage apps, licensed software</td><td>Web/API tier, workers, read replicas, caches</td></tr>
  </tbody>
</table>

<h3>Stateless services are the prerequisite for scaling out</h3>
<p>A service is <strong>stateless</strong> when any instance can handle any request because nothing the request needs lives only in that instance's memory or local disk. State still exists, of course, but it lives in a shared store: a database, a distributed cache, an object store. The web tier becomes a pool of interchangeable workers. This is what lets you kill an instance during a deploy, let an autoscaler add ten more, or route a user to a different server on every request.</p>
<p>The usual offenders that make an app accidentally stateful are: in-memory user sessions, files uploaded to local disk, in-process caches that must be consistent, scheduled jobs that assume a single instance, and WebSocket connections (which are inherently pinned, see the Networking module's lesson on real-time communication).</p>

<h3>Where session state goes: three options</h3>
<h4>1. Sticky sessions (session affinity)</h4>
<p>The load balancer pins each user to one server, usually via a cookie it sets or by hashing the client IP. Sessions stay in local memory. It is the quickest fix for a legacy app, but it brings back the problems you were trying to escape: load becomes uneven (one server collects heavy users), a server crash logs out every user on it, and scale-in or deploys must wait for sessions to drain.</p>
<h4>2. Shared session store</h4>
<p>Sessions live in Redis, Memcached or a database keyed by a random session ID that the client holds in a cookie. Every app server reads the session on each request, typically in under 1 ms from Redis in the same availability zone. This is the default choice for server-rendered web apps: revocation is trivial (delete the key) and app servers are fully stateless. The cost is a dependency on the session store, which now needs its own replication.</p>
<h4>3. Client-side tokens (JWT)</h4>
<p>The server signs a token containing the user ID, roles and expiry; the client sends it on each request and any server verifies the signature without a lookup. This scales trivially and suits APIs and microservices. The catch is <strong>revocation</strong>: a stolen token is valid until it expires. The usual compromise is short-lived access tokens (5 to 15 minutes) plus a refresh token checked against a store. Token design is covered in the Security module.</p>

<table>
  <thead><tr><th>Approach</th><th>Server state</th><th>Revocation</th><th>Main drawback</th></tr></thead>
  <tbody>
    <tr><td>Sticky sessions</td><td>In app memory</td><td>Easy (local)</td><td>Uneven load, logout on crash</td></tr>
    <tr><td>Shared store</td><td>In Redis/DB</td><td>Easy (delete key)</td><td>Extra hop, store must be HA</td></tr>
    <tr><td>JWT</td><td>None</td><td>Hard until expiry</td><td>Token size, revocation lag</td></tr>
  </tbody>
</table>

<h3>Shared-nothing architecture</h3>
<p>In a <strong>shared-nothing</strong> architecture each node has its own CPU, memory and disk and nodes coordinate only over the network. No shared disk, no shared memory. It is the model behind almost every web-scale system: stateless app servers are trivially shared-nothing, and partitioned databases such as Cassandra or sharded MySQL apply the same idea to data by giving each node ownership of a slice. The opposite, a shared-disk cluster such as Oracle RAC, scales less far because every node contends for the same storage and lock manager.</p>

<h3>The scale cube: three axes of scaling</h3>
<p>The scale cube from <em>The Art of Scalability</em> (Abbott and Fisher) names three independent ways to scale:</p>
<ul>
  <li><strong>X-axis: horizontal duplication.</strong> Run N identical copies behind a load balancer. Cheap and easy for stateless code; does nothing for data volume, since every copy still talks to the same database.</li>
  <li><strong>Y-axis: functional decomposition.</strong> Split by function or noun: a checkout service, a search service, a user service. Each can be scaled and deployed independently. This is the microservices axis (see the Architecture module).</li>
  <li><strong>Z-axis: data partitioning.</strong> Each server handles a subset of the data, for example users A to M versus N to Z, or one tenant per cell. This is sharding (see the Databases module) and is the general way to scale write capacity for a single large dataset (Y-axis splits also spread writes, but only across different kinds of data).</li>
</ul>
<pre class="diagram">
              Y: split by function
              (services)
                 ▲
                 │
                 │
                 └──────────▶ X: clone (N copies behind LB)
                /
               ▼
     Z: split by data (shards, cells, tenants)
</pre>
<p class="caption">Real systems combine all three: cloned instances of each service, each owning a shard of data.</p>

<div class="callout example">
<p><strong>Worked example:</strong> an e-commerce API runs on one 16 vCPU server handling about 2,000 requests per second at 70% CPU. Black Friday traffic is forecast at 10,000 RPS.</p>
<ul>
  <li>Vertical: you would need roughly 5x the CPU, an 80+ vCPU box at about 70% utilisation, and it is still one failure domain during your highest-revenue day.</li>
  <li>Horizontal: the current box does about 125 RPS per vCPU at 70% CPU (2,000 / 16), so roughly 107 RPS per vCPU at a 60% target that leaves headroom. Each 8 vCPU instance then handles about 850 RPS: 10,000 / 850 ≈ 12 instances. Spread over three availability zones and sized to survive losing one, that is 6 per zone, 18 in total. After moving sessions to Redis, the same fleet scales back to a handful of instances in January.</li>
  <li>The database will not scale this way. The database load behind those 10,000 RPS needs caching (see the Caching module) and read replicas, which are X-axis cloning of the data tier and help reads only; if writes outgrow the primary, that becomes a Z-axis (sharding) problem.</li>
</ul>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> say "I'll keep the API tier stateless so it scales horizontally behind a load balancer; sessions go in Redis or a signed token" early in any design. Then spend your time on the genuinely hard part, which is almost always the data tier. Interviewers also like hearing that you would scale vertically first when it is cheaper: a single well-tuned Postgres on a big box handles more than most startups ever need.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> "stateless" services that write uploads to <code>/tmp</code>, run cron jobs on every instance, or keep a per-process rate-limit counter. They work with one instance and break silently with three: uploads 404 on other nodes, jobs run three times, and the rate limit becomes three times looser.</p>
</div>
`,
      takeaways: [
        "Vertical scaling needs no code changes but hits a hardware ceiling and stays a single point of failure.",
        "Horizontal scaling gives near-linear capacity and fault tolerance, but only if the service is stateless.",
        "Move session state to a shared store such as Redis, or to signed client tokens; use sticky sessions only as a stopgap.",
        "Shared-nothing nodes that coordinate only over the network are the basis of web-scale systems.",
        "The scale cube: X clones instances, Y splits by function, Z partitions data; Z (sharding) is the general way to scale writes for one large dataset.",
        "Scale the stateless tier out freely, and treat the data tier as the real bottleneck to design for."
      ],
      quiz: [
        { q: "Your app keeps user sessions in process memory. You add two more servers behind a round-robin load balancer. What is the most likely symptom?",
          options: ["Users are randomly logged out or lose their cart between requests", "Throughput drops because of lock contention", "The database runs out of connections", "TLS handshakes fail on the new servers"],
          answer: 0,
          explain: "Each request may hit a different server that has no record of the session. Lock contention and connection limits are real issues but not caused by in-memory sessions." },
        { q: "Which is the main drawback of using JWTs as the only session mechanism?",
          options: ["They require a database lookup on every request", "They cannot carry user roles", "A token cannot easily be revoked before it expires", "They only work with sticky sessions"],
          answer: 2,
          explain: "JWTs are verified by signature alone, which is why they scale, but that also means a leaked token stays valid until expiry unless you add a denylist or short lifetimes plus refresh tokens." },
        { q: "In the scale cube, sharding users across databases by user ID is scaling along which axis?",
          options: ["X-axis", "Y-axis", "Z-axis", "None; it is vertical scaling"],
          answer: 2,
          explain: "Z-axis means each node handles a subset of the data. X is cloning identical copies, Y is splitting by function into services." },
        { q: "When is vertical scaling usually the better first choice?",
          options: ["For a stateless REST API with spiky traffic", "For a single relational database that is near its CPU limit but far from the largest instance size", "When you need to survive an availability-zone outage", "When traffic grows 100x per year indefinitely"],
          answer: 1,
          explain: "Databases are hard to scale out, and resizing is quick when headroom remains. Stateless APIs and AZ resilience favour horizontal scaling; unbounded growth eventually exceeds any single box." }
      ],
      reading: [
        "The Art of Scalability (Abbott and Fisher), the scale cube chapters",
        "Designing Data-Intensive Applications (Kleppmann), ch. 1 and the introduction to Part II",
        "System Design Interview Vol. 1 (Alex Xu), ch. 1: Scale from zero to millions of users"
      ]
    },
    {
      id: "scl-load-balancing",
      title: "Load balancing",
      minutes: 16,
      level: "Intermediate",
      summary: "How load balancers spread traffic across servers: L4 vs L7, balancing algorithms, health checks, draining, TLS termination and keeping the balancer itself highly available.",
      body: `
<p>Once you have more than one server, something has to decide which server gets each request. That something is a <strong>load balancer</strong> (LB). It is also where you detect dead servers, terminate TLS, roll out deploys without dropping connections, and absorb a lot of abuse. A good LB makes ten servers look like one reliable, fast server; a badly configured one sends half your traffic to a node that died three minutes ago.</p>

<h3>L4 vs L7: what the balancer can see</h3>
<p>The names come from the OSI model (see the Networking module).</p>
<ul>
  <li><strong>Layer 4 (transport)</strong> balancers route TCP or UDP flows using only IPs and ports. They never parse HTTP. They either forward packets (NAT or direct server return) or proxy the TCP stream. Because they do so little per packet they are extremely fast: millions of connections per second, microseconds of added latency. Examples: AWS Network Load Balancer, Google Maglev, Linux IPVS, HAProxy in TCP mode.</li>
  <li><strong>Layer 7 (application)</strong> balancers terminate the client connection, parse the HTTP request, and open (or reuse) a separate connection to a backend. Because they see the path, headers and cookies they can route <code>/api/*</code> to one pool and <code>/static/*</code> to another, do canary releases by header, retry idempotent requests, compress, cache, and inject headers like <code>X-Forwarded-For</code>. They cost more CPU per request. Examples: nginx, HAProxy in HTTP mode, Envoy, AWS Application Load Balancer.</li>
</ul>
<table>
  <thead><tr><th>Aspect</th><th>L4</th><th>L7</th></tr></thead>
  <tbody>
    <tr><td>Routes on</td><td>IP, port, protocol</td><td>URL path, host, headers, cookies, method</td></tr>
    <tr><td>Per-request cost</td><td>Very low</td><td>Higher (parsing, TLS, buffering)</td></tr>
    <tr><td>Connection model</td><td>One flow maps to one backend</td><td>Client and backend connections are separate; per-request balancing over HTTP/2 and gRPC</td></tr>
    <tr><td>Features</td><td>Raw throughput, any TCP/UDP protocol</td><td>Content routing, retries, auth, rate limits, observability</td></tr>
  </tbody>
</table>
<p>A common large-scale pattern stacks both: an L4 tier (often anycast, see the multi-region lesson) spreads connections across a fleet of L7 proxies, which do the smart routing to services.</p>
<div class="callout warn">
<p><strong>Pitfall:</strong> gRPC and HTTP/2 multiplex many requests over one long-lived TCP connection. An L4 balancer pins that whole connection to one backend, so a client sending 5,000 RPS lands entirely on one pod. Use an L7 balancer that balances per request (Envoy, a service mesh) or client-side balancing.</p>
</div>

<h3>Balancing algorithms</h3>
<table>
  <thead><tr><th>Algorithm</th><th>How it picks</th><th>Good for</th><th>Weakness</th></tr></thead>
  <tbody>
    <tr><td>Round robin</td><td>Next server in rotation</td><td>Identical servers, uniform requests</td><td>Ignores load and request cost</td></tr>
    <tr><td>Weighted round robin</td><td>Rotation proportional to weights</td><td>Mixed instance sizes, canaries (weight 5%)</td><td>Static weights go stale</td></tr>
    <tr><td>Least connections</td><td>Fewest open connections</td><td>Long or variable-length requests, WebSockets</td><td>Connections are a proxy for load, not load itself</td></tr>
    <tr><td>Least response time</td><td>Lowest latency (often EWMA) times active requests</td><td>Heterogeneous backends, noisy neighbours</td><td>Needs latency tracking; can herd onto a fast node</td></tr>
    <tr><td>IP hash</td><td>hash(client IP) mod N</td><td>Cheap affinity without cookies</td><td>Remaps most clients when N changes; NAT skews load</td></tr>
    <tr><td>Consistent hashing</td><td>Key position on a hash ring</td><td>Cache affinity (same key, same node)</td><td>Hot keys overload one node</td></tr>
    <tr><td>Power of two choices</td><td>Pick 2 at random, send to the less loaded</td><td>Large fleets, many independent balancers</td><td>Slightly more work than random</td></tr>
  </tbody>
</table>
<p>Two of these deserve more explanation.</p>
<p><strong>Consistent hashing</strong> maps both servers and request keys (a user ID, a URL) onto a ring; a key goes to the next server clockwise. Adding or removing one of N servers moves only about 1/N of the keys, instead of nearly all of them as with <code>hash mod N</code>. It matters when backends hold per-key state, such as caches. The mechanics, virtual nodes and bounded loads are covered in the Databases module lesson on consistent hashing.</p>
<p><strong>Power of two choices</strong> solves a subtle problem. If 50 independent balancer instances each run "least connections" using their own slightly stale view, they all see the same idle server at the same moment and stampede it. Choosing two servers at random and taking the less loaded one almost matches the balance of a global least-loaded choice (the maximum load drops exponentially compared with pure random) while avoiding herding. Envoy's <code>LEAST_REQUEST</code> policy and nginx's <code>random two least_conn</code> both use it.</p>

<h3>Health checks</h3>
<ul>
  <li><strong>Active checks:</strong> the LB polls each backend, for example <code>GET /healthz</code> every 5 s, marking it down after 3 failures and up after 2 successes. Detection time is about interval times threshold, here 15 s.</li>
  <li><strong>Passive checks (outlier detection):</strong> the LB watches real traffic and ejects a backend that returns consecutive 5xx errors or times out. Faster reaction, no extra traffic.</li>
</ul>
<p>Distinguish <strong>liveness</strong> (the process is alive; restart if not) from <strong>readiness</strong> (it can serve traffic right now: warmed up, connected to its dependencies). A readiness check that calls the database can be dangerous: if the database blips, every backend fails the check at once and the LB has nothing to route to. Many balancers "fail open" when all backends are unhealthy for exactly this reason.</p>

<h3>Connection draining</h3>
<p>When you remove a backend for a deploy or scale-in, you do not want to cut off in-flight requests. <strong>Connection draining</strong> (AWS calls it deregistration delay) stops sending new requests to the node but lets existing ones finish, up to a timeout such as 30 s. The application should cooperate: on <code>SIGTERM</code>, fail its readiness check, finish in-flight work, then exit.</p>

<h3>TLS termination</h3>
<p>Terminating TLS at the LB centralises certificates, offloads the handshake cost from app servers, and is required for any L7 routing (you cannot read the path of encrypted traffic). Traffic from LB to backend is then either plain HTTP inside a trusted network or re-encrypted (TLS bridging or mTLS) when compliance or zero-trust rules demand it. <strong>TLS passthrough</strong> at L4 keeps encryption end to end but gives up L7 features.</p>

<pre><code data-lang="text"># nginx: L7 load balancer with TLS termination
upstream api_pool {
    least_conn;                # or "random two least_conn" (no backup)
    server 10.0.1.10:8080 weight=2 max_fails=3 fail_timeout=10s;
    server 10.0.1.11:8080 max_fails=3 fail_timeout=10s;
    server 10.0.1.12:8080 backup;      # used only if others are down
    keepalive 64;                      # reuse upstream connections
}

server {
    listen 443 ssl;
    http2 on;
    server_name api.example.com;
    ssl_certificate     /etc/ssl/api.crt;
    ssl_certificate_key /etc/ssl/api.key;

    location /api/ {
        proxy_pass http://api_pool;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_next_upstream error timeout http_502 http_503;
        proxy_connect_timeout 2s;
        proxy_read_timeout 30s;
    }
}
</code></pre>
<p>Open-source nginx does passive health checks only (<code>max_fails</code>); active checks need nginx Plus, HAProxy (<code>option httpchk</code>) or Envoy.</p>

<h3>Making the load balancer itself highly available</h3>
<p>A single LB is a single point of failure in front of your redundant fleet. Common patterns:</p>
<ul>
  <li><strong>Active-passive with a virtual IP (VIP).</strong> Two LB nodes share a floating IP using VRRP (keepalived). The active node answers for the VIP; if its heartbeats stop, the passive node claims the IP via gratuitous ARP within a second or two. Simple, but half the hardware idles.</li>
  <li><strong>Active-active behind DNS.</strong> Publish several LB IPs in DNS. Clients spread across them, and health-checked DNS removes a dead one. Failover is bounded by DNS TTL and client caching, often 30 s to minutes.</li>
  <li><strong>Active-active with ECMP and anycast.</strong> Routers spread flows across many LB nodes that announce the same IP via BGP. Losing a node simply withdraws its route. This is how Google Maglev and large CDNs run.</li>
  <li><strong>Managed LBs.</strong> AWS ALB/NLB, GCP and Azure balancers are already multi-node and multi-AZ; you get HA by spanning at least two availability zones.</li>
</ul>
<pre class="diagram">
              DNS: api.example.com
              → global LB (GeoDNS / anycast)
                 │                     │
        ┌────────┘                     └────────┐
        ▼                                       ▼
 ┌──────────────────┐                  ┌──────────────────┐
 │ region us-east   │                  │ region eu-west   │
 │ VIP (keepalived) │                  │ managed L7 LB    │
 │ ┌─────┐  ┌─────┐ │                  │  (multi-AZ)      │
 │ │LB  A│  │LB  B│ │                  └───┬─────┬─────┬──┘
 │ │activ│  │stand│ │                      ▼     ▼     ▼
 │ └──┬──┘  └─────┘ │                     app   app   app
 │    ▼             │
 │ app  app  app    │
 └──────────────────┘
</pre>
<p class="caption">Global LB picks a region; local LBs pick a server. Each layer has its own redundancy.</p>

<h3>Global vs local load balancing</h3>
<p><strong>Local</strong> (regional) load balancing distributes requests among servers in one data center or region, with millisecond-level health checks. <strong>Global server load balancing</strong> (GSLB) decides which region a user should reach, based on geography, latency, region health and capacity. It is implemented with GeoDNS or anycast and is covered in the multi-region lesson.</p>

<div class="callout example">
<p><strong>Worked example:</strong> 10 backends, round robin, health check every 10 s with 3 failures to mark down. A backend crashes. For about 30 s, 10% of requests hit it. At 5,000 RPS that is about 15,000 failed requests before it is removed. Adding passive outlier detection (eject after 5 consecutive 5xx) plus <code>proxy_next_upstream</code> retries for idempotent requests cuts user-visible errors to a few dozen. Lesson: active checks alone are too slow at high RPS.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not just draw a box labelled "LB". Say which layer (L7 for HTTP APIs, L4 for raw TCP or extreme throughput), which algorithm and why (least-request or power of two choices for variable request costs, consistent hashing when backends hold per-key cache), how health is checked, and how the LB itself avoids being a single point of failure.</p>
</div>
`,
      takeaways: [
        "L4 balancers route TCP/UDP flows by IP and port and are very fast; L7 balancers parse HTTP and can route by path, header or cookie.",
        "Round robin is fine for uniform work; least-request or power of two choices handle variable request costs and many independent balancers.",
        "Consistent hashing gives key affinity for cache-heavy backends while moving only about 1/N of keys when the pool changes.",
        "Combine active health checks with passive outlier detection, and separate liveness from readiness.",
        "Use connection draining for deploys and scale-in, and terminate TLS at the L7 balancer unless end-to-end encryption is required.",
        "The balancer needs its own HA: VIP failover, multiple LBs in DNS, anycast with ECMP, or a managed multi-AZ service."
      ],
      quiz: [
        { q: "A gRPC client sends all its traffic over one HTTP/2 connection through an L4 load balancer to 10 pods. What happens?",
          options: ["Requests are spread evenly because HTTP/2 streams are balanced individually", "All requests from that client go to a single pod", "The L4 balancer rejects HTTP/2 traffic", "The balancer falls back to round robin per stream"],
          answer: 1,
          explain: "An L4 balancer only sees the TCP connection and pins it to one backend. Per-request balancing of HTTP/2 streams requires an L7 proxy or client-side balancing." },
        { q: "Why do large fleets of independent load balancers often use power of two choices rather than pure least connections?",
          options: ["It guarantees perfectly equal load", "It needs no health checks", "It avoids many balancers herding onto the same apparently idle server using stale data", "It preserves session affinity"],
          answer: 2,
          explain: "Each balancer has a stale local view. If all pick the global minimum they stampede it. Sampling two at random keeps nearly the same balance without herding." },
        { q: "A readiness check queries the primary database. The database has a 20-second blip. What is the risk?",
          options: ["Nothing; readiness checks are informational", "Only the database is affected", "Liveness probes restart the database", "Every backend fails readiness at once and the balancer has no healthy targets"],
          answer: 3,
          explain: "Coupling readiness to a shared dependency causes correlated failure across the fleet. Keep checks local, or ensure the balancer fails open when all targets are unhealthy." },
        { q: "Which HA setup for a self-managed load balancer pair uses VRRP to move a floating IP?",
          options: ["Active-passive with keepalived", "DNS round robin", "Anycast with BGP", "Consistent hashing"],
          answer: 0,
          explain: "keepalived implements VRRP: the standby claims the virtual IP when the active node's heartbeats stop. DNS and anycast are alternative active-active approaches." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 19 and 20: Load Balancing at the Frontend and in the Datacenter",
        "Maglev: A Fast and Reliable Software Network Load Balancer (Google, NSDI 2016)",
        "The Power of Two Choices in Randomized Load Balancing (Mitzenmacher)",
        "System Design Interview Vol. 1 (Alex Xu), ch. 1"
      ]
    },
    {
      id: "scl-proxies-gateway",
      title: "Proxies, API gateways and BFFs",
      minutes: 14,
      level: "Intermediate",
      summary: "Forward vs reverse proxies, what an API gateway should and should not do, the backend-for-frontend pattern, and how to keep the gateway from becoming your bottleneck.",
      body: `
<p>As soon as a system has more than a couple of services, the same cross-cutting work starts to appear in every one of them: verify the token, apply rate limits, log the request, add CORS headers, translate an error format. Copying that logic into twenty services in four languages is how you end up with twenty slightly different auth bugs. Proxies and API gateways pull this work into one layer that sits in the request path. Understanding what belongs in that layer, and what definitely does not, is a frequent interview topic and a frequent production mistake.</p>

<h3>Forward proxy vs reverse proxy: who is being represented</h3>
<p>Both are intermediaries that receive a request and make another request on its behalf. The difference is <strong>whose side they are on</strong>.</p>
<ul>
  <li>A <strong>forward proxy</strong> acts for <em>clients</em>. Clients are configured to send outbound traffic through it, and servers see the proxy's IP rather than the client's. Uses: corporate egress filtering and auditing, caching for an office, anonymity (VPN-like services), and controlling which external APIs your backend services may call (an egress proxy with an allowlist).</li>
  <li>A <strong>reverse proxy</strong> acts for <em>servers</em>. Clients think they are talking to the origin; the proxy decides which backend actually handles the request. Uses: load balancing, TLS termination, caching, compression, hiding internal topology, and protection against slow clients (the proxy buffers a slow upload so the app server is not tied up).</li>
</ul>
<pre class="diagram">
 FORWARD PROXY (client side)          REVERSE PROXY (server side)

 ┌──────┐                                           ┌─────────┐
 │client│─┐                                       ┌▶│backend 1│
 └──────┘ │  ┌───────┐        ┌────────┐ ┌──────┐ │ └─────────┘
 ┌──────┐ ├─▶│forward│──────▶ │internet│▶│rev.  │─┤ ┌─────────┐
 │client│─┘  │ proxy │        └────────┘ │proxy │ └▶│backend 2│
 └──────┘    └───────┘                   └──────┘   └─────────┘
 server sees the proxy,             client sees the proxy,
 not the clients                    not the backends
</pre>
<p class="caption">Same mechanics, opposite loyalties: a forward proxy hides clients, a reverse proxy hides servers.</p>
<p>A load balancer is a specialised reverse proxy. An API gateway is a reverse proxy with an opinion about APIs.</p>

<h3>What an API gateway does</h3>
<p>An <strong>API gateway</strong> is the single entry point for external (north-south) API traffic. Typical responsibilities:</p>
<ul>
  <li><strong>Authentication:</strong> validate JWTs or API keys, call an OAuth introspection endpoint, then pass a trusted identity header (for example <code>X-User-Id</code>) to services so they need not re-implement token parsing.</li>
  <li><strong>Rate limiting and quotas:</strong> per API key, per user, per IP, per plan tier (algorithms in the Architecture module's rate-limiting lesson).</li>
  <li><strong>Routing:</strong> map <code>/v1/orders/*</code> to the orders service and <code>/v1/users/*</code> to the users service; route by version, header or percentage for canary releases.</li>
  <li><strong>Aggregation:</strong> fan out one client call to several services and merge the results, so a mobile app makes one round trip instead of five.</li>
  <li><strong>Transformation:</strong> protocol translation (REST or JSON to gRPC), request and response reshaping, header injection, consistent error formats.</li>
  <li><strong>Cross-cutting concerns:</strong> TLS, CORS, request IDs and tracing headers, access logs, metrics, response caching, request size limits, WAF integration.</li>
</ul>
<pre class="diagram">
 mobile / web / partners
          │  HTTPS
          ▼
 ┌─────────────────────────────────────────┐
 │ API GATEWAY                             │
 │ TLS → authn → rate limit → route → log  │
 └────┬──────────────┬──────────────┬──────┘
      ▼              ▼              ▼
 ┌─────────┐   ┌──────────┐   ┌──────────┐
 │ users   │   │ orders   │   │ catalog  │   internal services
 │ service │   │ service  │   │ service  │   (east-west traffic via
 └─────────┘   └──────────┘   └──────────┘    service mesh or direct)
</pre>
<p class="caption">The gateway handles north-south traffic; service-to-service traffic usually bypasses it.</p>

<pre><code data-lang="yaml"># Kong declarative config: one route with JWT auth and rate limiting
_format_version: "3.0"
services:
  - name: orders
    url: http://orders.internal:8080
    routes:
      - name: orders-v1
        paths: ["/v1/orders"]
        strip_path: false
    plugins:
      - name: jwt               # reject requests without a valid token
      - name: rate-limiting
        config:
          minute: 600             # 600 requests per minute per consumer
          limit_by: consumer
          policy: local           # per-node counters; use redis for a
                                  # cluster-wide limit
</code></pre>

<h3>Backend for frontend (BFF)</h3>
<p>One general-purpose gateway serving a web app, an iOS app, a smart TV app and partner integrations tends to grow into a tangle of client-specific special cases. The <strong>backend-for-frontend</strong> pattern (popularised by SoundCloud and described by Sam Newman) gives each client experience its own thin backend, owned by the team that builds that frontend. The mobile BFF returns compact payloads shaped for small screens and flaky networks; the web BFF can return richer data and handle server-side rendering. Each BFF aggregates calls to the same underlying domain services.</p>
<p>Benefits: frontend teams change their API without coordinating with every other client; payloads are optimised per device. Costs: more deployables and some duplicated aggregation code. Keep BFFs free of business rules; they orchestrate and shape, while domain logic stays in services. GraphQL (see the Networking module) is often used as a single flexible BFF layer instead.</p>

<h3>The gateway as bottleneck and single point of failure</h3>
<p>Every external request passes through the gateway, so it must be treated as tier-zero infrastructure:</p>
<ul>
  <li><strong>Scale it horizontally and keep it stateless.</strong> Rate-limit counters and token caches belong in Redis or local approximations, not in sticky per-node memory.</li>
  <li><strong>Watch the latency budget.</strong> A gateway that adds 2 ms is fine; one that calls an auth service synchronously on every request can add 20 ms and couples availability to that service. Validate JWTs locally with cached public keys instead.</li>
  <li><strong>Avoid the "smart gateway" trap.</strong> Business logic in gateway plugins or scripts becomes an untested, centrally owned monolith that every team must queue behind. Keep it to cross-cutting policy.</li>
  <li><strong>Isolate blast radius.</strong> A bad config push to a shared gateway can take down every API at once. Use staged config rollouts, separate gateways for internal vs public or for critical vs non-critical traffic, and timeouts plus circuit breakers to slow backends so one sick service cannot exhaust gateway connections.</li>
</ul>

<h3>Choosing a product</h3>
<table>
  <thead><tr><th>Product</th><th>What it is</th><th>Typical use</th></tr></thead>
  <tbody>
    <tr><td>nginx</td><td>High-performance reverse proxy and web server, config-file driven</td><td>TLS termination, static files, simple routing and LB</td></tr>
    <tr><td>Envoy</td><td>L4/L7 proxy with dynamic config over APIs (xDS), rich observability</td><td>Service mesh sidecars (Istio), edge proxy, gRPC</td></tr>
    <tr><td>Kong</td><td>API gateway built on nginx/OpenResty with a plugin ecosystem</td><td>Self-hosted gateway with auth, quotas, developer portal</td></tr>
    <tr><td>AWS API Gateway</td><td>Fully managed gateway, pay per request</td><td>Serverless (Lambda) APIs, low ops, usage plans and API keys</td></tr>
  </tbody>
</table>
<p>A rough cost note: managed gateways charge per request (on the order of a dollar or a few dollars per million requests). At 1 billion requests per month that is roughly $1,000 to $3,000 a month, which is when teams often move to a self-hosted Envoy or Kong fleet costing a few instances.</p>

<div class="callout example">
<p><strong>Worked example:</strong> a mobile home screen needs the user profile, 20 recommended products, the cart count and unread notifications. Calling four services directly from the phone over a 4G link with 100 ms RTT costs at least 100 ms each if done sequentially, or one round trip but four TLS connections if parallel. A mobile BFF makes one 100 ms call from the phone; inside the data center it fans out in parallel (each call about 5 to 20 ms), trims the product payload from 40 KB to 8 KB of what the screen actually shows, and returns. The perceived load time drops by several hundred milliseconds and the data plan is spared.</p>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> put an API gateway in front of a microservice design and list three or four things it does (auth, rate limiting, routing, TLS). Then add, unprompted, that it is horizontally scaled and stateless and that you keep business logic out of it. Mention that service-to-service traffic goes through a mesh or direct calls rather than back through the edge gateway.</p>
</div>
`,
      takeaways: [
        "A forward proxy represents clients (egress control, anonymity); a reverse proxy represents servers (LB, TLS, caching, hiding topology).",
        "An API gateway centralises cross-cutting concerns for external traffic: authentication, rate limiting, routing, aggregation and transformation.",
        "Backend-for-frontend gives each client type its own thin aggregation layer, owned by the frontend team.",
        "Keep the gateway stateless, horizontally scaled and free of business logic, because every request depends on it.",
        "Validate tokens locally and use timeouts and circuit breakers so one slow backend cannot exhaust the gateway."
      ],
      quiz: [
        { q: "A company routes all employee web traffic through a server that logs and filters requests to external sites. What is it?",
          options: ["A reverse proxy", "An API gateway", "A forward proxy", "A backend for frontend"],
          answer: 2,
          explain: "It acts on behalf of clients going out to the internet, which is a forward proxy. A reverse proxy sits in front of servers on behalf of those servers." },
        { q: "Which responsibility does NOT belong in an API gateway?",
          options: ["Validating JWT signatures", "Calculating order discounts based on loyalty tier", "Per-key rate limiting", "Routing /v1/users to the users service"],
          answer: 1,
          explain: "Discount calculation is business logic and belongs in a domain service. The other three are classic cross-cutting gateway concerns." },
        { q: "What is the main motivation for the backend-for-frontend pattern?",
          options: ["Different clients need differently shaped APIs and their teams want to evolve them independently", "To remove the need for authentication", "To replace the database layer", "To make services stateful"],
          answer: 0,
          explain: "A BFF tailors aggregation and payload shape for one client type and lets that client team ship without coordinating changes across every other consumer." },
        { q: "Your gateway calls a central auth service on every request to validate tokens. What is the main risk?",
          options: ["Tokens will become larger", "Rate limits stop working", "TLS cannot be terminated", "Every API's latency and availability now depend on the auth service"],
          answer: 3,
          explain: "A synchronous per-request dependency adds latency and couples all APIs to auth-service uptime. Verifying signed tokens locally with cached keys avoids it." }
      ],
      reading: [
        "Building Microservices, 2nd ed. (Sam Newman), chapters on API gateways and backends for frontends",
        "Microservices Patterns (Chris Richardson), ch. 8: External API patterns",
        "Envoy proxy documentation, architecture overview"
      ]
    },
    {
      id: "scl-cdn",
      title: "Content delivery networks",
      minutes: 16,
      level: "Intermediate",
      summary: "How CDNs cache content at edge locations near users: pull vs push, cache keys, Cache-Control and TTLs, invalidation, origin shield, dynamic acceleration and edge compute.",
      body: `
<p>Light in fibre covers about 200 km per millisecond. A user in Sydney fetching an image from a server in Virginia (about 16,000 km away) pays roughly 160 ms of round trip in physics alone, and a fresh HTTPS connection needs several round trips before the first byte arrives. No amount of server optimisation fixes that. A <strong>content delivery network</strong> (CDN) fixes it by keeping copies of your content in hundreds of locations close to users, so most requests never travel to your origin at all. For media-heavy products the CDN is usually also the single biggest lever on bandwidth cost and origin load.</p>

<h3>How a CDN works</h3>
<p>A CDN operates <strong>points of presence</strong> (PoPs): clusters of caching servers in many cities, connected to local ISPs and internet exchanges. Large CDNs such as Cloudflare, Akamai, Fastly and CloudFront run hundreds (Akamai, thousands) of PoPs. You point your hostname (for example <code>static.example.com</code>) at the CDN with a CNAME; the CDN's DNS or anycast routing sends each user to a nearby, healthy PoP. The PoP checks its cache: on a <strong>hit</strong> it returns the object immediately; on a <strong>miss</strong> it fetches from your <strong>origin</strong> (a web server or an object store such as S3), stores the copy, and returns it.</p>
<pre class="diagram">
  user (Sydney)                user (Frankfurt)
       │ 10 ms                       │ 8 ms
       ▼                             ▼
 ┌────────────┐                ┌────────────┐
 │ PoP Sydney │                │ PoP Frankf.│     edge tier
 └─────┬──────┘                └─────┬──────┘
       │ miss                        │ miss
       └──────────────┬──────────────┘
                      ▼
              ┌────────────────┐
              │ origin shield  │   one regional mid-tier cache
              │  (us-east)     │
              └───────┬────────┘
                      │ miss only
                      ▼
              ┌────────────────┐
              │ origin: S3 or  │
              │ app servers    │
              └────────────────┘
</pre>
<p class="caption">Edge PoPs serve hits locally; misses collapse through a shield before touching the origin.</p>

<h3>Pull vs push CDNs</h3>
<ul>
  <li><strong>Pull (origin pull):</strong> the CDN fetches lazily on the first request and caches according to headers. Zero upload workflow, works for long-tail content, but the first user in each PoP pays the miss.</li>
  <li><strong>Push:</strong> you upload content to the CDN's storage ahead of time. Good for large, predictable files (a game patch, a software release, a video catalogue) and when you want no origin at all. You manage what is stored and pay for storage.</li>
</ul>
<p>Most web products use pull. Video platforms often mix both: pre-position popular titles, pull the long tail.</p>

<h3>Cache keys decide what counts as "the same" object</h3>
<p>The <strong>cache key</strong> is usually scheme + host + path + query string. Anything that varies the response must be in the key, and anything that does not should be kept out, or your hit ratio collapses.</p>
<ul>
  <li>Strip tracking parameters (<code>utm_source</code>, <code>fbclid</code>) from the key; otherwise every campaign link is a separate cache entry.</li>
  <li>Normalise the order of query parameters.</li>
  <li><code>Vary: Accept-Encoding</code> is fine (a few variants). <code>Vary: User-Agent</code> or <code>Vary: Cookie</code> creates thousands of variants and effectively disables caching. Prefer normalising to a small device class header at the edge.</li>
  <li>Never cache personalised responses under a shared key. A misconfigured CDN that cached a logged-in page and served it to other users is a recurring real-world incident type.</li>
</ul>

<h3>Cache-Control, TTL and stale-while-revalidate</h3>
<p>Origins tell caches what to do with the <code>Cache-Control</code> response header (HTTP caching basics are in the Networking module):</p>
<pre><code data-lang="http">HTTP/1.1 200 OK
Content-Type: image/webp
Cache-Control: public, max-age=31536000, immutable
ETag: "a1b2c3"

HTTP/1.1 200 OK
Content-Type: application/json
Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=600, stale-if-error=86400

HTTP/1.1 200 OK
Content-Type: text/html
Cache-Control: private, no-store
</code></pre>
<ul>
  <li><code>max-age</code> is the TTL for browsers and shared caches; <code>s-maxage</code> overrides it for shared caches (the CDN) only.</li>
  <li><code>stale-while-revalidate=600</code>: after expiry, for up to 600 s the cache may serve the stale copy instantly while it refreshes in the background. Within that window users do not wait for the origin; after it, the next request waits for a normal fetch. Support and request collapsing vary by CDN, so check yours.</li>
  <li><code>stale-if-error</code>: if the origin is down or returns 5xx, keep serving the stale copy (for up to the stated number of seconds). For content already cached at the edge, this turns the CDN into a cheap availability layer; uncached content still fails.</li>
  <li><code>private</code> means browser only; <code>no-store</code> means never cache anywhere.</li>
</ul>

<h3>Invalidation and versioned asset URLs</h3>
<p>Purging is possible (by URL, by prefix, or by surrogate key / cache tag, where a response is tagged <code>product-123</code> and one API call purges every page containing that product), and modern CDNs propagate purges globally in seconds to a few minutes, depending on the provider. But purges can be rate-limited, are hard to coordinate with browser caches you do not control, and are easy to forget.</p>
<p>The robust approach for static assets is <strong>versioned (fingerprinted) URLs</strong>: the build emits <code>app.3f9a1c.js</code> where the hash derives from the content, and HTML references that name. Each asset gets <code>max-age=31536000, immutable</code>. A deploy produces new file names, so there is nothing to invalidate; old and new versions coexist, which also makes rollbacks safe. Only the small HTML entry document needs a short TTL or revalidation.</p>

<h3>Origin shield</h3>
<p>With 300 PoPs, a newly published video could trigger 300 separate origin fetches, one per PoP. An <strong>origin shield</strong> (or tiered cache) designates one mid-tier PoP as the only one allowed to contact the origin. Edge PoPs miss to the shield, which collapses concurrent requests for the same object into a single origin fetch. This raises the effective hit ratio seen by the origin and protects it from stampedes after a purge.</p>

<h3>Dynamic content acceleration and edge compute</h3>
<p>Even uncacheable API responses benefit from a CDN. The user's TCP and TLS handshakes terminate at a nearby PoP (10 ms away rather than 160 ms), and the PoP forwards over a pre-warmed, persistent, optimally routed connection on the CDN's backbone. This <strong>dynamic site acceleration</strong> often cuts time to first byte substantially for distant users with no caching at all.</p>
<p><strong>Edge compute</strong> (Cloudflare Workers, Fastly Compute, CloudFront Functions, Lambda@Edge) runs small functions in the PoP: rewrite cache keys, A/B test assignment, geo-based redirects, auth token checks, image resizing, even serving whole responses from an edge key-value store. Constraints: tight CPU-time and memory limits, and data still lives far away unless you replicate it to the edge.</p>

<div class="callout example">
<p><strong>Worked example: a photo and short-video site.</strong> It serves 500 TB of media per month.</p>
<ul>
  <li>Average bandwidth: 500 × 10<sup>12</sup> bytes × 8 bits / 2.6 million seconds per month ≈ 1.5 Gbit/s; with a 3x peak-to-average ratio, peaks near 4.6 Gbit/s.</li>
  <li>Without a CDN, serving directly from cloud egress at a ballpark list price of about $0.05 per GB: 500,000 GB × $0.05 ≈ $25,000 per month, plus enough origin servers and NICs to push 4.6 Gbit/s, and 150+ ms latency for distant users.</li>
  <li>With a CDN at a negotiated volume price of, say, $0.02 per GB: 500,000 × $0.02 = $10,000. At a 95% byte hit ratio the origin serves only 25 TB, about $1,250 of egress (often discounted when origin and CDN are the same provider). Total roughly $11,250, a saving of more than half, and origin peak bandwidth drops to about 230 Mbit/s, which a couple of servers or an object store handle easily.</li>
  <li>Raising the hit ratio from 95% to 98% (origin shield, stripping query strings, longer TTLs on immutable media) cuts origin traffic from 25 TB to 10 TB: a 60% reduction in origin load from a 3-point change in hit ratio. Misses, not hits, drive origin cost.</li>
</ul>
<p>Prices vary widely by provider, region and volume; the structure of the calculation is what matters.</p>
</div>

<table>
  <thead><tr><th>Content type</th><th>CDN strategy</th><th>Typical headers</th></tr></thead>
  <tbody>
    <tr><td>Fingerprinted JS/CSS/images</td><td>Cache forever, new URL per version</td><td>public, max-age=31536000, immutable</td></tr>
    <tr><td>HTML entry pages</td><td>Short TTL or revalidate</td><td>public, max-age=0, s-maxage=60</td></tr>
    <tr><td>Public API reads (prices, catalogue)</td><td>Short TTL with SWR</td><td>s-maxage=30, stale-while-revalidate=300</td></tr>
    <tr><td>Personalised or authenticated responses</td><td>Do not cache; use dynamic acceleration</td><td>private, no-store</td></tr>
    <tr><td>Video segments (HLS/DASH)</td><td>Long TTL, shield, pre-position hot titles</td><td>public, max-age=86400 or longer</td></tr>
  </tbody>
</table>

<div class="callout warn">
<p><strong>Pitfall:</strong> setting <code>Cache-Control: max-age=86400</code> on an unversioned <code>/app.js</code>. After a deploy, browsers keep the old file for a day and call new API endpoints the old code does not know about, or vice versa. Fingerprint the file names instead.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> in any design with images, video or static assets, put them in object storage behind a CDN, state the expected hit ratio, and explain that it removes most of the read bandwidth from your servers. The Caching module covers the general theory of hit ratios and invalidation that CDNs rely on.</p>
</div>
`,
      takeaways: [
        "CDNs cut latency by serving from PoPs near users and cut origin load and egress cost by absorbing most reads.",
        "Pull CDNs fetch on first miss and suit most sites; push CDNs pre-position large, predictable content.",
        "Design cache keys carefully: drop irrelevant query parameters, avoid high-cardinality Vary headers, and never share personalised responses.",
        "Use fingerprinted asset URLs with immutable year-long TTLs instead of relying on purges.",
        "stale-while-revalidate hides refresh latency and stale-if-error keeps serving during origin outages.",
        "Origin shields collapse misses from many PoPs into one origin fetch; even dynamic content benefits from edge TLS termination."
      ],
      quiz: [
        { q: "After a deploy, users still run the old JavaScript for hours even though you purged the CDN. What is the most robust fix?",
          options: ["Purge the CDN more often", "Lower max-age on app.js to 60 seconds", "Disable the CDN for JavaScript", "Use content-hashed file names referenced from HTML, with long immutable TTLs"],
          answer: 3,
          explain: "Browsers cache too, and purges do not reach them. A new URL per version makes stale copies irrelevant. Short TTLs work but sacrifice hit ratio and still leave a window." },
        { q: "What does an origin shield primarily do?",
          options: ["Encrypts traffic between the CDN and the origin", "Collapses misses from many edge PoPs into a single fetch to the origin", "Blocks DDoS attacks at layer 7", "Stores personalised content safely"],
          answer: 1,
          explain: "The shield is a mid-tier cache; only it talks to the origin, so a cold object is fetched once instead of once per PoP. Security features are separate." },
        { q: "A CDN's hit ratio rises from 90% to 95%. By how much does origin traffic fall?",
          options: ["By 50%", "By 5%", "By about 10%", "It stays the same"],
          answer: 0,
          explain: "Origin traffic is the miss ratio: it drops from 10% to 5% of requests, halving origin load. Small changes in hit ratio cause large changes in miss traffic." },
        { q: "Which Cache-Control directive lets a CDN keep serving cached content while the origin is returning 5xx errors?",
          options: ["no-cache", "must-revalidate", "stale-if-error", "private"],
          answer: 2,
          explain: "stale-if-error permits serving a stale copy when revalidation fails. must-revalidate does the opposite, forbidding stale serving." }
      ],
      reading: [
        "High Performance Browser Networking (Ilya Grigorik), chapters on latency and HTTP caching",
        "RFC 9111: HTTP Caching",
        "RFC 5861: HTTP Cache-Control Extensions for Stale Content",
        "Designing Data-Intensive Applications (Kleppmann), ch. 1 on latency and load"
      ]
    },
    {
      id: "scl-autoscaling",
      title: "Autoscaling and capacity planning",
      minutes: 15,
      level: "Intermediate",
      summary: "Matching capacity to demand automatically: reactive, scheduled and predictive scaling, choosing metrics, avoiding oscillation, warm-up, headroom and load testing.",
      body: `
<p>Traffic is never flat. A typical consumer app sees a daily peak two to four times its overnight trough, a weekly cycle, and occasional spikes ten times normal when a push notification goes out or a product launches. If you provision for the peak permanently you pay for idle machines most of the day; if you provision for the average you fall over at the peak. <strong>Autoscaling</strong> adjusts the number of instances to demand automatically. It is only possible because the web tier is stateless (see the first lesson of this module), and it only works well if you pick the right signal, react at the right speed and know what you cannot autoscale.</p>

<h3>Three kinds of autoscaling</h3>
<ul>
  <li><strong>Reactive (target tracking or step scaling):</strong> watch a metric and add capacity when it crosses a threshold. Target tracking is the modern default: "keep average CPU at 60%", and the controller computes how many instances that needs. Simple and general, but always a little late, since it acts after load has arrived and new capacity takes time to become useful.</li>
  <li><strong>Scheduled:</strong> scale on a clock. "At 08:30 on weekdays set the minimum to 40 instances; at 22:00 set it to 10." Perfect for known patterns (business hours, a TV ad slot, a ticket sale at 10:00).</li>
  <li><strong>Predictive:</strong> forecast load from history (daily and weekly seasonality) and provision ahead of time. AWS EC2 Auto Scaling offers this natively. Works well for strongly cyclical traffic, poorly for unprecedented events.</li>
</ul>
<p>In practice you layer them: scheduled or predictive scaling sets a floor that anticipates the known curve, and reactive scaling handles the surprises on top.</p>

<h3>What to scale on</h3>
<table>
  <thead><tr><th>Metric</th><th>Good for</th><th>Watch out for</th></tr></thead>
  <tbody>
    <tr><td>CPU utilisation</td><td>CPU-bound services; universally available</td><td>Useless for I/O-bound services that wait on DBs or APIs</td></tr>
    <tr><td>Requests per second per instance</td><td>Web APIs with known per-instance capacity from load tests</td><td>Request mix changes alter what one instance can handle</td></tr>
    <tr><td>Concurrency / in-flight requests</td><td>Latency-sensitive and I/O-bound services</td><td>Needs app or proxy instrumentation</td></tr>
    <tr><td>Queue depth or consumer lag</td><td>Workers consuming SQS, Kafka, RabbitMQ</td><td>Scale on backlog divided by per-worker throughput, not raw depth</td></tr>
    <tr><td>Latency (p95/p99)</td><td>Expresses user experience directly</td><td>Lagging and noisy; rises for reasons more pods cannot fix (slow DB)</td></tr>
    <tr><td>Memory</td><td>Rarely a good scaling signal</td><td>Many runtimes never release memory, so it only scales up</td></tr>
  </tbody>
</table>
<p>A useful rule: scale on a metric that <strong>increases linearly with load and decreases when you add instances</strong>. CPU and per-instance RPS satisfy that. Latency caused by a saturated database does not: adding app instances makes it worse by adding more database connections.</p>

<h3>Kubernetes Horizontal Pod Autoscaler</h3>
<p>The HPA computes <code>desired = ceil(current × currentMetric / targetMetric)</code>. With 10 pods averaging 90% CPU and a 60% target it asks for ceil(10 × 90 / 60) = 15 pods. It ignores changes within a 10% tolerance and, by default, waits for a 5-minute stabilisation window before scaling down.</p>
<pre><code data-lang="yaml">apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: api
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: api
  minReplicas: 6            # survive losing one of 3 zones
  maxReplicas: 60           # protects the database and the budget
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 60
  behavior:
    scaleUp:
      stabilizationWindowSeconds: 0     # react immediately
      policies:
        - type: Percent
          value: 100                    # at most double every 60 s
          periodSeconds: 60
    scaleDown:
      stabilizationWindowSeconds: 300   # wait 5 min of low load
      policies:
        - type: Percent
          value: 10                     # shed at most 10% per minute
          periodSeconds: 60
</code></pre>
<p>Pods need free node capacity. When none exists, the Cluster Autoscaler or Karpenter must add nodes, which takes one to several minutes. Many teams keep a little spare node capacity (low-priority "balloon" pods that get evicted) so new pods schedule in seconds.</p>

<h3>Cooldowns and oscillation</h3>
<p>A naive controller flaps: load rises, it adds 10 instances, CPU drops to 30%, it removes 10, CPU jumps to 90%, and so on. Each cycle churns caches and connection pools and may drop requests. Defences:</p>
<ul>
  <li><strong>Scale up fast, scale down slowly.</strong> Under-provisioning causes errors; over-provisioning costs a few dollars.</li>
  <li><strong>Cooldowns or stabilisation windows</strong>: after a scaling action, ignore further signals until the new instances are warm and the metric reflects them.</li>
  <li><strong>Hysteresis</strong>: different thresholds for up (above 70%) and down (below 40%) rather than one line.</li>
  <li><strong>Smoothed metrics</strong>: averages over one to three minutes, not single samples.</li>
</ul>
<pre class="diagram">
 load  ▲
       │            ╭──────╮
       │      ╭─────╯      ╰──────╮        actual load
       │ ─────╯                   ╰─────
       │
 inst. │       ┌──┐                       naive: overshoot,
       │   ┌───┘  └─┐ ┌─┐  ┌──┐           flap up and down
       │ ──┘        └─┘ └──┘  └──
       │
       │       ┌──────────────┐           fast up, slow down:
       │   ┌───┘              └──┐        smooth and safe
       │ ──┘                     └────
       └──────────────────────────────────▶ time
</pre>
<p class="caption">Asymmetric policies trade a little cost for stability; flapping wastes both.</p>

<h3>Warm-up: new capacity is not instant capacity</h3>
<p>From the moment the scaler decides to the moment a new instance serves full traffic, you pay: VM boot (30 s to a few minutes), image pull, application start, JIT compilation for JVM or .NET services (often a few minutes before reaching peak throughput), filling local caches, and establishing connection pools. During that window the existing fleet carries the extra load. Mitigations: small images, pre-baked AMIs, readiness checks that pass only when warm, slow-start in the load balancer (ramping traffic to a new node over 30 to 60 s), and enough headroom to absorb load during the lag.</p>

<h3>The data tier does not autoscale like the web tier</h3>
<p>Stateless instances are interchangeable and start empty. Databases are not: a new read replica must copy the dataset (minutes to hours), resharding moves data under load, and the primary's write capacity is fixed by its machine size. Worse, scaling the app tier out can <strong>overload</strong> the data tier: 60 pods times a connection pool of 20 is 1,200 connections, beyond what a default Postgres can handle well. Use a connection pooler (PgBouncer, RDS Proxy), cap <code>maxReplicas</code> at what the database can serve, and scale the data tier deliberately through caching, read replicas and partitioning (see the Databases and Caching modules). Serverless databases (DynamoDB on-demand, Aurora Serverless) narrow but do not remove this gap.</p>

<h3>Capacity planning and headroom</h3>
<p>Autoscaling does not replace capacity planning; it needs inputs from it. You must know what one instance can handle, where the data tier saturates, and how much headroom to keep for failure and for scaling lag.</p>
<div class="callout example">
<p><strong>Worked example:</strong> load testing shows one 4 vCPU pod serves 500 RPS at p99 under 200 ms before latency degrades. Peak forecast is 12,000 RPS.</p>
<ul>
  <li>Raw need: 12,000 / 500 = 24 pods at 100%, which leaves no margin.</li>
  <li>Target 60% utilisation to absorb spikes and scaling lag: 24 / 0.6 = 40 pods.</li>
  <li>Survive one of three zones failing: the remaining two zones must carry everything, so each zone needs 40 / 2 = 20 pods; total 60 pods at peak (or accept higher utilisation during a zone loss and run about 48).</li>
  <li>Spike check: if traffic can jump 30% within 2 minutes and new pods take 3 minutes to be useful, the fleet must absorb 30% extra on existing capacity: at 60% target, 60% × 1.3 = 78%, which is survivable. At an 80% target it would be 104%, which is not. That is why the target is 60, not 80.</li>
</ul>
</div>

<h3>Load testing</h3>
<p>Your numbers come from load tests, not guesses. Tools such as k6, Gatling, Locust and JMeter generate traffic; run them against a production-like environment with realistic data volumes and request mixes.</p>
<ul>
  <li><strong>Load test:</strong> expected peak, verify SLOs hold.</li>
  <li><strong>Stress test:</strong> push until it breaks, find the bottleneck and the failure mode (graceful shedding or collapse?).</li>
  <li><strong>Spike test:</strong> jump from 1x to 5x in seconds, observe autoscaling lag.</li>
  <li><strong>Soak test:</strong> hours at steady load to expose memory leaks and connection exhaustion.</li>
</ul>
<p>Use open-model load generators (fixed arrival rate) rather than closed loops with a fixed number of users; a closed loop slows down when the server slows down and hides the real queueing collapse.</p>

<div class="callout warn">
<p><strong>Pitfall:</strong> autoscaling on CPU for a service that mostly waits on a slow downstream API. CPU stays at 15% while requests pile up and time out, and the autoscaler does nothing. Scale on concurrency or latency, and fix the downstream with timeouts and circuit breakers (see the Architecture module).</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> when you add autoscaling to a design, name the metric, the min and max, and the fact that scale-up is fast and scale-down slow. Then point out that the database is the limit and that <code>maxReplicas</code> protects it. That one sentence shows you understand where autoscaling stops helping.</p>
</div>
`,
      takeaways: [
        "Combine scheduled or predictive scaling for known patterns with reactive target tracking for surprises.",
        "Scale on a metric that grows with load and falls when instances are added: CPU, per-instance RPS, concurrency, or queue backlog per worker.",
        "Scale up fast and down slowly with stabilisation windows to avoid oscillation.",
        "New instances need minutes to boot and warm up, so keep headroom for spikes and for losing a zone.",
        "The data tier does not autoscale like stateless pods; cap app replicas and pool connections to protect it.",
        "Derive per-instance capacity from realistic, open-model load tests rather than guesses."
      ],
      quiz: [
        { q: "An HPA targets 50% CPU. There are 8 pods averaging 75% CPU. How many pods will it request?",
          options: ["10", "12", "16", "6"],
          answer: 1,
          explain: "desired = ceil(8 x 75 / 50) = 12. The formula scales the current count by the ratio of the observed metric to the target." },
        { q: "Which metric is the poorest choice for autoscaling a typical JVM web service?",
          options: ["Memory utilisation", "CPU utilisation", "Requests per second per pod", "In-flight requests per pod"],
          answer: 0,
          explain: "JVMs and many runtimes hold onto heap after load drops, so memory rarely falls when you add pods; the autoscaler only ever scales up." },
        { q: "You scale the API from 10 to 80 pods during a spike and the database falls over. What is the most likely reason?",
          options: ["The HPA used the wrong API version", "Pods were not warm yet", "TLS termination moved to the pods", "Total database connections and queries grew beyond what the database could handle"],
          answer: 3,
          explain: "Each pod opens its own connection pool and sends queries; the stateless tier scaled but the shared data tier did not. Cap replicas and use a pooler." },
        { q: "Why is a 60% CPU target often preferred over 85% for latency-sensitive services?",
          options: ["Cloud providers charge less below 60%", "The kernel throttles above 80%", "It leaves headroom to absorb spikes during the minutes new capacity takes to become useful", "Autoscalers cannot read values above 80%"],
          answer: 2,
          explain: "Autoscaling lags demand. Headroom carries the burst until new instances are warm, and queueing latency rises sharply as utilisation approaches 100%." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 18: Software Engineering in SRE (capacity planning) and ch. 21: Handling Overload",
        "The Site Reliability Workbook, ch. 11: Managing Load",
        "Kubernetes documentation: Horizontal Pod Autoscaling",
        "Systems Performance, 2nd ed. (Brendan Gregg), ch. 2 on methodologies and utilisation"
      ]
    },
    {
      id: "scl-multi-region",
      title: "Multi-region architecture",
      minutes: 17,
      level: "Advanced",
      summary: "When and how to run in several geographic regions: active-passive vs active-active, GeoDNS and anycast, cross-region replication and conflicts, cells, and the real costs.",
      body: `
<p>Everything so far scales within one region: one cloud region or data center with several availability zones (AZs). That covers the vast majority of products. But a region is still a single failure domain: whole-region outages are rare yet do happen, and physics puts users on other continents 100 to 300 ms away. Going <strong>multi-region</strong> attacks both problems and introduces the hardest problem in this module: keeping data correct when it lives on different continents.</p>

<h3>Why go multi-region</h3>
<ul>
  <li><strong>Latency.</strong> A user in Singapore talking to us-east-1 sees roughly 200 ms+ RTT. A page that needs three sequential round trips (TCP, TLS, request) waits over half a second before any content. A nearby region cuts that to 10 to 30 ms per round trip. A CDN fixes this for cacheable content; multi-region fixes it for dynamic reads and writes.</li>
  <li><strong>Disaster recovery.</strong> Survive the loss of a whole region from a cloud outage, a bad config push, or a natural disaster. Targets are expressed as RTO (how long until service is back) and RPO (how much data you can lose); see the Reliability module.</li>
  <li><strong>Data residency and sovereignty.</strong> Laws such as the GDPR and various national data-localisation rules can require that certain personal data be stored or processed in a given jurisdiction. This often forces multi-region even when latency does not.</li>
</ul>
<p>Ask which of these you actually need. Each requires a different and differently priced architecture.</p>

<h3>Active-passive vs active-active</h3>
<p>In <strong>active-passive</strong>, one primary region serves all traffic; a secondary region receives replicated data and stands by. Variants by readiness and cost:</p>
<ul>
  <li><strong>Backup and restore:</strong> only backups are copied. RTO hours, RPO up to the backup interval. Cheapest.</li>
  <li><strong>Pilot light:</strong> the database replicates continuously, but app servers are off or minimal. RTO tens of minutes.</li>
  <li><strong>Warm standby:</strong> a scaled-down full stack runs; failover means scaling it up and switching DNS. RTO minutes.</li>
</ul>
<p>In <strong>active-active</strong>, every region serves live traffic. Users get local latency, and capacity is already running if a region dies: the survivors just absorb its traffic, provided they have the headroom. The cost is that writes can happen in several places at once, which forces you to deal with cross-region consistency.</p>
<table>
  <thead><tr><th>Aspect</th><th>Active-passive</th><th>Active-active</th></tr></thead>
  <tbody>
    <tr><td>Latency for remote users</td><td>No improvement</td><td>Local reads; writes local or routed</td></tr>
    <tr><td>RTO</td><td>Minutes to hours (failover is a procedure)</td><td>Seconds to minutes (shift traffic)</td></tr>
    <tr><td>RPO</td><td>Replication lag at failure time</td><td>Replication lag, or zero with synchronous writes</td></tr>
    <tr><td>Data consistency</td><td>Single writer, simple</td><td>Conflicts or partitioning needed</td></tr>
    <tr><td>Cost</td><td>Primary plus a smaller standby</td><td>Full capacity in every region plus headroom</td></tr>
    <tr><td>Failover confidence</td><td>Low unless regularly drilled</td><td>High; every path runs daily</td></tr>
  </tbody>
</table>
<div class="callout warn">
<p><strong>Pitfall:</strong> a standby region that has never taken production traffic. When the day comes, the failover runbook is stale, a config value points at the dead region, and capacity limits in the new region have never been raised. Untested DR is not DR. Run failover game days regularly.</p>
</div>

<h3>Routing users to regions: GeoDNS and anycast</h3>
<ul>
  <li><strong>GeoDNS / latency-based DNS</strong> (Route 53, NS1, Cloudflare): the DNS server answers with a different IP depending on the resolver's location or measured latency, and stops returning a region whose health checks fail. Simple and works with any backend. Limits: it sees the resolver's location rather than the user's (EDNS Client Subnet helps), and failover waits on TTLs and on clients that cache DNS longer than told. A 60 s TTL typically means a few minutes until most traffic has moved.</li>
  <li><strong>Anycast</strong>: every region announces the same IP prefix over BGP, and BGP routing delivers packets to the nearest one in routing terms (usually, but not always, the geographically closest). Failover is a route withdrawal, typically effective within seconds to tens of seconds as BGP converges, with no DNS caching involved. It is how many CDNs and DNS providers work, and how AWS Global Accelerator and Google Cloud's global load balancer expose one IP worldwide. Running your own requires owning IP space and BGP expertise, so most teams buy it.</li>
</ul>
<pre class="diagram">
                 users worldwide
                       │
            GeoDNS or anycast edge
         ┌─────────────┼─────────────┐
         ▼             ▼             ▼
 ┌─────────────┐ ┌─────────────┐ ┌─────────────┐
 │  us-east    │ │  eu-west    │ │  ap-south   │
 │ LB → app    │ │ LB → app    │ │ LB → app    │
 │ cache       │ │ cache       │ │ cache       │
 │ DB (US      │ │ DB (EU      │ │ DB (APAC    │
 │  users)     │ │  users)     │ │  users)     │
 └──────┬──────┘ └──────┬──────┘ └──────┬──────┘
        └───── async replication ───────┘
          (backups, global tables, events)
</pre>
<p class="caption">Active-active with home regions: each user's writes go to one region; others hold replicas.</p>

<h3>Replicating data across regions</h3>
<p>Cross-region RTT (roughly 10 to 30 ms between nearby regions on one continent, about 70 to 250 ms between continents) dominates every design choice (replication topologies are covered in the Databases module, consistency models in the Distributed Systems module):</p>
<ul>
  <li><strong>Asynchronous replication</strong> keeps writes fast (commit locally, ship later) but replicas lag, typically under a second and much more during incidents. RPO equals that lag: on regional failover the last unshipped writes are lost or must be reconciled later.</li>
  <li><strong>Synchronous or quorum replication across regions</strong> (Spanner, CockroachDB, Aurora DSQL) gives zero RPO and strong consistency, but each write waits at least one cross-region round trip, often 50 to 150 ms.</li>
</ul>
<h4>Handling write conflicts in active-active</h4>
<ol>
  <li><strong>Avoid them by partitioning ownership.</strong> Each user, tenant or entity has a <em>home region</em> that takes all its writes; other regions route writes there or hold read-only replicas. Most active-active systems use this because it keeps single-writer semantics per record.</li>
  <li><strong>Last-writer-wins (LWW)</strong> by timestamp, as in Cassandra and DynamoDB global tables in their default multi-region eventual consistency mode (DynamoDB also offers a multi-region strong consistency mode). Simple, but silently drops one of two concurrent updates, and clock skew decides who wins (see the Distributed Systems lesson on time and clocks).</li>
  <li><strong>Merge semantics</strong>: CRDTs (counters, sets, collaborative text) or application-level merges, like a shopping cart that takes the union of items.</li>
  <li><strong>Global consensus</strong> for the few things that must never conflict (payments, inventory, unique usernames): route those writes to one region or use a globally consistent database, and accept the latency on that path only.</li>
</ol>

<h3>Cell-based architecture</h3>
<p>Multi-region limits the blast radius of a regional failure, but a bad deploy or poison request can still hit every region together. <strong>Cell-based architecture</strong>, used heavily at AWS and Slack among others, splits the system into many independent, identical <em>cells</em>, each a complete stack (app, cache, database) serving a fixed subset of customers. A thin, highly reliable <strong>cell router</strong> maps each customer to a cell. A failure, a noisy tenant or a bad deploy affects only one cell's customers; deploys roll cell by cell; and you scale by adding cells rather than growing any one of them, so each cell stays at a size you have load-tested. Cells are the scale cube's Z-axis applied to the whole stack, and they can be placed in different regions to combine with data residency.</p>

<h3>The cost and complexity bill</h3>
<ul>
  <li><strong>Infrastructure:</strong> active-active across N regions needs enough capacity for any N-1 regions to carry the load. With two regions, each must handle 100%, so you run 2x. With three, each needs 50%, so 1.5x.</li>
  <li><strong>Data transfer:</strong> inter-region traffic is billed, roughly $0.01 to $0.02 per GB between AWS regions and often more between continents on some clouds. Replication of chatty data adds up.</li>
  <li><strong>Engineering:</strong> every feature must answer "what happens if this record is written in two regions?" Testing, debugging and on-call all get harder.</li>
</ul>

<div class="callout example">
<p><strong>Worked example:</strong> a B2B SaaS with 60% of users in North America, 30% in Europe and 10% in Asia, currently in us-east only. European customers complain about latency and two large German customers require EU data residency.</p>
<ul>
  <li>Latency: a dashboard load needs about 6 sequential round trips. From Frankfurt to Virginia at about 90 ms RTT that is 540 ms of network wait; from Frankfurt to eu-central at about 10 ms it is 60 ms.</li>
  <li>Design: add eu-central as a second active region. Each tenant gets a home region by contract (EU tenants live entirely in the EU, which satisfies residency). Tenant data is never written in two regions, so no conflicts. A small global control plane (tenant-to-region directory, billing) is replicated asynchronously and changes rarely.</li>
  <li>Disaster recovery: each region ships encrypted backups and an async replica to the other, giving warm standby with RPO of seconds for non-residency tenants; residency tenants fail over to a second EU region instead.</li>
  <li>Cost: compute grows roughly 1.4x (the EU region serves 30 to 40% of load, plus headroom). Replication of about 200 GB/day of changes at $0.02/GB is about $4/day, negligible next to the compute. The real cost is engineering time: a tenant router, per-region deploys, and making every background job region-aware.</li>
  <li>What they did not do: global active-active with multi-writer tables. With tenant-scoped data there was no need, and it would have imported conflict resolution into every feature.</li>
</ul>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not jump to multi-region unless the requirements call for it (global users with tight latency SLOs, regional DR, residency). When you do, say which mode (active-passive or active-active), how users are routed (GeoDNS or anycast), how data replicates (async with a stated RPO), and how write conflicts are avoided (home region per user or tenant). Mentioning cells or blast radius is a strong senior signal.</p>
</div>
`,
      takeaways: [
        "Go multi-region for latency, regional disaster recovery or data residency, and design for the specific reason.",
        "Active-passive is simpler but failover is a rarely exercised procedure; active-active gives fast failover and local latency at the price of conflict handling.",
        "GeoDNS is simple but failover is limited by DNS caching; anycast fails over in seconds via BGP.",
        "Async cross-region replication keeps writes fast but makes RPO equal to replication lag; synchronous replication costs a cross-region round trip per write.",
        "Avoid write conflicts by giving each user or tenant a home region; use LWW, CRDTs or global consensus only where needed.",
        "Cell-based architecture limits blast radius by splitting the whole stack into independent cells behind a thin router."
      ],
      quiz: [
        { q: "An active-active deployment uses DynamoDB global tables with last-writer-wins. Two regions update the same item's address within 100 ms. What happens?",
          options: ["Both updates are merged automatically", "One update is silently discarded based on timestamps", "The second write fails with a conflict error", "Both regions keep different values forever"],
          answer: 1,
          explain: "Last-writer-wins converges on one value by timestamp, dropping the other. It does not merge or reject, and replicas do converge." },
        { q: "Why does failover with GeoDNS often take several minutes even with a 60-second TTL?",
          options: ["DNS servers process updates in batches every 5 minutes", "BGP convergence is slow", "Health checks only run hourly", "Resolvers and clients may cache records longer than the TTL and existing connections persist"],
          answer: 3,
          explain: "Many clients and resolvers ignore or extend TTLs, and open connections keep flowing to the old IPs. BGP convergence applies to anycast, not DNS." },
        { q: "Three regions run active-active and must survive losing any one region at peak. What fraction of total peak load must each region be able to serve?",
          options: ["50%", "33%", "100%", "66%"],
          answer: 0,
          explain: "If one of three fails, the remaining two must carry 100%, so each needs 50% capacity: 1.5x total provisioning. With two regions each would need 100%." },
        { q: "What is the main benefit of a cell-based architecture compared with simply running more instances in each region?",
          options: ["It removes the need for a database", "It guarantees strong consistency", "Failures and bad deploys are contained to the subset of customers in one cell", "It eliminates cross-region data transfer"],
          answer: 2,
          explain: "Cells are independent full stacks for a subset of customers, which bounds the blast radius. They say nothing about consistency or transfer costs by themselves." }
      ],
      reading: [
        "Designing Data-Intensive Applications (Kleppmann), ch. 5: Replication, multi-leader section",
        "AWS Well-Architected: Reducing the Scope of Impact with Cell-Based Architecture",
        "AWS whitepaper: Disaster Recovery of Workloads on AWS",
        "Spanner: Google's Globally-Distributed Database (OSDI 2012)"
      ]
    }
  ]
});
