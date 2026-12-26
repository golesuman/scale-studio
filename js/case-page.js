// Scale Studio — interview case page: rendering, decks, TOC, drill and persistence.
// Mounted by app.js for #/case/hospital-booking[/<section>]. Content comes from
// js/case.js; this module only builds DOM and wires interaction.

import { caseData, caseSectionIds, caseSectionById } from './case.js';
import { createDeck } from './deck.js';
import { escapeHtml, formatBlocks, formatInline } from './format.js';
import { highlightSql } from './sql.js';
import { icon } from './icons.js';
import { lessonById } from './lessons.js';

export const CASE_STORAGE_KEY = 'scale:case:v1';

const VERDICT_POINTS = { best: 1, acceptable: 0.5, weak: 0 };
const VERDICT_LABEL = { best: 'Best answer', acceptable: 'Acceptable', weak: 'Weak answer' };
const VERDICT_NOTE = {
  best: 'You picked the strongest move.',
  acceptable: 'Defensible, but not the strongest move.',
  weak: 'This is the weak answer.',
};
const DRILL_TOTAL = 5;

const e = escapeHtml;

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatScore(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

// ── Persistence (guarded: private mode or corrupt JSON falls back safely) ────
function emptyCaseProgress() {
  return { complete: false, best: null, answers: {}, checked: {} };
}

function loadCaseProgress(drills) {
  const progress = emptyCaseProgress();
  const drillById = new Map(drills.map((drill) => [drill.id, drill]));
  let raw = null;
  try {
    raw = JSON.parse(window.localStorage.getItem(CASE_STORAGE_KEY) || 'null');
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return progress;

  progress.complete = raw.complete === true;
  if (typeof raw.best === 'number' && Number.isFinite(raw.best) && raw.best >= 0 && raw.best <= DRILL_TOTAL) {
    progress.best = raw.best;
  }
  if (raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers)) {
    const checked = raw.checked && typeof raw.checked === 'object' && !Array.isArray(raw.checked) ? raw.checked : {};
    for (const [id, value] of Object.entries(raw.answers)) {
      const drill = drillById.get(id);
      if (!drill) continue;
      if (!Number.isInteger(value) || value < 0 || value >= drill.options.length) continue;
      progress.answers[id] = value;
      if (checked[id] === true) progress.checked[id] = true;
    }
  }
  return progress;
}

function saveCaseProgress(progress) {
  try {
    window.localStorage.setItem(CASE_STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // A full quota or private mode must never break the drill.
  }
}

// ── Section templates ────────────────────────────────────────────────────────
function tocListTemplate(section, attr = 'data-toc') {
  return caseData.sections.map((s) => `
    <li>
      <a class="case-toc-link" href="#/case/hospital-booking/${e(s.id)}" ${attr}="${e(s.id)}"${s.id === section ? ' aria-current="location"' : ''}>
        <span class="case-toc-num" aria-hidden="true">${e(s.num)}</span>
        <span class="case-toc-label">${e(s.toc)}</span>
      </a>
    </li>`).join('');
}

function heroTemplate() {
  const meta = caseData.meta;
  const chips = meta.chips.map((chip) => `<li class="chip">${icon(chip.icon)}<span>${e(chip.label)}</span></li>`).join('');
  const ctas = meta.ctas.map((cta) => `
    <a class="btn ${cta.primary ? 'btn-primary' : 'btn-ghost'}" href="${e(cta.href)}">
      <span>${e(cta.label)}</span>${icon(cta.icon)}
    </a>`).join('');
  return `
    <header class="case-hero" id="case-hero">
      <p class="eyebrow">${e(meta.eyebrow)}</p>
      <h1 class="case-title">${e(meta.title)}</h1>
      <figure class="case-prompt">
        <figcaption class="case-prompt-label">The prompt</figcaption>
        <blockquote class="case-prompt-text">${e(meta.prompt)}</blockquote>
      </figure>
      <p class="case-lede">${e(meta.lede)}</p>
      <ul class="meta-chips" aria-label="Case details">${chips}</ul>
      <div class="case-ctas">${ctas}</div>
    </header>`;
}

function sectionHead(section) {
  return `
    <header class="case-section-head">
      <p class="eyebrow">${e(section.eyebrow)}</p>
      <h2 id="${e(section.id)}-title" tabindex="-1">${e(section.heading)}</h2>
      <p class="case-section-lead">${formatInline(section.lead)}</p>
    </header>`;
}

function clarifyTemplate(section) {
  const rows = section.rows.map((row, i) => `
    <tr>
      <td class="is-num">${pad2(i + 1)}</td>
      <td><strong>${formatInline(row.question)}</strong></td>
      <td>${formatInline(row.why)}</td>
      <td>${formatInline(row.assumption)}</td>
      <td>${formatInline(row.differs)}</td>
    </tr>`).join('');
  return `
    <div class="table-scroll" role="region" aria-label="Clarifying questions, assumptions and what changes" tabindex="0">
      <table class="data-table clarify-table">
        <caption>Eight questions, and what each answer changes</caption>
        <thead>
          <tr>${section.columns.map((col, i) => `<th${i === 0 ? ' class="is-num"' : ''} scope="col">${e(col)}</th>`).join('')}</tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function requirementsTemplate(section) {
  const functional = section.functional.map((item) => `<li>${formatInline(item)}</li>`).join('');
  const nonFunctional = section.nonFunctional.map((item) => `<li>${formatInline(item)}</li>`).join('');
  const estimates = section.estimates.map((est) => `
    <div class="card estimate-card">
      <p class="eyebrow eyebrow-tight">${e(est.label)}</p>
      <p class="estimate-math">${formatInline(est.math)}</p>
      <p class="estimate-result">${formatInline(est.result)}</p>
      <p class="estimate-note">${formatInline(est.note)}</p>
    </div>`).join('');
  const conclusion = section.estimateConclusion;
  return `
    <div class="req-grid">
      <div class="card req-card">
        <h3>Functional requirements</h3>
        <ul class="req-list">${functional}</ul>
      </div>
      <div class="card req-card">
        <h3>Non-functional requirements</h3>
        <ul class="req-list req-list-nf">${nonFunctional}</ul>
      </div>
    </div>
    <h3 class="case-subhead">Back-of-envelope estimation</h3>
    <div class="estimate-grid">${estimates}</div>
    <div class="callout estimate-conclusion" data-kind="remember">
      <span class="callout-label">So what</span>
      <p><strong>${e(conclusion.title)}</strong> ${formatInline(conclusion.text)}</p>
    </div>`;
}

function deckTemplate(deck) {
  const dots = deck.steps.map((step, i) => `
    <button type="button" class="deck-dot" data-deck-step aria-label="Step ${i + 1}: ${e(step.title)}"></button>`).join('');
  const [,, viewW, viewH] = Array.isArray(deck.viewBox) ? deck.viewBox : [0, 0, 1000, 580];
  const frameStyle = `style="aspect-ratio: ${Number(viewW) || 1000} / ${Number(viewH) || 580}"`;
  return `
    <figure class="deck" data-deck="${e(deck.id)}" aria-labelledby="deck-${e(deck.id)}-title">
      <div class="deck-head">
        <div class="deck-head-copy">
          <p class="eyebrow">${e(deck.eyebrow)}</p>
          <h3 class="deck-title" id="deck-${e(deck.id)}-title">${e(deck.title)}</h3>
        </div>
        <div class="deck-controls">
          <span class="deck-pan-hint" aria-hidden="true">Swipe diagram ↔</span>
          <button class="tool-btn" type="button" data-deck-play aria-pressed="false" aria-label="Autoplay deck steps">
            <span class="tool-btn-icon" data-deck-play-icon></span><span data-deck-play-label>Play</span>
          </button>
          <button class="tool-btn deck-arrow" type="button" data-deck-prev aria-label="Previous deck step">${icon('arrowLeft')}</button>
          <button class="tool-btn deck-arrow" type="button" data-deck-next aria-label="Next deck step">${icon('arrowRight')}</button>
        </div>
      </div>
      <div class="deck-viewport" data-deck-viewport>
        <div class="deck-frame" data-deck-frame ${frameStyle}></div>
      </div>
      <div class="deck-body">
        <p class="eyebrow deck-step-eyebrow" data-deck-eyebrow>Step 1 of ${deck.steps.length}</p>
        <h4 class="deck-step-title" data-deck-title></h4>
        <div class="deck-step-body prose" data-deck-body></div>
        <div class="callout deck-callout" data-deck-callout data-kind="tradeoff">
          <span class="callout-label" data-deck-callout-label>Trade-off</span>
          <p data-deck-takeaway></p>
        </div>
      </div>
      <div class="deck-foot">
        <div class="deck-dots" role="group" aria-label="Deck steps">${dots}</div>
        <span class="deck-count" data-deck-count>Step 1 of ${deck.steps.length}</span>
      </div>
      <p class="sr-only" data-deck-live aria-live="polite"></p>
    </figure>`;
}

function dataModelTemplate(section) {
  const sqlCards = section.sqlCards.map((card) => `
    <div class="code-card">
      <div class="code-card-head">
        <span class="eyebrow eyebrow-tight">${e(card.label)}</span>
        <span class="code-card-meta">${e(card.title)} · PostgreSQL</span>
      </div>
      <div class="code-scroll" role="region" aria-label="${e(card.title)} SQL" tabindex="0">
        <pre class="code-pre"><code class="code-sql">${highlightSql(card.sql)}</code></pre>
      </div>
    </div>`).join('');
  const decisions = section.decisions.map((item) => `
    <div class="callout decision-card" data-kind="${e(item.kind)}">
      <span class="callout-label">Decision</span>
      <h3>${e(item.title)}</h3>
      <p>${formatInline(item.text)}</p>
    </div>`).join('');
  return `
    <div class="code-stack">${sqlCards}</div>
    <p class="case-note">${formatInline(section.deckNote)}</p>
    ${deckTemplate(section.deck)}
    <h3 class="case-subhead">Four decisions inside that schema</h3>
    <div class="decision-grid">${decisions}</div>`;
}

function apiTemplate(section) {
  const rows = section.endpoints.map((endpoint) => `
    <tr>
      <td class="api-endpoint"><span class="http-method" data-method="${e(endpoint.method)}">${e(endpoint.method)}</span><code>${e(endpoint.path)}</code></td>
      <td>${formatInline(endpoint.purpose)}</td>
      <td class="is-code">${formatInline(endpoint.success)}</td>
      <td class="is-code api-errors">${formatInline(endpoint.errors)}</td>
      <td>${formatInline(endpoint.notes)}</td>
    </tr>`).join('');
  const steps = section.writePath.map((step, i) => `
    <li class="write-step">
      <span class="write-num" aria-hidden="true">${pad2(i + 1)}</span>
      <div class="write-step-copy">
        <h3>${e(step.title)}</h3>
        <p>${formatInline(step.text)}</p>
      </div>
    </li>`).join('');
  const notes = section.notes.map((note) => `
    <div class="card api-note-card">
      <h3>${e(note.title)}</h3>
      <p>${formatInline(note.text)}</p>
    </div>`).join('');
  return `
    <div class="table-scroll" role="region" aria-label="API endpoints" tabindex="0">
      <table class="data-table api-table">
        <caption>The API surface: four endpoints carry the case</caption>
        <thead>
          <tr><th scope="col">Endpoint</th><th scope="col">What it does</th><th scope="col">Success</th><th scope="col">Errors</th><th scope="col">Notes</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <h3 class="case-subhead">The booking write path, step by step</h3>
    <ol class="write-path">${steps}</ol>
    <h3 class="case-subhead">Rules that apply to every endpoint</h3>
    <div class="api-notes-grid">${notes}</div>`;
}

function scaleTemplate(section) {
  const breaks = section.breaks.map((item) => `
    <div class="card break-card" data-scale="${e(item.scale)}">
      <span class="pill break-pill">${e(item.scale)}</span>
      <h3>${e(item.title)}</h3>
      <p>${formatInline(item.text)}</p>
    </div>`).join('');
  return `
    ${deckTemplate(section.deck)}
    <h3 class="case-subhead">What breaks at 10× and 100×</h3>
    <div class="break-grid">${breaks}</div>`;
}

function shardingTemplate(section) {
  const ladder = section.ladder.map((step) => `
    <li class="ladder-step">
      <span class="ladder-num" aria-hidden="true">${e(step.num)}</span>
      <div class="ladder-copy">
        <h3>${e(step.title)}</h3>
        <p>${formatInline(step.text)}</p>
      </div>
    </li>`).join('');
  const keys = section.shardKeys.map((row) => `
    <tr${row.fit === 'chosen' ? ' class="is-chosen-row"' : ''}>
      <td class="is-code">${e(row.key)}</td>
      <td><span class="pill${row.fit === 'chosen' ? ' pill-accent' : ''}">${e(row.label)}</span></td>
      <td>${formatInline(row.why)}</td>
    </tr>`).join('');
  const points = section.chosen.points.map((point) => `<li>${formatInline(point)}</li>`).join('');
  return `
    <h3 class="case-subhead">The ladder: do these before sharding</h3>
    <ol class="ladder-list">${ladder}</ol>
    <h3 class="case-subhead">Choosing the shard key</h3>
    <div class="table-scroll" role="region" aria-label="Shard key candidates" tabindex="0">
      <table class="data-table shard-table">
        <caption>Shard key candidates for a hospital appointment platform</caption>
        <thead><tr><th scope="col">Candidate</th><th scope="col">Verdict</th><th scope="col">Why it fits or fails</th></tr></thead>
        <tbody>${keys}</tbody>
      </table>
    </div>
    <div class="shard-chosen-grid">
      <div class="card shard-chosen">
        <p class="eyebrow eyebrow-tight">Chosen design</p>
        <h3>${e(section.chosen.title)}</h3>
        <ul class="shard-points">${points}</ul>
      </div>
      <div class="callout shard-callout" data-kind="tradeoff">
        <span class="callout-label">${e(section.whenNotToShard.label)}</span>
        <p>${formatInline(section.whenNotToShard.text)}</p>
      </div>
    </div>`;
}

function tradeoffsTemplate(section) {
  let cardNumber = 0;
  const groups = section.groups.map((group) => {
    const cards = group.cards.map((card) => {
      cardNumber += 1;
      return `
        <article class="card ledger-card" id="ledger-${cardNumber}">
          <div class="ledger-card-head">
            <span class="ledger-index" aria-hidden="true">${pad2(cardNumber)}</span>
            <h4>${e(card.decision)}</h4>
          </div>
          <dl class="ledger-rows">
            <div class="ledger-row"><dt>Chosen</dt><dd>${formatInline(card.chosen)}</dd></div>
            <div class="ledger-row"><dt>Why</dt><dd>${formatInline(card.why)}</dd></div>
            <div class="ledger-row ledger-row-cost"><dt>The cost you accept</dt><dd>${formatInline(card.cost)}</dd></div>
            <div class="ledger-row"><dt>Rejected alternative</dt><dd>${formatInline(card.rejected)}</dd></div>
            <div class="ledger-row"><dt>Revisit when</dt><dd>${formatInline(card.revisit)}</dd></div>
          </dl>
        </article>`;
    }).join('');
    return `
      <div class="ledger-group">
        <h3 class="ledger-eyebrow">${e(group.eyebrow)}</h3>
        <div class="ledger-grid">${cards}</div>
      </div>`;
  }).join('');
  return groups;
}

function probesTemplate(section) {
  const items = section.items.map((item, i) => `
    <details class="quiz-details probe-details">
      <summary>
        <span class="probe-summary-copy"><span class="probe-num" aria-hidden="true">${pad2(i + 1)}</span><span>${e(item.question)}</span></span>
        <span class="quiz-chevron" aria-hidden="true">${icon('chevronDown')}</span>
      </summary>
      <div class="quiz-answer prose probe-answer">${formatBlocks(item.answer)}</div>
    </details>`).join('');
  return `<div class="probe-list">${items}</div>`;
}

function drillCardTemplate(drill, index) {
  const options = drill.options.map((option, i) => `
    <label class="drill-option" data-option="${i}">
      <input type="radio" name="drill-${e(drill.id)}" value="${i}" data-drill-input>
      <span class="drill-option-body">
        <span class="drill-option-text">${formatInline(option.text)}</span>
        <span class="drill-tag drill-tag-${e(option.verdict)}">${e(VERDICT_LABEL[option.verdict])}</span>
      </span>
    </label>`).join('');
  return `
    <li class="card drill-card" data-drill="${e(drill.id)}">
      <p class="eyebrow drill-eyebrow">Scenario ${pad2(index + 1)} of ${DRILL_TOTAL}</p>
      <h3 class="drill-title">${e(drill.title)}</h3>
      <p class="drill-scenario">${formatInline(drill.scenario)}</p>
      <fieldset class="drill-options">
        <legend class="sr-only">${e(drill.title)} — choose the strongest move</legend>
        ${options}
      </fieldset>
      <div class="drill-actions">
        <button class="btn btn-ghost drill-check" type="button" data-drill-check disabled>Check answer</button>
        <span class="drill-hint" data-drill-hint>Pick one answer first.</span>
      </div>
      <div class="drill-feedback" data-drill-feedback hidden>
        <div class="drill-feedback-head">
          <span class="pill drill-verdict" data-drill-verdict></span>
          <span class="drill-feedback-note" data-drill-note></span>
        </div>
        <p class="drill-feedback-text" data-drill-feedback-text></p>
        <div class="drill-model">
          <p class="eyebrow eyebrow-tight">Model answer</p>
          <p>${formatInline(drill.model)}</p>
        </div>
        <p class="drill-signal"><strong>What the weak answer signals:</strong> ${formatInline(drill.signal)}</p>
      </div>
    </li>`;
}

function drillTemplate(section) {
  const cards = section.drills.map((drill, i) => drillCardTemplate(drill, i)).join('');
  return `
    <form class="drill" id="drillForm" novalidate>
      <ol class="drill-list">${cards}</ol>
      <div class="card drill-summary" id="drillSummary" role="status" aria-live="polite"></div>
    </form>`;
}

function closeTemplate(section) {
  const arc = section.answerArc.map((item) => `
    <li>
      <h3>${e(item.title)}</h3>
      <p>${formatInline(item.text)}</p>
    </li>`).join('');
  const ship = section.shipFirst.map((item) => `<li>${formatInline(item)}</li>`).join('');
  const ten = section.at10x.map((item) => `<li>${formatInline(item)}</li>`).join('');
  const rules = section.alert.rules.map((item) => `<li>${formatInline(item)}</li>`).join('');
  const lessons = section.lessonLinks.map((link) => {
    const lesson = lessonById.get(link.id);
    if (!lesson) return '';
    return `
      <a class="lesson-link" href="#/course/${e(link.id)}">
        <span class="lesson-link-copy">
          <span class="lesson-link-title">${e(lesson.title)}</span>
          <span class="lesson-link-why">${e(link.why)}</span>
        </span>
        ${icon('arrowRight')}
      </a>`;
  }).join('');
  return `
    <ol class="answer-arc">${arc}</ol>
    <h3 class="case-subhead">What to build first, and what waits for 10×</h3>
    <div class="ship-grid">
      <div class="card ship-card">
        <p class="eyebrow eyebrow-tight">Ship first</p>
        <ul class="ship-list">${ship}</ul>
      </div>
      <div class="card ship-card">
        <p class="eyebrow eyebrow-tight">At 10×</p>
        <ul class="ship-list">${ten}</ul>
      </div>
    </div>
    <div class="alert-card card">
      <p class="eyebrow">Day-one alerting</p>
      <h3>${e(section.alert.title)}</h3>
      <p>${formatInline(section.alert.text)}</p>
      <div class="code-scroll" role="region" aria-label="Duplicate-booking canary SQL" tabindex="0">
        <pre class="code-pre"><code class="code-sql">${highlightSql(section.alert.sql)}</code></pre>
      </div>
      <ul class="alert-rules">${rules}</ul>
    </div>
    <h3 class="case-subhead">Go back to the lessons behind each move</h3>
    <div class="lesson-links">${lessons}</div>
    <div class="completion case-completion" id="caseCompletion">
      <div class="completion-main">
        <button class="btn btn-complete" id="caseCompleteBtn" type="button" aria-pressed="false">
          <span class="complete-check" aria-hidden="true">${icon('check')}</span>
          <span id="caseCompleteLabel">Mark case complete</span>
        </button>
        <p class="completion-status" id="caseCompleteStatus"></p>
        <span class="sr-only" role="status" id="caseCompleteLive"></span>
      </div>
    </div>`;
}

const BODY_TEMPLATES = {
  clarify: clarifyTemplate,
  requirements: requirementsTemplate,
  'data-model': dataModelTemplate,
  api: apiTemplate,
  scale: scaleTemplate,
  sharding: shardingTemplate,
  tradeoffs: tradeoffsTemplate,
  probes: probesTemplate,
  drill: drillTemplate,
  close: closeTemplate,
};

function pageTemplate(section) {
  const body = caseData.sections.map((s) => {
    const build = BODY_TEMPLATES[s.id];
    return `
      <section class="case-section" id="${e(s.id)}" aria-labelledby="${e(s.id)}-title">
        ${sectionHead(s)}
        ${build ? build(s) : ''}
      </section>`;
  }).join('');

  return `
    <main class="main case-main" id="main" tabindex="-1">
      <div class="case-shell">
        <div class="case-grid">
          <div class="case-content">
            ${heroTemplate()}
            <details class="case-jump" id="caseJump">
              <summary>
                <span class="eyebrow eyebrow-tight">On this page</span>
                <span class="case-jump-current">${e(caseData.sections[0].toc)} → ${e(caseData.sections[caseData.sections.length - 1].toc)}</span>
                <span class="quiz-chevron" aria-hidden="true">${icon('chevronDown')}</span>
              </summary>
              <nav aria-label="Case sections (compact)">
                <ol class="case-jump-list">${tocListTemplate(section)}</ol>
              </nav>
            </details>
            ${body}
          </div>
          <aside class="case-rail">
            <nav class="case-toc" aria-labelledby="caseTocTitle">
              <p class="eyebrow eyebrow-tight" id="caseTocTitle">On this page</p>
              <ol class="case-toc-list">${tocListTemplate(section)}</ol>
              <p class="case-toc-note">45–60 min · 10 sections</p>
            </nav>
          </aside>
        </div>
      </div>
    </main>`;
}

// ── Mount ───────────────────────────────────────────────────────────────────
export function mountCase(root, { section = null, reducedMotion = false } = {}) {
  if (!root) return { destroy() {}, goToSection() {}, get activeSection() { return null; } };

  const drillSection = caseData.sections.find((item) => item.id === 'drill');
  const drills = drillSection ? drillSection.drills : [];
  const drillById = new Map(drills.map((drill) => [drill.id, drill]));
  const progress = loadCaseProgress(drills);
  const deckData = new Map(
    caseData.sections.filter((item) => item.deck).map((item) => [item.deck.id, item.deck]),
  );

  root.innerHTML = pageTemplate(section);

  const controller = new AbortController();
  const { signal } = controller;
  const decks = [];
  let observer = null;
  let destroyed = false;
  let activeSection = null;

  // ── Decks ─────────────────────────────────────────────────────────────────
  root.querySelectorAll('.deck[data-deck]').forEach((deckRoot) => {
    const data = deckData.get(deckRoot.dataset.deck);
    if (!data) return;
    // createDeck expects the lesson shape: steps at the top level plus a `diagram` scene.
    decks.push(createDeck(deckRoot, { ...data, diagram: data }, { reducedMotion }));
  });

  // ── TOC active state + IntersectionObserver ───────────────────────────────
  function setActive(id) {
    activeSection = id || null;
    root.querySelectorAll('.case-toc-link[data-toc]').forEach((link) => {
      const on = link.dataset.toc === activeSection;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
  }

  function onScroll() {
    if (destroyed) return;
    const nearBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (nearBottom) setActive(caseSectionIds[caseSectionIds.length - 1]);
  }

  function goToSection(sectionId, { behavior = 'auto', focus = true } = {}) {
    if (destroyed) return;
    const id = sectionId && caseSectionById.has(sectionId) ? sectionId : null;
    if (!id) {
      setActive(null);
      window.scrollTo({ top: 0, left: 0, behavior });
      return;
    }
    const target = document.getElementById(id);
    if (!target) return;
    setActive(id);
    const motion = behavior === 'smooth' && !reducedMotion ? 'smooth' : 'auto';
    target.scrollIntoView({ behavior: motion, block: 'start' });
    const heading = target.querySelector('h2');
    if (focus && heading) heading.focus({ preventScroll: true });
  }

  if ('IntersectionObserver' in window) {
    const visible = new Set();
    observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target.id);
        else visible.delete(entry.target.id);
      });
      if (visible.size) {
        const first = caseSectionIds.find((id) => visible.has(id));
        if (first) setActive(first);
      }
    }, { rootMargin: '-96px 0px -55% 0px', threshold: 0 });
    caseSectionIds.forEach((id) => {
      const node = document.getElementById(id);
      if (node) observer.observe(node);
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true, signal });

  // Mobile "On this page" closes once a section is chosen.
  root.querySelectorAll('.case-jump .case-toc-link').forEach((link) => {
    link.addEventListener('click', () => {
      const details = document.getElementById('caseJump');
      if (details) details.open = false;
    }, { signal });
  });

  // ── Drill ─────────────────────────────────────────────────────────────────
  function tally() {
    const counts = { checked: 0, best: 0, acceptable: 0, weak: 0, score: 0 };
    for (const drill of drills) {
      if (!progress.checked[drill.id]) continue;
      const option = drill.options[progress.answers[drill.id]];
      if (!option) continue;
      counts.checked += 1;
      counts[option.verdict] += 1;
      counts.score += VERDICT_POINTS[option.verdict];
    }
    return counts;
  }

  function paintDrill(id) {
    const drill = drillById.get(id);
    const card = drill ? root.querySelector(`.drill-card[data-drill="${id}"]`) : null;
    if (!drill || !card) return;
    const answer = progress.answers[id];
    const hasAnswer = Number.isInteger(answer) && answer >= 0 && answer < drill.options.length;
    const checked = Boolean(progress.checked[id]) && hasAnswer;

    card.classList.toggle('is-checked', checked);
    card.querySelectorAll('input[type="radio"]').forEach((input) => {
      const i = Number(input.value);
      input.checked = hasAnswer && i === answer;
      input.disabled = checked;
    });
    card.querySelectorAll('.drill-option').forEach((label) => {
      const i = Number(label.dataset.option);
      label.classList.toggle('is-chosen', hasAnswer && i === answer);
      label.classList.toggle('is-best', checked && drill.options[i].verdict === 'best');
    });

    const button = card.querySelector('[data-drill-check]');
    if (button) {
      button.disabled = checked || !hasAnswer;
      button.textContent = checked ? 'Checked' : 'Check answer';
    }
    const hint = card.querySelector('[data-drill-hint]');
    if (hint) {
      hint.hidden = checked;
      hint.textContent = hasAnswer ? 'Ready to check.' : 'Pick one answer first.';
    }
    const feedback = card.querySelector('[data-drill-feedback]');
    if (!feedback) return;
    feedback.hidden = !checked;
    if (!checked) return;

    const option = drill.options[answer];
    const verdict = option.verdict;
    const pill = feedback.querySelector('[data-drill-verdict]');
    if (pill) {
      pill.textContent = VERDICT_LABEL[verdict];
      pill.className = `pill drill-verdict drill-verdict-${verdict}`;
    }
    const note = feedback.querySelector('[data-drill-note]');
    if (note) note.textContent = VERDICT_NOTE[verdict];
    const text = feedback.querySelector('[data-drill-feedback-text]');
    if (text) text.textContent = option.feedback;
  }

  function renderSummary({ finalize = false, resetNote = false } = {}) {
    const summary = root.querySelector('#drillSummary');
    if (!summary) return;
    const counts = tally();
    const allChecked = counts.checked === drills.length && drills.length > 0;
    let newBest = false;
    if (finalize && allChecked) {
      if (progress.best === null || counts.score > progress.best) {
        newBest = progress.best !== null && counts.score > progress.best;
        progress.best = counts.score;
        saveCaseProgress(progress);
      }
    }
    const best = progress.best;
    const breakdown = `${counts.best} best · ${counts.acceptable} acceptable · ${counts.weak} weak`;
    let headline;
    let detail;
    if (allChecked) {
      headline = `Final score: ${formatScore(counts.score)} / ${DRILL_TOTAL}`;
      detail = `${breakdown}. ${newBest ? 'New best — saved on this device.' : `Best on this device: ${formatScore(best)} / ${DRILL_TOTAL}.`}`;
    } else {
      headline = `${counts.checked} of ${DRILL_TOTAL} checked · ${formatScore(counts.score)} / ${DRILL_TOTAL}`;
      detail = counts.checked
        ? `${breakdown}. Best on this device: ${best === null ? 'not set yet' : `${formatScore(best)} / ${DRILL_TOTAL}`}.`
        : 'Pick an answer for each scenario and check it. Best = 1, acceptable = ½, weak = 0.';
      if (resetNote) {
        detail = best === null
          ? 'Drill reset. Pick answers again.'
          : `Drill reset — best score kept. Best on this device: ${formatScore(best)} / ${DRILL_TOTAL}. Pick answers again.`;
      }
    }
    summary.innerHTML = `
      <div class="drill-summary-copy">
        <p class="eyebrow eyebrow-tight">${allChecked ? 'Your result' : 'Your score'}</p>
        <p class="drill-score">${e(headline)}</p>
        <p class="drill-tally">${e(detail)}</p>
      </div>
      <div class="drill-summary-actions">
        <a class="btn btn-ghost" href="#/case/hospital-booking/tradeoffs">Review the ledger</a>
        <button class="btn btn-ghost" type="button" id="drillRetry">${counts.checked ? 'Try again' : 'Reset'}</button>
      </div>`;
  }

  function checkDrill(id) {
    const drill = drillById.get(id);
    if (!drill) return;
    const answer = progress.answers[id];
    if (!Number.isInteger(answer) || answer < 0 || answer >= drill.options.length) return;
    progress.checked[id] = true;
    saveCaseProgress(progress);
    paintDrill(id);
    renderSummary({ finalize: true });
  }

  function resetDrill() {
    progress.answers = {};
    progress.checked = {};
    saveCaseProgress(progress);
    drills.forEach((drill) => paintDrill(drill.id));
    renderSummary({ finalize: false, resetNote: true });
  }

  root.addEventListener('change', (event) => {
    const input = event.target instanceof Element ? event.target.closest('input[data-drill-input]') : null;
    if (!input) return;
    const card = input.closest('.drill-card');
    if (!card) return;
    const id = card.dataset.drill;
    const value = Number(input.value);
    if (!drillById.has(id) || !Number.isInteger(value)) return;
    progress.answers[id] = value;
    delete progress.checked[id];
    saveCaseProgress(progress);
    paintDrill(id);
    renderSummary({ finalize: false });
  }, { signal });

  root.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const checkButton = event.target.closest('[data-drill-check]');
    if (checkButton) {
      const card = checkButton.closest('.drill-card');
      if (card) checkDrill(card.dataset.drill);
      return;
    }
    if (event.target.closest('#drillRetry')) resetDrill();
  }, { signal });

  drills.forEach((drill) => paintDrill(drill.id));
  renderSummary({ finalize: false });

  // ── Case completion ───────────────────────────────────────────────────────
  function updateCompletion({ announceChange = false } = {}) {
    const button = root.querySelector('#caseCompleteBtn');
    const label = root.querySelector('#caseCompleteLabel');
    const status = root.querySelector('#caseCompleteStatus');
    const live = root.querySelector('#caseCompleteLive');
    if (!button || !label || !status) return;
    const complete = progress.complete;
    button.setAttribute('aria-pressed', String(complete));
    button.classList.toggle('is-complete', complete);
    label.textContent = complete ? 'Case complete' : 'Mark case complete';
    status.textContent = complete
      ? 'Completed — saved on this device. Retake the drill any time.'
      : 'Finished all ten sections? Mark the case complete to save it alongside your lessons.';
    if (announceChange && live) {
      live.textContent = complete ? 'Interview case marked complete.' : 'Interview case marked as not complete.';
    }
  }

  const completeButton = root.querySelector('#caseCompleteBtn');
  if (completeButton) {
    completeButton.addEventListener('click', () => {
      progress.complete = !progress.complete;
      saveCaseProgress(progress);
      updateCompletion({ announceChange: true });
    }, { signal });
  }
  updateCompletion({ announceChange: false });

  // ── Initial position ──────────────────────────────────────────────────────
  if (section && caseSectionById.has(section)) {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => goToSection(section, { behavior: 'auto' }));
    });
  } else {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      controller.abort();
      if (observer) observer.disconnect();
      observer = null;
      decks.forEach((deck) => deck.destroy());
      decks.length = 0;
    },
    goToSection(sectionId, options) {
      const behavior = options && options.behavior ? options.behavior : (reducedMotion ? 'auto' : 'smooth');
      goToSection(sectionId, { behavior, focus: !(options && options.focus === false) });
    },
    get activeSection() {
      return activeSection;
    },
  };
}
