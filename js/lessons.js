// Scale Studio — original course content.
// Everything here is plain data so the player, search and validators can share it.

export const modules = [
  {
    id: '01',
    title: 'Foundations',
    lessons: ['one-server-to-many', 'load-balancing'],
  },
  {
    id: '02',
    title: 'Faster Reads',
    lessons: ['caching', 'replication'],
  },
  {
    id: '03',
    title: 'Bigger Data',
    lessons: ['sharding', 'queues'],
  },
  {
    id: '04',
    title: 'Reliability & Interviews',
    lessons: ['consistency', 'optimization-ladder'],
  },
];

export const lessons = [
  // ─────────────────────────────────────────────────────────────── 01
  {
    id: 'one-server-to-many',
    title: 'One Server to Many',
    subtitle: 'Grow from one process and one database to interchangeable app servers — and see what still breaks.',
    minutes: 9,
    level: 'Core',
    learn: [
      'Why one box is the right first design, and where it stops',
      'What changes when the database moves to its own host',
      'Why in-memory sessions make a second app server useless',
    ],
    takeaways: [
      'Scale vertically first: it is cheap and simple, but it buys time, not resilience.',
      'A load balancer only helps when every app server can serve **any** request.',
      'Move session state into a shared store before you add a second app server.',
    ],
    quiz: {
      question: 'An API keeps sessions in local memory. You add a second app server behind a load balancer. What breaks, and how do you fix it?',
      answer: 'Users are pinned to whichever process holds their session. A new server sees them as logged out, and a deploy or crash drops every session on that process. Move sessions into a shared store such as Redis or a database, or issue signed tokens the client carries. Then either server can handle any request.',
    },
    diagram: {
      label: 'Scaling a stateless app tier',
      nodes: [
        { id: 'users', label: 'Users', kind: 'users', x: 45, y: 257, w: 150, h: 66 },
        { id: 'lb', label: 'Load balancer', kind: 'lb', x: 245, y: 257, w: 150, h: 66 },
        { id: 'app1', label: 'App 1', kind: 'server', x: 465, y: 96, w: 150, h: 66 },
        { id: 'app2', label: 'App 2', kind: 'server', x: 465, y: 257, w: 150, h: 66 },
        { id: 'app3', label: 'App 3', kind: 'server', x: 465, y: 418, w: 150, h: 66 },
        { id: 'db', label: 'Postgres', kind: 'db', x: 765, y: 257, w: 160, h: 66 },
        { id: 'sessions', label: 'Shared sessions', kind: 'cache', x: 765, y: 76, w: 170, h: 66 },
      ],
      edges: [
        { from: 'users', to: 'app1' },
        { from: 'users', to: 'lb' },
        { from: 'lb', to: 'app1' },
        { from: 'lb', to: 'app2' },
        { from: 'lb', to: 'app3' },
        { from: 'app1', to: 'db' },
        { from: 'app2', to: 'db' },
        { from: 'app3', to: 'db' },
        { from: 'app2', to: 'sessions', dashed: true },
      ],
    },
    steps: [
      {
        short: 'One box',
        callout: 'Remember',
        title: 'One box is a fine start',
        body: 'The first version runs the API and Postgres on one 8-core machine. Requests travel users → app → database, with no network hop between the two processes. It is cheap, easy to back up and easy to reason about. Keep it until measurements show a real limit.',
        takeaway: 'One box is the cheapest design that can possibly work; the trade-off is that every limit — CPU, memory, disk — arrives on the same bill.',
        focus: ['users', 'app1', 'db'],
        flow: ['users>app1', 'app1>db'],
        notes: [
          { text: 'Start with one process and one database', x: 230, y: 70, tone: 'info' },
        ],
      },
      {
        short: 'Bigger box',
        title: 'Vertical scaling has a ceiling',
        body: 'Adding CPU, RAM or a faster disk is the shortest path to more capacity: no code changes, no new failure modes. But gains are rarely linear. Doubling cores may lift throughput by 60% if locks or a single writer get in the way. Worse, one machine is still one failure domain.',
        takeaway: 'A bigger box is fast to buy and slow to regret; beyond a point you pay exponentially more for smaller returns, and you still have one machine that can fail.',
        focus: ['users', 'app1', 'db'],
        flow: ['users>app1', 'app1>db'],
        notes: [
          { text: '2× CPU ≠ 2× throughput', x: 230, y: 70, tone: 'warn' },
          { text: 'A bigger box buys time, not resilience', x: 770, y: 520, tone: 'info' },
        ],
      },
      {
        short: 'Split DB',
        title: 'Split the database off',
        body: 'Move Postgres to its own host once the two processes fight for the same CPU, memory and disk. Now each side scales on its own schedule, backups stop competing with request traffic, and a replica or failover is possible. The bill is a network hop, typically under 1 ms in the same datacentre, plus one more thing that can fail between them.',
        takeaway: 'Separate hosts give each tier room to grow and fail independently; you pay in network latency, connection management and one more moving part.',
        focus: ['users', 'app1', 'db'],
        flow: ['users>app1', 'app1>db'],
        notes: [
          { text: 'Own backups, failover and scaling. New cost: a network hop', x: 690, y: 210, tone: 'info' },
        ],
      },
      {
        short: 'Add LB',
        title: 'Scale out behind a load balancer',
        body: 'Run three identical app servers and put a load balancer in front. Users talk only to the balancer; it forwards each request to App 1, 2 or 3, and every server reaches the same Postgres. Capacity now grows by adding boxes, and a dead app server can be removed from rotation. State must live outside the app tier.',
        takeaway: 'Horizontal scaling turns servers into cattle, at the cost of a load balancer and the rule that no request may depend on one specific box.',
        focus: ['users', 'lb', 'app1', 'app2', 'app3', 'db'],
        flow: ['users>lb', 'lb>app1', 'lb>app2', 'lb>app3', 'app1>db', 'app2>db', 'app3>db'],
        notes: [
          { text: 'Any app server can now serve any request', x: 230, y: 42, tone: 'good' },
        ],
      },
      {
        short: 'Sessions',
        title: 'The stateful session trap',
        body: "As long as sessions live in one server's memory, App 2 cannot serve App 1's users. Sticky sessions hide this by pinning each user to one server, but then a deploy, crash or uneven load strands those users. Move session data to a shared store such as Redis, so **any** app server can serve any request.",
        takeaway: 'Sticky sessions are a patch that couples users to servers; a shared session store costs one lookup per request and buys a genuinely interchangeable tier.',
        focus: ['app2', 'sessions'],
        flow: ['app2>sessions'],
        notes: [
          { text: 'Sticky sessions pin each user to one server', x: 690, y: 210, tone: 'warn' },
          { text: 'Shared session store: any server can serve', x: 250, y: 520, tone: 'good' },
        ],
      },
      {
        short: 'Next wall',
        title: 'The next wall: the primary',
        body: '3 app servers now share one Postgres primary. Every write, and every read that misses a cache, still lands on that single machine. Adding a fourth app server only pushes more traffic at the same bottleneck. The next moves are caching for repeated reads, replicas for read capacity, and only later sharding for writes.',
        takeaway: 'Making the app tier stateless is only the first wall; all app servers still share one database primary until you add caching, replicas or shards.',
        focus: ['app1', 'app2', 'app3', 'db'],
        flow: ['app1>db', 'app2>db', 'app3>db'],
        notes: [
          { text: 'All app servers still share one primary', x: 690, y: 210, tone: 'warn' },
          { text: 'Next: caching, replicas, then shards', x: 230, y: 60, tone: 'info' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 02
  {
    id: 'load-balancing',
    title: 'Load Balancing',
    subtitle: 'Pick a balancing rule, detect dead servers, and keep the front door from becoming the single point of failure.',
    minutes: 8,
    level: 'Core',
    learn: [
      'What L4 and L7 load balancers can see',
      'How round robin and least-connections behave under uneven work',
      'Why health checks and stickiness need explicit rules',
    ],
    takeaways: [
      'Round robin spreads requests; least-connections spreads work.',
      'Health checks only help when failure detection is fast and thresholds are sane.',
      'The load balancer must be redundant, or it becomes the outage.',
    ],
    quiz: {
      question: 'Round robin sends 30% of traffic to a server whose requests take five times longer than the others. Which algorithm fits better, and what caveat remains?',
      answer: 'Least-connections sends new requests to servers with the fewest in-flight requests, so the slow server naturally receives less work instead of a fixed share. The caveat is long-lived connections: if they rarely close, counts stay high and the algorithm can starve healthy servers. Pair it with sane timeouts and connection draining.',
    },
    diagram: {
      label: 'Load balancing across an app tier',
      groups: [
        { id: 'tier', label: 'Stateless app tier', x: 452, y: 68, w: 206, h: 444 },
      ],
      nodes: [
        { id: 'users', label: 'Users', kind: 'users', x: 45, y: 257, w: 150, h: 66 },
        { id: 'lb', label: 'Load balancer', sub: 'active', kind: 'lb', x: 245, y: 257, w: 150, h: 66 },
        { id: 'lb2', label: 'LB standby', sub: 'passive', kind: 'lb', x: 245, y: 418, w: 150, h: 66 },
        { id: 'app1', label: 'App 1', kind: 'server', x: 480, y: 96, w: 150, h: 66 },
        { id: 'app2', label: 'App 2', kind: 'server', x: 480, y: 257, w: 150, h: 66 },
        { id: 'app3', label: 'App 3', kind: 'server', x: 480, y: 418, w: 150, h: 66 },
        { id: 'db', label: 'Postgres', kind: 'db', x: 775, y: 257, w: 160, h: 66 },
      ],
      edges: [
        { from: 'users', to: 'lb' },
        { from: 'lb', to: 'lb2', bidirectional: true, dashed: true, label: 'sync' },
        { from: 'lb', to: 'app1' },
        { from: 'lb', to: 'app2' },
        { from: 'lb', to: 'app3' },
        { from: 'app1', to: 'db' },
        { from: 'app2', to: 'db' },
        { from: 'app3', to: 'db' },
      ],
    },
    steps: [
      {
        short: 'Front door',
        callout: 'Remember',
        title: 'The front door: L4 or L7',
        body: 'A load balancer is the first box a request meets. An L4 balancer routes TCP or UDP flows using IP and port: fast and protocol-agnostic, but blind to HTTP. An L7 balancer terminates TLS, reads the URL and headers, and can route by path, rewrite requests or retry them; retries are safe only for idempotent operations. Choose L7 when HTTP awareness pays for its extra work.',
        takeaway: 'L4 is cheaper and faster per connection; L7 costs more CPU and termination work but understands requests. HTTP awareness enables path routing and rewrites; safe retries still depend on idempotent operations.',
        focus: ['users', 'lb'],
        flow: ['users>lb'],
        notes: [
          { text: 'L4: TCP/UDP flows, fast and protocol-agnostic', x: 220, y: 50, tone: 'info' },
          { text: 'L7: TLS, HTTP routing, retries, rewrites', x: 240, y: 520, tone: 'info' },
        ],
      },
      {
        short: 'Round robin',
        title: 'Round robin is pleasantly dumb',
        body: 'Round robin sends request 1 to App 1, request 2 to App 2, request 3 to App 3, then repeats. It needs no state beyond a counter and spreads steady traffic evenly. It counts requests, not work: a server handling five slow searches is still handed the next request on schedule. That is fine until request cost varies.',
        takeaway: 'Round robin is the simplest fair share of requests; the trade-off is that it ignores how long each request takes, so one slow server can still fall behind.',
        focus: ['users', 'lb', 'app1', 'app2', 'app3'],
        flow: ['users>lb', 'lb>app1', 'lb>app2', 'lb>app3'],
        notes: [
          { text: 'Requests 1, 2, 3 → App 1, App 2, App 3', x: 220, y: 46, tone: 'info' },
        ],
      },
      {
        short: 'Least conns',
        title: 'Least connections follows load',
        body: 'Least-connections sends each new request to the server with the fewest in-flight requests. If App 2 is juggling 40 open requests while App 1 and App 3 hold a handful, new traffic flows to the quieter two. It adapts to uneven request durations, at the price of tracking connection counts and noticing long-lived idle connections.',
        takeaway: 'Least-connections balances work rather than request count; the cost is per-connection state, and long-lived idle connections can mislead it.',
        focus: ['users', 'lb', 'app1', 'app2', 'app3'],
        flow: ['users>lb', 'lb>app1', 'lb>app3'],
        notes: [
          { text: 'App 2: 40 open requests', x: 690, y: 205, tone: 'warn' },
          { text: 'New requests go to App 1 and App 3', x: 230, y: 520, tone: 'good' },
        ],
      },
      {
        short: 'Health checks',
        title: 'Health checks remove dead servers',
        body: 'Each server exposes a lightweight `/healthz` that checks the process can serve traffic, not every dependency. If an active probe fails three times in a row, the balancer stops sending traffic; passive checks eject a server after repeated 5xx responses or timeouts. Thresholds matter: too eager causes flapping, too slow keeps routing to a corpse.',
        takeaway: 'Fast ejection protects users; setting thresholds too tight turns a brief hiccup into a full outage. Tune them against real failure rates.',
        focus: ['users', 'lb', 'app1', 'app3', 'db'],
        flow: ['users>lb', 'lb>app1', 'lb>app3', 'app1>db', 'app3>db'],
        down: ['app2'],
        notes: [
          { text: 'GET /healthz fails ×3 → ejected', x: 690, y: 205, tone: 'bad' },
          { text: 'Passive signal: 5xx errors and timeouts', x: 230, y: 520, tone: 'info' },
        ],
      },
      {
        short: 'Stickiness',
        title: 'Sticky sessions hide the problem',
        body: 'Sticky sessions route a user to the same server every time, usually by a cookie with a 30-minute lifetime. That keeps in-memory state working, but it breaks the moment that server deploys or dies, and it unbalances traffic when heavy users cluster. Prefer a shared session store. If you need cache affinity, consistent hashing spreads keys across nodes while limiting how much moves when one leaves.',
        takeaway: 'Stickiness preserves local state cheaply but breaks failover and deploys; consistent hashing keeps cache locality without pinning a user forever to one server.',
        focus: ['users', 'lb', 'app2', 'db'],
        flow: ['users>lb', 'lb>app2', 'app2>db'],
        notes: [
          { text: 'Sticky pin breaks deploys and failover', x: 690, y: 205, tone: 'bad' },
          { text: 'Shared session store keeps apps interchangeable', x: 230, y: 520, tone: 'good' },
        ],
      },
      {
        short: 'Redundant LB',
        title: 'Make the load balancer redundant',
        body: "Every request depends on the balancer, so a single instance is a single point of failure. Run 2 nodes as an active-passive pair with a floating IP, or use anycast and DNS to spread ingress across locations; keep both nodes' configuration identical. Test failover under load. The front door is the one component you cannot afford to restart during an incident.",
        takeaway: 'A redundant pair doubles front-door cost and still needs tested failover; a single balancer is cheaper right up until it takes the whole service down.',
        focus: ['users', 'lb', 'lb2', 'app1', 'app2', 'app3'],
        flow: ['users>lb', 'lb>app1', 'lb>app2', 'lb>app3', 'lb<>lb2'],
        notes: [
          { text: 'An unpaired load balancer is a single point of failure', x: 230, y: 44, tone: 'bad' },
          { text: 'Pair it: active-passive with a floating IP', x: 240, y: 520, tone: 'good' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 03
  {
    id: 'caching',
    title: 'Caching',
    subtitle: 'Reads repeat. Cache the results close to the user, then decide how stale you can afford to be.',
    minutes: 10,
    level: 'Core',
    learn: [
      'Where caches sit from browser to Postgres',
      'Cache-aside hits, misses and TTL fills',
      'How invalidation stampedes start and how to stop them',
    ],
    takeaways: [
      'A cache trades freshness and memory for latency and database load.',
      'Every cached key needs a TTL, an invalidation rule and a tenant scope.',
      'Protect the database from stampedes; never let it depend on the cache being up.',
    ],
    quiz: {
      question: 'A hot key expires every five minutes and 800 requests hit the database at once. Name two mitigations.',
      answer: 'Coalesce misses with a single-flight lock: one request rebuilds the entry while others wait briefly. Refresh ahead before expiry, or add jitter to TTLs so keys do not expire together. A short negative cache can also absorb repeated misses for absent data. Whichever you choose, the database still needs headroom for the first fill.',
    },
    diagram: {
      label: 'Caching layers from browser to Postgres',
      nodes: [
        { id: 'browser', label: 'Browser', kind: 'browser', x: 50, y: 130, w: 150, h: 66 },
        { id: 'cdn', label: 'CDN edge', kind: 'cdn', x: 260, y: 82, w: 150, h: 66 },
        { id: 'app', label: 'App', kind: 'server', x: 520, y: 257, w: 150, h: 66 },
        { id: 'redis', label: 'Redis cache', kind: 'cache', x: 785, y: 180, w: 160, h: 66 },
        { id: 'db', label: 'Postgres', kind: 'db', x: 785, y: 390, w: 160, h: 66 },
      ],
      edges: [
        { from: 'browser', to: 'cdn' },
        { from: 'cdn', to: 'app' },
        { from: 'app', to: 'browser' },
        { from: 'app', to: 'redis', bidirectional: true },
        { from: 'app', to: 'db', bidirectional: true },
      ],
    },
    steps: [
      {
        short: 'Every layer',
        callout: 'Remember',
        title: 'Every layer can cache',
        body: 'Caching is not one tier. The browser keeps static files for 5 minutes; a CDN keeps public GET responses at the edge for 60 seconds; the app keeps shared records in Redis for 30–300 seconds; Postgres keeps hot pages in its buffer pool. The closer the cache sits to the user, the less work the request does. Start where measurements show pain.',
        takeaway: 'Caches get faster and less shared as you move toward the user; each layer only helps the traffic it can see, so spend effort where the measured latency is.',
        focus: ['browser', 'cdn', 'app', 'redis', 'db'],
        flow: ['browser>cdn', 'cdn>app', 'app>browser', 'app<>redis', 'app<>db'],
        notes: [
          { text: 'Browser: static assets, TTL minutes', x: 160, y: 45, tone: 'info' },
          { text: 'CDN: public GETs at the edge', x: 460, y: 45, tone: 'info' },
          { text: 'App cache: shared data, seconds–minutes', x: 720, y: 105, tone: 'info' },
          { text: 'Postgres buffer pool: hot pages cached in RAM', x: 520, y: 520, tone: 'info' },
        ],
      },
      {
        short: 'Cache hit',
        title: 'A cache hit is a short circuit',
        body: 'With cache-aside, the app looks in Redis before touching Postgres. On a hit it returns immediately. In this example, a key like `GET doctor:42:day:2026-12-28` costs about 1 ms from memory, against 20–80 ms for the same query in Postgres. The app still owns the logic; Redis is a fast, disposable lookup layer.',
        takeaway: 'A hit saves a database round trip and the query work behind it; you pay with one extra network call on every read and a second copy that can disagree.',
        focus: ['app', 'redis'],
        flow: ['app<>redis'],
        notes: [
          { text: 'Hit: ~1 ms vs 20–80 ms (example)', x: 680, y: 365, tone: 'good' },
        ],
      },
      {
        short: 'Cache miss',
        title: 'A miss pays full price',
        body: 'On a miss the app reads Postgres, returns the row, then stores it in Redis for next time. The first request needs 2 round trips instead of 1. Worse, when a popular key expires, every concurrent request misses and they all pile onto Postgres. A cache protects the database only while it is answering hits.',
        takeaway: 'The first read after invalidation is always slower; the real risk is that many concurrent first reads arrive together and turn a cache gap into a database spike.',
        focus: ['app', 'redis', 'db'],
        flow: ['app<>redis', 'app<>db'],
        notes: [
          { text: 'First request pays for both: cache and database', x: 520, y: 520, tone: 'warn' },
          { text: 'Concurrent misses all hit Postgres', x: 680, y: 138, tone: 'bad' },
        ],
      },
      {
        short: 'TTL fill',
        title: 'Fill the cache with a TTL',
        body: 'After loading the row, write it back with an expiry: `SET key value EX 300` gives a five-minute TTL in Redis. On updates, delete or overwrite the key so readers do not see the old value for the rest of the window. Send `Cache-Control` headers too, letting the browser keep static assets for minutes without asking again.',
        takeaway: 'A TTL bounds how long stale data can live and gives you a safety net if invalidation fails; the cost is a guaranteed miss whenever the entry expires.',
        focus: ['app', 'redis', 'browser'],
        flow: ['app<>redis', 'app>browser'],
        notes: [
          { text: 'SET key value EX 300', x: 680, y: 365, tone: 'good' },
          { text: 'TTL caps staleness; delete on write', x: 162, y: 230, tone: 'info' },
        ],
      },
      {
        short: 'Stampede',
        title: 'Invalidation can cause a stampede',
        body: 'When a hot key expires, 500 concurrent requests can miss at the same moment and hit Postgres together. Mitigate with a single-flight lock so one request rebuilds while the rest wait briefly, refresh-ahead before expiry, or jittered TTLs. Negative caching helps repeated misses for absent keys, not the expiry of a hot key. Never let the first fill become the outage.',
        takeaway: 'Stampede protection adds coordination and occasional stale-by-seconds reads; the alternative is letting one expiry concentrate hundreds of queries on the database.',
        focus: ['app', 'redis', 'db'],
        flow: ['app<>redis', 'app<>db'],
        notes: [
          { text: 'Expiry + 500 concurrent misses → DB spike', x: 680, y: 142, tone: 'bad' },
          { text: 'Single-flight lock · refresh-ahead · jittered TTL', x: 520, y: 520, tone: 'good' },
        ],
      },
      {
        short: "Don't cache",
        title: "Know what not to cache",
        body: "Cache data that is hot, shared and tolerant of slight staleness. Leave per-request calculations, permission checks and anything that must be exact in Postgres. Scope keys by tenant, for example `hosp:h42:doctor:42`, and never keep one hospital's protected health information in a cache shared across tenants. The database must still serve traffic if Redis goes down.",
        takeaway: "Caching tenant data adds an isolation boundary you must enforce in every key; if the database cannot survive a cold cache, the cache has become a dependency instead of an optimization.",
        focus: ['app', 'db'],
        flow: ['app<>db'],
        notes: [
          { text: 'Cache hot, shared, staleness-tolerant data', x: 680, y: 358, tone: 'info' },
          { text: 'Tenant-scoped keys; never cache PHI across tenants', x: 680, y: 102, tone: 'warn' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 04
  {
    id: 'replication',
    title: 'Replication & Replicas',
    subtitle: 'Add read capacity with replicas, then confront what asynchronous copying costs on the next screen.',
    minutes: 8,
    level: 'Intermediate',
    learn: [
      'Why replicas multiply reads but not writes',
      "What replication lag does to a user's own write",
      'Async failover, read-your-writes and the single primary',
    ],
    takeaways: [
      'Replicas are cheap read capacity; every write still goes to one primary.',
      'Replication lag is a product decision: route reads that must be fresh to the primary.',
      'Async failover can lose recent writes; synchronous copies trade latency for safety.',
    ],
    quiz: {
      question: 'A user books an appointment, refreshes immediately, and the read hits a replica 80 ms behind. What goes wrong, and what are two fixes?',
      answer: "The replica has not replayed the booking yet, so the user sees no appointment and may book again. Route that user's critical reads to the primary for a short window, track a replay position such as a log sequence number and wait for the replica to catch up, or point the immediate read at a cache updated on write.",
    },
    diagram: {
      label: 'Primary and read replicas',
      nodes: [
        { id: 'app', label: 'App', sub: 'API', kind: 'server', x: 70, y: 257, w: 160, h: 66 },
        { id: 'primary', label: 'Primary', sub: 'writes', kind: 'db', x: 415, y: 72, w: 170, h: 66 },
        { id: 'replica1', label: 'Replica 1', sub: 'reads', kind: 'replica', x: 355, y: 438, w: 170, h: 66 },
        { id: 'replica2', label: 'Replica 2', sub: 'reads', kind: 'replica', x: 615, y: 438, w: 170, h: 66 },
      ],
      edges: [
        { from: 'app', to: 'primary', label: 'writes' },
        { from: 'app', to: 'replica1', bidirectional: true, label: 'reads' },
        { from: 'app', to: 'replica2', bidirectional: true, label: 'reads' },
        { from: 'primary', to: 'replica1', label: 'WAL' },
        { from: 'primary', to: 'replica2', label: 'WAL' },
      ],
    },
    steps: [
      {
        short: 'Reads dominate',
        callout: 'Remember',
        title: 'Reads dominate most workloads',
        body: 'A typical hospital portal performs roughly 20 reads for every write: schedules, doctors, appointments, patient lookups. Serving reads from copies is not free: the app must route read-only queries to replicas and keep fresh reads on the primary. Add two replicas and read capacity grows while writes still go to the primary. Before reaching for sharding, check whether replicas already remove the read bottleneck.',
        takeaway: 'Replicas are the cheapest way to multiply read capacity; they do nothing for writes, so verify that reads are actually the bottleneck first.',
        focus: ['app', 'primary', 'replica1', 'replica2'],
        flow: ['app>primary', 'app<>replica1', 'app<>replica2', 'primary>replica1', 'primary>replica2'],
        notes: [
          { text: '≈ 20 reads for every write', x: 220, y: 55, tone: 'info' },
          { text: 'Replicas add read capacity; writes still go to one primary', x: 770, y: 250, tone: 'info' },
        ],
      },
      {
        short: 'Async lag',
        title: 'Replication is asynchronous by default',
        body: 'The primary writes each change to its write-ahead log, and replicas replay that log in order. Streaming replication usually lags 5–50 ms, but a bulk import, long query or network congestion can stretch lag to seconds or more. The primary commits without waiting for copies. That keeps writes fast and leaves a window where replicas hold old data.',
        takeaway: 'Asynchronous replication keeps write latency low; the trade-off is a lag window in which replicas answer with yesterday’s — or last second’s — state.',
        focus: ['primary', 'replica1', 'replica2'],
        flow: ['primary>replica1', 'primary>replica2'],
        notes: [
          { text: "Replicas replay the primary's WAL in order", x: 220, y: 60, tone: 'info' },
          { text: 'Lag: milliseconds normally, unbounded under load', x: 780, y: 250, tone: 'warn' },
        ],
      },
      {
        short: 'Read-your-writes',
        title: 'Read-your-writes needs an explicit route',
        body: "Replica 1 is 80 ms behind. A patient books at 10:00:00, the page reloads, and the read lands on the replica: no appointment exists yet. Fix it by routing that user's critical reads to the primary for a short window, waiting until the replica reaches the write's log position, or reading from a cache updated on write.",
        takeaway: 'Read-your-writes costs either primary read load, a short wait for replay, or extra caching logic. Without one of those, every user can be surprised by their own missing booking.',
        focus: ['app', 'primary', 'replica1'],
        flow: ['app>primary', 'app<>replica1'],
        notes: [
          { text: 'Replica 1 is 80 ms behind: booking missing', x: 180, y: 505, tone: 'bad' },
          { text: "Route that user's critical reads to the primary", x: 220, y: 66, tone: 'good' },
        ],
      },
      {
        short: 'Failover',
        title: 'Failover is a promotion with a gap',
        body: 'When the primary dies, a replica is promoted, typically in 30–90 seconds for managed Postgres. Because replication was asynchronous, the last writes may never have arrived; clients can see them vanish. Synchronous or quorum replication narrows that loss window but makes every write wait for a copy. Decide which is worse: brief unavailability or a lost booking.',
        takeaway: 'Async failover favours write speed and risks losing recent commits; synchronous replication protects them by adding latency to every write and depending on healthy replicas.',
        focus: ['app', 'replica1', 'replica2'],
        down: ['primary'],
        flow: ['replica1<>app'],
        notes: [
          { text: 'Promote Replica 1 — failover takes 30–90 s', x: 220, y: 60, tone: 'warn' },
          { text: 'Async failover can lose the last writes', x: 770, y: 250, tone: 'bad' },
        ],
      },
      {
        short: 'Write ceiling',
        title: 'Replicas do not scale writes',
        body: "Every insert, update and delete still goes to 1 primary, and each commit must be acknowledged before the client can move on. Replicas multiply reads only. When writes become the limit, measured as rising commit latency, lock contention or vacuum lag on your workload, the next step is splitting data across shards. Until then, batching and shorter transactions often buy more headroom than new hardware.",
        takeaway: 'Adding replicas while writes are the bottleneck spends money without moving the limit; the only real answers are lighter writes or sharding.',
        focus: ['app', 'primary'],
        flow: ['app>primary'],
        notes: [
          { text: 'Every write still lands on one primary', x: 220, y: 60, tone: 'warn' },
          { text: 'Replicas multiply reads, not write throughput', x: 770, y: 250, tone: 'info' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 05
  {
    id: 'sharding',
    title: 'Sharding & Partitioning',
    subtitle: "Split tables and split servers for different reasons. The shard key decides which queries stay cheap.",
    minutes: 11,
    level: 'Advanced',
    learn: [
      'The difference between partitioning and sharding',
      "How a tenant key keeps one hospital's data together",
      'Why the shard key makes some queries fast and others expensive',
    ],
    takeaways: [
      'Partition one table to manage it; shard across servers when write capacity runs out.',
      'Pick a shard key from the access pattern, not from the column you happen to have.',
      'Keep a shard map so you can move data without rewriting every key hash.',
    ],
    quiz: {
      question: 'You are sharding a multi-tenant hospital SaaS. Pick a shard key and name one query that becomes harder.',
      answer: 'Use hospital_id: appointments, doctors, invoices and schedules for one hospital stay on one shard, so most tenant queries remain single-shard. Cross-hospital queries become harder: regional dashboards, payer reports and platform-wide analytics must fan out to every shard and merge results. A mega-hospital can also overheat one shard, so isolate large tenants or split them further by doctor or month.',
    },
    diagram: {
      label: 'Routing tenants across shards',
      nodes: [
        { id: 'app', label: 'App', kind: 'server', x: 40, y: 257, w: 150, h: 66 },
        { id: 'single', label: 'One Postgres', sub: 'before sharding', kind: 'db', x: 230, y: 86, w: 170, h: 66 },
        { id: 'directory', label: 'Shard directory', sub: 'hospital → shard', kind: 'store', x: 420, y: 86, w: 180, h: 66 },
        { id: 'router', label: 'Shard router', sub: 'reads shard map', kind: 'lb', x: 230, y: 410, w: 150, h: 66 },
        { id: 'shardA', label: 'Shard A', sub: 'buckets 0–85', kind: 'db', x: 710, y: 62, w: 180, h: 66 },
        { id: 'shardB', label: 'Shard B', sub: 'buckets 86–170', kind: 'db', x: 710, y: 264, w: 180, h: 66 },
        { id: 'shardC', label: 'Shard C', sub: 'buckets 171–255', kind: 'db', x: 710, y: 450, w: 180, h: 66 },
      ],
      edges: [
        { from: 'app', to: 'single' },
        { from: 'app', to: 'router' },
        { from: 'router', to: 'directory', label: 'lookup' },
        { from: 'router', to: 'shardA' },
        { from: 'router', to: 'shardB' },
        { from: 'router', to: 'shardC' },
      ],
    },
    steps: [
      {
        short: 'One table',
        callout: 'Remember',
        title: 'A single table hits a ceiling',
        body: 'At first one Postgres holds every hospital. At this scale — say 1 billion rows in the appointments table — indexes no longer fit in RAM, autovacuum falls behind and writes increasingly queue behind one machine’s limits. Queries slow down, disk grows and backups take longer. Replicas cannot help because they copy the same write bottleneck. This is when splitting data becomes worth the complexity.',
        takeaway: 'Sharding is justified by a measured write or storage wall on one primary, not by row count alone; until then, indexes, archiving and replicas are cheaper.',
        focus: ['app', 'single'],
        flow: ['app>single'],
        notes: [
          { text: 'Billions of rows: indexes spill RAM, vacuum lags', x: 350, y: 46, tone: 'warn' },
        ],
      },
      {
        short: 'Two ideas',
        callout: 'Remember',
        title: 'Partitioning is not sharding',
        body: 'Partitioning splits one big table into smaller pieces inside the same Postgres server, for example 12 monthly partitions for appointments. Old partitions can be archived or dropped instantly, and the planner prunes the ones it does not need. It improves manageability, not write capacity: every partition still uses one server. Sharding is the later step that spreads data across separate servers.',
        takeaway: 'Partitioning is an operational tool on one machine; sharding is a scaling decision across machines. Reach for partitioning first, because it is cheaper and reversible.',
        focus: ['single'],
        flow: [],
        notes: [
          { text: 'Partitioning: split one table on the SAME server (archive, prune)', x: 350, y: 46, tone: 'info' },
          { text: 'Sharding: split across servers for write capacity', x: 170, y: 524, tone: 'warn' },
        ],
      },
      {
        short: 'Tenant key',
        title: 'Shard by tenant to keep queries local',
        body: 'With hospital_id as the shard key, every row for one hospital lands on the same shard. A router looks up the hospital in a small directory, caches the mapping, and sends the query to the right server. Single-hospital reads and writes now scale across 3 shards: A, B and C. Cross-hospital reports must gather results from each shard.',
        takeaway: 'A tenant shard key keeps the common query on one server and makes it fast; the price is that every cross-tenant report becomes a fan-out with partial results to merge.',
        focus: ['app', 'router', 'directory', 'shardA', 'shardB', 'shardC'],
        flow: ['app>router', 'router>directory', 'router>shardA', 'router>shardB', 'router>shardC'],
        notes: [
          { text: "Tenant key: one hospital's data stays together", x: 350, y: 46, tone: 'good' },
        ],
      },
      {
        short: 'Key choices',
        title: 'Every shard key has a cost',
        body: 'Hash the tenant key into 256 logical buckets and rows spread evenly, but a lookup by doctor across hospitals fans out to every shard. Range by tenant and new hospitals land on the last shard, making it hot while old shards idle; range by time makes archiving easy. There is no neutral key: choose the query you must keep on one shard, and accept the fan-out for the rest.',
        takeaway: 'The shard key makes one access pattern cheap and taxes every other one; pick it from the queries that must stay single-shard, not from column convenience.',
        focus: ['router', 'shardA', 'shardB', 'shardC'],
        flow: ['router>shardA', 'router>shardB', 'router>shardC'],
        notes: [
          { text: 'hash(hospital_id): even spread, queries fan out to all shards', x: 540, y: 46, tone: 'info' },
          { text: 'range(id): easy archive, newest shard runs hot', x: 330, y: 365, tone: 'info' },
        ],
      },
      {
        short: 'Hot tenant',
        title: 'One tenant can still be hot',
        body: 'Tenant isolation does not protect you from one giant customer. If a hospital group generates 60% of writes, its shard becomes a single-server bottleneck again. Isolate that tenant on its own shard first. If the tenant itself is too large, split it further, for example by doctor_id or by month, so its traffic spreads across several shards.',
        takeaway: 'Isolating a mega-tenant fixes noisy-neighbour problems but adds a special routing path; splitting inside the tenant adds complexity again and should follow measured hot spots.',
        focus: ['router', 'shardC'],
        flow: ['router>shardC'],
        notes: [
          { text: 'One mega-hospital = 60% of writes → isolate it', x: 520, y: 520, tone: 'bad' },
          { text: 'Then split it: doctor_id, or month by month', x: 350, y: 46, tone: 'info' },
        ],
      },
      {
        short: 'Resharding',
        title: 'Resharding needs a directory',
        body: 'Do not compute `hash(key) % N`: adding the next server remaps most keys and moves nearly all data. Instead, map many logical shards, say 256, to physical servers in a directory. Moving one logical shard at a time is a controlled copy and switch. Cross-shard joins also need work: aggregate in the app, or copy data into a warehouse for analytics.',
        takeaway: 'Logical shards and a directory make resharding gradual instead of a big-bang rehash; the cost is an extra lookup and routing logic your application must own.',
        focus: ['app', 'router', 'directory'],
        flow: ['app>router', 'router>directory'],
        notes: [
          { text: '256 logical shards → physical servers; move one at a time', x: 600, y: 196, tone: 'good' },
          { text: 'Avoid hash % N; map slots so you can move gradually', x: 170, y: 524, tone: 'warn' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 06
  {
    id: 'queues',
    title: 'Queues & Async',
    subtitle: 'Return after the commit. Let queues, an outbox and idempotent workers carry everything that can wait.',
    minutes: 10,
    level: 'Advanced',
    learn: [
      'Why slow side effects belong off the request path',
      'The dual-write bug and the transactional outbox',
      'Idempotency, retries, dead letters and backpressure',
    ],
    takeaways: [
      'Never hold a booking open for SMS, email or PDF generation.',
      'A transactional outbox turns two writes into one commit, at the cost of at-least-once delivery.',
      'At-least-once means consumers must be idempotent; retries need backoff, jitter and a dead-letter queue.',
    ],
    quiz: {
      question: 'A process crashes after committing to Postgres but before publishing to the queue. How do you prevent lost appointment reminders?',
      answer: 'Write the reminder event into an outbox table in the same transaction as the appointment. A relay process polls unsent rows, publishes them to the queue, then marks them sent. If the relay crashes, it republishes, so delivery is at-least-once. Consumers deduplicate on the event id or appointment id before sending the SMS.',
    },
    diagram: {
      label: 'Booking request with an outbox and async workers',
      groups: [
        { id: 'txn', label: 'One transaction', x: 412, y: 42, w: 224, h: 290 },
      ],
      nodes: [
        { id: 'patient', label: 'Patient', kind: 'users', x: 30, y: 80, w: 150, h: 66 },
        { id: 'app', label: 'API', sub: 'booking', kind: 'server', x: 240, y: 80, w: 150, h: 66 },
        { id: 'db', label: 'Postgres', kind: 'db', x: 450, y: 80, w: 160, h: 66 },
        { id: 'outbox', label: 'Outbox rows', sub: 'same transaction', kind: 'db', x: 440, y: 236, w: 160, h: 66 },
        { id: 'relay', label: 'Relay', kind: 'worker', x: 640, y: 236, w: 150, h: 66 },
        { id: 'queue', label: 'Queue', kind: 'queue', x: 430, y: 420, w: 160, h: 66 },
        { id: 'worker', label: 'Workers', kind: 'worker', x: 625, y: 420, w: 145, h: 66 },
        { id: 'notify', label: 'SMS / email', kind: 'notify', x: 810, y: 420, w: 150, h: 66 },
      ],
      edges: [
        { from: 'patient', to: 'app', bidirectional: true },
        { from: 'app', to: 'db' },
        { from: 'app', to: 'outbox' },
        { from: 'app', to: 'queue' },
        { from: 'outbox', to: 'relay' },
        { from: 'relay', to: 'queue' },
        { from: 'queue', to: 'worker' },
        { from: 'worker', to: 'notify' },
      ],
    },
    steps: [
      {
        short: 'Slow work',
        callout: 'Remember',
        title: 'Move slow work off the request',
        body: 'A booking needs one row in Postgres. Sending an SMS can take 0.5–3 seconds and fails often; generating a PDF takes longer. Do both after the commit, in a background worker, and return the confirmation immediately. The naive version then publishes straight to the queue. It is fast, but Step 2 shows the gap between those two writes.',
        takeaway: 'Moving notifications and files off the request path makes booking fast and isolates failures; the naive direct-publish version still hides a lost-job window.',
        focus: ['patient', 'app', 'db', 'queue', 'worker', 'notify'],
        flow: ['patient<>app', 'app>db', 'app>queue', 'queue>worker', 'worker>notify'],
        notes: [
          { text: 'SMS gateway: 0.5–3 s, fails often', x: 190, y: 300, tone: 'warn' },
          { text: 'Naive version: publish straight to the queue', x: 250, y: 530, tone: 'info' },
        ],
      },
      {
        short: 'Dual write',
        title: 'The dual-write bug loses reminders',
        body: "Once work is asynchronous, the API must record the booking and schedule the job. If it commits to Postgres and then crashes before publishing to the queue, the reminder is lost. If it publishes first and the transaction rolls back, the worker sends a reminder for an appointment that does not exist. Two systems cannot be updated atomically from application code; the crash window is small, often 5–50 ms, but real.",
        takeaway: 'Writing to the database and the broker in sequence always leaves a crash window; you can pick which inconsistency you get, but not eliminate both without changing the design.',
        focus: ['app', 'db', 'queue'],
        flow: ['app>db', 'app>queue'],
        notes: [
          { text: 'Commit, then crash: job lost. Publish first: ghost job', x: 220, y: 190, tone: 'bad' },
          { text: 'Postgres and the queue cannot commit together', x: 200, y: 300, tone: 'info' },
        ],
      },
      {
        short: 'Outbox',
        callout: 'Remember',
        title: 'Fix it with a transactional outbox',
        body: 'In the same transaction as the booking, insert a row into an outbox table describing the event. Both writes now succeed or fail as 1 unit. A relay polls unsent outbox rows, publishes them to the queue, and marks them sent. If it crashes between publish and mark, it publishes again. Delivery becomes at-least-once, so duplicates are expected.',
        takeaway: 'The outbox removes the lost-job window by making one database commit the source of truth; in exchange, the relay may publish duplicates and every consumer must tolerate them.',
        focus: ['app', 'db', 'outbox', 'relay', 'queue'],
        flow: ['app>db', 'app>outbox', 'outbox>relay', 'relay>queue'],
        notes: [
          { text: 'One transaction: booking row + outbox event', x: 190, y: 350, tone: 'good' },
          { text: 'Relay polls, publishes, then marks sent', x: 220, y: 190, tone: 'info' },
        ],
      },
      {
        short: 'Idempotency',
        title: 'Consumers must be idempotent',
        body: 'Because the relay can publish twice, the worker can receive the same event 2 times, maybe more. Make each handler safe to repeat: keep a processed_events table keyed by event id, or check a natural key such as appointment id plus message type before calling the SMS gateway. The database constraint is the final guard. At-least-once delivery plus idempotent consumers gives an effectively-once result.',
        takeaway: 'Idempotency shifts work to the consumer: an extra lookup or unique constraint per job. Without it, every retry risks a duplicate SMS or a double charge.',
        focus: ['queue', 'worker', 'notify'],
        flow: ['queue>worker', 'worker>notify'],
        notes: [
          { text: 'At-least-once delivery means duplicates', x: 220, y: 190, tone: 'warn' },
          { text: 'Dedupe on event ID or a natural key', x: 190, y: 300, tone: 'good' },
        ],
      },
      {
        short: 'Retry policy',
        title: 'Retry with backoff, then park',
        body: 'Transient failures deserve retries: 5 attempts with exponential backoff and jitter, so a struggling gateway is not hammered. Validation failures such as an invalid phone number should not be retried at all. When attempts run out, move the message to a dead-letter queue and alert. Otherwise poison messages loop forever, burning worker capacity while nobody notices the failed reminders.',
        takeaway: 'Retries buy resilience against transient faults; bounded attempts, backoff and a dead-letter queue keep a permanent failure from consuming capacity forever.',
        focus: ['queue', 'worker'],
        flow: ['queue>worker'],
        notes: [
          { text: 'Retry ×5 with backoff and jitter, then DLQ + alert', x: 220, y: 190, tone: 'warn' },
          { text: 'Never retry a validation error', x: 200, y: 300, tone: 'info' },
        ],
      },
      {
        short: 'Backpressure',
        title: 'Backpressure, priorities and queue age',
        body: 'One queue for everything lets a bulk report job delay booking confirmations. Separate critical queues from bulk ones and give each its own workers and limits. If the queue is down, the booking API should still commit and return; the outbox holds work until the relay recovers. Alert on queue age, not just depth: 10,000 fresh messages may be fine, while ten that are an hour old are an incident.',
        takeaway: 'Separate queues and workers protect critical messages from bulk work; the cost is more queues, more limits and more operational surface to watch.',
        focus: ['app', 'queue', 'worker'],
        flow: ['app>queue', 'queue>worker'],
        notes: [
          { text: 'Critical: booking confirmations · Bulk: reports, reminders', x: 190, y: 330, tone: 'info' },
          { text: 'Alert on queue age, not just depth', x: 250, y: 530, tone: 'warn' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 07
  {
    id: 'consistency',
    title: 'Consistency & Consensus',
    subtitle: 'Replication copies data; consensus decides who may write. Use each where its cost belongs.',
    minutes: 10,
    level: 'Advanced',
    learn: [
      'What strong and eventual consistency promise a reader',
      'How write and read quorums overlap',
      'Why elections use terms, majorities and single writers',
    ],
    takeaways: [
      'Consistency is chosen per feature, not once for the whole system.',
      'Quorums trade latency and availability for a guarantee that a read sees the latest acknowledged write.',
      'Consensus is for metadata, leases and leader election — not every booking request.',
    ],
    quiz: {
      question: 'Why not put a Raft or Paxos consensus round on the booking write path?',
      answer: 'A consensus write needs acknowledgements from a majority of nodes before it can commit, adding latency to every booking. If a majority is unavailable, the system refuses writes even if one healthy database could serve them. Booking correctness can come from a single-primary database with constraints and transactions. Use consensus for metadata, leases and leader election, not for every request.',
    },
    diagram: {
      label: 'Consensus among a leader and two followers',
      nodes: [
        { id: 'client', label: 'Client', kind: 'users', x: 50, y: 257, w: 150, h: 66 },
        { id: 'leader', label: 'Leader A', sub: 'term 4', kind: 'server', x: 410, y: 86, w: 180, h: 66 },
        { id: 'f1', label: 'Follower B', kind: 'server', x: 300, y: 410, w: 170, h: 66 },
        { id: 'f2', label: 'Follower C', kind: 'server', x: 640, y: 410, w: 170, h: 66 },
      ],
      edges: [
        { from: 'client', to: 'leader', label: 'request' },
        { from: 'leader', to: 'f1', label: 'replicate' },
        { from: 'leader', to: 'f2', label: 'replicate' },
        { from: 'f1', to: 'f2', bidirectional: true, label: 'vote' },
      ],
    },
    steps: [
      {
        short: 'Copies drift',
        title: 'Copies drift apart in milliseconds',
        body: 'Three servers keep copies of the same log. The client sends writes to Leader A, which forwards them to Followers B and C. Networks delay messages, so at any instant Follower B might be 80 ms behind. That gap is normal, not a bug. Consistency is the promise you make about what a read is allowed to observe while copies differ.',
        takeaway: 'Replication buys durability and read capacity, but the moment copies exist they can disagree; consistency is the rule that decides what a reader sees during that gap.',
        focus: ['client', 'leader', 'f1', 'f2'],
        flow: ['client>leader', 'leader>f1', 'leader>f2'],
        notes: [
          { text: 'Follower B is 80 ms behind → stale reads', x: 200, y: 70, tone: 'warn' },
          { text: 'Replicas apply the log in the same order', x: 800, y: 250, tone: 'info' },
        ],
      },
      {
        short: 'Two promises',
        callout: 'Remember',
        title: 'Strong or eventual, per feature',
        body: "Strong consistency means a read returns the latest acknowledged write: required for appointment slots, balances, permissions and locks. Eventual consistency allows stale reads for a short time: fine for counts, activity feeds and search. Pick per feature: a feed can be 2 seconds stale, a seat assignment cannot. CAP is often misread as a permanent menu; it says that during a network partition a system must choose availability or consistency for the affected data.",
        takeaway: 'Strong reads cost latency and availability during partitions, while eventual reads stay fast and available but can be stale; choose per feature instead of arguing about the whole system.',
        focus: ['client', 'leader'],
        flow: ['client>leader'],
        notes: [
          { text: 'Strong: read your latest write — bookings, locks', x: 200, y: 78, tone: 'good' },
          { text: 'Eventual: stale is fine — counts, feeds, search', x: 790, y: 170, tone: 'info' },
        ],
      },
      {
        short: 'Quorums',
        title: 'Quorums generalize majority commits',
        body: 'The general tool is a quorum: for N copies, a write quorum W and read quorum R overlap when W + R > N. With N=3, W=2 and R=2, every read shares a copy with the latest write. This diagram is a Raft-style cluster, not a Dynamo-style tunable quorum store: Raft requires a majority of 2 of 3 for elections and commits, counting the leader itself.',
        takeaway: 'Quorums turn consistency into arithmetic: overlapping sets guarantee freshness, at the cost of waiting for multiple replicas and losing availability when a majority is unreachable.',
        focus: ['client', 'leader', 'f1', 'f2'],
        flow: ['client>leader', 'leader>f1', 'leader>f2'],
        notes: [
          { text: 'Generic quorum: W + R > N · here N=3, W=2, R=2', x: 200, y: 64, tone: 'good' },
          { text: 'Raft: majority 2 of 3, leader included', x: 800, y: 250, tone: 'info' },
        ],
      },
      {
        short: 'Leader election',
        title: 'Leader election and split brain',
        body: 'When Leader A stops responding, Followers B and C hold an election. A candidate needs a majority, 2 of 3, and a higher term number. Follower B wins term 5. If the old leader is merely partitioned, it steps down as soon as it hears the higher term; while cut off from a majority, it cannot commit anything. A minority partition elects nobody and refuses writes: availability is sacrificed to avoid two leaders.',
        takeaway: 'Elections protect one writer at the cost of refusing writes in a minority partition. Terms let a superseded leader step down; a leader cut off from a majority cannot commit anything.',
        focus: ['client', 'f1', 'f2'],
        down: ['leader'],
        flow: ['f1<>f2'],
        notes: [
          { text: 'Majority 2 of 3 elects a new leader', x: 200, y: 64, tone: 'good' },
          { text: 'Higher term makes the old leader step down', x: 800, y: 250, tone: 'warn' },
          { text: 'Follower B becomes Leader · term 5', x: 385, y: 528, tone: 'info' },
        ],
      },
      {
        short: 'In practice',
        title: 'Consensus is for metadata',
        body: 'Raft and Paxos power etcd, Consul, ZooKeeper and managed failover controllers. They keep small, critical metadata consistent: who is leader, who holds a lease, which node owns a shard. Putting consensus on every request would add a quorum round trip and reject writes when 2 of 3 nodes are down. Use a single-primary database for request transactions, and consensus for coordination around it.',
        takeaway: 'Consensus is expensive per decision, so spend it on the few facts that must never be wrong: leadership, leases and ownership. Let the database handle ordinary request transactions.',
        focus: ['leader', 'f1', 'f2'],
        flow: [],
        notes: [
          { text: 'Raft / Paxos: etcd, Consul, ZooKeeper, managed failover', x: 210, y: 80, tone: 'info' },
          { text: 'Quorum round trips are too slow for every request', x: 790, y: 220, tone: 'warn' },
        ],
      },
    ],
  },

  // ─────────────────────────────────────────────────────────────── 08
  {
    id: 'optimization-ladder',
    title: 'The Optimization Ladder',
    subtitle: 'A repeatable order for a slow endpoint, from measurement to the database — with the cost of each rung.',
    minutes: 12,
    level: 'Interview',
    learn: [
      'How to diagnose before choosing a fix',
      'The cheap-to-expensive order: query, index, cache, async, scale',
      'When to reach for replicas, poolers and shards',
    ],
    takeaways: [
      'Measure before changing anything; name the query and the percentile.',
      'Work through the ladder in order: query shape, index, cache, async, then scale.',
      'Every rung adds a cost. Caching adds staleness, async adds eventual delivery, sharding adds operational weight.',
    ],
    quiz: {
      question: "An interviewer says, 'The dashboard is slow — add Redis.' What do you do first?",
      answer: "Measure the slow endpoint: find its p95, count the queries per request and run EXPLAIN ANALYZE on the worst ones. Often the fix is removing an N+1 query, adding a composite index or filtering fewer rows. Cache only after the query is efficient and the data is hot and stale-tolerant. Then move heavy work to a worker and scale out last.",
    },
    diagram: {
      label: 'The optimization ladder, six rungs',
      nodes: [
        { id: 'measure', label: '1 · Measure', kind: 'monitor', x: 24, y: 250, w: 132, h: 66 },
        { id: 'query', label: '2 · Fix queries', kind: 'server', x: 188, y: 250, w: 132, h: 66 },
        { id: 'index', label: '3 · Index', kind: 'db', x: 352, y: 250, w: 132, h: 66 },
        { id: 'cache', label: '4 · Cache', kind: 'cache', x: 516, y: 250, w: 132, h: 66 },
        { id: 'async', label: '5 · Async', kind: 'queue', x: 680, y: 250, w: 132, h: 66 },
        { id: 'scale', label: '6 · Scale out', kind: 'replica', x: 844, y: 250, w: 132, h: 66 },
      ],
      edges: [
        { from: 'measure', to: 'query' },
        { from: 'query', to: 'index' },
        { from: 'index', to: 'cache' },
        { from: 'cache', to: 'async' },
        { from: 'async', to: 'scale' },
      ],
    },
    steps: [
      {
        short: 'Measure',
        callout: 'Remember',
        title: 'Measure before you touch anything',
        body: "Start with the endpoint's p95 latency, not one slow sample or the average. Count queries per request and run `EXPLAIN ANALYZE` on the worst. Check whether time goes to the database, the network, the template or one hot dependency. 'Slow' is not a diagnosis; 'the schedule endpoint runs 312 queries and spends 180 ms waiting on Postgres' is. Only then pick a rung.",
        takeaway: 'Measurement costs minutes and tells you which rung matters; skipping it feels faster but usually buys an expensive fix for the wrong bottleneck.',
        focus: ['measure'],
        flow: [],
        notes: [
          { text: 'p95 vs p50 · query count · EXPLAIN ANALYZE', x: 190, y: 110, tone: 'info' },
          { text: '"Slow" is not a diagnosis', x: 150, y: 420, tone: 'warn' },
        ],
      },
      {
        short: 'Queries',
        title: 'Fix the query shape first',
        body: 'A schedule page fires 312 queries because each appointment lazily loads its doctor, patient and room. Replace N+1 access with a join, or with select_related / prefetch_related. Select only needed columns, use values_list, count() and exists() instead of fetching rows to count them, and aggregate in SQL. The same page can now load in one joined query — or two with a prefetch. No cache or new server required.',
        takeaway: 'Fixing N+1 access is the cheapest win on the ladder: it removes work instead of hiding it, and every later cache or replica carries less load as a result.',
        focus: ['measure', 'query'],
        flow: ['measure>query'],
        notes: [
          { text: '312 queries → 1 joined query (or 2 with prefetch)', x: 320, y: 110, tone: 'good' },
          { text: 'N+1, values_list(), count()/exists(), bulk ops', x: 320, y: 430, tone: 'info' },
        ],
      },
      {
        short: 'Indexes',
        title: 'Index for the real query',
        body: 'Build a composite index whose columns follow the query: equality columns first, then 1 range column, then the sort. Respect the leftmost prefix, because an index on (doctor_id, scheduled_at) does not help a query filtering only by scheduled_at. Keep functions off the column: scheduled_at__date prevents an index range; use __gte and __lt. Confirm the plan with EXPLAIN before celebrating.',
        takeaway: 'A matching composite index turns a scan into a seek, but every index adds write cost and storage; index the queries you measured, not every column.',
        focus: ['query', 'index'],
        flow: ['query>index'],
        notes: [
          { text: 'Composite index: equality → range → sort', x: 490, y: 110, tone: 'good' },
          { text: 'scheduled_at__date kills it — use __gte / __lt', x: 490, y: 430, tone: 'info' },
        ],
      },
      {
        short: 'Cache',
        title: 'Cache only after it is fast',
        body: 'A tuned query that still runs 200 ms on every page view is a caching candidate, provided the data is hot, shared and tolerant of short staleness. Cache the day schedule per doctor for 60 seconds, invalidate or overwrite on booking, and scope the key by hospital and doctor. Tenant leakage here is a security incident, not a bug. Never cache per-user permission checks without care.',
        takeaway: 'Caching cuts latency to memory speed but adds a staleness window and an isolation rule for every key; it should hide load you have already made efficient.',
        focus: ['index', 'cache'],
        flow: ['index>cache'],
        notes: [
          { text: 'Only hot, shared, stale-tolerant data', x: 650, y: 105, tone: 'info' },
          { text: 'TTL + invalidate on write · tenant-scoped keys', x: 650, y: 430, tone: 'good' },
        ],
      },
      {
        short: 'Async',
        title: 'Move heavy work off the request',
        body: 'If a report takes 12 seconds, stop making the user wait: validate the request, write a job row, return 202 Accepted with a status URL, and let a worker build the file. Reuse the outbox and queue pattern so the job is not lost between commit and publish, and make the handler idempotent. The response becomes fast; the report becomes a notification.',
        takeaway: 'Async turns a long wait into a fast acknowledgement, at the cost of a worker, a queue, a status mechanism and eventual completion instead of an immediate result.',
        focus: ['cache', 'async'],
        flow: ['cache>async'],
        notes: [
          { text: 'Commit → return → worker picks the job up', x: 800, y: 110, tone: 'good' },
          { text: 'Outbox + idempotent handler · 12 s report → 202', x: 800, y: 430, tone: 'info' },
        ],
      },
      {
        short: 'Scale out',
        title: 'Scale out last, database last',
        body: 'After the cheap rungs, scale out stateless app servers behind a load balancer, and add queue consumers as a separate worker pool. Before multiplying database connections, put PgBouncer in front so 20 workers do not open 20 pools of 20. Send reports to a read replica. Shard only when one primary’s writes are measurably saturated. Naming Kafka or sharding in the first minute signals you skipped the diagnosis.',
        takeaway: 'Scaling out adds machines, connection pressure and operational cost; it comes last because cheaper fixes remove load, while sharding should wait for evidence of a write ceiling.',
        focus: ['async', 'scale'],
        flow: ['async>scale'],
        notes: [
          { text: 'LB fronts app servers; a worker pool drains the queue', x: 760, y: 110, tone: 'info' },
          { text: 'PgBouncer first: connection math before more workers', x: 700, y: 420, tone: 'warn' },
          { text: 'Shard only with evidence', x: 860, y: 520, tone: 'bad' },
        ],
      },
    ],
  },
];

export const lessonById = new Map(lessons.map((lesson) => [lesson.id, lesson]));

export const lessonOrder = lessons.map((lesson) => lesson.id);

export function moduleForLesson(lessonId) {
  return modules.find((mod) => mod.lessons.includes(lessonId)) || null;
}

export function lessonIndex(lessonId) {
  return lessonOrder.indexOf(lessonId);
}

export const caseStudy = {
  id: 'hospital-booking',
  route: '#/case/hospital-booking',
  eyebrow: 'Case 01 · Hospital booking',
  title: 'Hospital booking platform',
};
