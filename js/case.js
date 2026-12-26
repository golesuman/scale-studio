// Scale Studio — interview case content: "Design a hospital appointment platform".
// Pure data (no DOM), imported by the case page renderer and by the data validator.
// Numbers are illustrative planning estimates, hedged in the copy; nothing here is
// a measured benchmark.

// ── Deck A: the double-booking race ─────────────────────────────────────────
const raceDeck = {
  id: 'race',
  eyebrow: 'Deck A · 5 steps',
  title: 'The double-booking race',
  label: 'Two receptionists booking the same slot through two API workers',
  viewBox: [0, 0, 1000, 580],
  nodes: [
    { id: 'recA', label: 'Receptionist A', sub: 'front desk', kind: 'users', x: 40, y: 86, w: 160, h: 62 },
    { id: 'recB', label: 'Receptionist B', sub: 'phone line', kind: 'users', x: 40, y: 402, w: 160, h: 62 },
    { id: 'appA', label: 'API worker 1', sub: 'request #1', kind: 'server', x: 280, y: 86, w: 152, h: 62 },
    { id: 'appB', label: 'API worker 2', sub: 'request #2', kind: 'server', x: 280, y: 402, w: 152, h: 62 },
    { id: 'db', label: 'Postgres', sub: 'appointments', kind: 'db', x: 540, y: 245, w: 176, h: 70 },
    { id: 'idx', label: 'Unique index', sub: '(doctor_id, starts_at)', kind: 'lock', x: 800, y: 245, w: 168, h: 70 },
  ],
  edges: [
    { from: 'recA', to: 'appA', label: 'book' },
    { from: 'recB', to: 'appB', label: 'book' },
    { from: 'appA', to: 'db', bidirectional: true, label: 'SQL' },
    { from: 'appB', to: 'db', bidirectional: true, label: 'SQL' },
    { from: 'db', to: 'idx', bidirectional: true, label: 'index' },
  ],
  steps: [
    {
      short: 'Same slot',
      title: 'Two receptionists, one 10:30 slot',
      body: "Receptionist A at the front desk and Receptionist B on the phone both open Dr. Rao's schedule. The 10:30 slot shows free in both browsers, because nobody has written anything yet. Both hit Book within the same second. Two HTTP requests leave for two different API workers; no shared state exists between them except the database.",
      takeaway: 'Two humans can race on one slot even with a perfect UI; the check they saw was only a snapshot.',
      focus: ['recA', 'recB', 'appA', 'appB'],
      flow: ['recA>appA', 'recB>appB'],
      notes: [
        { text: 'Two receptionists, one 10:30 slot', x: 745, y: 80, tone: 'info' },
        { text: 'Both see the slot as free', x: 745, y: 500, tone: 'info' },
      ],
    },
    {
      short: 'Both SELECT',
      title: 'Both SELECT: the slot looks free',
      body: "Each worker runs the same availability check in its own session: `SELECT 1 FROM appointments WHERE doctor_id = 42 AND starts_at = '…10:30' AND status IN ('booked','held')`. Both get zero rows. Under READ COMMITTED, each statement sees only committed data, and neither transaction has committed anything yet. The check is correct and still useless: it describes the past.",
      takeaway: 'A SELECT-then-INSERT check cannot see another uncommitted insert; validation alone never prevents a race.',
      focus: ['appA', 'appB', 'db'],
      flow: ['appA<>db', 'appB<>db'],
      notes: [
        { text: 'Both SELECTs return zero rows', x: 745, y: 110, tone: 'warn' },
        { text: 'No uncommitted row is visible to the other', x: 745, y: 430, tone: 'info' },
      ],
    },
    {
      short: 'Both INSERT',
      title: 'Both INSERT: one index key, two writers',
      body: "Both workers proceed to `INSERT INTO appointments (hospital_id, doctor_id, patient_id, starts_at, created_by) VALUES (…)`. The rows differ, so row locks never collide. The database must decide who owns the key `(doctor_id = 42, starts_at = 10:30)`. Our partial unique index covers only `booked` and `held` rows, so the second insert reaches the same index entry and waits for the first transaction to finish.",
      takeaway: 'The index turns a silent race into a serialised decision: one transaction commits, the other must fail.',
      focus: ['appA', 'appB', 'db', 'idx'],
      flow: ['appA>db', 'appB>db', 'db<>idx'],
      notes: [
        { text: 'Two INSERTs, one index key', x: 745, y: 105, tone: 'warn' },
        { text: 'Partial index: only booked and held rows', x: 745, y: 440, tone: 'info' },
      ],
    },
    {
      short: 'One rejected',
      title: 'The constraint rejects the second commit',
      body: "Worker 1 commits first. Its index entry for `(42, 10:30)` becomes visible. Worker 2 wakes, finds that entry, and its INSERT fails with SQLSTATE 23505, `unique_violation` on `appointments_doctor_slot`. Nothing half-written remains: the failed statement rolls back, the appointment count stays one, and Worker 2 gets a clean error to map. The database, not request timing, chose the winner.",
      takeaway: 'One request succeeds and one gets a unique violation; the index is the arbiter that validation can never be.',
      focus: ['recA', 'appA', 'db', 'idx'],
      down: ['appB'],
      flow: ['appA>db', 'db<>idx'],
      notes: [
        { text: 'Worker 1 committed first', x: 745, y: 100, tone: 'good' },
        { text: 'Worker 2: UNIQUE violation (23505)', x: 745, y: 450, tone: 'bad' },
        { text: 'No partial row survives the rollback', x: 745, y: 520, tone: 'info' },
      ],
    },
    {
      short: '409 + retry',
      title: '409 to the loser, then a fresh read',
      body: "The API maps `unique_violation` to `409 Conflict` with `code: slot_taken`. Receptionist B's screen keeps the patient's details, refreshes availability, and shows the next free slots; one more tap books 10:45. That retry is safe because the idempotency key covered the original request only and the new attempt carries its own key. Replaying the same key would return the stored 409, not hammer the index.",
      takeaway: 'A losing booker gets a clean 409 and a fresh availability read; a retry must never create a second row.',
      focus: ['recA', 'recB', 'appA', 'appB', 'db'],
      flow: ['recA>appA', 'recB>appB', 'appB<>db'],
      notes: [
        { text: '201 Created to Receptionist A', x: 745, y: 100, tone: 'good' },
        { text: '409 Conflict → refresh → book 10:45', x: 745, y: 440, tone: 'warn' },
      ],
    },
  ],
};

