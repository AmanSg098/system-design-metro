window.SD_MODULES = window.SD_MODULES || [];
window.SD_MODULES.push({
  id: "reliability",
  order: 9,
  title: "Reliability & operations",
  tagline: "How to define, measure, protect and recover availability: SLOs, redundancy, disaster recovery, observability, safe deployments and incident response.",
  lessons: [
    {
      id: "rel-availability-slos",
      title: "Availability, SLIs, SLOs and error budgets",
      minutes: 15,
      level: "Beginner",
      summary: "What 'four nines' really means, how component availability combines in series and parallel, and how SLOs and error budgets turn reliability into an engineering decision.",
      body: `
<p>Every system fails sometimes: disks die, deploys go wrong, a cloud region has a bad afternoon. The question is never "will it fail?" but "how often, for how long, and how much does the business care?" Without a number, reliability arguments become opinions: product wants to ship faster, operations wants to freeze changes, and nobody can say who is right. Availability targets, <strong>service level objectives (SLOs)</strong> and <strong>error budgets</strong> replace that argument with arithmetic. This lesson gives you the vocabulary and the maths you will use in every design review and interview where someone says "it needs to be highly available".</p>

<h3>Availability is the fraction of time (or requests) a system does its job</h3>
<p>The classic definition is time-based: <code>availability = uptime / (uptime + downtime)</code>. A related form uses mean time between failures and mean time to repair: <code>A = MTBF / (MTBF + MTTR)</code>. That second form is worth remembering because it shows the two levers you have: fail less often (raise MTBF) or recover faster (cut MTTR). In practice, cutting MTTR is usually cheaper. A service that fails once a week but recovers in 20 seconds by automatic failover is more available than one that fails once a quarter but needs four hours of manual restore.</p>
<p>Availability is quoted in "nines". Each extra nine cuts allowed downtime by ten times, and each one is typically much more expensive to achieve than the last (more redundancy, more automation, slower and more careful change).</p>

<table>
<thead><tr><th>Availability</th><th>Downtime per year</th><th>Per month (30.4 days)</th><th>Per week</th></tr></thead>
<tbody>
<tr><td>99% ("two nines")</td><td>3.65 days</td><td>7.3 hours</td><td>1.7 hours</td></tr>
<tr><td>99.9% ("three nines")</td><td>8.77 hours</td><td>43.8 minutes</td><td>10.1 minutes</td></tr>
<tr><td>99.95%</td><td>4.38 hours</td><td>21.9 minutes</td><td>5.0 minutes</td></tr>
<tr><td>99.99% ("four nines")</td><td>52.6 minutes</td><td>4.4 minutes</td><td>1.0 minute</td></tr>
<tr><td>99.999% ("five nines")</td><td>5.3 minutes</td><td>26 seconds</td><td>6 seconds</td></tr>
</tbody>
</table>
<p>Read the four-nines row carefully: 4.4 minutes per month. If a human has to be paged, wake up, open a laptop and diagnose, you have already spent the month's budget. Four nines and above essentially require <em>automated</em> detection and recovery. Five nines also means you cannot take any planned maintenance downtime at all.</p>

<h3>Components in series multiply; components in parallel multiply their failure rates</h3>
<p>A request that must pass through several components succeeds only if <em>all</em> of them work. If failures are independent, availabilities in series multiply:</p>
<pre class="diagram">
 SERIES: every box must be up
 ┌──────────┐    ┌──────────┐    ┌──────────┐
 │   LB     │ ─▶ │   App    │ ─▶ │   DB     │
 │ 99.99%   │    │ 99.95%   │    │ 99.9%    │
 └──────────┘    └──────────┘    └──────────┘
 A = 0.9999 × 0.9995 × 0.999 ≈ 0.9984  (99.84%)

 PARALLEL: at least one box must be up
          ┌──────────┐
     ┌──▶ │ App 1    │ 99.5%
 ────┤    └──────────┘
     └──▶ ┌──────────┐
          │ App 2    │ 99.5%
          └──────────┘
 A = 1 − (1 − 0.995)² = 1 − 0.000025 = 99.9975%
</pre>
<p class="caption">Serial dependencies drag availability below the weakest link; redundant copies push it far above any single copy.</p>
<p>The series result, 99.84%, is <strong>lower than any single component</strong>. That is about 14 hours of downtime a year even though every part looks respectable on its own. This is why microservice call chains are dangerous: a request touching ten services at 99.9% each is at best about 99.0% available (0.999<sup>10</sup> ≈ 0.990).</p>
<p>In parallel, the system fails only if <em>every</em> copy fails at once: <code>A = 1 − (1 − a)<sup>n</sup></code>. Two mediocre 99.5% servers give 99.9975%. Three give 99.99999%. Redundancy is the main tool for buying nines.</p>

<div class="callout example">
<p><strong>Worked example:</strong> a web stack has a pair of load balancers (99.9% each), three app servers (99% each, any one can carry the load) and a database with a hot standby (99.95% each, failover assumed perfect).</p>
<ul>
<li>LB tier: 1 − 0.001² = 99.9999%</li>
<li>App tier: 1 − 0.01³ = 99.9999%</li>
<li>DB tier: 1 − 0.0005² ≈ 99.99998%</li>
<li>Whole path: 0.999999 × 0.999999 × 0.9999998 ≈ 99.9998%</li>
</ul>
<p>On paper this is better than five nines. Real systems rarely hit it, because the maths assumes <em>independent</em> failures and <em>instant, flawless</em> failover. A bad deploy hits all three app servers at once; a shared power feed or availability zone takes out both LBs; failover itself takes 30 to 120 seconds. Correlated failures, not random hardware faults, dominate real downtime.</p>
</div>

<h3>SLI, SLO, SLA: measure, target, promise</h3>
<ul>
<li><strong>SLI (service level indicator)</strong>: a measured ratio of good events to valid events. Examples: the proportion of HTTP requests that return a non-5xx status; the proportion that complete in under 300 ms; the proportion of Kafka messages processed within 60 seconds of being produced; the proportion of nightly batch jobs that finish by 06:00.</li>
<li><strong>SLO (service level objective)</strong>: an internal target for an SLI over a window. "99.9% of checkout requests succeed, measured over a rolling 28 days." "99% of search requests complete in under 400 ms."</li>
<li><strong>SLA (service level agreement)</strong>: a contract with customers that carries consequences, usually service credits. It is deliberately looser than the SLO, so you get an internal warning long before you owe anyone money. A cloud provider might promise 99.9% monthly uptime and refund a percentage of the bill if it misses, while running to an internal SLO of 99.95% or better.</li>
</ul>
<p>Good SLIs are measured as close to the user as possible (at the load balancer or in the client, not on a server that might be the thing that is down) and reflect user pain. CPU usage is not an SLI: users do not care about your CPU, they care whether their request worked and how fast.</p>
<p>Pick SLOs from user expectations and business needs, not from "as high as possible". Your SLO should also be achievable given your dependencies: you cannot offer 99.99% on top of a single database whose provider promises 99.95%.</p>

<h3>Error budgets turn the SLO into a release policy</h3>
<p>If the SLO is 99.9%, the remaining 0.1% is the <strong>error budget</strong>: the amount of unreliability you are allowed to spend. A service handling 10 million requests a day has 300 million requests in 30 days, so its budget is 300,000 failed requests (or, time-based, 43.2 minutes of full outage).</p>
<p>The budget is shared between everything that causes failures: deploys, experiments, migrations, dependency outages, hardware faults. Google's SRE practice popularised a simple policy:</p>
<ul>
<li><strong>Budget remaining:</strong> ship freely. Run risky migrations, try canary experiments, deploy daily.</li>
<li><strong>Budget nearly spent:</strong> slow down, require extra review on risky changes, prioritise reliability fixes.</li>
<li><strong>Budget exhausted:</strong> freeze feature launches (security fixes excepted) until the rolling window recovers; the team works on the causes found in postmortems.</li>
</ul>
<p>This aligns incentives. Product teams want to protect the budget so they can keep shipping, and reliability work gets prioritised by data rather than by whoever argues loudest. It also tells you when you are <em>too</em> reliable: if you finish every quarter with 95% of the budget left, you could move faster or lower costs.</p>

<pre><code data-lang="yaml"># A Sloth SLO spec: Sloth generates the Prometheus recording rules and
# multi-window burn-rate alerts (SLO period is a Sloth setting, 30 days by default)
version: "prometheus/v1"
service: checkout
slos:
  - name: requests-availability
    objective: 99.9          # percent
    sli:
      events:
        # good = everything that is not a server error
        error_query: sum(rate(http_requests_total{job="checkout",code=~"5.."}[{{.window}}]))
        total_query: sum(rate(http_requests_total{job="checkout"}[{{.window}}]))
    alerting:
      name: CheckoutHighErrorRate
      page_alert:   {labels: {severity: page}}
      ticket_alert: {labels: {severity: ticket}}
</code></pre>

<h3>Measuring availability: request-based vs time-based</h3>
<table>
<thead><tr><th>Approach</th><th>How it works</th><th>Strengths</th><th>Weaknesses</th></tr></thead>
<tbody>
<tr><td>Time-based (uptime)</td><td>Probe every minute; a minute is "bad" if the probe fails or error rate exceeds a threshold</td><td>Easy to explain; matches SLA language; works at zero traffic</td><td>Hides partial outages (5% failing may count as "up"); probe path may differ from real traffic</td></tr>
<tr><td>Request-based (ratio)</td><td>good requests / valid requests over the window</td><td>Weights by real user impact; catches partial and regional failures</td><td>A failure at 3 a.m. counts less than one at peak; noisy for low-traffic services</td></tr>
<tr><td>Synthetic probes</td><td>Scripted user journeys from several regions</td><td>Detects outages even when no users arrive (or when the LB itself is down)</td><td>Only tests the paths you script</td></tr>
</tbody>
</table>
<p>Most mature teams use request-based SLIs for their main SLOs and synthetic probes as a safety net. Decide carefully what counts as "valid": client errors (4xx) usually are excluded, since a user mistyping a password is not your outage, but a surge of 429s caused by your own overloaded rate limiter is arguably yours.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when you hear "highly available", ask for a number and translate it into minutes ("99.99% is about 4 minutes a month, so failover must be automatic"). Then show the series/parallel maths on your diagram and point out the correlated-failure caveat. Mention that each extra nine roughly multiplies cost.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> setting the SLO at 100%. It is unachievable (users' own networks are less reliable than that), it leaves zero error budget so you can never deploy, and it gives no signal for trade-offs. Also avoid averaging availability across services: the user's experience is the product of the chain they actually traverse.</p>
</div>
`,
      takeaways: [
        "Availability equals MTBF divided by MTBF plus MTTR, so recovering faster is often the cheapest way to add nines.",
        "99.9% allows about 43 minutes of downtime a month and 99.99% about 4 minutes, which forces automated recovery.",
        "Components in series multiply availabilities and end below the weakest link; parallel redundancy multiplies failure probabilities instead.",
        "SLIs measure good events over valid events, SLOs set internal targets, and SLAs are looser external contracts with penalties.",
        "The error budget (100% minus the SLO) is spent by deploys and incidents and decides whether a team ships or stabilises.",
        "Independence assumptions break under correlated failures such as bad deploys or zone outages, which dominate real downtime."
      ],
      quiz: [
        { q: "A request passes through four services, each 99.9% available, all required. What is the best-case end-to-end availability?", options: ["99.9%", "About 99.6%", "About 99.99%", "About 96%"], answer: 1,
          explain: "In series availabilities multiply: 0.999 to the fourth power is about 0.996. The chain is worse than any single service, not equal to it." },
        { q: "Your SLO is 99.9% over 30 days and you serve 50 million requests in that window. How many failed requests can you absorb?", options: ["5,000", "500,000", "50,000", "5 million"], answer: 2,
          explain: "0.1% of 50 million is 50,000. That is the error budget shared by deploys, incidents and dependency failures." },
        { q: "Which is the best SLI for a user-facing API?", options: ["Average CPU utilisation of the API servers", "Number of pods running", "Uptime reported by each server's own health endpoint", "Proportion of requests at the load balancer that return non-5xx in under 300 ms"], answer: 3,
          explain: "SLIs should reflect what users experience and be measured close to them. CPU and pod counts are causes, and a server's self-reported health cannot report its own unreachability." },
        { q: "Why is an external SLA usually set looser than the internal SLO?", options: ["So the team gets warning and room to fix problems before contractual penalties apply", "Because SLAs are measured with less accurate tools", "Because customers prefer lower numbers", "Because SLOs only cover latency"], answer: 0,
          explain: "The gap between SLO and SLA is a safety margin: you breach your own objective, react, and ideally never owe service credits." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 3 'Embracing Risk' and ch. 4 'Service Level Objectives'",
        "The Site Reliability Workbook (Google), ch. 2 'Implementing SLOs'",
        "Implementing Service Level Objectives by Alex Hidalgo"
      ]
    },
    {
      id: "rel-redundancy-failover",
      title: "Redundancy, failover and single points of failure",
      minutes: 15,
      level: "Intermediate",
      summary: "How to find single points of failure layer by layer, choose between active-active and active-passive designs, and make failover fast, safe and tested.",
      body: `
<p>The parallel-availability formula from the previous lesson only helps if there really is a second copy ready to take over, something notices the first copy has died, and traffic actually moves. Each of those three steps is a place where real systems fail. This lesson is about building redundancy that works when you need it: hunting single points of failure (SPOFs), picking a standby model, and understanding the mechanics and timing of failover, including the nasty case where both copies think they are in charge.</p>

<h3>Hunt single points of failure by walking the request path</h3>
<p>A <strong>single point of failure</strong> is any component whose failure alone takes the service down. The reliable way to find them is to draw the full path of a request, then point at each box and arrow and ask "what if this disappears right now?" Include the things that are not on the hot path but are still needed: DNS, certificates, the deploy pipeline, the secrets store, the people.</p>
<pre class="diagram">
  Users
    │
    ▼
 ┌──────────┐   (1) one DNS provider?   (2) one TLS cert, expiring?
 │   DNS    │
 └────┬─────┘
      ▼
 ┌──────────┐   (3) a single load balancer instance
 │    LB    │
 └────┬─────┘
      ▼
 ┌──────────┐ ┌──────────┐   app tier: 2 instances, but (4) both
 │  App 1   │ │  App 2   │   in the same availability zone
 └────┬─────┘ └────┬─────┘
      ├────────────┤
      ▼            ▼
 ┌──────────┐ ┌──────────┐ ┌──────────────┐
 │  Redis   │ │ Postgres │ │ Payments API │  (5) cache with no replica
 │ (1 node) │ │(1 primary│ │ (3rd party)  │  (6) DB, no standby
 └──────────┘ │ no repl.)│ └──────────────┘  (7) one external provider
              └──────────┘
  Off-path: (8) cron box running billing jobs  (9) one NAT gateway
            (10) only one engineer knows how to restore the DB
</pre>
<p class="caption">A walk-through of a "redundant" two-server app reveals ten single points of failure.</p>
<p>Fixes, roughly in order of impact: a database standby with automatic failover; spreading app instances across at least two availability zones (AZs); a managed or paired load balancer; a Redis replica (or designing the app to survive cache loss, see the Caching module); running scheduled jobs on a cluster scheduler with leader election instead of one cron box; a NAT gateway per AZ; certificate automation; a documented, rehearsed restore runbook. For the third-party payment provider, the options are a second provider behind an abstraction, or graceful degradation (queue the payment and confirm later).</p>

<h3>Redundancy at each layer</h3>
<table>
<thead><tr><th>Layer</th><th>Typical redundancy</th><th>Failover mechanism</th></tr></thead>
<tbody>
<tr><td>DNS</td><td>Two providers or a managed anycast provider</td><td>Resolvers retry other name servers automatically</td></tr>
<tr><td>Load balancer</td><td>Managed multi-AZ LB, or a pair sharing a virtual IP (VRRP/keepalived)</td><td>VIP moves to the backup within seconds</td></tr>
<tr><td>Stateless app</td><td>N+1 or N+2 instances across AZs</td><td>LB health checks remove dead instances</td></tr>
<tr><td>Cache</td><td>Replicas, or a cluster with replicated shards</td><td>Sentinel or cluster promotes a replica</td></tr>
<tr><td>Database</td><td>Synchronous standby in another AZ plus async read replicas</td><td>Orchestrator promotes standby, endpoint repointed</td></tr>
<tr><td>Region</td><td>Second region, warm or active</td><td>DNS or global LB shifts traffic (see Scaling: multi-region)</td></tr>
</tbody>
</table>
<p>Stateless tiers are easy: any instance can serve any request, so redundancy is just "run more of them". <strong>State is what makes redundancy hard</strong>, because the copies must be kept in sync and only one may accept writes (unless you have chosen a multi-leader or leaderless design, covered in Databases: replication).</p>
<p>Capacity matters as much as copies. If two app servers each run at 70% CPU and one dies, the survivor gets 140% and falls over too, turning a partial failure into a total one. Size for <strong>N+1</strong> (lose any one and still carry peak) or N+2 (survive a failure during maintenance). For two regions in active-active, each must be able to carry 100% of traffic, so neither should normally exceed about 50% utilisation.</p>

<h3>Active-active vs active-passive</h3>
<ul>
<li><strong>Active-active:</strong> all copies serve traffic all the time. No idle hardware, and failover is just "stop sending traffic to the dead one". It is easy for stateless tiers, hard for writable state (conflicts, see Distributed systems).</li>
<li><strong>Active-passive:</strong> one primary serves; a standby waits. The standby's readiness defines the variant:
<ul>
<li><strong>Hot standby:</strong> running, receiving replicated data continuously, can take over in seconds.</li>
<li><strong>Warm standby:</strong> running but scaled down or lagging; needs minutes to scale up or catch up.</li>
<li><strong>Cold standby:</strong> not running; provisioned from images and backups on demand. Hours.</li>
</ul></li>
</ul>
<table>
<thead><tr><th>Model</th><th>Failover time</th><th>Cost</th><th>Main risk</th></tr></thead>
<tbody>
<tr><td>Active-active</td><td>Seconds (health checks)</td><td>High, but no idle capacity</td><td>Write conflicts; correlated overload on failover</td></tr>
<tr><td>Hot standby</td><td>Seconds to ~2 minutes</td><td>About 2x for that tier</td><td>Standby never exercised; split brain</td></tr>
<tr><td>Warm standby</td><td>Minutes</td><td>Moderate</td><td>Scale-up slower than expected under pressure</td></tr>
<tr><td>Cold standby</td><td>Hours</td><td>Low</td><td>Restore process broken or untested</td></tr>
</tbody>
</table>

<h3>Failover time = detection + decision + promotion + redirection</h3>
<p>Failover is not instant, and the biggest component is often <em>detection</em>. You cannot distinguish a dead node from a slow one or from a network partition (see Distributed: failure modes), so detectors use timeouts: "no heartbeat for X seconds means dead". Short timeouts fail over faster but trigger false failovers during GC pauses or brief network blips; each false failover is itself a small outage.</p>
<div class="callout example">
<p><strong>Worked example:</strong> a Postgres primary dies. The failover manager (for example Patroni) uses a 10-second leader lease renewed every 3 seconds. Timeline:</p>
<ul>
<li>Detection: the lease expires, up to 10 s after the crash.</li>
<li>Decision and promotion: the most up-to-date replica acquires the lock in the consensus store (etcd) and promotes itself, about 2 to 5 s.</li>
<li>Redirection: if clients find the primary by a DNS name with a 60 s TTL, some will keep connecting to the dead address for up to a minute, plus any client-side DNS caching. If they go through a proxy or a virtual IP that moves, this drops to a second or two.</li>
<li>Connection pools: applications must drop broken connections and reconnect; misconfigured pools can hold dead connections for minutes.</li>
</ul>
<p>Total: roughly 15 seconds with a proxy, 75+ seconds with DNS. Managed databases advertise failover in a similar range; AWS describes RDS Multi-AZ failover as typically taking one to two minutes.</p>
</div>

<h3>Database failover: what you lose depends on replication mode</h3>
<p>With <strong>asynchronous replication</strong>, the primary acknowledges a commit before the standby has it. If the primary dies, the last few hundred milliseconds (or more, under lag) of acknowledged writes are lost when the standby is promoted. With <strong>synchronous replication</strong> the commit waits for the standby, so nothing acknowledged is lost, at the cost of extra write latency (a cross-AZ round trip, typically 1 to 2 ms) and the risk that a slow standby stalls writes. Common practice is one synchronous standby in another AZ plus asynchronous replicas for reads and cross-region DR. The details of replication lag and leader election are in Databases: replication and Distributed: consensus.</p>

<h3>Split brain: two primaries is worse than none</h3>
<p>If the old primary was not dead but merely partitioned, it may keep accepting writes while the new primary does too. The two copies diverge and you get conflicting, possibly unrecoverable data. Defences (covered in depth in the Distributed module):</p>
<ul>
<li><strong>Quorum:</strong> only promote with agreement from a majority of an odd-sized group (3 or 5 voters), so a minority side cannot elect its own leader.</li>
<li><strong>Leases:</strong> the primary may only serve writes while it holds an unexpired lease; it steps down when it cannot renew.</li>
<li><strong>Fencing:</strong> make the old primary unable to do harm: revoke its storage access, or shut it down (STONITH, "shoot the other node in the head"), or attach monotonically increasing fencing tokens that downstream storage checks.</li>
</ul>

<h3>Untested failover is a hope, not a plan</h3>
<p>Standbys rot: a config drift, a missing firewall rule, an expired credential, or a replica that silently stopped replicating three weeks ago. Test failover regularly by actually doing it: planned switchovers during business hours, killing instances in staging and production (see the chaos engineering lesson), and alerting on replication lag and standby health. Teams that fail over monthly find these problems on a calm Tuesday instead of during a real outage.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> after drawing your design, volunteer an SPOF sweep: "The LB is managed and multi-AZ, app servers are N+1 across three AZs, Postgres has a synchronous standby with automatic failover via a quorum-based manager, so promotion takes about 15 to 30 seconds and we lose no committed writes." Then name the remaining risk (a regional outage) and what it would cost to remove.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> health checks that are too shallow or too deep. A check that only returns 200 from the web framework misses a dead database connection; a check that fails whenever any dependency is slow can make the LB eject <em>every</em> instance at once during a dependency blip, turning a partial degradation into a full outage.</p>
</div>
`,
      takeaways: [
        "Find single points of failure by walking every box and arrow of the request path, including DNS, certificates, cron jobs, NAT gateways and people.",
        "Redundancy needs spare capacity too: size for N+1, and run each of two active regions at no more than about half capacity.",
        "Active-active removes idle capacity but complicates writes; active-passive standbys are hot (seconds), warm (minutes) or cold (hours).",
        "Failover time is detection plus promotion plus redirection, and DNS TTLs and stale connection pools often dominate.",
        "Asynchronous replication can lose acknowledged writes on failover; synchronous replication avoids that at a latency cost.",
        "Prevent split brain with quorums, leases and fencing, and rehearse failover regularly so the standby actually works."
      ],
      quiz: [
        { q: "Two app servers each run at 75% CPU at peak. One fails. What is the most likely outcome?", options: ["The survivor handles the load at 75%", "The LB automatically halves the traffic", "The survivor is overloaded at about 150% and may fail too, causing a full outage", "Nothing, because health checks will restart the failed server instantly"], answer: 2,
          explain: "Redundancy without spare capacity cascades. N+1 sizing means each server must be able to absorb the failed one's share of peak load." },
        { q: "Clients locate the database primary through a DNS record with a 300-second TTL. What is the main consequence during failover?", options: ["Some clients may keep connecting to the dead primary for up to five minutes", "Failover becomes synchronous", "Writes are guaranteed not to be lost", "Split brain is impossible"], answer: 0,
          explain: "Redirection time is part of failover time. Cached DNS answers keep pointing to the old address; a proxy or moving virtual IP shortens this." },
        { q: "Which mechanism specifically stops a partitioned old primary from corrupting data after a new primary is elected?", options: ["Increasing the replication factor", "Lowering the heartbeat timeout", "Adding read replicas", "Fencing, for example tokens checked by storage or forcibly shutting down the old node"], answer: 3,
          explain: "Fencing ensures the old leader cannot act even if it still believes it is leader. Shorter timeouts make false failovers more likely and do not prevent two leaders." },
        { q: "Which standby type typically gives failover within seconds but costs about double for that tier?", options: ["Cold standby", "Hot standby", "Backup and restore", "Warm standby"], answer: 1,
          explain: "A hot standby runs at full size and replicates continuously, so it can take over quickly. Warm standbys need scaling or catch-up, cold ones need provisioning." }
      ],
      reading: [
        "Designing Data-Intensive Applications, ch. 5 'Replication' (handling node outages, failover)",
        "Site Reliability Engineering (Google), ch. 22 'Addressing Cascading Failures'",
        "Release It! by Michael Nygard, ch. on stability patterns"
      ]
    },
    {
      id: "rel-disaster-recovery",
      title: "Disaster recovery: RPO, RTO and backups that actually restore",
      minutes: 15,
      level: "Intermediate",
      summary: "How RPO and RTO define recovery requirements, which backup types and DR strategies meet them at what cost, and how to survive ransomware and your own mistakes.",
      body: `
<p>Redundancy protects you from a machine or a zone dying. It does <em>not</em> protect you from an engineer running <code>DROP TABLE</code> on production, a bug that corrupts rows for six hours, ransomware encrypting your volumes, or a whole region going dark. Replication faithfully copies the mistake to every replica within milliseconds. <strong>Disaster recovery (DR)</strong> is the set of plans and copies that let you get back to a known-good state after the bad thing has already happened. Two numbers drive every DR decision, and every design conversation about DR should start by pinning them down.</p>

<h3>RPO and RTO: how much data you can lose and how long you can be down</h3>
<ul>
<li><strong>RPO (recovery point objective):</strong> the maximum acceptable data loss, measured in time. An RPO of 5 minutes means that after recovery, at most the last 5 minutes of writes may be missing. It is set by how often you copy data somewhere safe.</li>
<li><strong>RTO (recovery time objective):</strong> the maximum acceptable time from the disaster until service is restored. It is set by how fast you can detect, decide, restore data and bring compute back.</li>
</ul>
<pre class="diagram">
   last good copy        disaster              service restored
         │                   │                        │
 ────────●───────────────────✖────────────────────────●──────▶ time
         │◀────── RPO ──────▶│◀──────── RTO ─────────▶│
         │  writes made here │ detect → decide →      │
         │  are lost         │ restore → verify →     │
         │                   │ switch traffic         │
</pre>
<p class="caption">RPO looks backwards from the disaster (lost data); RTO looks forwards (downtime).</p>
<p>Both are business decisions with engineering prices. A payments ledger might need RPO of zero and RTO of minutes; an internal analytics dashboard might accept RPO of 24 hours and RTO of a day. Ask "what does an hour of downtime cost, and what does losing an hour of orders cost?" and compare that to the cost of the DR setup. Different data in the same company usually deserves different targets.</p>

<h3>Backup types</h3>
<table>
<thead><tr><th>Type</th><th>What it copies</th><th>Pros</th><th>Cons</th></tr></thead>
<tbody>
<tr><td>Full</td><td>Everything, every time</td><td>Simplest restore: one artefact</td><td>Slow and large; usually weekly or daily at most</td></tr>
<tr><td>Incremental</td><td>Changes since the last backup of any kind</td><td>Small and fast to take</td><td>Restore needs the full plus every increment in order; one broken link breaks the chain</td></tr>
<tr><td>Differential</td><td>Changes since the last full</td><td>Restore needs only full plus latest differential</td><td>Grows each day until the next full</td></tr>
<tr><td>Storage snapshot</td><td>Block-level copy-on-write image of a volume</td><td>Near-instant to take; cheap incremental storage</td><td>Crash-consistent only unless the DB is quiesced; often lives in the same account and region</td></tr>
<tr><td>Logical dump</td><td>SQL or rows (e.g. pg_dump)</td><td>Portable across versions; can restore one table</td><td>Very slow for large databases</td></tr>
<tr><td>PITR (base backup + WAL)</td><td>A physical base backup plus the continuous write-ahead log</td><td>Restore to any second, e.g. just before the bad DELETE</td><td>Replay time grows with WAL volume since the base backup</td></tr>
</tbody>
</table>
<p><strong>Point-in-time recovery</strong> is the workhorse for databases. The write-ahead log (see Databases: storage engines) already records every change, so you archive each WAL segment to object storage as it fills, plus a periodic base backup. To recover, you restore the base backup and replay WAL up to a chosen timestamp. Your RPO becomes "how often WAL is shipped", often under a minute.</p>
<pre><code data-lang="bash"># postgresql.conf on the primary: continuously archive WAL to object storage
#   wal_level = replica
#   archive_mode = on
#   archive_command = 'wal-g wal-push %p'
#   archive_timeout = 60          # force a segment switch at least every 60 s (RPO ~1 min)

# Nightly base backup (cron or a scheduler)
wal-g backup-push /var/lib/postgresql/16/main

# Disaster: someone ran a bad DELETE at 09:41:30 UTC. Restore to 09:41:00 on a NEW host.
wal-g backup-fetch /var/lib/postgresql/16/main LATEST
cat &gt;&gt; /var/lib/postgresql/16/main/postgresql.auto.conf &lt;&lt;'EOF'
restore_command = 'wal-g wal-fetch %f %p'
recovery_target_time = '2026-03-14 09:41:00+00'
recovery_target_action = 'promote'
EOF
touch /var/lib/postgresql/16/main/recovery.signal
systemctl start postgresql      # replays WAL up to the target, then opens for writes
</code></pre>

<div class="callout example">
<p><strong>Worked example:</strong> a 2 TB Postgres database, nightly base backup at 02:00, WAL archived every 60 seconds, about 50 GB of WAL per day. A bad migration corrupts data at 17:00.</p>
<ul>
<li>RPO: at most about 1 minute of WAL not yet archived, so roughly 1 minute. Good.</li>
<li>Restore base backup from object storage at about 250 MB/s: 2,000,000 MB / 250 = 8,000 s, about 2.2 hours.</li>
<li>Replay 15 hours of WAL (about 31 GB): typically tens of minutes depending on hardware.</li>
<li>Verification, application cutover, cache warm-up: 30 to 60 minutes.</li>
<li>Realistic RTO: about 3.5 to 4 hours.</li>
</ul>
<p>If the business needs RTO of 30 minutes, backups alone cannot do it; you need a <em>delayed replica</em> (a standby that deliberately applies WAL one hour late, so you can stop it before the bad change arrives) or a warm standby plus PITR for logical mistakes.</p>
</div>

<h3>The 3-2-1 rule</h3>
<p>Keep at least <strong>3</strong> copies of data, on <strong>2</strong> different media or storage systems, with <strong>1</strong> copy off-site. In cloud terms: the production database, a backup in object storage in the same region, and a copy replicated to another region, ideally in a <em>different account</em> with separate credentials. A modern extension is <strong>3-2-1-1-0</strong>: one copy offline or immutable, and zero errors in verified restores.</p>

<h3>DR strategies: pay more, recover faster</h3>
<table>
<thead><tr><th>Strategy</th><th>What runs in the DR region</th><th>Typical RPO / RTO</th><th>Relative cost</th></tr></thead>
<tbody>
<tr><td>Backup and restore</td><td>Nothing; backups copied there</td><td>Hours / hours to a day</td><td>Low</td></tr>
<tr><td>Pilot light</td><td>Data replicated continuously; core infra defined but compute off or minimal</td><td>Minutes / tens of minutes to hours</td><td>Low to medium</td></tr>
<tr><td>Warm standby</td><td>A scaled-down but fully working copy of the stack</td><td>Seconds to minutes / minutes</td><td>Medium to high</td></tr>
<tr><td>Multi-site active-active</td><td>Full capacity serving live traffic in every region</td><td>Near zero / near zero</td><td>Highest; plus data-consistency complexity</td></tr>
</tbody>
</table>
<p>These names come from common cloud DR guidance and map onto the hot/warm/cold vocabulary from the previous lesson, but at region scope. Active-active is covered in Scaling: multi-region; it is the only option with near-zero RTO, but it forces you to solve cross-region writes (conflicts, or partitioning users to a home region). Most companies run warm standby or pilot light for the core and backup-and-restore for everything else.</p>
<p>Infrastructure as code is what makes pilot light and backup-and-restore viable: if your entire environment is defined in Terraform or similar, a DR region can be created in minutes rather than rebuilt by memory.</p>

<h3>Restore drills: a backup you have not restored is a rumour</h3>
<p>The most common DR failure is not a missing backup; it is a backup that turns out to be empty, corrupt, incomplete, encrypted with a lost key, or that takes ten times longer to restore than anyone guessed. In a widely reported 2017 incident, GitLab.com lost about six hours of production database changes after an engineer accidentally deleted data on the primary, and several of the backup mechanisms they believed were running turned out not to be working.</p>
<ul>
<li>Automate restore tests: every day, restore last night's backup to a scratch instance and run sanity queries (row counts, latest timestamps, checksums).</li>
<li>Time the restore and compare it against the RTO; alert when it drifts.</li>
<li>Run a full DR exercise (fail a region over) at least once or twice a year.</li>
<li>Monitor backup jobs as first-class services: alert on "no successful backup in 26 hours", not just on failure messages.</li>
</ul>

<h3>Ransomware and insider risk: make backups immutable</h3>
<p>Attackers who gain admin credentials go for the backups first, because deleting them makes a ransom far more likely to be paid. Defences:</p>
<ul>
<li><strong>Immutable storage:</strong> write-once-read-many (WORM) object locks with a retention period (e.g. S3 Object Lock in compliance mode) so nobody, including the root account, can delete or overwrite backups until retention expires.</li>
<li><strong>Separate blast radius:</strong> copy backups to a separate account or project with different credentials and no standing access from production.</li>
<li><strong>Deletion protection:</strong> require MFA or multi-person approval to delete backups or shorten retention.</li>
<li><strong>Retention long enough to predate the compromise:</strong> attackers often lurk for weeks; 7 days of backups may all be already infected.</li>
<li><strong>Protect the keys:</strong> if backups are encrypted, the KMS keys must survive the same disaster (see Security: encryption).</li>
</ul>

<div class="callout tip">
<p><strong>Interview tip:</strong> distinguish clearly between high availability (surviving component failure, mostly automatic, measured in seconds) and disaster recovery (recovering from data loss or regional loss, measured by RPO and RTO). Then state the numbers: "RPO of 1 minute via continuous WAL archiving, RTO of about 15 minutes via a warm standby in a second region."</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> treating replication as a backup. Replicas copy deletes and corruption instantly. You need copies that are <em>behind</em> production in time (backups, PITR, delayed replicas) and <em>isolated</em> from it in credentials.</p>
</div>
`,
      takeaways: [
        "RPO is the maximum tolerable data loss and is set by how often data is copied; RTO is the maximum tolerable downtime and is set by how fast you can restore.",
        "Replication is not backup: it copies mistakes and corruption instantly, so you also need point-in-time copies isolated from production.",
        "Point-in-time recovery from a base backup plus archived WAL gives RPO of about a minute, but restore time grows with database size.",
        "DR strategies range from backup and restore to pilot light, warm standby and active-active, trading cost for faster recovery.",
        "Follow 3-2-1 and keep at least one immutable copy in a separate account to survive ransomware and compromised credentials.",
        "Automate and time restore drills; an untested backup should be assumed not to work."
      ],
      quiz: [
        { q: "Backups run every 4 hours and a full restore takes 2 hours. Ignoring detection time, what are the worst-case RPO and RTO?", options: ["RPO 2 hours, RTO 4 hours", "RPO 4 hours, RTO 6 hours", "RPO 0, RTO 2 hours", "RPO 4 hours, RTO 2 hours"], answer: 3,
          explain: "RPO is the gap since the last good copy, up to 4 hours. RTO is the time to restore service, about 2 hours here. They measure different directions in time." },
        { q: "A developer accidentally deletes a large set of rows. The database has two synchronous replicas. Why don't the replicas help?", options: ["Replicas apply the delete within milliseconds, so they contain the same loss", "Synchronous replicas cannot be promoted", "Replicas only store indexes", "Replicas are read-only so cannot be restored"], answer: 0,
          explain: "Replication protects against hardware failure, not logical mistakes. You need PITR or a delayed replica to get back to just before the delete." },
        { q: "Which DR strategy keeps data continuously replicated to the DR region but leaves most compute switched off until needed?", options: ["Backup and restore", "Multi-site active-active", "Pilot light", "Warm standby"], answer: 2,
          explain: "Pilot light keeps the core, the data, live and the rest ready to be started. Warm standby runs a scaled-down working copy; backup and restore has no live replication." },
        { q: "What most directly protects backups from an attacker who has stolen production admin credentials?", options: ["Encrypting backups with the same key as production", "Immutable object lock with retention, stored in a separate account", "Taking backups more frequently", "Keeping backups on the same volume as the database"], answer: 1,
          explain: "Immutability prevents deletion even by privileged users, and a separate account removes the stolen credentials' reach. Frequency does not help if backups can be deleted." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 26 'Data Integrity: What You Read Is What You Wrote'",
        "AWS whitepaper 'Disaster Recovery of Workloads on AWS: Recovery in the Cloud'",
        "PostgreSQL documentation, 'Continuous Archiving and Point-in-Time Recovery (PITR)'"
      ]
    },
    {
      id: "rel-observability",
      title: "Observability: logs, metrics, traces and alerting",
      minutes: 17,
      level: "Intermediate",
      summary: "The three telemetry signals, what to measure (golden signals, RED, USE), how cardinality and sampling control cost, and how to alert on SLO burn rate instead of noise.",
      body: `
<p>A distributed system fails in ways nobody predicted: one shard is slow, one tenant sends a pathological query, one pod has a bad DNS cache. <strong>Monitoring</strong> answers questions you thought of in advance ("is CPU high?"). <strong>Observability</strong> is the property of being able to answer <em>new</em> questions about the system's internal state from its outputs, without shipping new code: "why are checkout requests from Android users in Brazil slow since 14:05?" The raw material is telemetry, traditionally split into three signals: logs, metrics and traces. Each is cheap at something and expensive at something else, and good systems use all three, linked together.</p>

<h3>Logs: discrete events, best when structured</h3>
<p>A log line records that something happened. Free-text logs ("User 42 failed to pay") are easy to write and miserable to query at scale. <strong>Structured logs</strong> emit key-value records, usually JSON, so the log platform can index and filter fields:</p>
<pre><code data-lang="json">{"ts":"2026-03-14T14:05:12.341Z","level":"error","service":"checkout",
 "trace_id":"4bf92f3577b34da6a3ce929d0e0e4736","span_id":"00f067aa0ba902b7",
 "user_id":"u_8812","order_id":"o_55120","event":"payment_failed",
 "provider":"stripe","http_status":502,"latency_ms":3012}
</code></pre>
<ul>
<li><strong>Correlation IDs:</strong> generate a request ID (or use the trace ID) at the edge and propagate it through every service, queue message and log line. Then one search pulls the full story of a request across 15 services.</li>
<li><strong>Levels and sampling:</strong> keep errors at 100%, sample successful-request logs (say 1%) at high volume. Logs are typically the most expensive signal per byte: a service at 5,000 requests per second logging 1 KB per request writes about 430 GB a day.</li>
<li><strong>Never log secrets or raw PII</strong> (passwords, tokens, full card numbers); logs get copied widely and kept long.</li>
</ul>

<h3>Metrics: cheap numeric time series</h3>
<p>A metric is a number sampled over time, identified by a name and labels, for example <code>http_requests_total{service="checkout",route="/pay",code="502"}</code>. Metrics are pre-aggregated, so storing them costs the same at 10 or 10,000 requests per second. They power dashboards and alerts.</p>
<table>
<thead><tr><th>Type</th><th>Meaning</th><th>Example</th></tr></thead>
<tbody>
<tr><td>Counter</td><td>Only goes up (resets on restart); you graph its rate</td><td>Requests served, errors, bytes sent</td></tr>
<tr><td>Gauge</td><td>A value that goes up and down</td><td>Queue depth, memory in use, active connections</td></tr>
<tr><td>Histogram</td><td>Counts observations into buckets so percentiles can be computed and aggregated across instances</td><td>Request latency, payload size</td></tr>
<tr><td>Summary</td><td>Percentiles computed on each instance</td><td>Latency when aggregation is not needed (you cannot average p99s)</td></tr>
</tbody>
</table>
<p><strong>Cardinality</strong> is the number of unique label combinations, and each one is a separate time series in memory. It multiplies: 20 routes × 5 status classes × 50 pods = 5,000 series, fine. Add a <code>user_id</code> label with a million users and you have 5 billion potential series, which will take down your Prometheus. Rule: labels must have small, bounded value sets. High-cardinality detail (user, order, trace) belongs in logs and traces.</p>

<h3>Distributed tracing: the shape of one request</h3>
<p>A <strong>trace</strong> follows a single request through every service it touches. It is a tree of <strong>spans</strong>; each span is a timed operation with a trace ID, its own span ID, its parent's span ID, and attributes. <strong>Context propagation</strong> passes the IDs between processes, in the W3C standard <code>traceparent</code> HTTP header or in message headers for queues.</p>
<pre class="diagram">
 trace_id 4bf9…  (total 820 ms)
 ┌──────────────────────────────────────────────────────────┐
 │ api-gateway  POST /checkout                       820 ms │
 └──┬───────────────────────────────────────────────────────┘
    │ ┌───────────────────────────────────────────────────┐
    └▶│ checkout-svc  place_order                  790 ms │
      └─┬──────────────┬──────────────────────────────────┘
        │ ┌──────────┐ │ ┌──────────────────────────────┐
        ├▶│ inventory│ └▶│ payment-svc  charge   690 ms │
        │ │  45 ms   │   └─┬────────────────────────────┘
        │ └──────────┘     │ ┌──────────────────────────┐
        │                  └▶│ HTTP POST provider 655 ms│ ◀ culprit
        │                    └──────────────────────────┘
        │ ┌──────────┐
        └▶│ db INSERT│  each box = span(id, parent_id,
          │  12 ms   │  start, duration, attributes)
          └──────────┘
</pre>
<p class="caption">A trace waterfall shows immediately that the external payment call, not the database, explains the slow checkout.</p>
<p>Tracing every request is expensive, so traces are <strong>sampled</strong>:</p>
<ul>
<li><strong>Head-based sampling:</strong> decide at the start (keep 1%) and propagate the decision. Cheap, but you will probably throw away the one slow or failed request you needed.</li>
<li><strong>Tail-based sampling:</strong> buffer all spans briefly in a collector, then keep traces that were slow, errored, or belong to interesting tenants, plus a small random baseline. Better signal, more infrastructure.</li>
</ul>
<p><strong>OpenTelemetry</strong> is the vendor-neutral standard for emitting all three signals: one SDK and wire format, and a collector that can route data to Prometheus, Jaeger, a commercial vendor, or several at once.</p>
<pre><code data-lang="python">from opentelemetry import trace
from prometheus_client import Counter, Histogram

tracer = trace.get_tracer("checkout")
REQS = Counter("checkout_requests_total", "Checkout requests", ["outcome"])
LAT = Histogram("checkout_latency_seconds", "Checkout latency",
                buckets=[0.05, 0.1, 0.25, 0.5, 1, 2.5, 5])

def place_order(order):
    # Child of the current span, e.g. the server span that HTTP instrumentation
    # created from the incoming traceparent header
    with tracer.start_as_current_span("place_order") as span, LAT.time():
        span.set_attribute("order.item_count", len(order.items))
        try:
            charge(order)                 # instrumented HTTP client adds its own span
            REQS.labels(outcome="ok").inc()
        except PaymentError as e:
            span.record_exception(e)
            REQS.labels(outcome="payment_error").inc()   # bounded label values only
            raise
</code></pre>

<h3>What to measure: golden signals, RED and USE</h3>
<ul>
<li><strong>Four golden signals</strong> (Google SRE): <em>latency</em> (separate successful and failed requests, since fast errors skew averages), <em>traffic</em> (requests per second), <em>errors</em> (rate of failures, including wrong answers), <em>saturation</em> (how full the most constrained resource is: queue depth, thread pool, connection pool).</li>
<li><strong>RED method</strong> for request-driven services: <em>Rate</em>, <em>Errors</em>, <em>Duration</em> (as a histogram). One standard dashboard row per service.</li>
<li><strong>USE method</strong> for resources (CPU, disk, NIC, connection pools): <em>Utilisation</em>, <em>Saturation</em> (queued work), <em>Errors</em>.</li>
</ul>
<p>RED tells you users are hurting; USE helps you find which resource is the reason. Always look at percentiles (p50, p95, p99), never just averages: an average of 80 ms can hide a p99 of 4 seconds that every heavy user experiences.</p>

<h3>Dashboards: top-down, few, and linked</h3>
<p>A good service dashboard starts with SLO status and RED at the top, then dependencies, then resources (USE), with a time picker shared across panels. Link panels to the matching logs and traces ("exemplars" attach a trace ID to a histogram bucket, so you can click from a latency spike straight into a slow trace). Hundreds of unowned dashboards are noise; keep a few that a sleepy on-call engineer can read at 3 a.m.</p>

<h3>Alert on symptoms and on error-budget burn rate</h3>
<p>Page a human only when users are hurting or about to be, and only when a human can act. Alerts on causes (CPU at 90%, one pod restarted) are noisy; the system may be fine. Alert on symptoms that map to the SLO.</p>
<p>A naive "error rate above 0.1% for 5 minutes" alert pages on harmless blips and misses slow leaks. The better approach, from the Google SRE Workbook, is <strong>burn rate</strong>: how fast you are consuming the error budget relative to plan. Burn rate 1 spends exactly the whole budget over the SLO window; burn rate 10 spends it ten times faster.</p>
<div class="callout example">
<p><strong>Worked example:</strong> SLO 99.9% over 30 days (720 hours), so budget is a 0.1% error ratio.</p>
<ul>
<li><strong>Fast burn, page:</strong> burn rate 14.4 over the last 1 hour (error ratio above 14.4 × 0.1% = 1.44%). Spends 14.4 × 1/720 = 2% of the monthly budget in one hour; at that pace the whole budget is gone in about 2 days.</li>
<li><strong>Medium burn, page:</strong> burn rate 6 over 6 hours (error ratio above 0.6%): 6 × 6/720 = 5% of budget.</li>
<li><strong>Slow burn, ticket:</strong> burn rate 1 over 3 days: 72/720 = 10% of budget. Not urgent, but needs fixing this week.</li>
</ul>
<p>Each alert also requires a <strong>short window</strong> (about 1/12 of the long one: 5 minutes for the 1-hour alert) to still be burning. The long window proves the problem is significant; the short window makes the alert stop quickly after recovery instead of firing for an hour.</p>
</div>
<pre><code data-lang="yaml"># Prometheus alerting rule: multi-window, multi-burn-rate page
groups:
  - name: checkout-slo
    rules:
      - record: job:error_ratio:rate1h
        expr: sum(rate(http_requests_total{job="checkout",code=~"5.."}[1h]))
              / sum(rate(http_requests_total{job="checkout"}[1h]))
      - record: job:error_ratio:rate5m
        expr: sum(rate(http_requests_total{job="checkout",code=~"5.."}[5m]))
              / sum(rate(http_requests_total{job="checkout"}[5m]))
      - alert: CheckoutErrorBudgetFastBurn
        expr: job:error_ratio:rate1h &gt; (14.4 * 0.001)
              and job:error_ratio:rate5m &gt; (14.4 * 0.001)
        labels: {severity: page}
        annotations:
          summary: "Checkout burning error budget 14x too fast"
          runbook: "runbooks/checkout-errors.md"
</code></pre>

<div class="callout tip">
<p><strong>Interview tip:</strong> when asked "how would you monitor this?", answer in layers: RED metrics per service with an SLO and burn-rate alerts, structured logs with trace IDs, distributed tracing with tail sampling, and USE metrics on the bottleneck resources (DB connections, queue lag). Mention cardinality limits. The Case studies module includes a full metrics and monitoring system design.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> alert fatigue. If on-call gets 30 pages a week and most need no action, people start ignoring them and the real one gets missed. Every page should be actionable, urgent and linked to a runbook; delete or downgrade the rest.</p>
</div>
`,
      takeaways: [
        "Logs record detailed events, metrics are cheap aggregated time series, and traces show one request's path; link them with a shared trace ID.",
        "Keep metric labels low-cardinality; per-user or per-request detail belongs in logs and traces.",
        "Tracing uses spans with parent IDs propagated in headers such as W3C traceparent, and tail-based sampling keeps the slow and failed traces.",
        "Use the golden signals or RED for services and USE for resources, and look at percentiles rather than averages.",
        "Page on user-facing symptoms using multi-window burn-rate alerts, for example 14.4x burn over 1 hour confirmed by the last 5 minutes."
      ],
      quiz: [
        { q: "A team adds a customer_id label to a request-latency histogram with 12 buckets. They have 2 million customers. What is the main problem?", options: ["Histograms cannot have labels", "Latency will be measured less accurately", "Series cardinality explodes into tens of millions, overwhelming the metrics store", "Customer IDs are not strings"], answer: 2,
          explain: "Every label value combination times every bucket is a separate time series. Unbounded labels belong in logs or trace attributes, not metrics." },
        { q: "With a 99.9% SLO over 30 days, roughly what fraction of the monthly error budget does a burn rate of 14.4 sustained for one hour consume?", options: ["2%", "14.4%", "0.1%", "50%"], answer: 0,
          explain: "Burn rate times window over SLO period: 14.4 times 1 hour divided by 720 hours is 2%. That pace would exhaust the budget in about two days." },
        { q: "Why is tail-based sampling often preferred over 1% head-based sampling for traces?", options: ["It needs no collector", "It records fewer spans per trace", "It removes the need for context propagation", "It decides after the request completes, so it can keep the slow and failed traces you actually want"], answer: 3,
          explain: "Head-based sampling decides blindly at the start and will usually drop the rare interesting request. Tail sampling buffers spans and chooses with full knowledge, at the cost of collector infrastructure." },
        { q: "Which alert is most appropriate to page an on-call engineer at night?", options: ["CPU above 85% on one node for 10 minutes", "Checkout error-budget burn rate above 14x over both 1 hour and 5 minutes", "A pod restarted once", "Disk usage at 60%"], answer: 1,
          explain: "Pages should fire on user-visible symptoms that threaten the SLO and need action. The others are causes or trends that, at most, deserve a ticket." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 6 'Monitoring Distributed Systems'",
        "The Site Reliability Workbook (Google), ch. 5 'Alerting on SLOs'",
        "Observability Engineering by Charity Majors, Liz Fong-Jones and George Miranda",
        "Dapper, a Large-Scale Distributed Systems Tracing Infrastructure (Google, 2010)"
      ]
    },
    {
      id: "rel-deployment",
      title: "Safe deployments: CI/CD, rollout strategies and schema migrations",
      minutes: 17,
      level: "Intermediate",
      summary: "How to ship changes many times a day without outages: CI/CD pipelines, rolling, blue-green, canary and shadow releases, feature flags, automated rollback and expand-and-contract migrations.",
      body: `
<p>Change is the single largest cause of production incidents. Google's SRE book estimates that roughly 70% of its outages are caused by changes to a live system (binary deploys and configuration pushes), not by hardware. The answer is not to deploy less (large, infrequent releases are riskier and harder to debug) but to make each change small, observable and reversible. This lesson covers the machinery for that: the pipeline, the rollout strategies, flags, automated rollback, and the hardest part, changing database schemas and message formats while old and new code run side by side.</p>

<h3>The CI/CD pipeline</h3>
<p><strong>Continuous integration (CI)</strong> means every commit is merged to the main branch frequently and verified automatically. <strong>Continuous delivery</strong> means every green build is deployable; <strong>continuous deployment</strong> goes further and deploys it automatically.</p>
<pre class="diagram">
 commit ─▶ ┌────────┐  ┌────────┐  ┌──────────┐  ┌─────────┐
           │ build  │─▶│ unit + │─▶│ package  │─▶│ deploy  │
           │ + lint │  │ integ. │  │ image +  │  │ staging │
           └────────┘  │ tests  │  │ scan,sign│  └────┬────┘
                       └────────┘  └──────────┘       │ e2e/smoke
            ┌───────────────────────────────────────────┘
            ▼
      ┌──────────┐  metrics OK?  ┌──────────┐  OK?  ┌──────────┐
      │ canary   │──────────────▶│  25%     │──────▶│  100%    │
      │ 1-5% prod│   no ─▶ auto  │  of prod │       │  of prod │
      └──────────┘   rollback    └──────────┘       └──────────┘
</pre>
<p class="caption">The same immutable artefact moves through every stage; production rollout is gated by live metrics.</p>
<p>Key properties: build the artefact (container image) <strong>once</strong> and promote the identical bytes through environments; make every stage automated and repeatable; keep the pipeline fast (under about 15 minutes to production-ready) so people do not batch changes up.</p>

<h3>Deployment strategies</h3>
<table>
<thead><tr><th>Strategy</th><th>How it works</th><th>Rollback</th><th>Cost and risk</th></tr></thead>
<tbody>
<tr><td>Recreate</td><td>Stop all v1, start all v2</td><td>Redeploy v1 (minutes)</td><td>Cheap; causes downtime. Only for dev or batch systems</td></tr>
<tr><td>Rolling</td><td>Replace instances a few at a time (e.g. 25% max unavailable)</td><td>Roll back the same way (minutes)</td><td>No extra capacity; v1 and v2 serve together for a while; bad version reaches everyone gradually</td></tr>
<tr><td>Blue-green</td><td>Run full v2 (green) beside v1 (blue), switch the router at once</td><td>Switch back (seconds)</td><td>Double capacity during deploy; all users hit v2 at once; DB shared by both</td></tr>
<tr><td>Canary</td><td>Send 1%, then 5%, 25%, 100% of traffic to v2 while comparing metrics</td><td>Route 0% to v2 (seconds)</td><td>Limits blast radius; needs good metrics and enough traffic to judge</td></tr>
<tr><td>Shadow (dark launch)</td><td>Copy live traffic to v2 and discard its responses</td><td>Nothing to roll back</td><td>Tests real load safely; double load; side effects (emails, payments) must be stubbed</td></tr>
</tbody>
</table>
<pre class="diagram">
 BLUE-GREEN                         CANARY
        ┌─────────┐                        ┌─────────┐
        │ router  │                        │ router  │
        └────┬────┘                        └──┬───┬──┘
   100% ─────┘  0% (flip)               95% ──┘   └── 5%
     ▼            ▼                       ▼           ▼
 ┌────────┐  ┌────────┐               ┌────────┐ ┌────────┐
 │ blue   │  │ green  │               │ v1 x19 │ │ v2 x1  │
 │ v1     │  │ v2     │               └────────┘ └────────┘
 └────────┘  └────────┘                compare error rate and
  idle after flip, kept                p99 of v2 vs v1, then
  for instant rollback                 promote or abort
</pre>
<p class="caption">Blue-green swaps everything at once; canary exposes a small slice and promotes on evidence.</p>

<h3>Feature flags separate deploy from release</h3>
<p>A <strong>feature flag</strong> is a runtime switch, read from a flag service, that decides whether a code path runs. Code ships dark (deployed, flag off), then is released by flipping the flag for internal users, then 1% of customers, then everyone. If it misbehaves, turning the flag off takes seconds and needs no deploy. Types: <em>release flags</em> (short-lived), <em>kill switches</em> (permanent off-switches for expensive features under load), <em>experiment flags</em> (A/B tests) and <em>permission flags</em> (plan entitlements).</p>
<p>Costs: every flag doubles the paths to test, and stale flags become dangerous dead code. Knight Capital's 2012 loss of about 440 million dollars in 45 minutes is often cited here: a repurposed old flag reactivated obsolete code on a server that had missed a deploy. Give flags owners and expiry dates.</p>

<h3>Automated rollback on metrics</h3>
<p>Humans are slow to notice a bad canary. <strong>Automated canary analysis</strong> compares the canary to a baseline running the old version (started at the same time, so both see the same traffic mix and warm caches) and fails the rollout if the canary is statistically worse. Tools such as Argo Rollouts, Flagger and Spinnaker's Kayenta implement this.</p>
<pre><code data-lang="yaml"># Argo Rollouts style canary with an automated analysis gate
strategy:
  canary:
    steps:
      - setWeight: 5
      - pause: {duration: 10m}
      - analysis:
          templates: [{templateName: error-rate-and-latency}]
      - setWeight: 25
      - pause: {duration: 10m}
      - setWeight: 100
---
# AnalysisTemplate (abridged): abort if 5xx ratio of the canary exceeds 1%
metrics:
  - name: error-rate
    interval: 1m
    failureLimit: 2
    successCondition: result[0] &lt; 0.01
    provider:
      prometheus:
        query: sum(rate(http_requests_total{rollout="checkout",track="canary",code=~"5.."}[2m]))
               / sum(rate(http_requests_total{rollout="checkout",track="canary"}[2m]))
</code></pre>
<p>Rollback only works if the previous version can still run against the current data. That is where schema changes bite.</p>

<h3>Database migrations: expand and contract</h3>
<p>During any non-recreate deploy, old and new code run at the same time against the same database, and you may need to roll back to old code after the new code has written data. So a schema change must never break the version before or after it. The <strong>expand-and-contract</strong> (parallel change) pattern splits a breaking change into compatible steps, each deployed separately.</p>
<div class="callout example">
<p><strong>Worked example:</strong> rename <code>users.name</code> to <code>users.full_name</code> on a 200-million-row table without downtime.</p>
<ol>
<li><strong>Expand:</strong> add the new nullable column. Old code ignores it.</li>
<li><strong>Dual-write:</strong> deploy code that writes both columns and still reads <code>name</code>.</li>
<li><strong>Backfill:</strong> copy existing values in small batches (e.g. 10,000 rows per transaction with a pause) so you do not lock the table or swamp replication.</li>
<li><strong>Switch reads:</strong> deploy code that reads <code>full_name</code> (still dual-writing, so rollback to step 2 is safe).</li>
<li><strong>Stop writing the old column:</strong> deploy code that only uses <code>full_name</code>.</li>
<li><strong>Contract:</strong> days later, once no rollback target uses <code>name</code>, drop it.</li>
</ol>
<p>Six steps across several deploys instead of one <code>ALTER TABLE ... RENAME</code>, but at no point does any running version break.</p>
</div>
<pre><code data-lang="sql">-- Step 1 (expand): a nullable column with no default is metadata-only in PostgreSQL
-- (instant), but it still needs a brief exclusive lock, so set a lock_timeout
ALTER TABLE users ADD COLUMN full_name text;

-- Step 3 (backfill): run repeatedly from a job until it updates 0 rows
UPDATE users SET full_name = name
WHERE id IN (
  SELECT id FROM users
  WHERE full_name IS NULL AND name IS NOT NULL
  ORDER BY id LIMIT 10000
);

-- Step 6 (contract): only after every deployed version stops touching "name"
ALTER TABLE users DROP COLUMN name;
</code></pre>
<p>Other dangerous operations need the same care: adding a <code>NOT NULL</code> constraint (in PostgreSQL, add a <code>CHECK (col IS NOT NULL) NOT VALID</code> constraint, validate it separately, then <code>SET NOT NULL</code>, which can skip the table scan; PostgreSQL 18 also accepts <code>NOT NULL ... NOT VALID</code> directly), creating indexes (use <code>CREATE INDEX CONCURRENTLY</code>), and any statement that takes a long exclusive lock on a hot table. Online schema-change tools such as gh-ost and pt-online-schema-change do this for MySQL by copying to a shadow table.</p>

<h3>Backward and forward compatibility for APIs and messages</h3>
<ul>
<li><strong>Backward compatible:</strong> new code can read data written by old code (needed when you deploy forward).</li>
<li><strong>Forward compatible:</strong> old code can read data written by new code (needed when you roll back, and whenever producers upgrade before consumers).</li>
</ul>
<p>Messages are the trickiest because they persist: a Kafka topic may hold events written by three versions of a producer. Rules: only add optional fields with defaults; never change a field's type or meaning; never reuse a removed protobuf field number; consumers ignore unknown fields (the "tolerant reader"); use a schema registry with compatibility checks in CI. For public APIs, add fields freely but version the endpoint for breaking changes (see Networking: REST). Message evolution is covered further in the Messaging module.</p>

<h3>Immutable infrastructure and infrastructure as code</h3>
<p><strong>Immutable infrastructure</strong> means you never patch a running server: you build a new image (container or VM) and replace the old one. Every instance of a version is identical, rollback is "run the previous image", and "works on that one box" drift disappears. <strong>Infrastructure as code</strong> (Terraform, Pulumi, CloudFormation) defines networks, load balancers, databases and permissions in version-controlled files reviewed like code and applied by the pipeline. Benefits: reproducible environments (staging really matches production), audit history, and fast DR rebuilds (previous lesson). GitOps takes it a step further: a controller continuously reconciles the cluster to the state declared in Git.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> if your design changes a schema or message format, say how you will roll it out: "expand-and-contract with dual writes and a batched backfill, deployed by canary with automated rollback on error rate." That one sentence signals real production experience.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> configuration changes that bypass the pipeline. Many large outages came from a global config push applied everywhere at once. Treat config like code: version it, validate it, and roll it out progressively with the same canary gates.</p>
</div>
`,
      takeaways: [
        "Most outages are triggered by changes, so make deploys small, frequent, observable and quickly reversible rather than rare.",
        "Rolling deploys need no spare capacity, blue-green gives instant switch-back at double cost, canaries limit blast radius, and shadow traffic tests safely without user impact.",
        "Feature flags separate deploying code from releasing it and give second-level kill switches, but need owners and expiry dates.",
        "Automated canary analysis compares the canary against a fresh baseline and rolls back without waiting for a human.",
        "Rename or restructure schemas with expand-and-contract: add, dual-write, backfill in batches, switch reads, stop old writes, then drop.",
        "Keep APIs and messages backward and forward compatible by adding only optional fields and having readers ignore unknown ones."
      ],
      quiz: [
        { q: "Which deployment strategy lets you test a new version under real production traffic with zero user impact, provided side effects are stubbed?", options: ["Blue-green", "Rolling", "Shadow (traffic mirroring)", "Recreate"], answer: 2,
          explain: "Shadowing copies requests to the new version and discards its responses, so users never see its output. The other strategies all serve real users from the new version at some point." },
        { q: "During expand-and-contract for a column rename, why do you keep dual-writing after switching reads to the new column?", options: ["It makes the backfill faster", "So you can roll back to the previous version, which still reads the old column, without losing data", "Because PostgreSQL requires it", "To reduce replication lag"], answer: 1,
          explain: "Every step must remain compatible with the version before it. If reads switch but writes to the old column stop, rolling back would serve stale data." },
        { q: "A consumer on v1 receives an event produced by v2 that contains an extra optional field. What behaviour keeps the system safe?", options: ["The consumer ignores the unknown field and processes the rest", "The consumer rejects the message to the dead-letter queue", "The producer must wait until all consumers upgrade before adding any field", "The broker strips unknown fields"], answer: 0,
          explain: "Forward compatibility relies on tolerant readers. Rejecting unknown fields would force lock-step upgrades, which defeats independent deployment." },
        { q: "Why does automated canary analysis usually compare the canary to a freshly started baseline instead of to the existing fleet?", options: ["The existing fleet has no metrics", "Baselines are cheaper", "Canaries cannot be compared to old versions", "A fresh baseline has the same uptime and cache warmth, so differences reflect the code change rather than process age"], answer: 3,
          explain: "Long-running instances differ in warm caches, JIT state and memory, which would bias the comparison. A same-age baseline isolates the effect of the new version." }
      ],
      reading: [
        "Accelerate by Nicole Forsgren, Jez Humble and Gene Kim",
        "Continuous Delivery by Jez Humble and David Farley",
        "Site Reliability Engineering (Google), ch. 8 'Release Engineering'",
        "Refactoring Databases by Scott Ambler and Pramod Sadalage"
      ]
    },
    {
      id: "rel-incidents-chaos",
      title: "Incident response, postmortems and chaos engineering",
      minutes: 15,
      level: "Intermediate",
      summary: "How teams detect, triage, mitigate and learn from incidents, and how chaos engineering finds weaknesses deliberately before they find you.",
      body: `
<p>Even with SLOs, redundancy and careful deploys, incidents will happen. What separates a 10-minute blip from a 6-hour outage is rarely the original bug; it is how quickly people notice, how clearly they coordinate, and whether they focus on stopping the bleeding before understanding the wound. Afterwards, what separates teams that keep having the same outage from teams that do not is how they learn. This lesson covers the human and process side of reliability: the incident lifecycle, severity levels, roles, blameless postmortems, runbooks, and chaos engineering as a way to rehearse failure on purpose.</p>

<h3>The incident lifecycle</h3>
<pre class="diagram">
 ┌────────┐   ┌────────┐   ┌──────────┐   ┌─────────┐   ┌───────────┐
 │ DETECT │──▶│ TRIAGE │──▶│ MITIGATE │──▶│ RESOLVE │──▶│POSTMORTEM │
 └────────┘   └────────┘   └──────────┘   └─────────┘   └─────┬─────┘
  alert or     declare,     stop user      fix root          │
  report;      set SEV,     impact:        cause,            ▼
  MTTD         assign IC    rollback,      verify,     ┌──────────┐
                            failover,      close       │ action   │
                            flag off       incident    │ items    │
                            (MTTM)                     └────┬─────┘
       ▲                                                    │
       └──────── better alerts, runbooks, fixes ◀───────────┘
</pre>
<p class="caption">The loop closes when postmortem action items improve detection and prevention.</p>
<ul>
<li><strong>Detect:</strong> ideally an SLO burn-rate alert (previous lesson), not a customer tweet. Track mean time to detect (MTTD).</li>
<li><strong>Triage:</strong> confirm impact, assign a severity, declare an incident, open a dedicated channel and a shared timeline document.</li>
<li><strong>Mitigate:</strong> restore service, even if you do not yet know why it broke.</li>
<li><strong>Resolve:</strong> fix or contain the underlying cause, confirm metrics are back to normal, close the incident.</li>
<li><strong>Learn:</strong> postmortem and tracked follow-up actions.</li>
</ul>

<h3>Severity levels set the response</h3>
<table>
<thead><tr><th>Level</th><th>Typical definition</th><th>Response</th></tr></thead>
<tbody>
<tr><td>SEV1</td><td>Core service down or data loss/security breach for many users</td><td>Page immediately, all hands, exec and status-page comms, updates every 30 min</td></tr>
<tr><td>SEV2</td><td>Major feature degraded or significant subset of users affected</td><td>Page on-call, incident commander, status page</td></tr>
<tr><td>SEV3</td><td>Minor degradation, workaround exists</td><td>Handle in business hours, ticket</td></tr>
<tr><td>SEV4</td><td>Cosmetic or internal-only issue</td><td>Normal backlog</td></tr>
</tbody>
</table>
<p>Define levels by <em>user impact</em>, write them down before you need them, and err on the side of declaring higher: downgrading later is cheap, under-reacting is not.</p>

<h3>Roles: someone coordinates, someone fixes, someone talks</h3>
<ul>
<li><strong>Incident commander (IC):</strong> owns the incident. Does not debug; keeps the big picture, assigns tasks, makes decisions ("we roll back now"), sets the update cadence, and calls in more people. The most common failure mode in incidents is everyone debugging and nobody coordinating.</li>
<li><strong>Operations / subject-matter leads:</strong> the engineers actually investigating and changing production. Only they touch prod, and they announce each action in the channel.</li>
<li><strong>Communications lead:</strong> updates the status page, support teams and executives at a fixed cadence, shielding responders from "any update?" messages.</li>
<li><strong>Scribe:</strong> records the timeline (who did what, when, what was observed), which becomes the backbone of the postmortem.</li>
</ul>
<p>For small teams one person may hold several roles, but the IC role should be explicit. This structure is adapted from emergency services' Incident Command System.</p>

<h3>Mitigate first, debug later</h3>
<p>Root-causing a complex failure can take hours; users cannot wait. The first question is "what is the fastest safe action that reduces impact?" Standard mitigations, roughly from safest:</p>
<ul>
<li>Roll back the most recent deploy or config change (if something changed recently, assume it is guilty).</li>
<li>Turn off a feature flag or kill switch.</li>
<li>Fail over to a standby or drain traffic from a sick zone or region.</li>
<li>Scale out, or shed load: rate-limit, disable expensive non-critical features, serve stale cache.</li>
<li>Block an abusive client or a poison message.</li>
</ul>
<div class="callout example">
<p><strong>Worked example:</strong> at 14:02 a config change lowers a connection-pool size for the orders service. At 14:05 the fast-burn alert fires (error ratio 30%). At 14:07 the on-call declares SEV2 and acts as IC; a second engineer joins. At 14:09 they note the 14:02 change in the deploy log; at 14:12 they roll it back without proving it is the cause; errors drop to normal by 14:16.</p>
<ul>
<li>Impact: 14 minutes at about 30% errors, roughly equal to 4.2 minutes of full outage.</li>
<li>Against a 99.9% monthly SLO (43.2 minutes of budget), the incident burned about 10% of the budget.</li>
<li>Had they debugged pool metrics first and rolled back at 14:45, the same incident would have burned about 30% of the month's budget.</li>
</ul>
</div>

<h3>Blameless postmortems</h3>
<p>A <strong>blameless postmortem</strong> assumes people acted reasonably with the information and tools they had; the question is how the system allowed a reasonable action to cause harm. Blame makes people hide mistakes, which destroys the information you need. "The engineer typed the wrong host" becomes "the tool allowed a destructive command against production without confirmation."</p>
<pre><code data-lang="text">POSTMORTEM: Orders API errors, 2026-03-14 (SEV2)
Status: Final        Authors: ...        Reviewed: ...

Summary        2-3 sentences: what users saw, for how long, how it ended.
Impact         14 min, ~30% of order requests failed (about 41,000 requests),
               ~10% of monthly error budget. No data loss.
Detection      Burn-rate alert, 3 min after change. (Good: before customers.)
Timeline (UTC) 14:02 config change merged and applied to all regions
               14:05 alert fires ... 14:12 rollback ... 14:16 recovered
Root cause(s)  Pool size lowered from 50 to 5 by a typo; config had no
               validation and was not rolled out progressively.
Contributing   Config push skipped canary stage; no per-region staging.
What went well Fast detection; rollback was one command.
Where we got lucky  Happened at low traffic.
Action items   [P1] Validate pool size range in CI        owner, due date
               [P1] Route config through canary pipeline  owner, due date
               [P2] Add pool-saturation panel to dashboard owner, due date
</code></pre>
<p>Action items must have owners and due dates and be tracked like any other work; a postmortem with no completed actions is just a story. Look for <em>contributing factors</em> rather than a single root cause: complex systems usually fail through a combination of latent conditions.</p>

<h3>Runbooks</h3>
<p>A <strong>runbook</strong> (playbook) is a short, step-by-step guide for a specific alert: what it means, how to confirm the impact, which dashboards to open, the safe mitigations, and whom to escalate to. Link every paging alert to its runbook. Good runbooks are tested in game days and progressively automated: a step performed identically every time should become a script, then an automatic remediation.</p>

<h3>Chaos engineering: break things on purpose, carefully</h3>
<p><strong>Chaos engineering</strong> is the discipline of experimenting on a system to build confidence that it withstands turbulent conditions. Netflix popularised it with <strong>Chaos Monkey</strong>, which randomly terminates production instances during business hours so that every team must build services that survive instance loss; later tools extended this to whole zones and regions (Chaos Kong). The principles:</p>
<ol>
<li><strong>Define steady state</strong> as a measurable business output, e.g. orders per minute or SLI success ratio, not CPU.</li>
<li><strong>Form a hypothesis:</strong> "if one of three cache nodes dies, p99 checkout latency stays under 400 ms and the error ratio stays under 0.1%."</li>
<li><strong>Inject real-world events:</strong> kill instances, add 300 ms of latency to a dependency, drop packets, fill a disk, expire a certificate, make DNS fail.</li>
<li><strong>Minimise blast radius:</strong> start in staging, then a small slice of production traffic, with an abort switch and automatic stop if the steady-state metric degrades.</li>
<li><strong>Run in production eventually, and automate</strong> experiments so they run continuously, catching regressions.</li>
</ol>
<p>A <strong>game day</strong> is a scheduled exercise where a team injects a failure (for example, failing over the primary database, or blocking a whole AZ) and practises the response end to end: did the alert fire, was the runbook right, how long did recovery take? Game days test people and processes, not just code.</p>

<div class="callout tip">
<p><strong>Interview tip:</strong> when asked "what happens when X fails?", answer in the incident shape: how you detect it (which alert), how the system mitigates automatically (failover, circuit breaker, degradation), what a human would do if it does not, and how you would verify this ahead of time with a chaos experiment.</p>
</div>
<div class="callout warn">
<p><strong>Pitfall:</strong> starting chaos experiments without good observability or an abort plan. If you cannot see the steady state clearly, you cannot tell whether the experiment is hurting users, and you are simply causing an outage.</p>
</div>
`,
      takeaways: [
        "Incidents move through detect, triage, mitigate, resolve and learn, and the learning loop is what prevents repeats.",
        "Define severity levels by user impact in advance and declare high when unsure.",
        "An explicit incident commander coordinates rather than debugs, while a comms lead handles updates and a scribe records the timeline.",
        "Mitigate before you root-cause: rolling back the most recent change is usually the fastest safe action.",
        "Blameless postmortems examine how the system allowed reasonable actions to cause harm and produce owned, tracked action items.",
        "Chaos engineering tests a steady-state hypothesis with real-world faults and a limited blast radius, and game days rehearse the human response."
      ],
      quiz: [
        { q: "Ten minutes into a SEV1, errors started right after a deploy, but the cause is unclear. What should the incident commander do?", options: ["Wait for the root cause before changing anything", "Order a rollback of the deploy now and continue investigating afterwards", "Ask everyone to join the debugging", "Post a postmortem draft"], answer: 1,
          explain: "Mitigation comes first. A recent change is the prime suspect and rollback is fast and low risk; root cause can be found once users are no longer affected." },
        { q: "What is the main reason postmortems are blameless?", options: ["Blame makes people hide information, which prevents finding the systemic causes", "Legal departments require it", "Engineers never make mistakes", "It shortens the document"], answer: 0,
          explain: "Postmortems depend on honest, detailed accounts. Focusing on how the system allowed an error yields fixes that prevent recurrence regardless of who is on call." },
        { q: "Which is a well-formed chaos engineering hypothesis?", options: ["The system will not crash", "CPU will stay below 70%", "Chaos Monkey will find bugs", "If one of three cache nodes is terminated, checkout success ratio stays above 99.9% and p99 below 400 ms"], answer: 3,
          explain: "A hypothesis states the injected fault and a measurable, user-relevant steady state. Vague or resource-only statements cannot be verified meaningfully." },
        { q: "What is the main job of the incident commander?", options: ["Writing the fix", "Updating the status page", "Coordinating responders, making decisions and keeping the big picture", "Recording the timeline"], answer: 2,
          explain: "The IC deliberately stays out of hands-on debugging so someone keeps the overall view and drives decisions. Status updates and timelines belong to the comms lead and scribe." }
      ],
      reading: [
        "Site Reliability Engineering (Google), ch. 14 'Managing Incidents' and ch. 15 'Postmortem Culture'",
        "Chaos Engineering by Casey Rosenthal and Nora Jones",
        "Principles of Chaos Engineering (principlesofchaos.org)",
        "How Complex Systems Fail by Richard Cook"
      ]
    }
  ]
});
