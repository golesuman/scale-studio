# Scale Studio — Interactive System Design

A local, static, interactive system design course: **8 lessons**, **46 step-through diagrams**, **8 self-checks**, a worked **interview case** (“Design a hospital appointment platform”), and a searchable player. Plain HTML, CSS and vanilla ES modules — no build step, no npm runtime dependencies, no external network requests.

The format is inspired by interactive system-design explainers. Every lesson, diagram, icon, style and line of code here is original.

## Quick start

ES modules need HTTP (not `file://`). From this folder:

```bash
cd system-design-course
python3 -m http.server 8080
# open http://localhost:8080/
```

Or use the helper:

```bash
./serve.sh          # http://localhost:8080/
./serve.sh 9000     # http://localhost:9000/
```

`./serve.sh` runs `python3 -m http.server <port>` from this directory. No install step is required.

## Course map

| Module | Lesson | Id | Time |
| --- | --- | --- | --- |
| 01 · Foundations | One Server to Many | `one-server-to-many` | 9 min |
| 01 · Foundations | Load Balancing | `load-balancing` | 8 min |
| 02 · Faster Reads | Caching | `caching` | 10 min |
| 02 · Faster Reads | Replication & Replicas | `replication` | 8 min |
| 03 · Bigger Data | Sharding & Partitioning | `sharding` | 11 min |
| 03 · Bigger Data | Queues & Async | `queues` | 10 min |
| 04 · Reliability & Interviews | Consistency & Consensus | `consistency` | 10 min |
| 04 · Reliability & Interviews | The Optimization Ladder | `optimization-ladder` | 12 min |

Each lesson has 5–6 steps, a diagram that changes per step, three “You’ll learn” points, three takeaways, and one free-response self-check with a model answer.

