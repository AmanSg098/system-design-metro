window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "networking",
  order: 2,
  title: "Networking & APIs",
  tagline: "How bytes actually move between machines, from TCP and DNS up to HTTP, real-time channels and API styles, and what each choice costs you.",
  lessons: [
    {
      id: "net-tcp-udp",
      title: "TCP, UDP and the layers beneath your API",
      minutes: 15,
      level: "Beginner",
      summary: "IP addressing, ports, how TCP delivers a reliable stream (handshake, flow and congestion control, head-of-line blocking), what connections really cost, and when UDP is the better tool.",
      body: `
<p>Every API call, database query and cache lookup in a system design diagram is, underneath, a set of packets crossing a network that loses, delays, duplicates and reorders them. The transport protocol you pick decides who deals with that mess: TCP hides it behind a reliable byte stream (at the price of handshakes and stalls), UDP hands it to your application. Knowing what happens at this layer explains a surprising number of production mysteries: why the first request to a new region is slow, why a proxy runs out of ports, why a load balancer returns sporadic 502s, and why HTTP/3 moved to UDP.</p>

<h3>Layers: only as much of the model as you need</h3>
<p>The seven-layer OSI model is a teaching device; the internet actually runs on the simpler four-layer TCP/IP model. What matters in practice is knowing which layer a component operates at, because that determines what it can see and do. An L4 load balancer sees IP addresses and ports; an L7 load balancer parses HTTP and can route on paths, headers and cookies (see <em>Scaling the web tier</em> for load balancers in depth).</p>
<table>
<thead><tr><th>OSI layer</th><th>TCP/IP layer</th><th>Unit</th><th>Examples</th></tr></thead>
<tbody>
<tr><td>7 Application (+5, 6)</td><td>Application</td><td>Message</td><td>HTTP, DNS, gRPC, TLS, SMTP</td></tr>
<tr><td>4 Transport</td><td>Transport</td><td>Segment / datagram</td><td>TCP, UDP (QUIC runs on UDP)</td></tr>
<tr><td>3 Network</td><td>Internet</td><td>Packet</td><td>IPv4, IPv6, ICMP</td></tr>
<tr><td>2 Data link, 1 Physical</td><td>Link</td><td>Frame</td><td>Ethernet, Wi-Fi, fibre</td></tr>
</tbody>
</table>

<h3>IP addresses, ports and the 5-tuple</h3>
<p>An <strong>IPv4</strong> address is 32 bits (about 4.3 billion addresses, long exhausted); <strong>IPv6</strong> is 128 bits. Address blocks are written in CIDR notation: <code>10.0.0.0/16</code> means the first 16 bits are fixed, giving 65,536 addresses. Private ranges (<code>10.0.0.0/8</code>, <code>172.16.0.0/12</code>, <code>192.168.0.0/16</code>) are not routable on the internet, so machines inside a VPC reach the outside through NAT, which rewrites source addresses and ports.</p>
<p>A <strong>port</strong> is a 16-bit number (0 to 65535) that identifies a process on a host: 443 for HTTPS, 53 for DNS, 5432 for PostgreSQL, 6379 for Redis. A TCP connection is uniquely identified by its <strong>5-tuple</strong>: protocol, source IP, source port, destination IP, destination port. The client side picks its source port from an <em>ephemeral range</em>, which on Linux defaults to 32768 to 60999, roughly 28,000 ports. That number matters: one proxy IP can hold only about 28,000 simultaneous connections to a single backend IP and port. Busy reverse proxies and NAT gateways hit this ceiling, which is why they spread traffic across several source IPs or backend addresses.</p>

<h3>TCP: a reliable, ordered byte stream</h3>
<p>TCP gives each side the illusion of a pipe: bytes written on one end come out, in order and intact, on the other. It needs state on both ends to do that, and that state is established by the three-way handshake.</p>
<pre class="diagram">
  Client                                        Server (LISTEN)
    │  SYN  seq=x                                  │
    │ ───────────────────────────────────────────▶ │
    │                 SYN-ACK  seq=y, ack=x+1      │
    │ ◀─────────────────────────────────────────── │
    │  ACK  ack=y+1  (may carry the first data)    │
    │ ───────────────────────────────────────────▶ │
    │  ═══════════ ESTABLISHED: data flows ═══════ │
    │                                              │
    │  FIN ─────────▶   ◀───────── ACK, FIN        │
    │  ACK ─────────▶   closer sits in TIME_WAIT   │
</pre>
<p class="caption">The handshake costs one full round trip (RTT) before the client can send its request.</p>
<p>Once connected, TCP provides:</p>
<ul>
<li><strong>Reliability</strong>: every byte has a sequence number; the receiver acknowledges what it got; unacknowledged data is retransmitted after a timeout or after three duplicate ACKs (fast retransmit). Checksums catch corruption.</li>
<li><strong>Ordering</strong>: out-of-order segments are buffered until the gap is filled, then delivered in sequence.</li>
<li><strong>Flow control</strong>: the receiver advertises a <em>receive window</em>, the buffer space it has left, so a fast sender cannot overrun a slow reader.</li>
<li><strong>Congestion control</strong>: the sender keeps a <em>congestion window</em> to avoid overrunning the network itself. It starts small (<em>slow start</em>, typically 10 segments, about 14 KB), doubles every RTT while ACKs come back, and backs off when it sees loss. Linux defaults to the CUBIC algorithm; Google's BBR models bandwidth and RTT directly instead of reacting to loss.</li>
</ul>
<p>Two consequences matter for design. First, throughput on a single connection is bounded by window size divided by RTT: to fill a 1 Gbps link with a 100 ms RTT you need 12.5 MB in flight (the <em>bandwidth-delay product</em>), which is why long-haul transfers need large buffers or parallel streams. Second, new connections are slow because of slow start, not just the handshake.</p>

<div class="callout example">
<p><strong>Worked example:</strong> a client in London fetches a 1 MB JSON response from a server in New York, about 75 ms RTT away, over a brand-new HTTPS connection.</p>
<ul>
<li>TCP handshake: 1 RTT. TLS 1.3 handshake: 1 RTT. Request and first response bytes: 1 RTT. That is about 225 ms before the first byte arrives.</li>
<li>Slow start sends roughly 14 KB, then 28, 56, 112 KB and so on per round trip. After 6 round trips the total is about 880 KB, so a 1 MB body needs about 7 round trips of data (the first is the request round trip above), roughly 525 ms. Including the two handshake round trips, that is about 9 RTTs or 675 ms in total, assuming no loss.</li>
<li>On a warm, reused connection whose window has already grown, the same response takes roughly 1 to 2 RTTs: about 75 to 150 ms. Connection reuse is roughly a 4 to 9x latency win here, which is why CDNs and API gateways keep warm connections to origins.</li>
</ul>
</div>

<h4>Head-of-line blocking</h4>
<p>Because TCP delivers bytes strictly in order, one lost segment stalls everything behind it until the retransmission arrives, at least one extra RTT. If those later bytes belong to unrelated requests multiplexed over the same connection (as in HTTP/2), all of them wait. This is <strong>head-of-line (HOL) blocking</strong> at the transport layer, and on lossy mobile networks it can make one HTTP/2 connection slower than several HTTP/1.1 connections. QUIC removes it by tracking ordering per stream (covered in the HTTP lesson).</p>

<h3>What a connection really costs, and why you pool them</h3>
<ul>
<li><strong>Latency</strong>: 1 RTT for TCP plus 1 RTT for TLS 1.3 (2 for TLS 1.2), plus slow start.</li>
<li><strong>CPU</strong>: the TLS key exchange and certificate verification are the expensive part of a new connection.</li>
<li><strong>Memory and descriptors</strong>: each socket holds kernel buffers (kilobytes to megabytes) and a file descriptor; servers must raise the default limit (often 1024) to hold many connections.</li>
<li><strong>TIME_WAIT</strong>: the side that closes first keeps the 5-tuple reserved for about 60 seconds on Linux. A client opening and closing 1,000 connections per second to one backend parks around 60,000 sockets in TIME_WAIT and exhausts its ephemeral ports.</li>
</ul>
<p>The fix is to stop paying these costs per request. <strong>HTTP keep-alive</strong> (default since HTTP/1.1) keeps the connection open for subsequent requests, and a <strong>connection pool</strong> keeps a set of warm connections ready for reuse. Do not confuse this with <em>TCP keepalive</em>, a kernel feature that sends probes on idle connections (Linux waits 2 hours by default) to detect dead peers.</p>
<pre><code data-lang="go">// One shared client per process, so TCP and TLS connections are reused.
// Creating a new http.Client per request defeats pooling entirely.
var client = &amp;http.Client{
    Timeout: 2 * time.Second, // always bound the whole request
    Transport: &amp;http.Transport{
        MaxIdleConns:        500,
        MaxIdleConnsPerHost: 100, // default is 2: far too low for service calls
        IdleConnTimeout:     50 * time.Second,
    },
}
</code></pre>
<div class="callout warn">
<p><strong>Pitfall:</strong> mismatched idle timeouts cause intermittent 502s. A load balancer keeps idle connections to backends open (AWS ALB defaults to 60 seconds). If the backend closes idle connections sooner (Node.js historically defaulted to 5 seconds), the balancer occasionally sends a request on a socket the server has just closed and gets a reset. Rule: the server's keep-alive timeout must be longer than the proxy's idle timeout.</p>
</div>

<h3>UDP: datagrams with no promises</h3>
<p>UDP adds almost nothing to IP: ports, a length and a checksum in an 8-byte header (TCP's is at least 20 bytes). There is no handshake, no ordering, no retransmission, no flow or congestion control. Each datagram arrives once, or not at all, possibly out of order. That sounds worse, but it is exactly right when <em>late data is useless</em> or when the application wants to own reliability itself:</p>
<ul>
<li><strong>Voice and video calls</strong>: a packet of audio that arrives 300 ms late is worthless; better to conceal the gap and move on. WebRTC carries media over RTP on UDP.</li>
<li><strong>Multiplayer games</strong>: servers send world-state snapshots 20 to 60 times a second; the newest snapshot supersedes a lost one, so retransmitting old state would only add lag.</li>
<li><strong>DNS</strong>: a query and answer usually fit in single packets; the client simply retries after a timeout, avoiding a handshake that would double lookup latency.</li>
<li><strong>QUIC</strong> (HTTP/3): builds its own reliability, per-stream ordering, congestion control and TLS 1.3 encryption in user space on top of UDP, which lets it evolve without waiting for operating system kernels and middleboxes to change.</li>
<li><strong>Telemetry</strong>: StatsD-style metrics are fire-and-forget; losing 0.1 percent of samples is acceptable.</li>
</ul>
<p>The responsibility shifts to you: a UDP application must handle loss, reordering, duplication and packet sizes (keep datagrams under about 1,200 bytes to avoid fragmentation), and should implement some congestion control so it does not flood the network. Some corporate firewalls block UDP entirely, so UDP-based products usually keep a TCP fallback.</p>

<h3>TCP vs UDP at a glance</h3>
<table>
<thead><tr><th>Property</th><th>TCP</th><th>UDP</th></tr></thead>
<tbody>
<tr><td>Connection setup</td><td>3-way handshake (1 RTT)</td><td>None</td></tr>
<tr><td>Delivery</td><td>Reliable, ordered byte stream</td><td>Best-effort, unordered datagrams</td></tr>
<tr><td>Flow and congestion control</td><td>Built in</td><td>Application's job</td></tr>
<tr><td>Header overhead</td><td>20 to 60 bytes</td><td>8 bytes</td></tr>
<tr><td>Head-of-line blocking</td><td>Yes, across the whole connection</td><td>No (app decides)</td></tr>
<tr><td>Typical uses</td><td>HTTP/1.1, HTTP/2, databases, gRPC, SSH</td><td>DNS, VoIP, video calls, games, QUIC</td></tr>
</tbody>
</table>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you choose a protocol, say why in terms of data semantics: "chat messages must not be lost or reordered, so TCP via WebSockets; live location pings are superseded every few seconds, so a lost one does not matter." Mentioning connection reuse and the RTT cost of new connections when you discuss cross-region calls signals real production experience.</p>
</div>
`,
      takeaways: [
        "Know which layer a component works at: L4 devices see IPs and ports, L7 devices understand HTTP.",
        "A TCP connection costs a handshake RTT, a TLS RTT, slow start, kernel memory and TIME_WAIT on close, so reuse connections with keep-alive and pools.",
        "TCP flow control protects the receiver and congestion control protects the network; single-connection throughput is limited by window size divided by RTT.",
        "TCP head-of-line blocking means one lost segment stalls every stream multiplexed on that connection; QUIC fixes this per stream.",
        "Use UDP when late data is useless or the application wants to own reliability: media, games, DNS and QUIC.",
        "Ephemeral ports (about 28,000 by default on Linux) and mismatched idle timeouts are common real-world connection failures."
      ],
      quiz: [
        {
          q: "A service creates a new HTTP client, and therefore a new TCP and TLS connection, for every call to a dependency 80 ms away. What is the most direct improvement?",
          options: ["Switch the dependency call to UDP", "Reuse connections through a shared client with a connection pool", "Increase the TCP receive window", "Lower the TCP keepalive probe interval"],
          answer: 1,
          explain: "Each new connection pays the TCP and TLS handshakes (about 2 RTTs, 160 ms here) plus slow start. A shared pooled client pays that once. Keepalive probes only detect dead peers and do not reduce per-request setup."
        },
        {
          q: "Why can a single lost packet slow down every request on an HTTP/2 connection?",
          options: ["HTTP/2 compresses headers with HPACK", "TCP delivers bytes strictly in order, so later bytes wait for the retransmission", "UDP has no congestion control", "The server must re-run the TLS handshake"],
          answer: 1,
          explain: "HTTP/2 multiplexes many streams onto one TCP connection, and TCP will not deliver bytes past a gap. This transport-level head-of-line blocking is what QUIC removes by ordering per stream."
        },
        {
          q: "Which workload is the best fit for plain UDP?",
          options: ["Transferring a database backup between regions", "Submitting a payment", "Sending game world-state snapshots 30 times per second", "Uploading a profile photo"],
          answer: 2,
          explain: "Each snapshot supersedes the previous one, so retransmitting a lost one only adds lag. The other workloads need every byte delivered in order, which TCP already provides."
        },
        {
          q: "A load balancer with a 60 second idle timeout fronts Node.js servers whose keep-alive timeout is 5 seconds. What symptom is most likely?",
          options: ["Occasional 502 errors when the balancer reuses a connection the server already closed", "Steadily growing memory on the balancer", "DNS resolution failures", "Requests being served out of order"],
          answer: 0,
          explain: "The balancer believes the idle connection is still usable for up to 60 seconds, but the server closed it after 5. Requests sent on such a socket get a reset and surface as 502s. Make the server timeout longer than the proxy's."
        }
      ],
      reading: [
        "High Performance Browser Networking (Ilya Grigorik), ch. 1 to 3",
        "Computer Networking: A Top-Down Approach (Kurose and Ross), ch. 3",
        "RFC 9293: Transmission Control Protocol"
      ]
    },
    {
      id: "net-dns",
      title: "DNS: the internet's distributed phone book",
      minutes: 14,
      level: "Beginner",
      summary: "How a name becomes an IP address, the record types you will actually use, how TTLs and caching shape every change you make, and how DNS is used for load balancing, geo-routing and failover.",
      body: `
<p>Before a client can open a TCP connection to <code>api.example.com</code> it needs an IP address, and the Domain Name System supplies it. DNS is one of the largest distributed databases in existence: hierarchical, heavily cached and eventually consistent. It is also the first hop of every request in your design and a frequent root cause of outages, from migrations where old IPs linger for a day to provider failures that take down thousands of sites at once. Understanding how resolution and caching work tells you how fast you can move traffic and what you can safely do with DNS.</p>

<h3>The hierarchy and the resolution walk</h3>
<p>Names are read right to left: the root (an implicit trailing dot), then a top-level domain such as <code>com</code>, then <code>example.com</code>, then <code>api.example.com</code>. Each level <em>delegates</em> authority for the next level down to a set of name servers. Four kinds of participants take part in a lookup:</p>
<ul>
<li><strong>Stub resolver</strong>: the small library in your OS (called through <code>getaddrinfo</code>). It does no real work; it asks one configured resolver and caches the answer.</li>
<li><strong>Recursive resolver</strong>: run by your ISP, your cloud VPC, or a public service such as 8.8.8.8 or 1.1.1.1. It chases referrals on your behalf and caches everything it learns.</li>
<li><strong>Root and TLD servers</strong>: they do not know the answer; they only refer the resolver to the next level. There are 13 root server identities (a to m), each served by many anycast instances worldwide.</li>
<li><strong>Authoritative servers</strong>: hold the actual records for a zone, for example Route 53, Cloudflare DNS or your own BIND servers.</li>
</ul>
<pre class="diagram">
 ┌──────────┐ 1 api.example.com?  ┌────────────────────┐
 │  Stub    │ ──────────────────▶ │ Recursive resolver │
 │ resolver │ ◀────────────────── │  (cache first)     │
 └──────────┘ 8 A 203.0.113.10    └─────────┬──────────┘
   (OS,            TTL 300                  │
   browser)                                 │ 2 ask root
                   ┌────────────────┐       │
                   │ Root server    │ ◀─────┤ 3 "ask .com servers"
                   └────────────────┘       │
                   ┌────────────────┐       │ 4 ask .com
                   │ .com TLD       │ ◀─────┤ 5 "ask ns1.example.com"
                   └────────────────┘       │
                   ┌────────────────┐       │ 6 ask authoritative
                   │ Authoritative  │ ◀─────┘ 7 "A 203.0.113.10"
                   │ ns1.example.com│
                   └────────────────┘
</pre>
<p class="caption">A cold lookup: the recursive resolver walks root, TLD and authoritative servers, then caches each answer for its TTL.</p>
<p>A fully cold lookup can take 100 to 300 ms, but it is rare: resolvers cache the root and TLD referrals for days, and popular names are almost always cached, so a typical lookup is answered in a few milliseconds from the resolver or instantly from the OS or browser cache. Queries normally use UDP port 53 and fall back to TCP when a response is too large to fit in a single datagram. DNS over HTTPS (DoH) and DNS over TLS (DoT) encrypt the stub-to-resolver hop for privacy.</p>

<h3>Record types you will actually use</h3>
<table>
<thead><tr><th>Type</th><th>Maps</th><th>Example and use</th></tr></thead>
<tbody>
<tr><td>A</td><td>Name to IPv4 address</td><td><code>api.example.com A 203.0.113.10</code>; several A records give simple round-robin</td></tr>
<tr><td>AAAA</td><td>Name to IPv6 address</td><td>Same as A for IPv6; dual-stack clients query both</td></tr>
<tr><td>CNAME</td><td>Name to another name (alias)</td><td><code>www CNAME shop.cdn-provider.net</code>; lets a CDN or SaaS change IPs without you. Not allowed at the zone apex</td></tr>
<tr><td>MX</td><td>Domain to mail servers, with priority</td><td><code>example.com MX 10 mx1.mail.example.com</code></td></tr>
<tr><td>TXT</td><td>Name to arbitrary text</td><td>Domain ownership proofs, SPF, DKIM and DMARC email policies</td></tr>
<tr><td>NS</td><td>Zone to its authoritative servers</td><td>The delegation glue that makes the hierarchy work</td></tr>
<tr><td>SRV</td><td>Service to host, port, priority, weight</td><td><code>_sip._tcp.example.com SRV 10 60 5060 sip1.example.com</code>; used by some service discovery systems</td></tr>
</tbody>
</table>
<p>Because a CNAME cannot sit at the apex (<code>example.com</code> itself, which must also carry NS and SOA records), DNS providers offer proprietary <em>ALIAS</em>, <em>ANAME</em> or <em>CNAME flattening</em> records that resolve the target server-side and return A records.</p>

<h3>TTLs and caching: DNS is eventually consistent</h3>
<p>Every record carries a <strong>TTL</strong> (time to live) in seconds that tells caches how long they may reuse it. Caches exist at several layers: browser, OS, the recursive resolver, and sometimes inside the application runtime. When you change a record, clients keep using the old value until their cached copy expires, so <em>the TTL is your worst-case propagation delay</em>, and some resolvers and clients stretch it further by enforcing minimum TTLs or caching longer than told.</p>
<p>The trade-off is simple: a long TTL (1 to 24 hours) means fewer queries, lower latency and resilience if your DNS provider is briefly unreachable; a short TTL (30 to 60 seconds) means faster changes and failover but more query load and more cache misses. Stable records like MX can use hours; records you may need to move in an emergency should use 60 to 300 seconds.</p>

<div class="callout example">
<p><strong>Worked example:</strong> migrating <code>api.example.com</code> from an old data centre to a cloud load balancer. The record currently has a TTL of 86400 (one day).</p>
<ul>
<li><strong>T minus 48 h</strong>: lower the TTL to 60. Caches that fetched the record just before this change may hold the old 86400-second copy for up to a full day, so you must wait at least one old TTL before the lower value is everywhere.</li>
<li><strong>T</strong>: change the A record (or CNAME) to the new endpoint. Within about 60 seconds most traffic moves; a long tail of clients that ignore TTLs trickles in for hours.</li>
<li><strong>T plus 24 to 72 h</strong>: keep the old servers running and monitor their traffic until it is near zero, then decommission them and raise the TTL back to 300 or 3600.</li>
</ul>
<p>Teams that skip the first step change the record and discover that a day's worth of clients still hit the old IP.</p>
</div>

<h3>DNS for traffic management</h3>
<h4>Round-robin load balancing</h4>
<p>Publishing several A records for one name spreads clients across servers, since resolvers rotate the order. It is cheap but crude: DNS has no idea about server health or load, clients cache one answer and stick with it, and a large resolver (a mobile carrier, say) can send millions of users to the same IP. In practice DNS chooses a region or a load balancer, and a real load balancer then distributes requests.</p>
<h4>GeoDNS and latency-based routing</h4>
<p>Managed DNS services can return different answers depending on who is asking. <em>Geolocation routing</em> maps the resolver's location to a region (EU users to Frankfurt, often for data residency), while <em>latency-based routing</em> picks the region with the lowest measured latency from that network. <em>Weighted routing</em> splits traffic by percentage, useful for gradual migrations. A limitation: the authoritative server sees the recursive resolver's IP, not the user's; the EDNS Client Subnet extension passes a truncated client subnet to improve accuracy. Anycast, where many sites advertise the same IP and BGP routes users to the nearest one, is the complementary network-level technique used by CDNs and DNS providers themselves (see <em>Scaling the web tier</em> for CDNs and multi-region routing).</p>
<h4>Health-checked failover</h4>
<p>The DNS provider probes your endpoints and removes or swaps records when one fails. Worst-case failover time is roughly detection time plus TTL: with a check every 10 seconds, 3 consecutive failures required and a 60-second TTL, users typically move within about 90 seconds, with a tail of clients that cache longer. That is fine for regional disaster recovery but too slow for instance-level failures, which belong to load balancers.</p>

<h3>Inspecting DNS with dig</h3>
<pre><code data-lang="bash">$ dig +noall +answer www.example.com A
www.example.com.        300   IN  CNAME  shop.cdn-provider.net.
shop.cdn-provider.net.   20   IN  A      198.51.100.7
shop.cdn-provider.net.   20   IN  A      198.51.100.8

# Ask a specific resolver, or the authoritative server directly
$ dig @1.1.1.1 api.example.com
$ dig @ns1.example.com api.example.com   # bypasses caches

# Follow the delegation chain from the root, like a resolver does
$ dig +trace api.example.com
</code></pre>
<p>The second column is the remaining TTL in that cache; it counts down on repeated queries. Querying the authoritative server directly shows what the world <em>will</em> see once caches expire.</p>

<div class="callout warn">
<p><strong>Pitfalls:</strong></p>
<ul>
<li><strong>Negative caching</strong>: an NXDOMAIN (name does not exist) answer is cached too, for a duration set by the zone's SOA record, often minutes to hours. If a deploy script queries a hostname before the record is created, resolvers may keep answering "does not exist" after you create it.</li>
<li><strong>Runtime caches</strong>: some runtimes and connection pools resolve once at startup and never again. Long-lived connections and pools keep talking to old IPs regardless of TTL; recycle connections periodically when endpoints can move.</li>
<li><strong>DNS as a single point of failure</strong>: the 2016 attack on the provider Dyn made many large sites unreachable even though their servers were healthy. Critical domains can use two authoritative providers.</li>
<li><strong>Using DNS for fast failover</strong>: it cannot react in seconds; put a load balancer or anycast in front for that.</li>
</ul>
</div>

<div class="callout tip">
<p><strong>Interview tip:</strong> in the request walk-through of any design, DNS is step one: "the client resolves the name; GeoDNS returns the nearest region's load balancer." If asked how you would shift traffic away from a failing region, mention TTL-bounded propagation and that you would pre-lower TTLs or rely on anycast or a global load balancer for faster moves.</p>
</div>
`,
      takeaways: [
        "Resolution goes stub resolver, recursive resolver, root, TLD, authoritative, with caching at every step, so most lookups take milliseconds.",
        "The TTL is your worst-case propagation delay; lower it at least one old TTL before any planned change.",
        "DNS round-robin and GeoDNS pick a region or load balancer; they are too coarse and slow for per-request balancing or instance failover.",
        "Health-checked DNS failover takes roughly detection time plus TTL, typically a minute or more.",
        "Negative answers are cached too, and some runtimes and connection pools ignore TTLs entirely.",
        "CNAMEs alias one name to another but cannot sit at the zone apex; providers offer ALIAS or flattening instead."
      ],
      quiz: [
        {
          q: "A record has a TTL of 86400 seconds. You lower it to 60 and immediately point it at a new IP. What happens?",
          options: ["All clients move within 60 seconds", "Resolvers that cached the old record may keep using the old IP for up to a day", "The change is rejected until the old TTL expires", "Only IPv6 clients see the new IP"],
          answer: 1,
          explain: "Caches hold whatever TTL they received. Copies fetched before the change carry the 86400-second TTL, so the lowered TTL only helps after those expire. Lower the TTL first, wait one old TTL, then change the record."
        },
        {
          q: "Which server actually holds the A record for api.example.com?",
          options: ["The root server", "The .com TLD server", "The recursive resolver", "The authoritative name server for example.com"],
          answer: 3,
          explain: "Root and TLD servers only refer the resolver downward; the recursive resolver only caches. The authoritative server for the zone holds the record itself."
        },
        {
          q: "Why is DNS round-robin alone a poor load balancer?",
          options: ["It only works over TCP", "It cannot return more than one IP", "It ignores server health and clients cache a single answer, so load is uneven", "It requires a CNAME at the apex"],
          answer: 2,
          explain: "DNS has no view of health or load, answers are cached for the TTL, and a large resolver can send many users to the same IP. It is fine for choosing a region; a load balancer should do per-request distribution."
        },
        {
          q: "With health checks every 10 seconds, 3 failures needed to mark an endpoint down, and a 60 second TTL, roughly how long until most users are moved off a failed region?",
          options: ["About 1 second", "About 90 seconds", "About 24 hours", "It never happens automatically"],
          answer: 1,
          explain: "Detection takes about 30 seconds and cached answers can live for another 60, so roughly 90 seconds, plus a tail of clients that cache longer. That is why DNS failover suits regional disasters, not instance failures."
        }
      ],
      reading: [
        "RFC 1034: Domain Names, Concepts and Facilities",
        "DNS and BIND (Liu and Albitz), ch. 2 and 3",
        "RFC 2308: Negative Caching of DNS Queries"
      ]
    },
    {
      id: "net-http",
      title: "HTTP from 1.1 to 3, TLS and cookies",
      minutes: 17,
      level: "Intermediate",
      summary: "The anatomy of HTTP requests and responses, method semantics, status codes, the caching and negotiation headers that matter, how HTTP/2 and HTTP/3 fix HTTP/1.1's limits, what TLS 1.3 costs, and how cookies work.",
      body: `
<p>HTTP is the lingua franca of system design: browsers, mobile apps, public APIs, service-to-service calls, CDNs and webhooks all speak it. It is deceptively simple on the surface, a request and a response, but its semantics (which methods are safe to retry, which responses may be cached and for how long) and its wire versions (how many requests can share one connection) directly decide your latency, your bandwidth bill and how safely clients and proxies can retry. This lesson covers the parts that change design decisions.</p>

<h3>Anatomy of a request and a response</h3>
<p>A request has a method, a target path, a protocol version, headers and an optional body. A response has a status code, headers and an optional body. In HTTP/1.1 this is literally text on the wire; HTTP/2 and HTTP/3 encode the same semantics in binary frames.</p>
<pre><code data-lang="http">GET /api/products/42 HTTP/1.1
Host: shop.example.com
Accept: application/json
Accept-Encoding: gzip, br
If-None-Match: "v7-a1b2c3"
Authorization: Bearer eyJhbGciOiJFUzI1NiJ9...

HTTP/1.1 200 OK
Content-Type: application/json; charset=utf-8
Content-Encoding: br
Cache-Control: public, max-age=60, stale-while-revalidate=30
ETag: "v8-d4e5f6"
Vary: Accept-Encoding

{"id": 42, "name": "Desk lamp", "price_cents": 3499}
</code></pre>

<h3>Methods: safety and idempotency decide what can be retried</h3>
<p>A <strong>safe</strong> method does not change server state, so crawlers, prefetchers and caches may call it freely. An <strong>idempotent</strong> method has the same effect whether it is applied once or many times, so a client, proxy or service mesh may retry it after a timeout without fear of double effects. This is the property that matters most in distributed systems, because a timeout tells you nothing about whether the server acted.</p>
<table>
<thead><tr><th>Method</th><th>Typical use</th><th>Safe</th><th>Idempotent</th><th>Cacheable</th></tr></thead>
<tbody>
<tr><td>GET</td><td>Read a resource</td><td>Yes</td><td>Yes</td><td>Yes</td></tr>
<tr><td>HEAD</td><td>Headers only (size, freshness)</td><td>Yes</td><td>Yes</td><td>Yes</td></tr>
<tr><td>OPTIONS</td><td>Capabilities, CORS preflight</td><td>Yes</td><td>Yes</td><td>No</td></tr>
<tr><td>PUT</td><td>Create or fully replace at a known URL</td><td>No</td><td>Yes</td><td>No</td></tr>
<tr><td>DELETE</td><td>Remove a resource</td><td>No</td><td>Yes</td><td>No</td></tr>
<tr><td>POST</td><td>Create in a collection, trigger an action</td><td>No</td><td>No</td><td>Rarely</td></tr>
<tr><td>PATCH</td><td>Partial update</td><td>No</td><td>Not guaranteed</td><td>No</td></tr>
</tbody>
</table>
<p>Idempotency is a promise the <em>server</em> must keep: a GET handler that increments a counter breaks it. Idempotency is about the effect on server state, not the response: a repeated DELETE may return 404 the second time and is still idempotent, so clients that retry should treat that 404 as success. POST is the dangerous one; the REST lesson shows how idempotency keys make it safely retryable (and <em>Distributed systems fundamentals</em> covers idempotency in depth).</p>

<h3>Status codes worth knowing precisely</h3>
<table>
<thead><tr><th>Class</th><th>Meaning</th><th>Codes you will use</th></tr></thead>
<tbody>
<tr><td>2xx</td><td>Success</td><td>200 OK, 201 Created (with Location), 202 Accepted (async work queued), 204 No Content</td></tr>
<tr><td>3xx</td><td>Redirection or cache</td><td>301 and 308 permanent, 302 and 307 temporary (307/308 keep the method), 304 Not Modified</td></tr>
<tr><td>4xx</td><td>Client error, do not retry unchanged</td><td>400 bad input, 401 not authenticated, 403 not allowed, 404, 409 conflict, 412 precondition failed, 422 validation, 429 rate limited</td></tr>
<tr><td>5xx</td><td>Server error, may retry with backoff</td><td>500 bug, 502 bad upstream response, 503 overloaded or down, 504 upstream timeout</td></tr>
</tbody>
</table>
<p>The 4xx versus 5xx split is a contract: clients and gateways may retry 5xx with backoff, but only for idempotent requests (or POSTs protected by an idempotency key), and 429 after <code>Retry-After</code>; they should not retry other 4xx unchanged. Returning 500 for validation errors causes pointless retry storms; returning 200 with an error in the body hides failures from every proxy, dashboard and alert.</p>

<h3>Headers that matter: caching and content negotiation</h3>
<h4>Cache-Control</h4>
<ul>
<li><code>max-age=60</code>: any cache may reuse the response for 60 seconds. <code>s-maxage</code> overrides it for shared caches such as CDNs.</li>
<li><code>public</code> versus <code>private</code>: whether shared caches may store it. Anything personalised must be <code>private</code>, or a CDN may serve one user's data to another.</li>
<li><code>no-cache</code> means "store, but revalidate before every use"; <code>no-store</code> means "never store". They are often confused.</li>
<li><code>immutable</code> with a long max-age suits fingerprinted assets like <code>app.3f9a1c.js</code>: the URL changes whenever the content does.</li>
<li><code>stale-while-revalidate=30</code> lets a cache serve a slightly stale copy while it refreshes in the background, hiding origin latency.</li>
</ul>
<h4>Validators: ETag and conditional requests</h4>
<p>An <code>ETag</code> is an opaque version identifier for a representation. When a cached copy expires, the client sends <code>If-None-Match</code> with the old ETag; if nothing changed, the server replies <strong>304 Not Modified</strong> with no body. <code>Last-Modified</code> and <code>If-Modified-Since</code> do the same with timestamps. ETags also enable optimistic concurrency on writes: <code>If-Match</code> on a PUT returns 412 if someone else changed the resource first.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a mobile app refreshes a 250 KB product catalogue every 5 minutes, and 1 million devices are active. Without validation that is 1,000,000 x 250 KB every 300 s, about 830 MB/s or roughly 6.7 Gbps of egress. The catalogue actually changes a few times a day, so with ETags almost every refresh is a 304 of a few hundred bytes: about 1 MB/s. A single header pair cuts bandwidth by around 800x, and the server can answer 304s from a cached version hash without touching the database.</p>
</div>
<h4>Content negotiation</h4>
<p>Clients state preferences with <code>Accept</code> (media type), <code>Accept-Encoding</code> (gzip, br) and <code>Accept-Language</code>; the server answers with <code>Content-Type</code>, <code>Content-Encoding</code> and so on. The server must also send <code>Vary</code> naming the request headers that influenced the response, so caches store separate variants. Brotli or gzip typically shrinks JSON and HTML by 70 to 90 percent.</p>

<h3>HTTP/1.1 vs HTTP/2 vs HTTP/3</h3>
<pre class="diagram">
 HTTP/1.1  one request at a time per connection
   conn1: [req A]──[resp A]──[req D]──[resp D]
   conn2: [req B]──[resp B]──[req E]──[resp E]   browsers open
   conn3: [req C]──[resp C]──[req F]──[resp F]   about 6 per host

 HTTP/2    many streams interleaved on ONE TCP connection
   conn:  [A1][B1][C1][A2][D1][B2][C2]...
          a lost TCP segment stalls every stream (TCP HOL)

 HTTP/3    streams on QUIC over UDP
   conn:  [A1][B1][C1][A2][D1][B2][C2]...
          a lost packet stalls only the stream it belongs to
</pre>
<p class="caption">HTTP/2 multiplexes over TCP; HTTP/3 keeps multiplexing but moves loss recovery per stream.</p>
<p><strong>HTTP/1.1</strong> sends one request per connection at a time (pipelining exists but is broken in practice), so a response blocks the next request. Browsers compensate with about 6 parallel connections per host, and sites used to compensate with domain sharding, sprite sheets and file bundling.</p>
<p><strong>HTTP/2</strong> keeps the same methods, headers and status codes but uses a binary framing layer. Each request/response is a <em>stream</em>, and frames from many streams interleave on one TCP connection, so a page's 80 assets can all be in flight at once over a single handshake. <strong>HPACK</strong> compresses headers with a static table of common headers, a per-connection dynamic table of previously sent ones and Huffman coding; repeated headers like cookies, user agents and auth tokens shrink to a few bytes, often cutting header overhead by 80 percent or more. Server push was part of the spec but has been abandoned by browsers. Its weakness is TCP head-of-line blocking: on a lossy network, one lost segment stalls all streams.</p>
<p><strong>HTTP/3</strong> runs on <strong>QUIC</strong>, a transport built on UDP. QUIC tracks ordering per stream, so loss on one stream does not block others; merges the transport and TLS 1.3 handshakes into a single round trip (zero on resumption); and identifies connections by a connection ID rather than the 5-tuple, so a phone switching from Wi-Fi to cellular keeps its connection. Header compression becomes QPACK. Browsers and major CDNs support it, with fallback to HTTP/2 when UDP is blocked. Inside a data centre, where loss is rare and connections are long-lived, HTTP/2 remains the norm (gRPC is built on it).</p>

<h3>TLS 1.3: what the handshake costs</h3>
<pre class="diagram">
 Client                                             Server
   │ ClientHello: ciphers, key share, SNI              │
   │ ────────────────────────────────────────────────▶ │
   │   ServerHello: key share, then encrypted:         │
   │   certificate, signature, Finished                │
   │ ◀──────────────────────────────────────────────── │
   │ Finished + first HTTP request (encrypted)         │
   │ ────────────────────────────────────────────────▶ │
</pre>
<p class="caption">TLS 1.3 needs one round trip after TCP (TLS 1.2 needed two); resumption with 0-RTT can send data immediately.</p>
<p>TLS gives confidentiality, integrity and server authentication via certificates. TLS 1.3 sends the client's key share in its first message, so the handshake completes in one RTT on top of TCP's one. Resumed sessions can use <strong>0-RTT</strong> early data, but that data can be replayed by an attacker, so servers should accept it only for idempotent requests. The CPU cost is in the asymmetric key exchange and certificate signature, modest per handshake but significant at tens of thousands of new connections per second, which is another reason to reuse connections and to terminate TLS at load balancers or the CDN edge (see <em>Scaling the web tier</em>) and the reason session resumption exists. Certificate management, mTLS between services and cipher choices belong to the <em>Security</em> module.</p>

<h3>Cookies: state on a stateless protocol</h3>
<p>HTTP itself is stateless; cookies add state. The server sends <code>Set-Cookie: sid=8f3a...; Path=/; Max-Age=86400; Secure; HttpOnly; SameSite=Lax</code> and the browser returns <code>Cookie: sid=8f3a...</code> on every matching request. The attributes are security controls: <code>Secure</code> (HTTPS only), <code>HttpOnly</code> (invisible to JavaScript, which limits session theft via XSS), <code>SameSite</code> (limits cross-site sending, an important CSRF defence, usually alongside anti-CSRF tokens) and <code>Domain</code>/<code>Path</code> scope.</p>
<p>Design consequences: a cookie either holds a session ID that points to server-side state (often in Redis, which keeps web servers stateless) or a signed token carrying the state itself. Browsers allow about 4 KB per cookie, and every cookie is sent with every request to the domain, including image requests, so cookie bloat costs real upload bandwidth on mobile. Responses that vary by cookie or set cookies are generally not cacheable by shared caches, which is why static assets are served from a cookie-free CDN domain.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you add a CDN or cache to a design, say which responses are cacheable and how: "product pages are public with a 60 second max-age and stale-while-revalidate; the cart is private, no-store." When you add retries, say which calls are idempotent. These two sentences show you understand HTTP semantics, not just the boxes.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> marking an authenticated API response <code>public</code>, or forgetting <code>Vary</code>, can make a CDN serve one user's account data to others. Default API responses to <code>private</code> or <code>no-store</code> and opt in to shared caching deliberately.</p>
</div>
`,
      takeaways: [
        "Safe methods change nothing; idempotent methods can be retried safely; POST is neither, which is why it needs extra care.",
        "Use status codes as a contract: 4xx means fix the request; 5xx and 429 may be retried with backoff, but 5xx only for idempotent requests.",
        "Cache-Control decides who may cache and for how long; ETags with If-None-Match turn repeat downloads into tiny 304 responses.",
        "HTTP/2 multiplexes streams over one TCP connection with HPACK header compression but still suffers TCP head-of-line blocking.",
        "HTTP/3 runs on QUIC over UDP: per-stream loss recovery, a combined 1-RTT handshake and connection migration.",
        "TLS 1.3 adds one RTT to a new connection; reuse connections, resume sessions and terminate TLS at the edge."
      ],
      quiz: [
        {
          q: "A client times out waiting for a response. Which request can it safely retry without any extra mechanism?",
          options: ["POST /orders", "PUT /users/7/avatar with the full new avatar", "POST /payments/charge", "PATCH /accounts/9 with an increment operation"],
          answer: 1,
          explain: "PUT replaces the resource with the same representation every time, so repeating it has the same effect. The POSTs and an increment-style PATCH can apply twice; they need idempotency keys."
        },
        {
          q: "What does Cache-Control: no-cache mean?",
          options: ["The response must never be stored anywhere", "Only browsers may store it, not CDNs", "Caches may store it but must revalidate with the origin before each use", "The response is valid forever"],
          answer: 2,
          explain: "no-cache allows storage but forces revalidation, often answered cheaply with a 304. no-store is the directive that forbids storing; private is the one that excludes shared caches."
        },
        {
          q: "What is the main problem HTTP/3 solves that HTTP/2 cannot?",
          options: ["Header compression", "Multiplexing many requests on one connection", "Encrypting traffic", "Head-of-line blocking caused by TCP packet loss"],
          answer: 3,
          explain: "HTTP/2 already multiplexes and compresses headers, and both use TLS. But HTTP/2 runs on TCP, where a lost segment blocks all streams. QUIC recovers loss per stream."
        },
        {
          q: "Why should servers accept TLS 1.3 0-RTT early data only for idempotent requests?",
          options: ["Early data can be replayed by an attacker", "Early data is not encrypted", "Early data is limited to 16 bytes", "Early data disables certificate verification"],
          answer: 0,
          explain: "0-RTT data is encrypted, but it is not protected against replay, so an attacker could resend a captured request. Replaying a GET is harmless; replaying a payment is not."
        },
        {
          q: "A mobile app downloads an unchanged 250 KB file every 5 minutes. What is the cheapest fix?",
          options: ["Switch to HTTP/3", "Send an ETag and have the client revalidate with If-None-Match", "Gzip the file", "Move the file to a database"],
          answer: 1,
          explain: "Conditional requests return 304 with no body when nothing changed, cutting each refresh to a few hundred bytes. Compression would still resend the whole compressed file every time."
        }
      ],
      reading: [
        "High Performance Browser Networking (Ilya Grigorik), ch. 4 (TLS) and ch. 9 to 12 (HTTP)",
        "RFC 9110: HTTP Semantics",
        "RFC 9111: HTTP Caching",
        "RFC 9000: QUIC"
      ]
    },
    {
      id: "net-realtime",
      title: "Real-time communication: polling, SSE, WebSockets and webhooks",
      minutes: 18,
      level: "Intermediate",
      summary: "How servers push data to clients and to other servers, the trade-offs between short polling, long polling, Server-Sent Events, WebSockets and webhooks, and how to scale millions of persistent connections.",
      body: `
<p>Plain HTTP is client-initiated: the server can only speak when asked. Yet chat messages, live scores, ride locations, stock tickers, collaborative cursors and payment notifications all need the server to tell someone something <em>now</em>. There are five common techniques, and they differ in latency, overhead, direction and, above all, how hard they are to operate at scale. Choosing well, and knowing how to run millions of open connections, is a staple of chat, notification and live-update designs.</p>

<h3>The five techniques</h3>
<pre class="diagram">
 SHORT POLLING        Client              Server
                      │── GET /msgs ──────▶│  "nothing"
                      │── GET /msgs ──────▶│  "nothing"   every N s
                      │── GET /msgs ──────▶│  "1 new"

 LONG POLLING         │── GET /msgs ──────▶│  held open...
                      │◀───────── "1 new" ─│  event arrives
                      │── GET /msgs ──────▶│  re-request at once

 SERVER-SENT EVENTS   │── GET /stream ────▶│
                      │◀─ event ─ event ───│  one long response,
                      │◀─ event ───────────│  server → client only

 WEBSOCKET            │── GET + Upgrade ──▶│
                      │◀─ 101 Switching ───│
                      │◀═══ both ways ════▶│

 WEBHOOK              Provider            Your server
                      │── POST /hooks ────▶│  on each event
                      │◀────────── 200 ────│  retried on failure
</pre>
<p class="caption">Polling asks repeatedly; long polling waits; SSE and WebSockets keep a connection open; webhooks call you.</p>

<h4>Short polling</h4>
<p>The client asks every N seconds. It is trivial to build, stateless, cache-friendly and works through every proxy. The cost: average latency is N/2, and most requests return nothing. With 1 million clients polling every 5 seconds you serve 200,000 requests per second, mostly empty. Fine for dashboards that refresh every 30 seconds or job-status pages; wasteful for chat.</p>
<h4>Long polling</h4>
<p>The server holds the request open until there is data or a timeout (often 20 to 30 seconds, kept under proxy timeouts), then the client immediately re-requests. Latency is close to real time and it still uses ordinary HTTP, so it was the standard before WebSockets and remains a common fallback. Each delivery still pays for a full request with headers, and the server holds a connection (and possibly a thread) per waiting client.</p>
<h4>Server-Sent Events (SSE)</h4>
<p>The client makes one GET; the server responds with <code>Content-Type: text/event-stream</code> and never finishes, writing events as lines of text. The browser's <code>EventSource</code> API reconnects automatically and sends <code>Last-Event-ID</code> so the server can resume from where the client left off. SSE is one-way (server to client; the client uses normal requests to send), text only, and plain HTTP, so it passes through most infrastructure. Under HTTP/1.1 browsers limit a domain to about 6 connections, so use HTTP/2. It is an excellent fit for notifications, live feeds and streaming LLM tokens.</p>
<pre><code data-lang="http">HTTP/1.1 200 OK
Content-Type: text/event-stream
Cache-Control: no-store

id: 1041
event: price
data: {"symbol": "ACME", "price": 101.25}

id: 1042
event: price
data: {"symbol": "ACME", "price": 101.30}
</code></pre>
<h4>WebSockets</h4>
<p>The client sends an HTTP request with <code>Upgrade: websocket</code>; the server replies <code>101 Switching Protocols</code>, and the TCP connection becomes a full-duplex channel of small frames (2 to 14 bytes of header each). This gives the lowest per-message overhead in both directions, binary support and real-time latency, which is why chat, multiplayer and collaborative editors use it. The price is statefulness: every client pins a long-lived connection to one specific server, the protocol has no built-in delivery guarantees or resumption, and every proxy and load balancer in the path must support the upgrade and long idle periods.</p>
<h4>Webhooks</h4>
<p>Webhooks are server-to-server push: when an event occurs (a payment succeeded, a repo was pushed), the provider POSTs it to a URL you registered. They replace polling a third-party API. The receiving side must verify an HMAC signature over the body and a timestamp (to reject forgeries and replays), respond 2xx quickly and queue the real work, and be idempotent, because providers deliver at least once and retry with backoff for hours or days. Senders need a durable outbound queue, per-endpoint retry schedules and a way to disable endpoints that fail persistently.</p>

<h3>Comparison</h3>
<table>
<thead><tr><th>Technique</th><th>Direction</th><th>Overhead and latency</th><th>Scaling, proxy and LB concerns</th></tr></thead>
<tbody>
<tr><td>Short polling</td><td>Client pulls</td><td>Full request per poll, mostly empty; latency N/2</td><td>Stateless and easy; request rate grows with clients divided by interval</td></tr>
<tr><td>Long polling</td><td>Client pulls, server delays</td><td>Full request per delivery; near real time</td><td>Held connections; must stay under proxy timeouts; sticky sessions if state is per server</td></tr>
<tr><td>SSE</td><td>Server to client</td><td>Tiny per event; real time</td><td>Plain HTTP; disable proxy buffering; one connection per client; built-in resume</td></tr>
<tr><td>WebSocket</td><td>Bidirectional</td><td>Tiniest per message; real time</td><td>Stateful; LB must allow Upgrade and long idle; needs heartbeats, routing, reconnection logic</td></tr>
<tr><td>Webhook</td><td>Server to server</td><td>One request per event; seconds</td><td>Receiver must be public, verify signatures, be idempotent; sender needs retries</td></tr>
</tbody>
</table>
<p>A useful default: SSE when only the server talks, WebSockets when both sides talk frequently, polling when updates are infrequent or simplicity wins, and webhooks for integrations between companies.</p>

<h3>Scaling WebSocket connections</h3>
<p>Stateless HTTP servers scale by adding boxes behind a load balancer. Persistent connections break that model: a message for Alice must reach the specific machine holding Alice's socket. The standard architecture separates <em>holding connections</em> from <em>business logic</em>.</p>
<pre class="diagram">
  clients ══ WSS ══▶ ┌──────────────┐     ┌─────────────────────┐
                     │ Load balancer│ ──▶ │ Connection gateways │
                     │ (L4 or L7)   │     │ gw-1 … gw-N         │
                     └──────────────┘     │ hold sockets only   │
                                          └───┬────────────▲────┘
               register user → gateway        │            │ deliver
                     ┌────────────────────────┘            │
                     ▼                                     │
            ┌─────────────────┐                  ┌─────────┴────────┐
            │ Presence store  │                  │ Pub/sub bus      │
            │ (Redis: user →  │                  │ (Redis, NATS,    │
            │  gateway, TTL)  │                  │  Kafka)          │
            └─────────────────┘                  └─────────▲────────┘
                                                           │ publish
                                         ┌─────────────────┴──────┐
                                         │ Stateless app services │
                                         └────────────────────────┘
</pre>
<p class="caption">Gateways hold sockets; stateless services publish events; the bus fans them out to the right gateways.</p>
<ul>
<li><strong>Connection gateways</strong> terminate WebSockets, authenticate on connect, and do little else. Keeping them thin means they rarely need redeploying, which matters because every deploy disconnects users.</li>
<li><strong>Routing</strong>: either record <code>user → gateway</code> in a presence store and publish to that gateway's channel, or have each gateway subscribe to channels for the users or rooms it holds (channel per room suits group chat and live events). Either way, app services stay stateless and never hold sockets.</li>
<li><strong>Sticky routing</strong> is needed when per-connection state lives on one server, as with long polling or libraries that start with polling and upgrade to WebSocket. Hashing on user ID also helps reconnecting clients land on a gateway that still holds buffered messages, but design so any gateway works.</li>
<li><strong>Heartbeats</strong>: send WebSocket ping frames every 20 to 30 seconds. They keep idle connections alive through load balancers and NATs with idle timeouts (often 60 seconds or less), and they detect half-open connections, such as a phone that entered a tunnel without sending a FIN. Close a socket after about two missed pongs.</li>
<li><strong>Reconnection</strong>: clients must reconnect with exponential backoff and jitter, then resume from the last sequence number they processed, fetching missed messages from durable storage. The socket is a delivery optimisation, never the source of truth.</li>
<li><strong>Deploys and draining</strong>: roll gateways a few at a time, tell clients to reconnect elsewhere, and let connections drain rather than killing them all at once.</li>
</ul>
<pre><code data-lang="javascript">// Reconnect with exponential backoff and full jitter, then resume.
let lastSeq = 0;
function connect(attempt) {
  const ws = new WebSocket("wss://rt.example.com/v1/stream?after=" + lastSeq);
  ws.onopen = function () { attempt = 0; };
  ws.onmessage = function (e) {
    const msg = JSON.parse(e.data);
    lastSeq = msg.seq;                 // resume point for the next connect
    render(msg);
  };
  ws.onclose = function () {
    const capped = Math.min(30000, 500 * Math.pow(2, attempt));
    const delay = Math.random() * capped;  // jitter spreads the herd
    setTimeout(function () { connect(attempt + 1); }, delay);
  };
}
connect(0);
</code></pre>

<div class="callout example">
<p><strong>Worked example: capacity for 10 million concurrent connections.</strong></p>
<ul>
<li><strong>Memory</strong>: each idle TLS WebSocket costs kernel socket buffers, TLS state and application state; budget roughly 20 to 50 KB. At 30 KB, 10M connections need about 300 GB of RAM across the fleet.</li>
<li><strong>Gateways</strong>: well-tuned event-loop servers can hold hundreds of thousands to over a million idle connections, but a conservative 200,000 per gateway limits the blast radius of a crash. 10M / 200k = 50 gateways; add about 40 percent headroom for a lost availability zone and rolling deploys, so about 70. Each needs only about 6 GB for connection state.</li>
<li><strong>Heartbeats</strong>: one ping every 30 s per connection is 10M / 30, about 333,000 pings per second fleet-wide, about 5,000 per gateway. Cheap.</li>
<li><strong>Messages</strong>: if each user receives one message per minute on average, delivery is about 167,000 messages per second, perhaps 500,000 at a 3x peak. The pub/sub bus must sustain that.</li>
<li><strong>Presence store</strong>: 10M entries of about 100 bytes is about 1 GB in Redis.</li>
<li><strong>Reconnect storm</strong>: if one gateway dies, 200,000 clients reconnect. Without jitter they arrive within a second or two, 100,000+ TLS handshakes per second plus auth lookups hitting the remaining fleet. With full jitter over 30 seconds that becomes about 6,700 per second.</li>
<li><strong>Ports</strong>: an L7 proxy opening its own connection to each gateway is limited to roughly 28,000 to 64,000 connections per proxy IP per gateway IP and port. Give proxies multiple source IPs, have gateways listen on several ports, or use L4 pass-through.</li>
</ul>
</div>

<div class="callout warn">
<p><strong>Pitfalls:</strong> nginx and other reverse proxies buffer responses by default, which silently breaks SSE until buffering is disabled. Default proxy read timeouts (often 60 seconds) drop quiet WebSockets unless heartbeats are shorter. And the most common design flaw is treating the socket as reliable delivery: messages sent while a client is reconnecting are lost unless they are persisted and replayed by sequence number.</p>
</div>
<div class="callout tip">
<p><strong>Interview tip:</strong> in chat or notification designs, say explicitly that connection servers are separate from stateless services, how a message finds the right gateway (presence store or pub/sub), and how clients catch up after reconnecting. The case studies on chat and notification systems build on exactly this.</p>
</div>
`,
      takeaways: [
        "Short polling is simple but wasteful; long polling gives near real-time over plain HTTP at the cost of a request per delivery.",
        "SSE is the simplest way to stream server-to-client events and has built-in reconnection with Last-Event-ID.",
        "WebSockets give low-overhead bidirectional messaging but make servers stateful, so they need routing, heartbeats and reconnection logic.",
        "Separate thin connection gateways from stateless services, and use a presence store or pub/sub bus to route messages to the right gateway.",
        "Clients must reconnect with exponential backoff and jitter and resume from a sequence number; the socket is never the source of truth.",
        "Webhook receivers must verify signatures, acknowledge fast, and process idempotently because delivery is at least once."
      ],
      quiz: [
        {
          q: "A live sports score page only needs the server to push updates to browsers. Which option is usually the simplest good fit?",
          options: ["WebSockets", "Server-Sent Events", "Short polling every 100 ms", "Webhooks"],
          answer: 1,
          explain: "SSE streams server-to-client events over plain HTTP with automatic reconnection and resume. WebSockets work but add bidirectional machinery you do not need; webhooks are for server-to-server calls."
        },
        {
          q: "A gateway holding 200,000 WebSocket connections crashes. What best prevents the reconnecting clients from overloading the rest of the fleet?",
          options: ["Larger TCP receive windows", "Longer DNS TTLs", "Exponential backoff with random jitter on the clients", "Switching to HTTP/1.1"],
          answer: 2,
          explain: "Jitter spreads reconnections over a window, for example 200,000 over 30 seconds is about 6,700 per second, instead of a synchronized spike of TLS handshakes and auth lookups."
        },
        {
          q: "Why do WebSocket servers send ping frames every 20 to 30 seconds?",
          options: ["To keep connections alive through idle timeouts and detect half-open connections", "To renegotiate TLS keys", "To measure bandwidth for compression", "To refresh DNS records"],
          answer: 0,
          explain: "Load balancers and NATs drop idle connections, and a client that vanished without a FIN looks connected until a heartbeat goes unanswered. Pings solve both."
        },
        {
          q: "Your webhook endpoint receives the same payment.succeeded event twice. What is the correct design response?",
          options: ["Return 500 so the provider stops retrying", "Ask the provider to switch to exactly-once delivery", "Disable retries on the provider side", "Process events idempotently, for example by recording processed event IDs"],
          answer: 3,
          explain: "Webhook delivery is at least once, so duplicates are normal. Deduplicating by event ID makes the handler safe. A 500 would actually trigger more retries."
        }
      ],
      reading: [
        "High Performance Browser Networking (Ilya Grigorik), ch. 15 to 17 (XHR, SSE, WebSocket)",
        "RFC 6455: The WebSocket Protocol",
        "System Design Interview Vol. 1 (Alex Xu), ch. 12: Design a Chat System"
      ]
    },
    {
      id: "net-rest",
      title: "Designing REST APIs that last",
      minutes: 17,
      level: "Intermediate",
      summary: "Resource modelling, verbs and status codes, offset versus cursor pagination, filtering, versioning, idempotency keys, error formats and rate-limit headers, applied to a worked orders API with an OpenAPI snippet.",
      body: `
<p>An API is a contract that outlives the code behind it. Once mobile apps ship and partners integrate, every URL, field and status code becomes something you must support for years, so mistakes compound: a pagination scheme that collapses at a million rows, a POST that double-charges on retry, an error format every client parses differently. REST, an architectural style built on HTTP's own semantics, is the default for public and most internal APIs because it works with every language, proxy, cache and debugging tool. This lesson covers the design decisions that separate a robust REST API from a fragile one, and is the template for the API section of every case study in this course.</p>

<h3>Model resources, not actions</h3>
<p>REST exposes <strong>resources</strong> (nouns) identified by URLs, and manipulates them with the uniform HTTP methods (verbs). The server is stateless between requests: each request carries everything needed to process it, including authentication.</p>
<ul>
<li>Use plural nouns for collections and IDs for members: <code>/orders</code>, <code>/orders/ord_8x2k</code>.</li>
<li>Nest only to express true ownership and keep it shallow: <code>/customers/c_42/orders</code> is fine; three levels deep is a smell.</li>
<li>Do not put verbs in paths (<code>/createOrder</code>, <code>/getOrders</code>); the method is the verb.</li>
<li>For actions that are not simple CRUD, either model the state change (<code>PATCH /orders/ord_8x2k</code> with <code>{"status": "cancelled"}</code>) or use a controller sub-resource like <code>POST /orders/ord_8x2k/cancel</code>. The pragmatic second form is common and acceptable when the action has its own rules and side effects.</li>
<li>Use opaque, non-sequential IDs in public APIs so clients cannot enumerate records or infer your volume (see <em>Data processing</em> for ID generation).</li>
</ul>

<h3>Worked example: an orders API</h3>
<table>
<thead><tr><th>Operation</th><th>Request</th><th>Success response</th></tr></thead>
<tbody>
<tr><td>Create order</td><td><code>POST /v1/orders</code> + Idempotency-Key</td><td>201 Created, Location header, order body</td></tr>
<tr><td>Get one order</td><td><code>GET /v1/orders/{id}</code></td><td>200 with ETag; 404 if absent</td></tr>
<tr><td>List orders</td><td><code>GET /v1/orders?status=paid&amp;limit=50&amp;cursor=...</code></td><td>200 with items and next_cursor</td></tr>
<tr><td>Update shipping address</td><td><code>PATCH /v1/orders/{id}</code> + If-Match</td><td>200; 412 if changed meanwhile; 409 if already shipped</td></tr>
<tr><td>Cancel order</td><td><code>POST /v1/orders/{id}/cancel</code></td><td>200; 409 if already shipped</td></tr>
<tr><td>Delete draft</td><td><code>DELETE /v1/orders/{id}</code></td><td>204 No Content</td></tr>
</tbody>
</table>
<pre><code data-lang="http">POST /v1/orders HTTP/1.1
Host: api.shop.example
Authorization: Bearer eyJhbGciOi...
Idempotency-Key: 5f1c2b9e-7d4a-4f8e-9c1a-2e6b0d3f8a71
Content-Type: application/json

{"customer_id": "c_42",
 "items": [{"sku": "LAMP-01", "qty": 2}],
 "currency": "EUR"}

HTTP/1.1 201 Created
Location: /v1/orders/ord_8x2k
ETag: "1"

{"id": "ord_8x2k", "status": "pending_payment", "total_cents": 6998,
 "currency": "EUR", "created_at": "2026-03-02T10:15:30Z"}
</code></pre>
<p>Note the details: money as integer minor units with an explicit currency (floats lose cents), timestamps in ISO 8601 UTC, and an <code>id</code> that is a string so the format can evolve.</p>

<h3>Pagination: offset versus cursor</h3>
<p><strong>Offset pagination</strong> (<code>?limit=50&amp;offset=1000</code>) is simple and supports "jump to page 20", but it has two serious flaws. The database must read and discard all skipped rows, so <code>OFFSET 1000000</code> scans a million rows to return 50, and deep pages get slower linearly. And when rows are inserted or deleted between requests, pages shift, so clients see duplicates or silently miss items.</p>
<p><strong>Cursor (keyset) pagination</strong> remembers where the last page ended and asks for rows after it, using an index seek. The cursor is the last row's sort key, encoded as an opaque string so clients cannot depend on its contents:</p>
<pre><code data-lang="sql">-- Index: (customer_id, created_at DESC, id DESC)
-- Page 1
SELECT id, status, total_cents, created_at
FROM orders
WHERE customer_id = 'c_42'
ORDER BY created_at DESC, id DESC
LIMIT 51;          -- fetch one extra to know if a next page exists

-- Next page: cursor decodes to the last row seen
SELECT id, status, total_cents, created_at
FROM orders
WHERE customer_id = 'c_42'
  AND (created_at, id) &lt; ('2026-03-02 10:15:30', 'ord_8x2k')
ORDER BY created_at DESC, id DESC
LIMIT 51;
</code></pre>
<p>Every page costs the same few milliseconds regardless of depth, and concurrent inserts do not cause duplicates. The <code>id</code> tiebreaker matters because timestamps are not unique. The trade-off: no random page jumps and no cheap total count, which most feeds and APIs do not need. Use cursors for anything large or frequently written (feeds, logs, order history); offsets are acceptable for small admin tables. Always cap <code>limit</code> (for example 100) so one request cannot ask for a million rows.</p>

<h3>Filtering, sorting and field selection</h3>
<p>Use query parameters: <code>?status=paid&amp;created_after=2026-01-01&amp;sort=-created_at</code>, where a leading minus means descending. Allow-list the filterable and sortable fields and make sure each combination is backed by an index; an unrestricted sort on an unindexed column is a self-inflicted denial of service. Sparse fieldsets (<code>?fields=id,status</code>) reduce payload size for mobile clients.</p>

<h3>Versioning strategies</h3>
<table>
<thead><tr><th>Strategy</th><th>Example</th><th>Pros</th><th>Cons</th></tr></thead>
<tbody>
<tr><td>URL path</td><td><code>/v1/orders</code></td><td>Obvious, easy to route and cache</td><td>Coarse; a new version means a new URL space</td></tr>
<tr><td>Header or media type</td><td><code>Accept: application/vnd.shop.v2+json</code></td><td>Clean URLs, per-resource versions</td><td>Invisible in logs and browsers; caches need Vary</td></tr>
<tr><td>Query parameter</td><td><code>?api-version=2</code></td><td>Easy to try in a browser</td><td>Easy to forget; mixes with filters</td></tr>
<tr><td>Date-pinned (Stripe style)</td><td><code>Stripe-Version: 2024-06-20</code></td><td>Each account pinned; server translates old shapes</td><td>Needs a version-transform layer</td></tr>
</tbody>
</table>
<p>Most changes should not need a version at all. Adding optional fields, new endpoints and new enum values (if clients are told to tolerate unknowns) are backward compatible. Removing or renaming fields, changing types or tightening validation are breaking. Announce removals with <code>Deprecation</code> and <code>Sunset</code> headers and watch traffic on old versions before turning them off.</p>

<h3>Idempotency keys make POST safe to retry</h3>
<p>If a create-order request times out, the client cannot know whether the order exists. An <strong>idempotency key</strong>, a client-generated UUID sent in a header and reused on every retry of the same logical operation, lets the server recognise duplicates.</p>
<pre class="diagram">
 Client                 API server                   Idempotency store
   │ POST + Key K          │                               │
   │ ────────────────────▶ │ insert K (in progress)  ────▶ │
   │                       │ create order, charge          │
   │      (timeout)        │ save K → 201 + body     ────▶ │
   │ retry POST + Key K    │                               │
   │ ────────────────────▶ │ lookup K: completed     ◀──── │
   │ ◀──────────────────── │ replay stored 201             │
</pre>
<p class="caption">The retry returns the original response instead of creating a second order.</p>
<p>Store the key with a hash of the request body and the final response for about 24 hours. Same key and body: replay the stored response. Same key, different body: reject with 422, it is a client bug. Same key still in progress: return 409 so the client retries later. The insert of the key must be atomic (a unique constraint) and ideally in the same transaction as the business write. <em>Distributed systems fundamentals</em> covers idempotency and delivery guarantees in depth.</p>

<h3>One error format, everywhere</h3>
<p>Pick one machine-readable shape and use it for every error. RFC 9457 "problem details" is a good standard:</p>
<pre><code data-lang="json">{
  "type": "https://api.shop.example/errors/insufficient-stock",
  "title": "Insufficient stock",
  "status": 409,
  "detail": "Only 1 unit of LAMP-01 is available; 2 requested.",
  "instance": "/v1/orders",
  "request_id": "req_7Hq2",
  "errors": [{"field": "items[0].qty", "code": "max_available", "max": 1}]
}
</code></pre>
<p>Clients branch on the stable <code>type</code> or code, never on the human-readable message. Include a request ID that also appears in your logs so support can trace a failure end to end. Do not leak stack traces or SQL.</p>

<h3>Rate-limit headers</h3>
<p>Tell clients their budget so well-behaved ones can slow down before being cut off. Many APIs, such as GitHub's, use the de facto <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code> and <code>X-RateLimit-Reset</code> headers; an IETF draft (not yet an RFC) proposes standard <code>RateLimit-Policy</code> and <code>RateLimit</code> fields instead. When the limit is exceeded, return <strong>429 Too Many Requests</strong> with <code>Retry-After</code>. The algorithms behind the limits are covered in <em>Architecture and resilience patterns</em>.</p>

<h3>HATEOAS and maturity</h3>
<p>Strict REST includes HATEOAS (hypermedia as the engine of application state): responses carry links to the actions available next, such as a <code>cancel</code> link that appears only while an order is cancellable. Few public APIs implement it fully, because clients are usually written against documentation rather than discovering links at runtime, but including <code>next</code> links for pagination and links to related resources is cheap and useful.</p>

<h3>Describe it with OpenAPI</h3>
<p>An OpenAPI document is the machine-readable contract: it generates documentation, client SDKs, server stubs, mocks and contract tests. Design-first teams write it before the code and review it like any other design.</p>
<pre><code data-lang="yaml">openapi: 3.1.0
info: { title: Shop API, version: "1.0" }
paths:
  /v1/orders:
    post:
      summary: Create an order
      parameters:
        - name: Idempotency-Key
          in: header
          required: true
          schema: { type: string, format: uuid }
      requestBody:
        required: true
        content:
          application/json:
            schema: { $ref: "#/components/schemas/NewOrder" }
      responses:
        "201":
          description: Created
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Order" }
        "409": { $ref: "#/components/responses/Problem" }
        "429": { $ref: "#/components/responses/Problem" }
</code></pre>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you write the API section of a design, list 3 to 5 core endpoints with method, path, key request fields and response shape, then mention cursor pagination for lists and an idempotency key on any create or payment endpoint. That covers what interviewers look for in a few minutes.</p>
</div>
<div class="callout warn">
<p><strong>Pitfalls:</strong> returning 200 with <code>{"error": ...}</code> in the body; offset pagination on an ever-growing table; exposing database auto-increment IDs; and breaking changes shipped without a version because "only our app uses it", until an old app version in the wild starts crashing.</p>
</div>
`,
      takeaways: [
        "Model nouns as resources with plural collection URLs and let HTTP methods be the verbs; use sub-resources pragmatically for complex actions.",
        "Cursor (keyset) pagination stays fast at any depth and is stable under inserts; offset pagination degrades linearly and can skip or repeat rows.",
        "Most evolution should be additive and version-free; when you must break, version explicitly and announce deprecation.",
        "Idempotency keys stored with the request hash and response let clients retry POSTs without creating duplicates.",
        "Use one structured error format with stable codes and a request ID, correct status codes, and 429 with Retry-After for rate limits.",
        "Keep the contract in OpenAPI to generate docs, SDKs, mocks and contract tests."
      ],
      quiz: [
        {
          q: "A feed endpoint uses LIMIT 20 OFFSET n. Users report that deep pages are slow and they sometimes see the same post twice. What fixes both?",
          options: ["Increase the page size to 200", "Switch to keyset pagination using the last item's (created_at, id) as the cursor", "Add a cache in front of the endpoint", "Return the total count with every page"],
          answer: 1,
          explain: "Keyset pagination seeks directly to the position in an index, so cost does not grow with depth, and new inserts do not shift later pages. Bigger pages and caching do not address either root cause."
        },
        {
          q: "A client retries POST /orders with the same Idempotency-Key but a different request body. What should the server do?",
          options: ["Create a second order", "Replay the original response", "Reject the request as a client error, for example 422", "Silently update the original order"],
          answer: 2,
          explain: "A key identifies one logical operation, so reusing it with a different payload is a client bug. Replaying would hide the mismatch, and creating or updating would defeat the purpose of the key."
        },
        {
          q: "Which change to a public REST API is backward compatible?",
          options: ["Adding a new optional field to a response", "Renaming a response field", "Changing an ID field from string to integer", "Making an optional request field required"],
          answer: 0,
          explain: "Well-behaved clients ignore unknown fields, so adding an optional field is safe. Renaming, changing types and tightening validation all break existing clients."
        },
        {
          q: "Why do well-designed APIs return errors with a stable machine-readable code rather than relying on the message text?",
          options: ["Messages are not allowed in JSON", "Status codes alone always identify the exact problem", "It makes responses smaller", "Clients can branch on codes safely while messages may be reworded or translated"],
          answer: 3,
          explain: "A code like insufficient-stock is part of the contract; the message is for humans and may change. Status codes are too coarse, since many different problems map to 400 or 409."
        }
      ],
      reading: [
        "RFC 9457: Problem Details for HTTP APIs",
        "API Design Patterns (JJ Geewax), chapters on pagination and request deduplication",
        "Google Cloud API Design Guide (resource-oriented design, standard methods)",
        "Fielding, Architectural Styles and the Design of Network-based Software Architectures, ch. 5 (REST)"
      ]
    },
    {
      id: "net-rpc-graphql",
      title: "RPC, gRPC and GraphQL: choosing an API style",
      minutes: 17,
      level: "Intermediate",
      summary: "How gRPC uses Protocol Buffers and HTTP/2 for fast typed service calls with streaming and deadlines, how GraphQL lets clients ask for exactly the data they need and what it costs, and when to choose REST, gRPC or GraphQL.",
      body: `
<p>REST is not the only way to expose functionality over a network. Inside a microservice architecture, a single user request may fan out into dozens of service-to-service calls, where JSON parsing overhead, loose contracts and missing deadlines add up. On the other side, a mobile screen that needs data from five resources may make five REST round trips over a slow network, or receive far more fields than it displays. gRPC and GraphQL are the two widely adopted answers to those two problems. Knowing what each optimises for, and what it costs, lets you pick the right style per boundary instead of one style everywhere.</p>

<h3>RPC: calling a function on another machine</h3>
<p>Remote procedure call frameworks let you call <code>orders.GetOrder(id)</code> as if it were a local function: a generated client stub serialises the arguments, sends them, and deserialises the result. The idea is old (Sun RPC, CORBA, Java RMI, Thrift), and its classic trap is the illusion itself. A remote call can be thousands of times slower than a local one, can fail partially, and can time out with the outcome unknown. Good RPC frameworks therefore make deadlines, error codes and retries explicit rather than hiding them.</p>

<h3>gRPC: Protocol Buffers over HTTP/2</h3>
<p>gRPC, open-sourced by Google, defines services in a Protocol Buffers (protobuf) schema, generates typed clients and servers in a dozen languages, encodes messages in a compact binary format and carries them on HTTP/2 streams.</p>
<pre><code data-lang="text">syntax = "proto3";
package shop.orders.v1;

service OrderService {
  // unary
  rpc GetOrder(GetOrderRequest) returns (Order);
  // server streaming
  rpc WatchOrder(WatchOrderRequest) returns (stream OrderEvent);
  // client streaming
  rpc ImportItems(stream OrderItem) returns (ImportSummary);
  // bidirectional streaming
  rpc SupportChat(stream ChatMessage) returns (stream ChatMessage);
}

message GetOrderRequest { string order_id = 1; }

message Order {
  string order_id = 1;
  string customer_id = 2;
  int64 total_cents = 3;
  string currency = 4;
  Status status = 5;
  repeated OrderItem items = 6;
  reserved 7;                 // a removed field: its number is never reused
  enum Status { STATUS_UNSPECIFIED = 0; PENDING = 1; PAID = 2; SHIPPED = 3; }
}

message OrderItem { string sku = 1; int32 qty = 2; }
</code></pre>
<p>On the wire, each field is a small tag (field number plus type) followed by the value; field names are not transmitted at all. Messages are typically several times smaller than the equivalent JSON and much cheaper to parse, which matters when a service handles hundreds of thousands of calls per second. The field numbers are the contract: you can add new fields and old clients ignore them, but you must never change a field's number or type, or reuse the number of a deleted field. This is how gRPC services evolve without version bumps (schema evolution is discussed further in <em>Databases and storage</em>).</p>

<h4>Four call modes on HTTP/2 streams</h4>
<ul>
<li><strong>Unary</strong>: one request, one response, the common case.</li>
<li><strong>Server streaming</strong>: one request, many responses, for example watching an order's status changes or streaming a large result set.</li>
<li><strong>Client streaming</strong>: many requests, one response, for example uploading telemetry or a batch import.</li>
<li><strong>Bidirectional streaming</strong>: both sides send independently on one stream, for example chat or a live sync protocol.</li>
</ul>
<p>Because each call is an HTTP/2 stream, thousands of concurrent calls share one TCP connection with no per-call handshake.</p>

<h4>Deadlines and status codes</h4>
<p>Every gRPC call should carry a <strong>deadline</strong>: an absolute time by which the caller no longer cares about the answer. The deadline travels with the request (the <code>grpc-timeout</code> header), and well-written servers pass their context to downstream calls, so the remaining budget shrinks as it propagates and work is cancelled everywhere once it expires. Without deadlines, a slow dependency causes callers to pile up waiting requests until threads and memory run out, the classic cascading failure (see <em>Architecture and resilience patterns</em>).</p>
<pre><code data-lang="go">// The whole call chain must finish within 300 ms.
ctx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
defer cancel()

order, err := ordersClient.GetOrder(ctx, &amp;pb.GetOrderRequest{OrderId: id})
switch status.Code(err) {
case codes.OK:
    return order, nil
case codes.DeadlineExceeded, codes.Unavailable:
    return nil, errDependencyDown // retryable class: back off or degrade
default:
    return nil, err // e.g. InvalidArgument, NotFound: do not retry
}
</code></pre>
<p>gRPC's status codes (OK, INVALID_ARGUMENT, NOT_FOUND, ALREADY_EXISTS, PERMISSION_DENIED, RESOURCE_EXHAUSTED, UNAVAILABLE, DEADLINE_EXCEEDED and so on) play the role of HTTP status codes, with a clearer retryable versus non-retryable split.</p>

<h4>Operational caveats</h4>
<ul>
<li><strong>Load balancing</strong>: since a client keeps one long-lived HTTP/2 connection, an L4 load balancer pins all of its calls to a single backend, and new backends receive nothing. You need L7 (per-request) balancing in a proxy such as Envoy, or client-side balancing with service discovery (see <em>Service discovery and service mesh</em>).</li>
<li><strong>Browsers</strong>: browsers cannot speak native gRPC framing, so web clients need gRPC-Web through a proxy, or a REST/GraphQL edge.</li>
<li><strong>Debuggability</strong>: binary payloads are not readable with curl; teams rely on tools like grpcurl, reflection and good logging.</li>
</ul>

<h3>GraphQL: the client asks for exactly what it needs</h3>
<p>GraphQL, created at Facebook for its mobile apps, exposes a typed schema of objects and relationships through a single endpoint (usually <code>POST /graphql</code>). The client sends a query describing the exact shape it wants, and the response mirrors that shape: no over-fetching of unused fields, no under-fetching that forces extra round trips.</p>
<pre><code data-lang="text"># Schema (SDL)
type Query {
  orders(first: Int = 20, after: String): OrderConnection!
}
type Order {
  id: ID!
  status: OrderStatus!
  totalCents: Int!
  customer: Customer!
  items: [OrderItem!]!
}
type Customer { id: ID!  name: String!  tier: String }

# One query replaces three REST calls for an "order list" screen
query RecentOrders {
  orders(first: 50) {
    edges { node { id status totalCents customer { name } } }
    pageInfo { endCursor hasNextPage }
  }
}
</code></pre>
<p>Writes are <em>mutations</em>; <em>subscriptions</em> push updates, usually over WebSockets. Each field is filled by a <strong>resolver</strong> function, which is what makes GraphQL flexible and also what creates its best-known performance problem.</p>

<h4>The N+1 problem and DataLoader</h4>
<p>Naively, the query above runs one resolver to fetch 50 orders (1 database query), then the <code>customer</code> resolver once per order (50 queries). Ask for items too and that is another 50. A screen that looks like one request becomes 101 queries; at 2 ms each, 200 ms of database time. The fix is <strong>DataLoader</strong>-style batching: resolvers ask a per-request loader for a key, the loader collects all keys requested in the same tick of the event loop, and issues one batched query.</p>
<pre><code data-lang="javascript">const DataLoader = require("dataloader");

// Create loaders per request so cached rows never leak between users.
function makeLoaders(db) {
  return {
    customer: new DataLoader(async function (ids) {
      const { rows } = await db.query(       // node-postgres result
        "SELECT * FROM customers WHERE id = ANY($1)", [ids]);
      const byId = new Map(rows.map(function (r) { return [r.id, r]; }));
      // Results must come back in the same order as the requested ids.
      return ids.map(function (id) { return byId.get(id) || null; });
    })
  };
}

const resolvers = {
  Order: {
    customer: function (order, args, ctx) {
      return ctx.loaders.customer.load(order.customerId); // batched
    }
  }
};
</code></pre>
<p>Now the screen costs 2 queries (or 3 with items) instead of 101.</p>

<h4>Why caching and protection are harder</h4>
<ul>
<li><strong>HTTP caching mostly stops working</strong>: every query is a POST to the same URL with a different body, so CDNs and browser caches cannot key on it. Mitigations: <em>persisted queries</em> (clients send a hash of a pre-registered query, which can be a cacheable GET), normalised client-side caches such as Apollo Client's, and per-field caching in resolvers.</li>
<li><strong>Expensive queries</strong>: clients can write deeply nested queries (orders, their customers, all of those customers' orders...) that explode server work. Enforce depth limits, query cost analysis and timeouts, and for public APIs allow only persisted queries.</li>
<li><strong>Observability</strong>: every request hits the same endpoint, often with status 200 even when some fields failed, so monitoring must be per operation name and per resolver, and errors live in an <code>errors</code> array in the body.</li>
</ul>
<p>Large organisations split the schema across teams with <em>federation</em>: each team owns a subgraph, and a gateway composes them into one graph.</p>

<h3>REST vs gRPC vs GraphQL</h3>
<table>
<thead><tr><th>Aspect</th><th>REST</th><th>gRPC</th><th>GraphQL</th></tr></thead>
<tbody>
<tr><td>Payload and transport</td><td>JSON over HTTP/1.1, 2 or 3</td><td>Protobuf binary over HTTP/2</td><td>JSON over HTTP, usually one POST endpoint</td></tr>
<tr><td>Contract</td><td>OpenAPI (optional)</td><td>.proto schema, mandatory, code-generated</td><td>Typed schema, mandatory, introspectable</td></tr>
<tr><td>Data shape</td><td>Fixed per endpoint</td><td>Fixed per method</td><td>Chosen by the client per query</td></tr>
<tr><td>HTTP caching</td><td>Excellent (GET, ETag, CDN)</td><td>None built in</td><td>Hard; persisted queries help</td></tr>
<tr><td>Streaming</td><td>Via SSE or WebSockets</td><td>Native, four modes</td><td>Subscriptions</td></tr>
<tr><td>Browser support</td><td>Native</td><td>Needs gRPC-Web proxy</td><td>Native</td></tr>
<tr><td>Best fit</td><td>Public APIs, CRUD, cacheable reads</td><td>Internal service-to-service, low latency, polyglot</td><td>Client-driven UIs aggregating many sources</td></tr>
</tbody>
</table>

<h3>Choosing: one style per boundary</h3>
<pre class="diagram">
  Partners ──▶ Public REST API (versioned, cacheable) ──┐
                                                        │
  Web app ──┐                                           ▼
  iOS     ──┼──▶ GraphQL BFF / gateway ──── gRPC ──▶ ┌──────────┐
  Android ──┘    (one round trip, shaped             │ Orders   │
                  per screen)                        │ Users    │
                                                     │ Catalog  │
                                                     └──────────┘
</pre>
<p class="caption">A common combination: REST at the public edge, GraphQL or a BFF for first-party apps, gRPC between services.</p>
<ul>
<li>Choose <strong>REST</strong> for public and partner APIs, simple CRUD and anything that benefits from HTTP caching and universal tooling. It is the safe default.</li>
<li>Choose <strong>gRPC</strong> for internal, high-volume, latency-sensitive calls between services you control, especially polyglot ones, and when you need streaming or strict contracts.</li>
<li>Choose <strong>GraphQL</strong> when many client types need differently shaped data from many backends and round trips are expensive (mobile), and you are willing to invest in batching, cost limits and per-operation monitoring.</li>
</ul>
<p>The <strong>Backend for Frontend (BFF)</strong> pattern is the related idea of a thin API layer per client type (web, iOS, partner) that aggregates internal services and shapes responses for that client; a GraphQL server is one way to implement it. API gateways and BFFs are covered in <em>Scaling the web tier</em>.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> do not pick a style by fashion. Say "public clients get REST because it is cacheable and universal; internal services use gRPC with deadlines because the fan-out is high and latency budgets are tight." If you propose GraphQL, pre-empt the follow-ups by mentioning DataLoader for N+1 and query cost limits.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> deploying gRPC behind an L4 load balancer and wondering why one backend is at 90 percent CPU while new ones sit idle. Long-lived HTTP/2 connections need request-level balancing.</p>
</div>
`,
      takeaways: [
        "gRPC combines a protobuf schema, generated typed stubs, compact binary encoding and HTTP/2 streams; it shines for internal service-to-service calls.",
        "Protobuf evolves safely by adding fields; never change or reuse field numbers.",
        "Always set gRPC deadlines and propagate them downstream so slow dependencies cannot pile up requests.",
        "GraphQL lets clients fetch exactly the shape they need in one round trip, but naive resolvers cause N+1 queries; batch with DataLoader.",
        "GraphQL weakens HTTP caching and invites expensive queries, so use persisted queries, depth and cost limits, and per-operation monitoring.",
        "Pick per boundary: REST for public and cacheable APIs, gRPC internally, GraphQL or a BFF for client-specific aggregation."
      ],
      quiz: [
        {
          q: "A GraphQL query lists 100 orders and their customers, and the database log shows 101 queries. What is the standard fix?",
          options: ["Add an index on the orders table", "Switch the endpoint to gRPC", "Batch customer lookups per request with a DataLoader-style loader", "Cache the whole response at the CDN"],
          answer: 2,
          explain: "The customer resolver runs once per order. A per-request loader collects the 100 customer IDs and issues one IN query, so the total drops to 2. An index speeds each query but does not reduce their number."
        },
        {
          q: "A team removes field 7 from a protobuf message and later adds a new field that reuses number 7 with a different type. What is the risk?",
          options: ["None, field numbers are only for documentation", "Old clients or stored messages decode the new data as the old field, corrupting or misreading values", "The proto file will not compile under any circumstances", "Only JSON clients are affected"],
          answer: 1,
          explain: "Field numbers, not names, identify data on the wire. Reusing a number makes old binaries interpret new data as the removed field. Mark removed numbers as reserved."
        },
        {
          q: "Why should a service pass its incoming gRPC deadline to the calls it makes downstream?",
          options: ["So the whole call chain stops work once the original caller no longer needs the answer", "Because gRPC rejects calls without a deadline", "To enable HTTP caching of responses", "To compress messages more efficiently"],
          answer: 0,
          explain: "Propagated deadlines cancel downstream work that nobody will use and prevent requests piling up behind a slow dependency, a common cause of cascading failure."
        },
        {
          q: "Which situation most favours GraphQL over REST?",
          options: ["A public weather API whose responses are cached by CDNs", "High-throughput calls between two internal Go services", "A file upload endpoint", "Several mobile and web clients needing differently shaped data from many backend services"],
          answer: 3,
          explain: "GraphQL's strength is client-chosen shapes and aggregation in one round trip. Cacheable public reads favour REST, and internal high-throughput calls favour gRPC."
        }
      ],
      reading: [
        "gRPC documentation: Core concepts, Deadlines, and Performance best practices",
        "Protocol Buffers Language Guide (proto3): Updating a message type",
        "Production Ready GraphQL (Marc-André Giroux)",
        "Building Microservices, 2nd ed. (Sam Newman), ch. 5: Implementing Microservice Communication"
      ]
    }
  ]
});