// ── Deck B: architecture as load grows ──────────────────────────────────────
const scaleDeck = {
  id: 'scale',
  eyebrow: 'Deck B · 6 steps',
  title: 'From one clinic to shard groups',
  label: 'Architecture from one clinic to tenant shards and failover',
  viewBox: [0, 0, 1120, 700],
  nodes: [
    { id: 'users', label: 'Patients & staff', kind: 'users', x: 24, y: 300, w: 140, h: 60 },
    { id: 'lb', label: 'Load balancer A', sub: 'active', kind: 'lb', x: 196, y: 226, w: 136, h: 58 },
    { id: 'lb2', label: 'Load balancer B', sub: 'standby', kind: 'lb', x: 196, y: 344, w: 136, h: 58 },
    { id: 'api1', label: 'API worker 1', kind: 'server', x: 368, y: 154, w: 136, h: 58 },
    { id: 'api2', label: 'API worker 2', kind: 'server', x: 368, y: 264, w: 136, h: 58 },
    { id: 'remworkers', label: 'Reminder workers', kind: 'worker', x: 368, y: 474, w: 136, h: 58 },
    { id: 'monitor', label: 'Alerts', sub: 'p95 · queue age', kind: 'alert', x: 196, y: 480, w: 136, h: 58 },
    { id: 'primary', label: 'Primary', sub: 'writes', kind: 'db', x: 540, y: 76, w: 150, h: 58 },
    { id: 'replica', label: 'Replica', sub: 'reads', kind: 'replica', x: 540, y: 154, w: 150, h: 58 },
    { id: 'cache', label: 'Redis', sub: 'day schedules', kind: 'cache', x: 540, y: 252, w: 150, h: 58 },
    { id: 'queue', label: 'Queue', sub: 'priorities · DLQ', kind: 'queue', x: 540, y: 384, w: 150, h: 58 },
    { id: 'directory', label: 'Shard directory', sub: 'hospital → group', kind: 'store', x: 540, y: 470, w: 150, h: 58 },
    { id: 'shardAP', label: 'Shard A primary', kind: 'db', x: 752, y: 56, w: 150, h: 50 },
    { id: 'shardAR', label: 'Shard A replica', kind: 'replica', x: 752, y: 118, w: 150, h: 50 },
    { id: 'shardBP', label: 'Shard B primary', kind: 'db', x: 752, y: 180, w: 150, h: 50 },
    { id: 'shardBR', label: 'Shard B replica', kind: 'replica', x: 752, y: 242, w: 150, h: 50 },
    { id: 'shardCP', label: 'Shard C primary', kind: 'db', x: 752, y: 304, w: 150, h: 50 },
    { id: 'shardCR', label: 'Shard C replica', kind: 'replica', x: 752, y: 366, w: 150, h: 50 },
    { id: 'sms', label: 'SMS / email', kind: 'notify', x: 752, y: 520, w: 150, h: 56 },
    { id: 'mega', label: 'Mega hospital', sub: 'own shard', kind: 'tenant', x: 940, y: 60, w: 152, h: 58 },
    { id: 'subsh', label: 'Doctor sub-shards', sub: 'hash(doctor_id)', kind: 'db', x: 940, y: 140, w: 152, h: 58 },
    { id: 'warehouse', label: 'Warehouse', sub: 'analytics', kind: 'warehouse', x: 940, y: 520, w: 152, h: 58 },
  ],
  edges: [
    { from: 'users', to: 'lb', label: 'HTTPS' },
    { from: 'lb', to: 'api1' },
    { from: 'lb', to: 'api2' },
    { from: 'lb2', to: 'api2' },
    { from: 'api1', to: 'primary', bidirectional: true, label: 'SQL' },
    { from: 'api2', to: 'replica', bidirectional: true, label: 'reads' },
    { from: 'api2', to: 'cache', bidirectional: true },
    { from: 'api1', to: 'queue', label: 'outbox' },
    { from: 'queue', to: 'remworkers' },
    { from: 'remworkers', to: 'sms' },
    { from: 'api2', to: 'directory', label: 'tenant → shard' },
    { from: 'directory', to: 'shardAP' },
    { from: 'directory', to: 'shardBP' },
    { from: 'directory', to: 'shardCP' },
    { from: 'shardAP', to: 'shardAR', bidirectional: true, label: 'WAL' },
    { from: 'shardBP', to: 'shardBR', bidirectional: true, label: 'WAL' },
    { from: 'shardCP', to: 'shardCR', bidirectional: true, label: 'WAL' },
    { from: 'queue', to: 'warehouse', label: 'CDC' },
    { from: 'directory', to: 'mega' },
    { from: 'mega', to: 'subsh' },
  ],
  steps: [
    {
      short: 'v1 clinic',
      title: 'v1 · one clinic, one Postgres',
      body: "One clinic books roughly 17 appointments a second at the morning peak. A single API process and one Postgres primary handle it comfortably. No cache, no queue, no replicas: the outbox table and a relay loop inside the same service send reminders. The schema and the unique index survive every later version — that is the point of starting small.",
      takeaway: 'Start with one database and a constraint that is already correct; every later box is an optimisation, not a fix.',
      focus: ['users', 'lb', 'api1', 'primary'],
      flow: ['users>lb', 'lb>api1', 'api1<>primary'],
      notes: [
        { text: '17 writes/s at peak: one Postgres is plenty', x: 560, y: 42, tone: 'good' },
        { text: 'The partial unique index is already in place', x: 600, y: 630, tone: 'good' },
      ],
    },
    {
      short: 'v2 100 hospitals',
      title: 'v2 · ~100 hospitals behind a load balancer',
      body: "Add a load balancer and stateless API workers; reads go to a streaming replica, with the booker's own reads kept on the primary. Redis caches the hot doctor-day schedules, and the outbox relay publishes to a queue drained by reminder workers that call SMS and email. Each box removes a specific measured cost; none of them changes the data model.",
      takeaway: 'Replicas multiply reads, a cache removes repeated ones, and the queue takes messaging off the booking request.',
      focus: ['users', 'lb', 'api1', 'api2', 'primary', 'replica', 'cache', 'queue', 'remworkers', 'sms'],
      flow: ['users>lb', 'lb>api1', 'lb>api2', 'api1<>primary', 'api2<>replica', 'api2<>cache', 'api1>queue', 'queue>remworkers', 'remworkers>sms'],
      notes: [
        { text: 'Reads → replica: about 20:1', x: 560, y: 42, tone: 'info' },
        { text: 'Redis: hot doctor-day schedules, invalidate + TTL', x: 560, y: 595, tone: 'good' },
        { text: 'Outbox → relay → queue → SMS', x: 560, y: 655, tone: 'good' },
      ],
    },
    {
      short: 'What hurts',
      title: 'What starts to hurt at 10,000s',
      body: "Three things break together at 9 AM. The OPD burst multiplies writes and reads about tenfold. One mega hospital supplies most of a shard's writes, so its hot rows dominate. Reports scan the primary while replica lag stretches past a second, so a booker's refresh can miss their own booking. Name each before adding hardware: they have different fixes.",
      takeaway: 'At 10,000s the failures are specific — burst, hot tenant, replica lag, report scans — not one vague wall called scale.',
      focus: ['api1', 'api2', 'primary', 'replica', 'cache', 'queue', 'remworkers', 'monitor'],
      flow: ['api1<>primary', 'api2<>replica', 'queue>remworkers'],
      notes: [
        { text: '9–12 OPD burst: about 10× writes and reads', x: 190, y: 42, tone: 'warn' },
        { text: 'Reports scanning the primary steal its IO', x: 560, y: 42, tone: 'bad' },
        { text: 'Mega hospital dominates one shard', x: 560, y: 595, tone: 'warn' },
        { text: "Replica lag hides the booker's own booking", x: 560, y: 655, tone: 'warn' },
      ],
    },
    {
      short: 'Shard by tenant',
      title: 'Shard by tenant through a directory',
      body: "When the primary's write latency is the measured wall, shard by hospital_id. A small directory maps 256 logical shards onto three physical shard groups, each a primary and a replica. Inside a shard, appointments are partitioned by month on starts_at. Analytics stops reading the primary: events from the outbox go to the warehouse through CDC, where cross-hospital joins are allowed.",
      takeaway: 'Sharding by hospital keeps each tenant and its unique indexes on one shard; analytics moves to a warehouse instead of fanning out.',
      focus: ['api2', 'primary', 'queue', 'directory', 'shardAP', 'shardAR', 'shardBP', 'shardBR', 'shardCP', 'shardCR', 'warehouse'],
      flow: ['api2>directory', 'directory>shardAP', 'directory>shardBP', 'directory>shardCP', 'shardAP<>shardAR', 'shardBP<>shardBR', 'shardCP<>shardCR', 'queue>warehouse'],
      notes: [
        { text: 'Shard key = hospital_id', x: 170, y: 42, tone: 'good' },
        { text: '256 logical shards → 3 shard groups (directory)', x: 560, y: 42, tone: 'info' },
        { text: 'Monthly RANGE partitions inside each shard', x: 560, y: 595, tone: 'info' },
        { text: 'Analytics: outbox/CDC → warehouse', x: 560, y: 655, tone: 'good' },
      ],
    },
    {
      short: 'Mega tenant',
      title: 'Isolate the mega hospital first',
      body: "Tenant sharding does not protect you from one giant tenant. If a hospital group generates 60% of writes, its shard group becomes a single-server bottleneck again. Move that hospital to its own shard first. If one primary is still saturated, split the tenant further by hash(doctor_id) into eight sub-shards: each doctor stays on one, so the partial unique index keeps working.",
      takeaway: 'A hot tenant gets its own shard before anyone reaches for a cleverer hash; hash(doctor_id) is the second cut, never the first.',
      focus: ['directory', 'mega', 'subsh'],
      flow: ['directory>mega', 'mega>subsh'],
      notes: [
        { text: 'Mega hospital gets its own shard, not a shared slot', x: 560, y: 42, tone: 'info' },
        { text: 'Then hash(doctor_id) into 8 sub-shards', x: 560, y: 595, tone: 'good' },
        { text: 'A noisy neighbour becomes its own failure domain', x: 560, y: 655, tone: 'good' },
      ],
    },
    {
      short: 'Failure picture',
      title: 'What failure looks like',
      body: "LB A stops answering: LB B takes the virtual IP and workers keep serving. Shard A's primary dies: its replica is promoted, with a short window where that shard is read-only. During it, booking for those hospitals pauses with a clear 503 — never a second write that could double-book. The queue buffers reminders, exports wait, and alerts fire on booking p95, 409 rate, queue age and the duplicate canary.",
      takeaway: 'Failover prefers a short read-only pause over an optimistic write; the unique index is the last line, not the first alert.',
      focus: ['lb2', 'api2', 'replica', 'cache', 'queue', 'remworkers', 'sms', 'monitor', 'shardAR', 'shardBP', 'shardBR', 'shardCP', 'shardCR'],
      down: ['lb', 'shardAP'],
      flow: ['lb2>api2', 'api2<>replica', 'api2<>cache', 'queue>remworkers'],
      notes: [
        { text: 'Queue buffers reminders; alerts on p95 and queue age', x: 200, y: 42, tone: 'info' },
        { text: 'LB B takes the VIP when LB A stops answering', x: 560, y: 42, tone: 'good' },
        { text: 'Shard A primary down → replica promoted (read-only)', x: 560, y: 595, tone: 'warn' },
        { text: 'Booking pauses read-only; it never double-books', x: 560, y: 655, tone: 'bad' },
      ],
    },
  ],
};