The **Interview case** tab (`#/case/hospital-booking`) is a 45–60 minute worked system design answer for a multi-tenant hospital appointment platform: 10 sections, two animated decks, SQL schema cards, an API and write-path walk-through, a 12-card trade-off ledger, eight interview probes, and a scored five-scenario drill. Details are in [The interview case](#the-interview-case) below.

## Controls and keyboard shortcuts

| Input | Action |
| --- | --- |
| `←` / `→` | Previous / next step. On the last step `→` behaves like **Finish lesson** and moves focus to Key takeaways. Ignored while typing or when search/drawer is open. |
| `Ctrl K` / `⌘ K` | Open search. |
| `/` | Open search when focus is not in a text field. |
| `↑` / `↓` in search | Move through results; `Enter` opens the selected result; `Esc` closes and returns focus. |
| `Esc` | Close search, close the mobile course drawer, or exit the CSS fullscreen fallback. |
| **Play / Pause** | Toggle autoplay: advances one step every 5 seconds; stops at the last step. Any manual step change (Next/Back, step strip, `←`/`→`) stops autoplay immediately. |
| **Fullscreen** | Expand the stage (Fullscreen API, with a fixed CSS fallback). Toolbar and controls stay available; `Esc` exits. |
| **Back / Next / Finish lesson** | Mouse/touch equivalents of the arrow keys. |
| Step strip | Click any numbered step to jump directly. |
| Mobile drawer | Menu button opens the course list; backdrop, close button or `Esc` closes it. |

Step changes replace the current history entry, so browser **Back** leaves the lesson rather than undoing steps.

### Interview case controls

| Input | Action |
| --- | --- |
| Hero CTAs | **Start the walkthrough** opens `#/case/hospital-booking/clarify`; **Jump to the architecture deck** opens `#/case/hospital-booking/scale`. |
| Right-rail TOC (≥1200px) | Sticky list of the 10 sections. The active entry follows scroll position (IntersectionObserver) and exposes `aria-current="location"`. |
| “On this page” (below 1200px) | Collapsible version of the TOC; closes after a section is chosen. |
| `#/case/hospital-booking/<section>` | Deep link to any section (`clarify`, `requirements`, `data-model`, `api`, `scale`, `sharding`, `tradeoffs`, `probes`, `drill`, `close`). The section lands below the sticky top bar and its heading receives focus. Unknown sections or case ids show the not-found page. |
| Deck **Prev / Next**, dots, `←` / `→` | Each deck owns its own step state. Arrow keys work while focus is inside the deck; they never change the URL. |
| Deck **Play / Pause** | Autoplays that deck every 6 seconds; any manual step change stops it. |
| Drill | Pick one radio option per scenario, **Check answer** reveals the verdict (Best / Acceptable / Weak), option-specific feedback, the model answer and what the weak answer signals. The summary is an `aria-live` status region. |
| **Try again / Reset** | Clears answers and checked state but keeps the best score on this device. |
| **Review the ledger** | Jumps to the trade-off section (`#/case/hospital-booking/tradeoffs`). |
| **Mark case complete** | Toggles the saved case completion state (separate from lesson progress). |

Deck steps do not touch the URL; section links use normal history entries (browser Back returns to the previous section or page).

**On phones and narrow windows (< 768px):** the diagram stage does not shrink the 1000×580 scene to unreadable text. It renders the SVG at 720px wide inside an internal horizontal scroller, starts near the focused nodes, and shows a “Swipe diagram” hint that disappears after you pan. Only the stage scrolls; the page itself never overflows sideways. Fullscreen fits the diagram to the viewport again.

## Project structure

```
system-design-course/
├── index.html              static shell: top bar, app root, search dialog, footer
├── styles.css              tokens, shell, player, diagram engine, tables, responsive rules
├── favicon.svg             original Scale Studio mark
├── serve.sh                python3 -m http.server helper
├── package.json            private metadata + convenience scripts
├── js/
│   ├── app.js              router, lesson player, progress, theme, drawer, fullscreen, search
│   ├── diagram.js          SVG engine: scene build, edge routing, per-step state, notes
│   ├── text.js             shared wrapText + note metrics (engine and validator)
│   ├── icons.js            original 24×24 node and UI icons
│   ├── lessons.js          all course content and `caseStudy` metadata
│   ├── case.js             interview case content (pure data): sections, decks, API, ledger, probes, drills
│   ├── case-page.js        case renderer: decks, TOC observer, drill, completion, `scale:case:v1`
│   ├── deck.js             compact reusable animated deck (own step state, Play, dots, aria-live)
│   ├── format.js           HTML-safe inline/block formatting shared by lessons, decks and the case
│   └── sql.js              safe single-pass SQL highlighter for the case code cards
├── tests/
│   ├── validate-data.mjs   content + diagram geometry checks for lessons and the case (Node)
│   └── smoke.py            headless Chromium/CDP behaviour + screenshot checks (Python)
├── .qa/shots/              generated by `python3 tests/smoke.py --shots`
└── README.md
```

Persisted browser state (all access wrapped in `try/catch`; corrupt values fall back safely):

- `scale:progress:v1` — `{ completed: string[], stepByLesson: { [id]: number }, lastVisited: { lessonId, step } | null }`
- `scale:case:v1` — `{ complete: boolean, best: number | null, answers: { [drillId]: number }, checked: { [drillId]: true } }` (best score 0–5 in ½-point steps; invalid ids/values are ignored on load)
- `scale:theme` — `"light"` or `"dark"`

## Adding a lesson or step

All content lives in `js/lessons.js`; the player, search and validators read from it. No HTML edits are needed.

### Lesson shape

```js
{
  id: 'caching',                     // kebab-case, unique in the course
  title: 'Caching',
  subtitle: 'One or two sentences for the lesson header.',
  minutes: 10,
  level: 'Core',                     // Core | Intermediate | Advanced | Interview
  learn: ['Point one', 'Point two', 'Point three'],
  takeaways: ['Takeaway one', 'Takeaway two', 'Takeaway three'],
  quiz: { question: '…', answer: '40–80 word model answer…' },
  diagram: { /* see below */ },
  steps: [ /* 5 or 6 steps, see below */ ],
}
```

Add the new id to the right module’s `lessons` array at the top of the same file. Lesson order is array position in the exported `lessons` array (and the matching order inside each module’s `lessons` list); numbering, progress counts, “next lesson” links and the search index all derive from that order and update automatically.

### Diagram shape

Coordinates use a `1000 × 580` viewBox by default. `x`/`y` are each node’s **top-left** corner. Keep nodes at least 20 units from every edge; default card size is `150 × 66`.

```js
diagram: {
  label: 'Caching layers from browser to Postgres',   // used in the SVG aria-label
  viewBox: [0, 0, 1000, 580],                         // optional; this is the default
  groups: [                                           // optional dashed containers
    { id: 'tier', label: 'Stateless app tier', x: 452, y: 68, w: 206, h: 444 },
  ],
  nodes: [
    { id: 'app', label: 'App', sub: 'API', kind: 'server', x: 520, y: 257, w: 150, h: 66 },
    // label: short name; sub: optional second line; w/h: optional overrides
  ],
  edges: [
    { from: 'app', to: 'redis', bidirectional: true, label: 'cache' },
    { from: 'app', to: 'db', dashed: true, bend: 30 },
  ],
}
```

- **Kinds and sizes:** built-in kinds are `users`, `browser`, `cdn`, `lb`, `server`, `db`, `replica`, `cache`, `queue`, `worker`, `store`, `monitor`, `notify`, `alert`; `lock`, `tenant`, `calendar`, `warehouse`, `global` and `audit` are ready for the case page. Unknown kinds fall back to a neutral stone card. A node may override its palette with `palette: 'peach' | 'sky' | 'lilac' | 'mint' | 'rose' | 'sand' | 'stone'`.
- **Edges:** straight lines are clipped to each rounded card; `bidirectional: true` draws two offset arrowed lines; `dashed: true` gives a static dashed style; `label` is a short uppercase annotation with a halo; `bend` (px, ±) draws a quadratic curve. Use one bidirectional edge instead of two opposite directed edges.
- **Groups:** painted behind edges and nodes; a group dims when none of its contained nodes is focused. Keep its label clear of node cards.
- **Notes:** short, plain-text note cards positioned by their **centre** `{ x, y }` in viewBox units, wrapped at ~38 characters. Tones: `info`, `good`, `warn`, `bad` (carried by a coloured left bar and dot on a hairline card). Keep them inside the viewBox and off every node card. Node labels are plain text; avoid more than two lines.

### Step shape

```js
{
  short: 'Cache hit',                // 1–2 words for the step strip
  title: 'A cache hit is a short circuit', // 4–8 words
  body: 'Plain text with `inline code` and **bold**. 35–75 words; name a number or rule.',
  takeaway: 'One or two sentences naming the trade-off or cost.',
  callout: 'Trade-off',              // optional; defaults to Trade-off, or use Remember
  focus: ['app', 'redis'],           // node ids to highlight; everything else dims
  flow: ['app<>redis'],              // edge tokens that become active and animate
  down: ['app2'],                    // optional node ids shown as failed (red dashed + ×)
  notes: [
    { text: 'Hit: ~1 ms vs 20–80 ms in Postgres', x: 680, y: 365, tone: 'good' },
  ],
}
```

- **Flow tokens:** `a>b` activates the directed edge from `a` to `b`; `a<>b` activates the bidirectional edge between them. A bidirectional edge also accepts either direction as `a>b`. Every token must map to an edge, both endpoints of every active token must also be in `focus` (a down node may never carry flow), and every edge should be used by at least one step.
- **Focus and down:** every `focus`/`down` id must exist; a node cannot be both focused and down; every node should be referenced by at least one step.
- **Text formatting:** only backtick code spans and `**bold**` are interpreted. Everything is HTML-escaped first; raw HTML is never rendered.

### After editing

```bash
node tests/validate-data.mjs        # structure, ids, word counts, coordinates, notes
python3 tests/smoke.py              # player, routes, keyboard, persistence, search, responsive
python3 tests/smoke.py --shots      # same + fresh screenshots in .qa/shots/
```

If the sidebar, search index or lesson header needs different behaviour, change `js/app.js`; if diagram rendering needs a new visual, change `js/diagram.js` and `styles.css`.

## Tests

### Data validator

```bash
node tests/validate-data.mjs
```

Checks: 8 lessons in the expected order, 4 modules, unique ids, 5–6 steps per lesson, title/body/takeaway/quiz word ranges, 3 learn bullets and 3 takeaways, 8 quizzes, unique node ids, bounds inside viewBox margins with ≥20 units, no overlapping nodes, group bounds/labels, edge endpoints, no duplicate edge pairs, every `focus`/`down` id exists, every `flow` token maps to an edge, every node and edge is used, note bounds/overlap, and diagram labels.

It also checks the interview case: the 10 sections in order; 8 clarify rows with all five fields; functional/non-functional lists; five estimation cards whose visible math derives 1.5M appointments/day, ~17→170 writes/s, ~3,400 burst reads and ~110 GB/year, plus the “storage is never the problem” conclusion; three non-empty SQL cards containing the required DDL (partial unique index `appointments_doctor_slot … WHERE status IN ('booked','held')`, the three composite indexes, outbox and audit tables); four decision callouts; four API endpoints (`Idempotency-Key`, 201/409/422/429, range availability, cached agenda, PATCH) and a nine-step write path; both decks (5 and 6 steps) validated with the same node/edge/focus/down/flow/note geometry rules as lessons plus 40–90 word bodies; six 10×/100× break cards; the five-rung ladder, four shard-key candidates with `hospital_id` chosen, and the when-not-to-shard callout; 12 ledger cards in three groups with all six fields; eight probes of 60–100 words; five drills with 3–4 options, exactly one best answer, acceptable and weak options, feedback, model answer and weak-answer signal; the close section (answer arc, ship-first/10× lists, canary SQL with `HAVING count(*) > 1`, five lesson links); 11 `Case` search entries (home + 10 sections) whose haystacks include “hospital” and “double-booking”; and the SQL highlighter’s escaping and token wrapping. Exits non-zero on any failure.

### Headless smoke test

```bash
python3 tests/smoke.py            # behaviour and accessibility checks
python3 tests/smoke.py --shots    # also writes .qa/shots/*.png
```

Requires Python 3.10+, the `websockets` package, and Chromium. The script finds the Playwright Chromium cache or a system Chrome; override with `CHROME_BIN=/path/to/chrome`. It starts its own HTTP server and headless browser on free ports, then cleans up the browser, server and temp profile in `finally`.

Covered:

- root redirect and resume, deep links, invalid lesson ids, unknown routes, step clamping (999 → last, 0/NaN → 1);
- every lesson and every step via real Next clicks (URL, title, SVG aria-label, strip state, Finish → takeaways focus);
- Back/Next, step strip, `←`/`→`, no page scroll jump, shortcuts ignored while the search input is focused;
- completion toggle, sidebar progress/counts/checks, reload persistence, reset confirmation (accept + cancel), theme toggle and persistence;
- search: `Ctrl+K`, `/`, empty suggestions, grouped results and badges, ArrowUp/Down/Enter, Tab/Shift+Tab cycling inside the dialog, `Esc` and focus return, backdrop click, literal rendering of an HTML/JS payload;
- autoplay toggle, one real 5-second advance, and manual Next stopping autoplay with no later auto-advance; fullscreen enter/exit; no console errors or external requests;
- per-step node state classes match the lesson data (`focus`/`down`/dim) and the SVG label names failed nodes;
- no horizontal page overflow at 1440, 1024, 768 and 390; at <768 the stage itself scrolls, keeps a ≥700px SVG, auto-pans to focus and hides the swipe hint after a manual pan (height-only resizes keep it dismissed);
- mobile drawer open/close, focus return, lesson selection, and usable mobile controls;
- **interview case routes:** the Interview case tab opens the hero (eyebrow, title, prompt, chips, CTAs), the tab is active, ten sections render in order, the right-rail TOC is visible at 1440px and the compact TOC is hidden; CTA and TOC clicks reuse the mounted page and update the hash; every section deep link lands below the sticky bar, focuses its heading and marks the TOC active; scrolling updates the TOC through IntersectionObserver; unknown case ids, unknown sections, extra segments and `/case` all show the not-found page; returning to the Course tab disposes the case and its decks; section counts (8 clarify rows, 5 estimates, 3 SQL cards, 6 race nodes, 4 endpoints, 9 write steps, 22 architecture nodes, 5 ladder rungs, 12 ledger cards, 8 probes, 5 drills, 8-step answer arc, canary SQL) are asserted;
- **decks:** both decks mount with their own viewBox and nodes; every step (5 + 6) is checked for title, eyebrow/count, dots (current/done/`aria-current=step`), SVG aria-label (including `Down:`), node focus/down/dim classes, body/takeaway/callout and the deck’s own `aria-live` announcement on Next; Prev/Next states at the last step; `←`/`→` inside a focused deck; Play/Pause with one real 6-second advance, manual Next stopping autoplay with no later auto-advance; `prefers-reduced-motion: reduce` marks the SVGs as reduced-motion;
- **drill and completion:** Check starts disabled, choosing an option enables it, a Best/Acceptable/Weak check reveals the verdict pill, note, option-specific feedback, model answer and weak-answer signal, shows tags on all options, locks the radios and button, and updates the live summary (1 / 1.5 / 1.5 / 2.5 → final 3.5 / 5 with 3 best, 1 acceptable, 1 weak); `scale:case:v1` stores answers, checked flags and best; reload restores the checked cards, radios and verdicts; Try again clears answers while keeping best; a perfect second run scores 5 / 5 and announces a new best; completion toggles, persists across reload and is announced; corrupt storage (`best: 99`, invalid answer ids, non-boolean complete) falls back cleanly; Review the ledger opens the trade-off section;
- **case search:** “double-booking” returns only Case-badged entries grouped under Interview case and Enter opens `#/case/hospital-booking/data-model` scrolled into view with the tab active; “hospital” puts a Case result first (the case home) and returns several case entries;
- **case mobile (390×844):** no horizontal overflow on the hero, open jump list, trade-offs, clarify, data-model, API, drill (checked), scale and close; the rail is hidden and the compact TOC opens, navigates and closes; SQL code, tables, the canary block and both deck viewports scroll internally; deck SVGs stay ≥700px wide (760px frame); deck Next works; drill controls and the completion button fit; the topbar uses the “Case” short tab label.

Screenshots written by `--shots` (1440×900 unless noted): `01-desktop-light.png`, `02-desktop-step.png`, `03-desktop-dark.png`, `04-mobile.png` (390×844), `05-search.png`, `06-footer-quiz.png`, `lesson-<id>.png` for all eight lessons; case light shots `case-01-hero.png`, `case-02-clarify.png`, `case-03-data-model.png` (1440×1300: DDL tail + race deck step 4), `case-04-api.png`, `case-05-scale-deck.png` (1440×1150), `case-06-sharding.png`, `case-07-ledger.png`, `case-08-probes.png`, `case-09-drill.png`, `case-10-mobile.png` (390×844), `case-11-mobile-deck.png` (390×844); dark-theme shots for every section `case-12-dark-hero.png` … `case-22-dark-close.png` plus `case-23-dark-mobile.png` (390×844); and `08-lesson-down-state.png` / `08-lesson-down-state-dark.png` for replication step 4 (the lesson `down` node styling in both themes). The script asserts all required names were written (39 PNGs in total).

## The interview case

`#/case/hospital-booking` is the worked answer to: *“A hospital group wants one platform for doctor schedules and patient appointments across hundreds of hospitals. Walk me through the design — data model, what happens at 10,000s of concurrent users, and how you’d optimize the slow parts.”*

The content lives in `js/case.js` as pure data; `js/case-page.js` renders it and wires interaction. All numbers are illustrative planning estimates (300 hospitals × ~5,000 appointments/day ≈ 1.5M/day ≈ 17 writes/s average, ~170/s at the ~10× morning OPD burst, ~20:1 reads, ~110 GB/year) and are hedged in the copy; nothing is presented as a measured benchmark.

| # | Section id | What it covers |
| --- | --- | --- |
| 01 | `clarify` | Eight questions (users, tenancy, peak shape, must-never-fail, consistency, compliance, integrations, read/write mix) with why each matters, the assumption we proceed with, and what changes if the answer differs. |
| 02 | `requirements` | Functional and non-functional requirements; five estimation cards with visible math and the conclusion “storage is never the problem — contention and query shape are”. |
| 03 | `data-model` | PostgreSQL DDL for `hospitals`, `doctors`, `patients` (`UNIQUE (hospital_id, phone)`), `appointments` (UTC `starts_at`, `duration_min > 0`, `hold_expires_at`), the partial unique index `appointments_doctor_slot ON appointments (doctor_id, starts_at) WHERE status IN ('booked','held')`, three composite indexes, `appointment_events` (outbox) and append-only `audit_log`; four decision callouts; **Deck A — The double-booking race** (5 steps: two receptionists → both SELECT → both INSERT → the second commit fails 23505 with Worker 2 marked down → 409 and a fresh read). |
| 04 | `api` | Four endpoints (`POST /v1/appointments` with `Idempotency-Key` → 201/409/422/429; `GET /v1/doctors/{id}/availability?from&to`; cached `GET /v1/hospitals/{id}/agenda?date`; atomic `PATCH /v1/appointments/{id}`), the nine-step write path (auth → tenant scope → validate → atomic insert + outbox → 201 → `after_commit` → relay → queue → SMS/email) and six cross-cutting rules (object-level authz, request IDs, no PHI in logs, idempotency, error contract, version conflicts). |
| 05 | `scale` | **Deck B — From one clinic to shard groups** (6 steps with groups: v1 one clinic → v2 ~100 hospitals → what hurts at 10,000s → shard by tenant via a directory + three primary/replica groups + monthly partitions + warehouse → isolate the mega hospital, then `hash(doctor_id)` sub-shards → failure picture with LB pair, shard failover, read-only booking, queue buffering and alerts). Beside it, six “what breaks at 10× / 100×” cards. |
| 06 | `sharding` | The ladder first (index → pool → replicas → cache → shard with evidence), shard-key candidates (`hospital_id` chosen; `doctor_id`, `patient_id`, `starts_at` rejected as the top key), the chosen design (256 logical shards in a directory, monthly RANGE partitions, hot-tenant isolation, resharding one logical shard at a time, no live cross-shard joins) and the “when NOT to shard” callout. |
| 07 | `tradeoffs` | 12 ledger cards in three groups (Data & correctness / Reads & speed / Scale & operations), each with Decision · Chosen · Why · **The cost you accept** · Rejected alternative · Revisit when. |
| 08 | `probes` | Eight `<details>` follow-ups with 60–100 word model answers: sharding by `patient_id`, replica lag after booking, queue down, one hospital at 60% of writes, global patient identity, DST slots, the audit trail, and migrations across shards. |
| 09 | `drill` | Five MCQ scenarios (dashboard slow → measure; double-booked → partial unique index; 10,000s at 9 AM → PgBouncer/pooling + cache; index on `status` → partial composite; reports on the primary → replica/warehouse). Best = 1, acceptable = ½, weak = 0; the summary, verdicts and per-option feedback are revealed on Check; best score and completion persist in `scale:case:v1`. |
| 10 | `close` | The eight-step answer arc, ship-first vs at-10× checklists, the day-one alert (booking p95 + duplicate-booking canary SQL that must return zero rows, with paging rules), links back to five lessons, and the **Mark case complete** toggle. |

### Components added for the case

- **`js/deck.js` — `createDeck(root, deck, { reducedMotion })`.** Independent step state per deck, Prev/Next, dot buttons, a Play/Pause control (6-second autoplay, stopped by any manual step), its own `aria-live="polite"` region, `←`/`→` support while focus is inside the deck, and per-step `centerOnFocus` panning on narrow screens. It calls `createDiagram` on the deck’s frame, so the same SVG engine, node/edge/note validation and diagram token palette apply. `createDeck` expects the lesson-like shape `{ steps, diagram }`; `js/case-page.js` passes `{ ...deck, diagram: deck }` because a case deck stores its scene fields at the top level. The deck root carries `data-deck="race"` or `"scale"`; controls are addressed with `[data-deck-prev]`, `[data-deck-next]`, `[data-deck-play]`, `[data-deck-step]`, and content with `[data-deck-title]`, `[data-deck-body]`, `[data-deck-takeaway]`, `[data-deck-live]`. On screens below 768px the deck frame is 760px wide inside a horizontal scroller and the deck head shows “Swipe diagram ↔”.
- **`js/sql.js` — `highlightSql(sql)`.** One regex pass that alternates comments (`--`), single-quoted strings and a keyword list; every slice and token is passed through `escapeHtml` before being wrapped in `<span class="tok-com|tok-str|tok-kw">`, so SQL text can never inject markup. Token colours are CSS custom properties on `.code-card` (`--tok-kw`, `--tok-str`, `--tok-com`), tuned for ≥4.5:1 in both themes (light comment `#5f6672` on `#f4f5f7` ≈ 5.3:1).
- **`js/format.js`.** Shared `escapeHtml`, `formatInline` (escaped first; only `` `code` `` and `**bold**`) and `formatBlocks`, used by the lessons, the deck body/takeaway and the case copy.
- **Case styles** live in section 16 of `styles.css`: `.case-shell/.case-grid`, `.case-hero`, `.case-prompt`, the sticky `.case-toc` (≥1200px) and compact `.case-jump`, `.case-section`, `.code-card/.code-scroll/.code-pre`, `.deck`, `.decision-card`, `.api-table/.write-path/.api-note-card`, `.break-card`, `.ledger-*`, `.probe-*`, `.drill-*`, `.answer-arc`, `.ship-*`, `.alert-card`, `.lesson-links`. All reuse existing tokens; new pairs were contrast-checked (see the table tests above).

### Escaping, layout and mobile rules

- Every case string is rendered through `escapeHtml`/`formatInline`; SQL goes through `highlightSql`. No raw HTML from data.
- Long content scrolls inside its own box: SQL in `.code-scroll`, tables in `.table-scroll`, decks in `.deck-viewport` (below 768px, 760px frame). The page itself does not overflow at 390px.
- The right-rail TOC is hidden below 1200px; the compact `<details class="case-jump">` takes its place and closes when a section is chosen. Both use the same `.case-toc-link[data-toc]` elements so the active state is shared.
- `prefers-reduced-motion` is read at mount: decks get reduced-motion diagrams and smooth scrolling is skipped. The app listener also toggles `is-reduced-motion` on any existing `.diagram-svg`.
- `scale:case:v1` is separate from lesson progress; **Reset progress** clears lessons only. Clearing `scale:case:v1` or corrupting it resets the case drill/completion safely.

### Extending the case

Edit `js/case.js` (sections are an ordered array; deck steps are validated like lesson steps with 40–90 word bodies). Then run `node tests/validate-data.mjs`. If you add a section, add an entry to `toc`/`searchTitle`/`keywords`, a body template in `BODY_TEMPLATES` in `js/case-page.js`, and update `expectedCaseSections` in the validator. When changing deck nodes or edges, keep the flow/focus/note rules: every active flow token must touch focused nodes only, a down node may not carry flow, notes stay inside the viewBox and off nodes, and every node and edge must be used by at least one step.

## Reusable styles

`.card`, `.callout` (`data-kind="remember"` for the accent variant, `tradeoff` for the warning variant), `.pill` / `.pill-accent`, `.prose`, `.btn` (`btn-primary`, `btn-ghost`), `.eyebrow`, `.chip`, `.quiz-details`, `.btn-complete`, `.data-table` inside `.table-scroll`, and the diagram engine are shared by lessons and the case. `createDiagram(container, diagram, { steps, reducedMotion })` keeps its scene state per instance and namespaces marker ids with a module-level counter, so several diagrams can live on one page. It returns `{ setStep(index), destroy(), element }`, where `element` is the rendered `<svg>`. **Give every diagram its own container:** rendering and `destroy()` use `replaceChildren()` on the container, so sharing one container would wipe the other diagram.

Tables use a scroll wrapper plus `.data-table`:

```html
<div class="table-scroll" role="region" aria-label="Trade-off ledger" tabindex="0">
  <table class="data-table">
    <caption>Trade-off ledger</caption>
    <thead>
      <tr><th>Decision</th><th class="is-num">Cost</th><th>Query</th></tr>
    </thead>
    <tbody>
      <tr>
        <td>Cache the day schedule</td>
        <td class="is-num">60 s TTL</td>
        <td class="is-code">GET doctor:42:day</td>
      </tr>
    </tbody>
  </table>
</div>
```

`.data-table` has a `surface-2` header row, bordered cells, subtle zebra/hover rows, tabular mono cells via `.is-num` (right-aligned) or `.is-code`, and readable light/dark tokens. It has a `min-width` so narrow screens scroll inside `.table-scroll`, not the page. Give the wrapper `tabindex="0"` and an accessible label so keyboard users can scroll it.

## Notes

- Uses only local files and system fonts; runtime makes no external requests.
- Light is the default under a light system preference; `prefers-color-scheme: dark` is honoured when no saved choice exists, and `scale:theme` overrides it. The inline head script sets `data-theme` before first paint.
- `prefers-reduced-motion` removes edge marching, note pops and node lift; active edges stay solid accent with arrowheads.
- Search, theme, lesson progress/step position, case completion and drill best score are local to the browser profile; there is no server or account. Both diagrams run entirely in the browser; the case’s SQL is illustrative DDL, not executed.