export const caseData = {
  meta: {
    eyebrow: 'Interview case · 45–60 min · worked example',
    title: 'Design a hospital appointment platform',
    prompt: "A hospital group wants one platform for doctor schedules and patient appointments across hundreds of hospitals. Walk me through the design — data model, what happens at 10,000s of concurrent users, and how you'd optimize the slow parts.",
    lede: 'One worked answer you can walk end to end: the questions to ask, the schema, the write path, how it scales, when it shards, and the costs you accept.',
    chips: [
      { icon: 'clock', label: '45–60 min' },
      { icon: 'layers', label: '10 sections' },
      { icon: 'steps', label: '2 animated decks' },
      { icon: 'check', label: '12 trade-offs · 5 drills' },
    ],
    ctas: [
      { label: 'Start the walkthrough', href: '#/case/hospital-booking/clarify', primary: true, icon: 'arrowDown' },
      { label: 'Jump to the architecture deck', href: '#/case/hospital-booking/scale', primary: false, icon: 'arrowRight' },
    ],
    keywords: 'hospital appointment platform interview case system design booking clinic schedule patient doctor multi-tenant postgres sql',
  },

  sections: [
    // ── 01 Clarify ─────────────────────────────────────────────────────────
    {
      id: 'clarify',
      num: '01',
      toc: 'Clarify',
      eyebrow: '01 · Clarify',
      heading: 'Clarify before you design',
      searchTitle: 'Clarify: the eight questions to ask first',
      keywords: 'clarify questions assumptions multi-tenant saas roles receptionist patient peak morning OPD consistency compliance PHI audit integrations read write mix',
      lead: "Spend the first five minutes turning a vague prompt into eight decisions. For each one, state the assumption you will proceed with and what would change if the interviewer answered differently — that is the signal they listen for.",
      columns: ['#', 'Question', 'Why it matters', 'Assumption we proceed with', 'If the answer differs'],
      rows: [
        {
          question: 'Who books — patients, receptionists, or both?',
          why: 'Sets the roles, authentication, concurrency on one slot and the UI that must exist.',
          assumption: 'Four roles: patients (app/web), receptionists (desk), doctors (schedule) and hospital admins. RBAC with object-level checks on every request.',
          differs: 'Patient-only self-service removes desk concurrency but needs identity proofing; adding kiosks or call-centre agents raises the morning burst.',
        },
        {
          question: 'One hospital, or many under one group?',
          why: 'Decides whether tenancy is a column, a database or a shard key.',
          assumption: 'Multi-tenant SaaS: 300 hospitals under one group. Every row carries hospital_id, and one user can belong to several hospitals.',
          differs: 'One hospital means a single database with no tenant scoping; separate databases per hospital pushes tenancy into ops and routing instead.',
        },
        {
          question: 'When is load concentrated, and how spiky is it?',
          why: 'Peaks, not daily averages, size connection pools, queues and indexes.',
          assumption: 'Morning OPD (outpatient department) 9:00–12:00 runs about 10× the daily average; Monday is heaviest; most bookings are same-day or next-day.',
          differs: '24/7 emergency or evening-heavy clinics flatten the burst; vaccination drives can add a 100× spike for a few days.',
        },
        {
          question: 'Which flows must never lose or corrupt data?',
          why: 'Sets what stays synchronous and strongly consistent, and what may be delayed.',
          assumption: 'Booking, reschedule, cancel and the billing record are correct-or-fail. Reminders, search, dashboards and exports may lag.',
          differs: 'If reminders must never fail, the outbox consumer becomes tier-1; if analytics is legal reporting, the warehouse becomes a system of record.',
        },
        {
          question: 'How fresh must each read be?',
          why: 'Separates the one invariant you enforce from the views that can be stale.',
          assumption: 'No double-booking ever for one doctor’s slot. Browsing and dashboards may be seconds stale; a patient’s own booking reads go to the primary or a write-through cache.',
          differs: 'If browsing must be strongly consistent, send it to the primary and accept the read load; per-user monotonic reads are the cheaper middle ground.',
        },
        {
          question: 'What rules apply to patient data?',
          why: 'Shapes logging, retention, access control and audit from day one.',
          assumption: 'PHI is regulated (HIPAA-like): RBAC, append-only audit for reads and writes, no names or phones in logs, metrics or traces, encryption at rest, residency by region.',
          differs: 'GDPR-style erasure needs crypto-shredding or anonymised history; strict residency forces region-scoped shards and exports.',
        },
        {
          question: 'Which external systems sit in the path?',
          why: 'Synchronous third parties add latency and failure modes to booking.',
          assumption: 'SMS/email reminders through a queue, and a hospital information system (HIS) export. No external call inside the booking transaction.',
          differs: 'If the HIS is the source of truth, booking becomes an adapter that reconciles conflicts; if payments are in scope, add a payment intent with its own consistency boundary.',
        },
        {
          question: 'How many reads per write, and what do they read?',
          why: 'Tells you whether replicas, caches or write capacity are the first lever.',
          assumption: 'About 20:1 reads to writes, dominated by day schedules, doctor lists and agendas; the morning burst hits reads and writes together.',
          differs: 'A write-heavy kiosk or waitlist flow changes index and pool priorities; at 100:1 reads, caching pays earlier.',
        },
      ],
    },

    // ── 02 Requirements ────────────────────────────────────────────────────
    {
      id: 'requirements',
      num: '02',
      toc: 'Requirements',
      eyebrow: '02 · Requirements',
      heading: 'Separate the promise from the nice-to-have',
      searchTitle: 'Requirements and back-of-envelope math',
      keywords: 'requirements functional non-functional estimation math 300 hospitals 5000 appointments 1.5M 17 writes 170 burst 20:1 reads 110 GB storage connections pooling',
      lead: 'Write down what the system must do, what it must guarantee, and the arithmetic that sizes it. The math is illustrative planning, not a benchmark — and it already points at the real problem.',
      functional: [
        'Book, reschedule and cancel an appointment for one doctor and one start time; slots sit on a fixed 15-minute grid by default.',
        'Search doctors by hospital and specialty; list free slots for a doctor across a date range.',
        'Receptionist agenda: one hospital-day at a time, with patient name and phone visible only to authorised staff.',
        'Holds: keep a slot for five minutes during a checkout or phone call, then release it automatically.',
        'Send booking, change and reminder messages by SMS and email without blocking the booking response.',
        'Roles and permissions: patient, receptionist, doctor, hospital admin; every query scoped to the caller’s hospitals.',
        'Audit reads and writes of patient records; export a day’s appointments to the hospital’s HIS.',
        'Operations view: appointments per day, duplicate slots, queue age and booking latency.',
      ],
      nonFunctional: [
        'Correctness: never two active appointments for the same doctor and start time — enforced by the database, not the app.',
        'Availability: 99.9% monthly for the booking API; during a shard failover the affected hospitals go read-only instead of guessing.',
        'Latency targets: p95 booking write under 300 ms and p95 agenda read under 150 ms at regional load — goals to verify, not measured results.',
        'Durability: a committed booking survives one node loss; reminders are at-least-once with idempotent consumers.',
        'Scale: 300 hospitals, about 1.5M appointments a day, 10,000s of concurrent users in the morning peak.',
        'Privacy and security: PHI encrypted at rest, RBAC and tenant scoping on every row, no PHI in logs, append-only audit.',
        'Observability: request IDs end to end, booking p95, 409 rate, queue age, replica lag and a duplicate-booking canary.',
      ],
      estimates: [
        {
          label: 'Appointments per day',
          math: '300 hospitals × ~5,000 appointments/day',
          result: '≈ 1.5M appointments/day',
          note: 'Plan with the large hospital as the average. The real mix is skewed, so this over-provisions slightly — the safe direction for a first estimate.',
        },
        {
          label: 'Write rate',
          math: '1,500,000 ÷ 86,400 s = 17.4/s; morning OPD burst ≈ 10×',
          result: '≈ 17 writes/s average · ≈ 170/s peak',
          note: 'The burst lasts about three hours. Size pools and indexes for the peak; pay for storage for the average.',
        },
        {
          label: 'Read rate',
          math: '17 writes/s × 20 reads per write; peak × 10',
          result: '≈ 340 reads/s average · ≈ 3,400/s peak',
          note: 'Day schedules and agendas dominate. They are hot, shared and stale-tolerant — cache candidates only after measuring.',
        },
        {
          label: 'Storage per year',
          math: '1.5M rows/day × ~200 B (row + index overhead) × 365 days',
          result: '≈ 110 GB / year',
          note: 'Events and audit add a similar order of magnitude. Even at 3× the estimate, a year of appointments fits on one node.',
        },
        {
          label: 'Connection math',
          math: '20 API workers × a pool of 20 = 400 sessions; one Postgres prefers a few hundred',
          result: 'Pool before you add workers',
          note: 'Each worker multiplies connections faster than useful work. PgBouncer lets 20 workers share a small server-side pool.',
        },
      ],
      estimateConclusion: {
        title: 'Storage is never the problem — contention and query shape are.',
        text: 'A year of appointments is a rounding error on a modern disk. The hot spot is one index entry for one doctor’s 10:30 slot, and the query shape around it, not the 110 GB.',
      },
    },

    // ── 03 Data model ──────────────────────────────────────────────────────
    {
      id: 'data-model',
      num: '03',
      toc: 'Data model',
      eyebrow: '03 · Data model',
      heading: 'One constraint does the hard work',
      searchTitle: 'Data model: the index that prevents double-booking',
      keywords: 'data model schema postgres sql ddl double-booking double booking unique partial index appointments hospitals doctors patients outbox audit_log held expiry sweeper timezone UTC timestamptz duration_min hospital_id',
      lead: 'Start with a normalised PostgreSQL schema scoped by hospital. The partial unique index is what makes double-booking impossible; every other column and index exists to make the right queries fast.',
      sqlCards: [
        {
          label: '01 · Tenants, doctors, patients',
          title: 'hospitals, doctors and patients',
          sql: `CREATE TABLE hospitals (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  timezone    text NOT NULL DEFAULT 'Asia/Kolkata',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE doctors (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hospital_id  bigint NOT NULL REFERENCES hospitals (id),
  name         text NOT NULL,
  specialty    text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX doctors_hospital ON doctors (hospital_id);

-- Phone is unique inside a hospital, not globally: the same person can be
-- a patient at two hospitals in the group.
CREATE TABLE patients (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hospital_id  bigint NOT NULL REFERENCES hospitals (id),
  name         text NOT NULL,
  phone        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (hospital_id, phone)
);`,
        },
        {
          label: '02 · Appointments and the arbiter index',
          title: 'appointments',
          sql: `CREATE TABLE appointments (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hospital_id     bigint NOT NULL REFERENCES hospitals (id),  -- denormalised: scope + shard key
  doctor_id       bigint NOT NULL REFERENCES doctors (id),
  patient_id      bigint NOT NULL REFERENCES patients (id),
  starts_at       timestamptz NOT NULL,                       -- UTC instant, never a local date
  duration_min    integer NOT NULL DEFAULT 15 CHECK (duration_min > 0),
  status          text NOT NULL DEFAULT 'booked'
                  CHECK (status IN ('held', 'booked', 'cancelled', 'completed', 'no_show', 'expired')),
  hold_expires_at timestamptz,                                -- set only while status = 'held'
  created_by      bigint NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'held' OR hold_expires_at IS NOT NULL)
);

-- The double-booking arbiter: one active row per doctor and start time.
-- Cancelled, completed and expired rows leave the index, so the slot can be
-- booked again. Two concurrent inserts cannot both commit here.
CREATE UNIQUE INDEX appointments_doctor_slot
  ON appointments (doctor_id, starts_at)
  WHERE status IN ('booked', 'held');

-- The query shapes we actually run:
CREATE INDEX appointments_hospital_doctor_start ON appointments (hospital_id, doctor_id, starts_at);
CREATE INDEX appointments_patient_start         ON appointments (patient_id, starts_at);
CREATE INDEX appointments_hospital_start        ON appointments (hospital_id, starts_at);`,
        },
        {
          label: '03 · Outbox and audit',
          title: 'appointment_events and audit_log',
          sql: `-- Outbox: inserted in the SAME transaction as the appointment.
CREATE TABLE appointment_events (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  appointment_id  bigint NOT NULL REFERENCES appointments (id),
  hospital_id     bigint NOT NULL,
  event_type      text NOT NULL,            -- booked | rescheduled | cancelled
  payload         jsonb NOT NULL,           -- ids and times only, no PHI
  created_at      timestamptz NOT NULL DEFAULT now(),
  published_at    timestamptz
);
CREATE INDEX appointment_events_unpublished
  ON appointment_events (created_at)
  WHERE published_at IS NULL;

-- Append-only: the app role gets INSERT and SELECT, never UPDATE or DELETE.
CREATE TABLE audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hospital_id  bigint NOT NULL,
  actor_id     bigint NOT NULL,
  actor_role   text NOT NULL,
  action       text NOT NULL,               -- read | create | reschedule | cancel
  entity       text NOT NULL,
  entity_id    bigint NOT NULL,
  before       jsonb,
  after        jsonb,
  request_id   text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity ON audit_log (hospital_id, entity, entity_id, created_at);`,
        },
      ],
      decisions: [
        {
          title: 'The partial unique index is the arbiter',
          kind: 'remember',
          text: 'Validation is UX; the constraint is correctness. The API checks availability so users get a friendly message, but two requests can pass that check together. `CREATE UNIQUE INDEX … WHERE status IN (\'booked\', \'held\')` lets exactly one INSERT commit; the other raises a unique violation, which the API maps to 409. Cancelled rows leave the index, so the slot can be rebooked.',
        },
        {
          title: 'hospital_id is denormalised on purpose',
          kind: 'remember',
          text: 'An appointment reaches its hospital through doctor_id, so the column is redundant by third normal form — and deliberate. It scopes every query and cache key, lets the agenda index answer without a join, and is the shard key we will need long before we shard. Events and audit carry it too.',
        },
        {
          title: 'UTC instant plus duration, not a local slot string',
          kind: 'remember',
          text: '`starts_at timestamptz` stores an instant; the hospital’s `timezone` decides how it is displayed and which local slots exist. On a DST change a local time can be missing or repeated — an instant is never ambiguous. Generate a day’s slots in the hospital timezone from clinic hours, convert each to UTC once, and compare instants.',
        },
        {
          title: 'Holds expire on a timer, not on trust',
          kind: 'remember',
          text: 'A slot held while a receptionist finds the patient’s card must block other bookers, so `held` counts in the unique index. A sweeper moves rows whose `hold_expires_at` has passed to `expired`, releasing the slot. Holds are capped at five minutes and rate-limited so a script cannot lock a clinic’s day. The alert is the oldest overdue hold.',
        },
      ],
      deckNote: 'Slots sit on a fixed grid, so the unique index on (doctor_id, starts_at) is enough. If visits can overlap, replace it with an exclusion constraint on tstzrange(starts_at, starts_at + duration) using btree_gist — same arbiter idea, different shape.',
      deck: raceDeck,
    },

    // ── 04 API ─────────────────────────────────────────────────────────────
    {
      id: 'api',
      num: '04',
      toc: 'API',
      eyebrow: '04 · API',
      heading: 'Four endpoints and one honest write path',
      searchTitle: 'API: the booking write path and its four endpoints',
      keywords: 'api endpoints post rest idempotency-key 201 409 422 429 availability range agenda cached patch appointments tenant authz request id no PHI logs outbox on_commit queue sms',
      lead: 'Keep the surface small. One write endpoint carries the hard invariant, one availability endpoint serves the booking form, one cached agenda serves the desk, and one PATCH handles every change atomically.',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/appointments',
          purpose: 'Book one slot. Body: doctor_id, patient_id, starts_at, duration_min (optional). Requires an Idempotency-Key header.',
          success: '201 { id, status: "booked", starts_at }',
          errors: '409 slot_taken · 422 invalid or past slot · 429 rate limited',
          notes: 'The same key for 24 h replays the stored 201; the same key with a different body is 422. A 409 is never retried blindly.',
        },
        {
          method: 'GET',
          path: '/v1/doctors/{id}/availability?from=2026-01-05&to=2026-01-11',
          purpose: 'Free and booked slots for one doctor across a date range (maximum 31 days).',
          success: '200 { doctor_id, timezone, slots: [...] }',
          errors: '400 range too wide or reversed · 403 other tenant · 404 unknown doctor',
          notes: 'A range, not ?date=: one request serves a week view. Cached 60 s per doctor and day, invalidated on booking.',
        },
        {
          method: 'GET',
          path: '/v1/hospitals/{id}/agenda?date=2026-01-05',
          purpose: 'Receptionist day view: every appointment in a hospital, ordered by start time.',
          success: '200 { date, timezone, appointments: [...] }',
          errors: '400 bad date · 403 not staff at this hospital · 404',
          notes: 'Read from the tenant-scoped day-schedule cache or a replica. Key: agenda:{hospital_id}:{date}. PHI only for authorised roles.',
        },
        {
          method: 'PATCH',
          path: '/v1/appointments/{id}',
          purpose: 'Reschedule, cancel, mark completed or no-show. Body: status and/or a new starts_at.',
          success: '200 { id, status, starts_at }',
          errors: '404 not found · 409 new slot taken or stale version · 422 bad transition',
          notes: 'One transaction updates the row, appends audit_log and appointment_events. A reschedule moves the unique key; the same index arbitrates it.',
        },
      ],
      writePath: [
        { title: 'Authenticate', text: 'Verify the session or token at the edge. Reject anonymous requests before touching the database; attach actor_id, role and request_id to the context.' },
        { title: 'Scope to the tenant', text: 'Load the caller’s hospitals and require the target hospital to be one of them. Every query carries hospital_id; a missing scope returns 403, never an empty result.' },
        { title: 'Validate', text: 'Check the doctor belongs to the hospital, the start is on the slot grid and in the future, the clinic is open, and an Idempotency-Key is present. A 422 here is cheaper than a constraint violation.' },
        { title: 'Atomic insert', text: 'One transaction inserts the appointment and its appointment_events row. The partial unique index decides races: catch SQLSTATE 23505 and return 409 slot_taken. Any other integrity error is bad input or a bug.' },
        { title: '201 Created', text: 'Return the new id, status and UTC start time with a Location header and the request_id. The booking is committed and durable before the response leaves.' },
        { title: 'after_commit', text: 'A registered after-commit callback wakes the relay. If the callback is lost, the poller still finds the row through the unpublished-events index — no committed booking exists without its event.' },
        { title: 'Outbox relay', text: 'The relay reads unpublished rows in order, publishes each to the queue with the event id as the dedupe key, then sets published_at. It can crash and retry without losing or duplicating a booking.' },
        { title: 'Queue', text: 'Booking confirmations and changes take the high-priority lane; reminders come next; exports last. Consumers are idempotent, retry with backoff, and park poison messages in a dead-letter queue.' },
        { title: 'SMS / email', text: 'The notification worker loads contact details by patient_id (never from the payload), renders the template and calls the provider. The booking response never waits for any of this.' },
      ],
      notes: [
        { title: 'Object-level authorisation', text: 'A valid token is not enough. Receptionists act only for their hospitals, doctors read only their own schedule, patients read only their own appointments. Check every object id in the path on the server.' },
        { title: 'Request IDs', text: 'Generate or accept X-Request-Id, return it on every response, and put it on every log line and in the audit row. It is the thread you pull when a 409 is disputed.' },
        { title: 'No PHI in logs', text: 'Log ids, status codes, latencies and hospital_id — never patient names, phone numbers or notes. Redact provider payloads before they reach logs or traces.' },
        { title: 'Idempotency', text: 'Store key → (request hash, response) for 24 hours. Same key and same body replays the original status; same key with a different body is 422. Encrypt or hash the stored body.' },
        { title: 'Errors are a contract', text: '409 slot_taken tells the client to refresh availability; 422 tells it not to retry unchanged; 429 carries Retry-After. The client never has to parse prose to decide.' },
        { title: 'Version conflicts', text: 'PATCH carries the row version the receptionist saw. If another desk moved the appointment first, the update matches zero rows and returns 409 — a stale screen cannot overwrite a newer booking.' },
      ],
    },

    // ── 05 Scale ───────────────────────────────────────────────────────────
    {
      id: 'scale',
      num: '05',
      toc: 'Scale',
      eyebrow: '05 · Scale',
      heading: 'From one clinic to shard groups',
      searchTitle: 'Scale: six steps from one clinic to shard groups',
      keywords: 'scale architecture load balancer workers primary replica redis queue workers sms 10000 concurrent morning burst hot tenant mega hospital replica lag reports shard tenant directory partitions warehouse failover read-only alerts',
      lead: 'Watch the same system grow in six moves. Each new box appears only when a named symptom asks for it — and the diagram keeps every earlier box visible, because scale is added beside the old design, not instead of it.',
      deck: scaleDeck,
      breaks: [
        { scale: '10×', title: 'Connection pools exhaust first', text: '10× the average means ~170 writes/s and ~3,400 reads/s. Each new API worker opens its own pool; 20 workers × 20 connections is 400 sessions. Put PgBouncer in front and cap the pool before adding worker 21.' },
        { scale: '10×', title: 'Day-schedule reads stampede', text: 'Morning agendas are the same hot keys for thousands of staff. A 60-second cache with invalidate-on-write and a TTL backstop removes most reads; without single-flight, a cold key sends them all to the replica at once.' },
        { scale: '10×', title: 'Replica lag becomes visible', text: 'Hot writes and long reports stretch replay lag. A booker who just wrote and refreshes may read a replica that has not caught up; route the booker’s own reads to the primary or a write-through cache for a short window.' },
        { scale: '100×', title: 'One primary’s write ceiling', text: 'At roughly 1,700 writes/s the primary’s commit rate, locks and vacuum become the limit; replicas do not help writes. This measured wall is the evidence for sharding — not a guess made in the first five minutes.' },
        { scale: '100×', title: 'A hot tenant outgrows a shard', text: 'Hashing by hospital_id keeps tenants whole, so a mega hospital’s peak lands on one primary. Isolate it on its own shard, then split by hash(doctor_id) so one doctor’s day cannot pin a node.' },
        { scale: '100×', title: 'Cross-shard reporting', text: 'Reports that join hospitals cannot run live across shards. Ship events from the outbox or CDC to a warehouse and answer analytics there; cross-shard reads belong in the app or the warehouse, never in a live join.' },
      ],
    },

    // ── 06 Sharding ────────────────────────────────────────────────────────
    {
      id: 'sharding',
      num: '06',
      toc: 'Sharding',
      eyebrow: '06 · Sharding',
      heading: 'Shard last, and shard by tenant',
      searchTitle: 'Sharding: the ladder first, then hospital_id',
      keywords: 'sharding shard key hospital_id doctor_id patient_id starts_at directory 256 logical shards partitions monthly RANGE when not to shard resharding cross-shard warehouse indexes pooling replicas caching',
      lead: 'Sharding is a one-way door with a large audit cost. Walk the ladder first; when the evidence says write, pick the key that keeps almost every query — and the unique index — on one shard.',
      ladder: [
        { num: '1', title: 'Index for the query', text: 'Run EXPLAIN (ANALYZE, BUFFERS) on the booking read and the agenda. Add the composite index the WHERE and ORDER BY ask for; make it partial when only one status matters. Measure p95 before and after.' },
        { num: '2', title: 'Pool connections', text: 'Workers × pool size must stay under the server’s connection budget. PgBouncer in transaction mode lets 20 workers share a small pool. Most “the database is slow at 9 AM” tickets end here.' },
        { num: '3', title: 'Add read replicas', text: 'Route the ~20:1 read traffic that tolerates staleness to replicas. Keep the booker’s own reads and the conflict path on the primary so read-your-writes still holds.' },
        { num: '4', title: 'Cache the hot day schedule', text: 'After indexing and replicas, cache per doctor and day in Redis. Invalidate on write, keep a TTL backstop, scope keys by hospital, and add single-flight against stampedes.' },
        { num: '5', title: 'Shard, with evidence', text: 'Shard only when the primary’s write capacity is the measured limit: rising commit latency, lock contention or vacuum lag that the first four rungs did not move. Then choose the key below.' },
      ],
      shardKeys: [
        { key: 'hospital_id', fit: 'chosen', label: 'Chosen', why: 'Most queries — agenda, availability, day schedule, booking — are already scoped by hospital. Tenants stay whole, transactions stay local, a hot tenant can move alone, and 300 hospitals fit comfortably in 256 logical shards.' },
        { key: 'doctor_id', fit: 'no', label: 'Not the top key', why: 'Availability hits one doctor, but a hospital agenda and reports span every doctor in a hospital: one hospital’s schedule would touch every shard. Good as a second-level split inside a tenant, not as the first cut.' },
        { key: 'patient_id', fit: 'no', label: 'No', why: 'Patients are the smallest, least stable scope — they visit several hospitals and change phones. Worse, a booking needs the doctor’s key for uniqueness, so patient_id shards would split the unique index across shards.' },
        { key: 'starts_at', fit: 'no', label: 'Partition, not shard', why: 'Time is how we partition inside a shard, not how we spread tenants: the 9 AM burst would land on one shard, and every date-range query would fan out to all of them.' },
      ],
      chosen: {
        title: 'hospital_id + 256 logical shards',
        points: [
          'A directory maps 256 logical shards onto a few physical shard groups, each a primary and a replica. Moving one logical shard at a time is the resharding unit: copy, catch up, flip the mapping, verify.',
          'Inside each shard, appointments are partitioned monthly with RANGE (starts_at). Old months turn read-mostly and can be detached or archived; date ranges prune to one or two partitions.',
          'hospital_id is already on every table and leads every composite index, so routing reads the same column the indexes start with.',
          'A hospital that outgrows a shared group gets its own shard; if one hospital still saturates it, sub-shard by hash(doctor_id).',
          'Cross-shard work goes to the application (fan out, then merge for group-wide lists) or to the warehouse fed by outbox/CDC. Never a live cross-shard join.',
          'Unique indexes are per shard, so the double-booking arbiter works only because one doctor’s rows all live in one shard — a consequence of the key, not an accident.',
        ],
      },
      whenNotToShard: {
        label: 'When NOT to shard',
        text: 'Your primary is not saturated on writes; the biggest win is an index or a connection pool; one hospital is the only hot tenant, so isolate it first; or the team cannot yet operate per-shard failover, backups and migrations. Every shard multiplies migrations, monitoring and failure modes — pay for it only when the measurements make you.',
      },
    },

    // ── 07 Trade-offs ──────────────────────────────────────────────────────
    {
      id: 'tradeoffs',
      num: '07',
      toc: 'Trade-offs',
      eyebrow: '07 · Trade-offs',
      heading: 'Twelve decisions and the cost of each',
      searchTitle: 'Trade-off ledger: twelve decisions and their costs',
      keywords: 'trade-offs ledger decisions postgres nosql partial unique index tenant column utc timestamptz replica redis cache outbox monthly partitions idempotent consumers retries dlq queue priorities pgbouncer shard last',
      lead: 'Interviewers remember the cost you name, not the technology you pick. Each card states the decision, what was chosen, why, the price you accept, the alternative rejected, and the trigger that would make you revisit it.',
      groups: [
        {
          id: 'data',
          eyebrow: 'Data & correctness',
          cards: [
            {
              decision: 'Postgres over NoSQL',
              chosen: 'One relational PostgreSQL schema with foreign keys and a partial unique index.',
              why: 'Appointments are relational, transactional and modest in volume (~110 GB/year). Multi-row transactions (appointment + outbox + audit) and a database-enforced uniqueness rule come free; joins answer the agenda without denormalising it.',
              cost: 'One primary has a vertical write ceiling; sharding and cross-shard queries become our job later. Schema changes need migrations, and hot-row contention needs tuning.',
              rejected: 'A document store for schedules, or a wide-column store chosen for “scale” before any measurement.',
              revisit: 'When measured write throughput — not gut feel — exceeds what one primary plus the ladder can carry. Even then, shard Postgres first.',
            },
            {
              decision: 'Partial unique index over an app lock',
              chosen: 'CREATE UNIQUE INDEX … ON appointments (doctor_id, starts_at) WHERE status IN (\'booked\', \'held\'); map SQLSTATE 23505 to 409.',
              why: 'It holds no matter which worker, script or service inserts the row, and costs one index entry per active slot. Advisory locks or SELECT … FOR UPDATE depend on every writer remembering to take them.',
              cost: 'The key is the start time only, so overlapping durations are not covered. Cancel and reschedule must move status out of the predicate. Writes on one key serialise — which is the point.',
              rejected: 'Check-then-insert in the API, a Redis lock around booking, or an in-process mutex that dies with one worker.',
              revisit: 'If visits can overlap (multi-slot procedures), swap in an exclusion constraint on tstzrange with btree_gist; the arbiter idea stays.',
            },
            {
              decision: 'Tenant column on every row',
              chosen: 'Denormalise hospital_id onto appointments, events and audit; put it first in composite indexes and cache keys.',
              why: 'Scoping is explicit in every query and index, the agenda no longer joins doctors just to filter by hospital, and the column is the shard key when sharding arrives. A missed scope check becomes obvious in review.',
              cost: 'A redundant column that must match the doctor’s hospital; a bug can store a mismatch. Enforce it with a composite foreign key or trigger, and pay a few extra bytes per row.',
              rejected: 'Joining doctors to discover the hospital on every query, and relying on the ORM to add tenant filters implicitly.',
              revisit: 'Never for this product. If one appointment must ever span hospitals, add an explicit join table rather than dropping the scope.',
            },
            {
              decision: 'UTC timestamptz + duration_min',
              chosen: 'starts_at timestamptz plus duration_min, with the hospital timezone stored once on hospitals.',
              why: 'A local wall-clock string cannot express the repeated hour when clocks go back or the missing hour when they spring forward. Instants are unambiguous; rendering in the hospital’s timezone is a display concern.',
              cost: 'Every read converts for display, and the slot generator expands clinic hours in local time before converting. A timezone mistake is silent, so tests must cover both DST transitions.',
              rejected: 'Storing “2026-03-29 02:30” as text or timestamp without time zone, and assuming the server’s timezone is the hospital’s.',
              revisit: 'If a hospital needs the original wall-clock label for legal records, store the label beside the instant — never replace the instant.',
            },
          ],
        },
        {
          id: 'reads',
          eyebrow: 'Reads & speed',
          cards: [
            {
              decision: 'Read replica with booker reads on the primary',
              chosen: 'Serve general reads from a replica; pin the booker’s availability check, the 409 path and their own fresh reads to the primary or write-through cache.',
              why: 'Replicas multiply read capacity cheaply and take dashboards and search off the primary. Pinning only freshness-sensitive reads keeps read-your-writes honest without sending all traffic to one server.',
              cost: 'Two routing rules to maintain and test, one more host to fail over, and lag that is normal but must be watched. A misrouted read shows a booking that has not arrived yet.',
              rejected: 'Sending every read to the primary (defeats the replica) or every read to a replica (patients miss their own booking).',
              revisit: 'If pinned reads load the primary, replace the time window with an LSN wait or a session token carrying the last write position.',
            },
            {
              decision: 'Redis day-schedule cache',
              chosen: 'schedule:{hospital_id}:{doctor_id}:{date} for 60 s, overwritten on booking, always prefixed by tenant.',
              why: 'The day schedule is the hottest read, shared by many staff and stale-tolerant for seconds. A cache hit serves it from memory; invalidating on write keeps the window short even before the TTL.',
              cost: 'A second store to run, secure and warm; every key needs the tenant prefix or one hospital sees another’s patients. A cold key can stampede, so add single-flight and jitter.',
              rejected: 'Caching before indexing, caching by raw doctor_id without the hospital scope, or caching the availability check as a correctness tool.',
              revisit: 'When hit ratio drops or the cache starts acting as the source of truth for stale slots, version the key or shorten the TTL; multi-region may need a local read-through.',
            },
            {
              decision: 'Transactional outbox over inline send',
              chosen: 'Insert the appointment and an appointment_events row in one transaction; a relay publishes to the queue after commit.',
              why: 'A dual write (commit, then publish) loses reminders when the process dies between the two, and calling SMS inline adds its latency and outages to booking. The outbox makes the event as durable as the booking.',
              cost: 'At-least-once delivery: consumers must dedupe by event id and tolerate reordering. The relay is another process to run, and the events table grows — prune or partition it.',
              rejected: 'Sending SMS inside the request, or publishing to the queue before commit (a rollback then announces a booking that never existed).',
              revisit: 'If events outgrow the table, switch the relay to CDC reading the WAL directly; the consumer contract does not change.',
            },
            {
              decision: 'Monthly RANGE partitions',
              chosen: 'Partition appointments by starts_at, one partition per month, inside each tenant shard.',
              why: 'Agenda and availability queries always carry a date range, so pruning touches one or two months instead of years of rows. Old months can be detached, archived or moved to slower storage without mass deletes.',
              cost: 'Every unique index must include the partition key, so the partial unique index lives per partition — fine because one slot falls in exactly one month. Monthly DDL must be automated; undated queries hit every partition.',
              rejected: 'One ever-growing table with periodic DELETE for old appointments (bloat, vacuum pressure, index churn).',
              revisit: 'If one month on a busy shard grows beyond what autovacuum and index rebuilds tolerate, switch that shard to weekly partitions.',
            },
          ],
        },
        {
          id: 'ops',
          eyebrow: 'Scale & operations',
          cards: [
            {
              decision: 'Idempotent consumers, bounded retries, DLQ',
              chosen: 'Each consumer records processed event ids in its own transaction, retries with exponential backoff up to a small cap, then parks the message in a dead-letter queue with an alert.',
              why: 'The outbox delivers at least once, and SMS providers time out at exactly the wrong moment. Idempotency makes retries safe; a DLQ stops one poison message from blocking reminders for a whole hospital.',
              cost: 'A dedupe table to store and prune, plus an operator who must actually read the DLQ. Bounded retries mean a few reminders are late or never sent — the booking still stands.',
              rejected: 'Infinite retries on the same message, no dedupe key, or dropping failures silently.',
              revisit: 'If reminder latency becomes critical, add a delay queue for scheduled reminders and a replay tool for the DLQ.',
            },
            {
              decision: 'Queue priority lanes',
              chosen: 'Two lanes: booking confirmations and changes first; reminders next; exports and bulk HIS sync last, with a reserved share for the low lane.',
              why: 'A month-long export can enqueue hundreds of thousands of jobs. On one FIFO lane it sits in front of every confirmation; lanes keep booking-facing messages fast with no new infrastructure.',
              cost: 'Low-priority work can starve, so the reserved share is mandatory. Two sets of dashboards and alerts, and a mislabelled producer can escape its lane.',
              rejected: 'One FIFO queue for everything, or dropping exports from the queue entirely.',
              revisit: 'If low-lane age regularly exceeds its target, move exports to their own queue and workers, or to the warehouse path.',
            },
            {
              decision: 'PgBouncer before more workers',
              chosen: 'Transaction-mode PgBouncer in front of Postgres; cap workers × client pool and keep the server-side pool small.',
              why: 'Postgres forks a backend per connection, and each costs memory and scheduling. Workers multiply connections faster than useful work; most mornings the real bottleneck is a pool queue, not CPU.',
              cost: 'Transaction pooling rules out session state, cross-transaction prepared statements and some SET use, so the app must adapt. Another hop to monitor, and a misconfigured pool queues everything.',
              rejected: 'Raising max_connections until the database swaps, or adding API workers whenever latency rises.',
              revisit: 'At sharding time, pool per shard and keep the same discipline; if PgBouncer itself saturates, scale it out before the database.',
            },
            {
              decision: 'Shard last, by hospital_id',
              chosen: 'Walk indexes → pooling → replicas → caching, then shard by hospital_id through a directory of 256 logical shards.',
              why: 'Every earlier rung removes load cheaply; sharding adds cross-shard query rules, per-shard migrations and failover. When the write ceiling is real, hospital_id keeps each tenant’s transactions and unique indexes on one shard.',
              cost: 'A directory to keep available, resharding projects, cross-shard reports moved to a warehouse, and more operational surface than a single primary.',
              rejected: 'Sharding first because “hospitals is a lot”, hashing by patient_id, or sharding to hide a missing index.',
              revisit: 'When primary write latency rises under a load that pooling, replicas and caching did not move — or when one tenant’s peak threatens the group.',
            },
          ],
        },
      ],
    },

    // ── 08 Probes ──────────────────────────────────────────────────────────
    {
      id: 'probes',
      num: '08',
      toc: 'Probes',
      eyebrow: '08 · Probes',
      heading: 'Eight follow-ups an interviewer will ask',
      searchTitle: 'Interview probes: eight follow-up questions',
      keywords: 'probes follow-up questions patient_id shard replica lag queue down hot hospital 60% global patient identity dst audit trail migrations across shards',
      lead: 'Open each question, answer it in your own words first, then compare with the 60–100 word model answer. These are the follow-ups that separate a memorised design from one you can defend.',
      items: [
        {
          question: 'Why not shard by patient_id?',
          answer: 'Because the invariant lives on the doctor’s calendar. The unique index that prevents double-booking is (doctor_id, starts_at); sharding by patient_id would put two patients booking the same slot on different shards, where no single unique index can arbitrate. Availability and agendas are also doctor- or hospital-scoped. A patient is the least stable key — phones change and the same person visits several hospitals — and patient_id fans every clinic query across all shards.',
        },
        {
          question: 'A patient books, refreshes, and the replica shows no booking. What now?',
          answer: 'That is replication lag, not lost data. For a short window after a write, route that user’s reads to the primary or to a cache written through on commit; or carry the write’s log position and wait for the replica to reach it. Browsing lists and dashboards can stay on the replica. Never “fix” it by removing the replica or writing the booking twice — one hides the lag, the other creates duplicates.',
        },
        {
          question: 'The queue is down. What happens to bookings, and what happens to reminders?',
          answer: 'Bookings continue. The appointment and its outbox row commit together; the relay simply cannot publish. Confirmations arrive late, once the queue returns and unpublished rows drain. Reminders already scheduled wait or expire. That is why the outbox row is written in the booking transaction: the failure costs latency on messages, never a booking. Alert on the age of the oldest unpublished row, not just queue depth.',
        },
        {
          question: 'One hospital accounts for 60% of all writes. What do you change?',
          answer: 'Stop hashing it with everyone else. Give that hospital its own shard group so its morning burst cannot starve other tenants; if its primary is still saturated, sub-shard by hash(doctor_id) so load spreads across several primaries while each doctor’s rows stay on one. Then check the cheap levers inside that tenant first — a mega hospital usually has the worst hot rows, the longest agendas and the biggest report scans.',
        },
        {
          question: 'The group wants one patient identity across all hospitals. How do you add it?',
          answer: 'Introduce a group-level patient record with its own id, and let the hospital-local patient row point at it with a global_patient_id. Booking and phone uniqueness stay scoped to a hospital, while the group can still recognise the same person. Merging is a background job with an audit trail and an undo, never an update in the booking path. For group-wide search, project identity to the warehouse — do not move the appointments’ shard key.',
        },
        {
          question: 'What happens to slots when the clocks change for DST?',
          answer: 'Slots are stored as UTC instants, so storage is never ambiguous. The generator builds the day in the hospital’s local timezone from clinic hours: on a spring-forward day the missing hour simply produces no slots; on a fall-back day the repeated hour produces two distinct UTC instants, labelled by offset so staff can tell them apart. Tests freeze a date around both transitions. Display converts the instant back to the hospital’s timezone; the database never guesses.',
        },
        {
          question: 'How would you build and use the audit trail?',
          answer: 'Write an audit_log row in the same transaction as every read or write of a patient record: actor, role, action, entity, before and after values, request id, timestamp. The app role gets INSERT and SELECT only — no UPDATE or DELETE — and the table is partitioned by month and retained per policy. Reading it is a restricted admin action and is itself audited. Investigate by (hospital_id, entity, entity_id, created_at); ship closed months to immutable storage.',
        },
        {
          question: 'How do migrations work when there are several shards?',
          answer: 'Build one runner that applies the same numbered migration to every shard, records versions per shard and reports drift. Use expand-and-contract: add nullable columns or new tables first, deploy code that writes both shapes, backfill in batches, then drop the old one. Never assume all shards are on the same version during a deploy. Run DDL per shard in its low-traffic window, and map 256 logical shards to a few physical groups so migrations run per group, not per hundreds of databases.',
        },
      ],
    },

    // ── 09 Drill ───────────────────────────────────────────────────────────
    {
      id: 'drill',
      num: '09',
      toc: 'Drill',
      eyebrow: '09 · Drill',
      heading: 'Five scenarios, scored',
      searchTitle: 'Drill: five interview scenarios, scored',
      keywords: 'drill quiz scenarios mcq dashboard redis double-booked index 10,000s 9 AM pgbouncer pooling cache status partial index reports replica warehouse score',
      lead: 'Each scenario has one strongest move, one defensible runner-up and weak answers that sound plausible. Pick one, check it, and read why — your best score is saved on this device.',
      drills: [
        {
          id: 'dashboard-redis',
          title: 'Dashboard slow — add Redis?',
          scenario: 'The ops dashboard query takes 4 seconds at 9 AM, and the team proposes putting Redis in front of it. What is the strongest first move?',
          options: [
            { text: 'Add Redis and cache the dashboard response for 60 seconds.', verdict: 'weak', feedback: 'Caching hides the symptom for 60 seconds at a time, adds a staleness window and another service, and leaves the 4-second query running on every miss. Nothing was measured, so you cannot say what changed.' },
            { text: 'Measure first: EXPLAIN (ANALYZE, BUFFERS), p95 per endpoint and slow-query logs, then fix the query or the index it needs.', verdict: 'best', feedback: 'Right order. A 4-second dashboard is usually a missing composite index, an N+1 loop or a scan on the primary. Measure, fix the query shape, re-measure; cache only what is still slow and is hot and stale-tolerant.' },
            { text: 'Move the dashboard to a read replica and leave the query as it is.', verdict: 'acceptable', feedback: 'Useful and probably necessary, because it stops reports competing with bookings on the primary. But it does not make the dashboard faster if the query itself scans millions of rows; pair it with the query fix.' },
            { text: 'Shard the database so the dashboard has less data to scan.', verdict: 'weak', feedback: 'Sharding for a slow read is a huge operational cost aimed at the wrong problem. The query would still be slow inside each shard and would now fan out across all of them.' },
          ],
          model: 'Measure before caching. Run EXPLAIN (ANALYZE, BUFFERS) on the 4-second query, check p95 per endpoint and the slow-query log. Fix the query shape first — usually a composite index, a missing date filter or an N+1 loop — then move reporting reads to a replica or warehouse. Add a cache only if it is still slow, and only for hot, shared, stale-tolerant data.',
          signal: 'Reaching for a cache before a measurement. It signals you optimise by pattern, not by evidence, and will add staleness and operational cost on top of an unchanged query.',
        },
        {
          id: 'double-booked',
          title: 'Double-booked in production — fix?',
          scenario: 'Two patients were booked with the same doctor at 10:30 last week. The code checks availability before inserting. What do you change?',
          options: [
            { text: 'Add retry logic in the API and log a warning when a slot is taken.', verdict: 'weak', feedback: 'Retries do not create a constraint. The race that produced the duplicate will happen again, and a log warning does not stop two patients arriving for one appointment.' },
            { text: 'Take a Redis lock per doctor around the check and the insert.', verdict: 'weak', feedback: 'Better than nothing, but the guarantee now depends on every writer taking the lock, on Redis being available, and on lock expiry outlasting the transaction. A script, migration or buggy service bypasses it.' },
            { text: 'Add a partial unique index on (doctor_id, starts_at) WHERE status IN (\'booked\', \'held\'), and map the unique violation to 409.', verdict: 'best', feedback: 'Correct. The database becomes the arbiter for every writer, the loser gets a clean 409 to refresh and retry, and cancelled rows leave the index so the slot can be rebooked.' },
            { text: 'Wrap the availability check and insert in a SERIALIZABLE transaction per doctor.', verdict: 'acceptable', feedback: 'It works if implemented with retries on serialization failure, but it is heavier than needed and makes every booking compete with nearby reads. The unique index is the smaller, permanent guarantee; serializable can be a fallback.' },
          ],
          model: 'Add the constraint the application should never have replaced: a partial unique index on appointments (doctor_id, starts_at) WHERE status IN (\'booked\', \'held\'). Clean up existing duplicates first. Then catch SQLSTATE 23505 in the write path and return 409 slot_taken, so the loser refreshes availability and retries on a new slot.',
          signal: 'Fixing concurrency with retries, logging or a Redis lock. It signals you believe application code can guarantee what only the database can: one active row per doctor and start time.',
        },
        {
          id: 'nine-am',
          title: '10,000s of users at 9 AM — first move?',
          scenario: 'Load tests at 9 AM show 10,000s of concurrent users, p95 booking latency climbing, and connection-wait time rising faster than CPU. What is your first move?',
          options: [
            { text: 'Shard by patient_id and move to a distributed database.', verdict: 'weak', feedback: 'You skipped every cheap rung to solve a problem you have not measured. At this shape the wait is probably connections and hot reads; sharding adds cross-shard rules and makes the unique index harder.' },
            { text: 'Put PgBouncer in front, size the pools, and cache the hot doctor-day schedules with invalidate-on-write.', verdict: 'best', feedback: 'Right first move. Connection wait with spare CPU is a pooling problem: workers × pool exceeds what the primary accepts. Then remove repeated schedule reads with a tenant-scoped cache; both are reversible before lunch.' },
            { text: 'Add more API workers behind the load balancer.', verdict: 'weak', feedback: 'More workers multiply database connections, so if connection-wait time is already climbing this makes it worse. Add workers only after the pool is bounded.' },
            { text: 'Add read replicas for the schedule views and keep the booking path on the primary.', verdict: 'acceptable', feedback: 'Good for the ~20:1 read traffic and the right next rung. But replicas do not reduce connection pressure on the primary by themselves; combine them with pooling and handle stale booker reads deliberately.' },
          ],
          model: 'Connection wait with headroom left on CPU points to pooling first: PgBouncer in transaction mode, a capped server-side pool, and worker count sized against it. Then remove the hot reads — cache doctor-day schedules per hospital with invalidate-on-write and a TTL backstop. Measure again. Add replicas for read capacity next; shard only if primary write latency is still saturated.',
          signal: 'Jumping to sharding or a new database when p95 is connection-bound. It signals you have not connected the symptom to a mechanism, and that cost will land before any benefit.',
        },
        {
          id: 'status-index',
          title: 'An index on status?',
          scenario: 'A query filters WHERE status = \'booked\' AND doctor_id = ? AND starts_at BETWEEN ? AND ?. Someone proposes CREATE INDEX ON appointments (status). What is the best choice?',
          options: [
            { text: 'Add the proposed single-column index on status.', verdict: 'weak', feedback: 'Status has a handful of values and “booked” is most of the table, so the index barely narrows anything; the planner may ignore it. Meanwhile every write maintains another index.' },
            { text: 'Add a partial composite index on (doctor_id, starts_at) WHERE status IN (\'booked\', \'held\').', verdict: 'best', feedback: 'That matches the predicate and the range: equality on doctor_id, range on starts_at, and the partial predicate drops cancelled and completed rows. It is also the shape the availability query needs all day.' },
            { text: 'Add a composite index on (status, doctor_id, starts_at).', verdict: 'acceptable', feedback: 'It can serve the query, but status first is low selectivity and the index is larger because it covers every status. The partial index on (doctor_id, starts_at) is smaller and hotter.' },
            { text: 'No index; raise work_mem so the sort or scan is faster.', verdict: 'weak', feedback: 'Work memory does not avoid reading the rows, and raising it globally mostly helps queries that need it least. Filter selectivity is the problem, not sort memory.' },
          ],
          model: 'Index the query you actually run. A single-column index on a low-cardinality status is rarely useful; make it partial — WHERE status IN (\'booked\', \'held\') — and lead with the equality column then the range: (doctor_id, starts_at). That keeps the index small, serves availability and agenda lookups, and matches the active rows of the unique index.',
          signal: 'Indexing a flag column because it appears in the WHERE clause. It signals you are pattern-matching index advice without thinking about selectivity, predicate shape or write cost.',
        },
        {
          id: 'reports-primary',
          title: 'Reports are slow on the primary — what now?',
          scenario: 'The finance team runs month-long appointment reports on the primary every morning. Booking p95 spikes at the same time every day. What do you do?',
          options: [
            { text: 'Move reporting to a read replica or a warehouse fed by outbox/CDC; heavy reports return 202 when needed.', verdict: 'best', feedback: 'Yes. Reporting leaves the primary and stops competing with morning bookings. A warehouse fed by outbox/CDC gives finance the cross-hospital joins sharding would otherwise forbid; only the count that affects the booking response stays synchronous.' },
            { text: 'Upgrade the primary to a bigger instance.', verdict: 'weak', feedback: 'A bigger box buys a few months and doubles the bill. The reports still scan the same rows at 9 AM on the same server as the bookings; the contention mechanism is unchanged.' },
            { text: 'Add a read replica and point the reports at it.', verdict: 'acceptable', feedback: 'A quick, useful fix that gets reports off the primary the same day. Longer term, replica reads still compete with app reads and lag is normal; the warehouse is where month-long scans belong.' },
            { text: 'Ask finance to run the reports after 6 PM.', verdict: 'weak', feedback: 'A process fix with no technical backstop. Finance will still run a report at 9 AM when a deadline moves; the primary stays one query away from a booking-latency incident.' },
          ],
          model: 'Reporting must not share the primary with the morning burst. Point finance at a read replica immediately, then move month-long scans to a warehouse fed by the outbox or CDC, where cross-hospital data can live once the database is sharded. For on-demand heavy reports, validate, write a job row, return 202 and notify when the file is ready.',
          signal: 'Buying hardware or asking people to behave differently. It signals you treat contention as a capacity or discipline problem, not a routing problem you can design away.',
        },
      ],
    },

    // ── 10 Close ───────────────────────────────────────────────────────────
    {
      id: 'close',
      num: '10',
      toc: 'Close',
      eyebrow: '10 · Close',
      heading: 'The 45–60 minute answer arc',
      searchTitle: 'Close: the answer arc, alerts and lesson links',
      keywords: 'close summary answer arc ship first at 10x alert booking p95 duplicate canary lesson links caching replication sharding queues optimization ladder mark complete',
      lead: 'If you remember one page, remember this order. Say the arc out loud in five minutes, then let the interviewer pull on whichever thread they care about.',
      answerArc: [
        { title: 'Clarify in five minutes', text: 'Roles, multi-hospital tenancy, the morning OPD peak, what must never fail, freshness per read, compliance, integrations, read/write mix. Say each assumption out loud.' },
        { title: 'Back-of-envelope numbers', text: '1.5M appointments a day ≈ 17 writes/s, ~170/s at the 10× burst; ~340 reads/s, ~3,400/s at peak; ~110 GB/year. Storage is not the problem; contention and query shape are.' },
        { title: 'Schema and one hard invariant', text: 'hospitals, doctors, patients, appointments, outbox, audit. The partial unique index on (doctor_id, starts_at) WHERE status IN (\'booked\', \'held\') is the double-booking arbiter.' },
        { title: 'Write path', text: 'Auth → tenant scope → validate → one transaction inserting appointment + outbox row → 201 → after-commit relay → queue → idempotent consumer → SMS/email. 409 on unique violation, never on a guess.' },
        { title: 'API and indexes', text: 'POST /v1/appointments with Idempotency-Key; availability as a range; agenda cached per hospital-day; PATCH status and audit atomically. Each index matches a query shape; no PHI in logs.' },
        { title: 'Scale in order', text: 'One clinic → LB + workers + primary/replica + Redis + queue → at 10,000s the morning burst, hot tenant, replica lag and report scans show up. Answer them with pooling, replicas, caching and routing.' },
        { title: 'Shard last, by hospital_id', text: 'When write latency is the measured wall: directory + 256 logical shards on a few physical groups, monthly RANGE partitions, hot tenant isolated, analytics on a warehouse. Never live cross-shard joins.' },
        { title: 'Name the costs', text: 'The partial index cannot express overlaps; the outbox is at-least-once; the cache is stale for up to 60 s; sharding multiplies migrations and failover. Each trade has a trigger to revisit.' },
      ],
      shipFirst: [
        'One Postgres primary with the schema and the partial unique index.',
        'POST /v1/appointments with Idempotency-Key and 409 slot_taken.',
        'Availability range query, composite indexes and the agenda day view.',
        'Transactional outbox, queue and an idempotent reminder consumer with a DLQ.',
        'One read replica, a tenant-scoped Redis cache for day schedules, PgBouncer in front.',
        'Audit log in the same transaction, request IDs, no PHI in logs, booking p95 on a dashboard.',
      ],
      at10x: [
        'Pooling, cache and replica routing in place; the booker’s own reads pinned to the primary.',
        'Queue priority lanes and a warehouse fed by outbox/CDC for reporting.',
        'Shard directory: 256 logical shards on a few physical groups, monthly RANGE partitions.',
        'Mega-hospital isolation, then hash(doctor_id) sub-shards if one tenant saturates a primary.',
        'Per-shard failover runbooks; degraded read-only availability instead of double-booking.',
        'Duplicate-booking canary plus alerts on booking p95, 409 rate and oldest unpublished outbox row.',
      ],
      alert: {
        title: 'One alert on day one: booking p95 + duplicate-booking canary',
        text: 'Two signals catch the failures that matter before patients do. Booking p95 and the 409 rate show contention while there is still time to react. The canary must return zero rows — a single row means the arbiter is missing or was bypassed, and it pages immediately.',
        sql: `-- Run every minute. Any row is a P1: the arbiter is missing or bypassed.
SELECT doctor_id, starts_at, count(*) AS active_rows
FROM appointments
WHERE status IN ('booked', 'held')
GROUP BY doctor_id, starts_at
HAVING count(*) > 1;`,
        rules: [
          'Page: booking p95 above 300 ms for 5 minutes, or 409 rate above 2× its baseline.',
          'Page: the duplicate-booking canary returns one or more rows.',
          'Ticket: oldest unpublished outbox row older than 60 seconds, or queue age above its lane target.',
        ],
      },
      lessonLinks: [
        { id: 'caching', why: 'hot schedules, invalidation and stampedes' },
        { id: 'replication', why: 'replica lag and read-your-writes' },
        { id: 'sharding', why: 'the ladder and choosing a shard key' },
        { id: 'queues', why: 'outbox, priorities and queue age' },
        { id: 'optimization-ladder', why: 'the order of cheap fixes' },
      ],
    },
  ],
};

export const caseSectionIds = caseData.sections.map((section) => section.id);

export const caseSectionById = new Map(caseData.sections.map((section) => [section.id, section]));

// Search index entries for the case (consumed by buildSearchIndex in app.js).
export function caseSearchEntries() {
  const entries = [{
    type: 'case',
    badge: 'Case',
    title: 'Hospital appointment platform — interview case',
    context: 'Interview case · 45–60 min · worked example',
    href: '#/case/hospital-booking',
    haystack: [caseData.meta.title, caseData.meta.prompt, caseData.meta.lede, caseData.meta.keywords]
      .join(' ')
      .toLowerCase(),
  }];
  caseData.sections.forEach((section) => {
    entries.push({
      type: 'case',
      badge: 'Case',
      title: `${section.num} · ${section.searchTitle}`,
      context: `Interview case · ${section.toc} · Section ${section.num} of ${caseData.sections.length}`,
      href: `#/case/hospital-booking/${section.id}`,
      haystack: [section.searchTitle, section.toc, section.heading, section.lead, section.keywords]
        .join(' ')
        .toLowerCase(),
    });
  });
  return entries;
}
