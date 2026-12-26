// Scale Studio — application shell, router, lesson player, search and persistence.
// Plain ES modules, no build step, no network access.

import {
  modules,
  lessons,
  lessonById,
  lessonOrder,
  moduleForLesson,
  lessonIndex,
  caseStudy,
} from './lessons.js';
import { icon } from './icons.js';
import { createDiagram } from './diagram.js';

// ── Constants + storage keys ────────────────────────────────────────────────
const STORAGE_KEYS = {
  progress: 'scale:progress:v1',
  theme: 'scale:theme',
};
const AUTOPLAY_MS = 5000;
const DESKTOP_BREAKPOINT = 1024;

// ── Small helpers ───────────────────────────────────────────────────────────
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

function inlineFormat(escaped) {
  return escaped
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

// Safe rich text: escape first, then allow only `code` and **bold**.
function formatInline(text) {
  const safe = escapeHtml(text).replace(/\r\n?/g, '\n');
  return inlineFormat(safe).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

function formatBlocks(text) {
  const safe = escapeHtml(text).replace(/\r\n?/g, '\n').trim();
  return safe
    .split(/\n{2,}/)
    .map((para) => `<p>${inlineFormat(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

function isEditableTarget(target) {
  return target instanceof Element && Boolean(
    target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'),
  );
}

function parseStepNumber(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const parsed = Number.parseInt(String(raw), 10);
  return Number.isFinite(parsed) ? parsed : null;
}

// ── Progress persistence ────────────────────────────────────────────────────
function emptyProgress() {
  return { completed: [], stepByLesson: {}, lastVisited: null };
}

function cleanStep(lesson, raw, fallback = 1) {
  const n = parseStepNumber(raw);
  const max = lesson.steps.length;
  if (n === null) return clamp(fallback || 1, 1, max);
  return clamp(n, 1, max);
}

function loadProgress() {
  let raw = null;
  try {
    raw = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.progress) || 'null');
  } catch {
    raw = null;
  }
  const progress = emptyProgress();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return progress;

  if (Array.isArray(raw.completed)) {
    const seen = new Set();
    for (const id of raw.completed) {
      if (typeof id === 'string' && lessonById.has(id) && !seen.has(id)) {
        seen.add(id);
        progress.completed.push(id);
      }
    }
  }
  if (raw.stepByLesson && typeof raw.stepByLesson === 'object' && !Array.isArray(raw.stepByLesson)) {
    for (const [id, step] of Object.entries(raw.stepByLesson)) {
      const lesson = lessonById.get(id);
      if (!lesson) continue;
      const n = parseStepNumber(step);
      if (n !== null) progress.stepByLesson[id] = clamp(n, 1, lesson.steps.length);
    }
  }
  if (raw.lastVisited && typeof raw.lastVisited === 'object' && lessonById.has(raw.lastVisited.lessonId)) {
    const lesson = lessonById.get(raw.lastVisited.lessonId);
    progress.lastVisited = {
      lessonId: lesson.id,
      step: cleanStep(lesson, raw.lastVisited.step ?? progress.stepByLesson[lesson.id], 1),
    };
  }
  return progress;
}

function saveProgress() {
  try {
    window.localStorage.setItem(STORAGE_KEYS.progress, JSON.stringify(state.progress));
  } catch {
    // Private mode or a full quota should never break the lesson player.
  }
}

function rememberVisit(lessonId, stepIndex) {
  state.progress.stepByLesson[lessonId] = stepIndex + 1;
  state.progress.lastVisited = { lessonId, step: stepIndex + 1 };
  saveProgress();
}

// ── Global state ────────────────────────────────────────────────────────────
const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
let prefersReducedMotion = motionQuery.matches;

const state = {
  progress: loadProgress(),
  theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light',
  route: { name: 'loading' },
  currentLessonId: null,
  currentStep: 0,
  diagram: null,
  els: null,
  autoplay: { playing: false, timer: null },
  drawerOpen: false,
  drawerReturnFocus: null,
  pseudoFullscreen: false,
  fullscreenCard: null,
  stageHintDismissed: false,
  stageProgrammaticScroll: false,
  searchOpen: false,
  searchReturnFocus: null,
  searchResults: [],
  searchGroups: [],
  searchActive: -1,
  searchIndex: [],
};

// ── Static DOM handles ──────────────────────────────────────────────────────
const ui = {
  app: document.getElementById('app'),
  live: document.getElementById('liveRegion'),
  skipLink: document.getElementById('skipLink'),
  menuBtn: document.getElementById('menuBtn'),
  tabCourse: document.getElementById('tabCourse'),
  tabCase: document.getElementById('tabCase'),
  searchBtn: document.getElementById('searchBtn'),
  searchBtnIcon: document.getElementById('searchBtnIcon'),
  searchKbd: document.getElementById('searchKbd'),
  themeBtn: document.getElementById('themeBtn'),
  searchOverlay: document.getElementById('searchOverlay'),
  searchBackdrop: document.getElementById('searchBackdrop'),
  searchDialog: document.querySelector('.search-dialog'),
  searchHeadIcon: document.getElementById('searchHeadIcon'),
  searchInput: document.getElementById('searchInput'),
  searchClose: document.getElementById('searchClose'),
  searchResults: document.getElementById('searchResults'),
  searchCount: document.getElementById('searchCount'),
};

let announceTimer = null;

function announce(message) {
  if (!ui.live) return;
  if (announceTimer) window.clearTimeout(announceTimer);
  ui.live.textContent = '';
  announceTimer = window.setTimeout(() => {
    announceTimer = null;
    ui.live.textContent = message;
  }, 30);
}

// ── Theme ───────────────────────────────────────────────────────────────────
function readStoredTheme() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEYS.theme);
    return saved === 'light' || saved === 'dark' ? saved : null;
  } catch {
    return null;
  }
}

function updateThemeButton() {
  const dark = state.theme === 'dark';
  // The sun/moon glyphs are drawn in index.html and crossfade via data-theme CSS.
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
  ui.themeBtn.setAttribute('aria-label', label);
  ui.themeBtn.setAttribute('title', label);
  ui.themeBtn.setAttribute('aria-pressed', String(dark));
}

function setTheme(theme, persist = true) {
  state.theme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', state.theme);
  if (persist) {
    try {
      window.localStorage.setItem(STORAGE_KEYS.theme, state.theme);
    } catch {
      // Theme still applies for this page view.
    }
  }
  updateThemeButton();
}

// ── Routing ─────────────────────────────────────────────────────────────────
function courseHash(lessonId, stepNumber) {
  return `#/course/${lessonId}/${stepNumber}`;
}

function resolveCourseStep(lesson, rawStep) {
  if (rawStep === undefined) {
    return cleanStep(lesson, state.progress.stepByLesson[lesson.id], 1);
  }
  const parsed = parseStepNumber(rawStep);
  return parsed === null ? 1 : clamp(parsed, 1, lesson.steps.length);
}

function resolveRoute() {
  const rawHash = window.location.hash || '';

  // Root: resume the last visited lesson/step, otherwise start at the first lesson.
  if (rawHash === '' || rawHash === '#' || rawHash === '#/' || rawHash === '#/course' || rawHash === '#/course/') {
    let lessonId = lessonOrder[0];
    let step = 1;
    const last = state.progress.lastVisited;
    if (last && lessonById.has(last.lessonId)) {
      const lesson = lessonById.get(last.lessonId);
      lessonId = lesson.id;
      step = cleanStep(lesson, last.step, 1);
    }
    const canonical = courseHash(lessonId, step);
    if (rawHash !== canonical) window.history.replaceState(null, '', canonical);
    return { name: 'course', lessonId, step };
  }

  const path = rawHash.slice(1).split('?')[0];
  let segments;
  try {
    segments = path.split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
  } catch {
    segments = path.split('/').filter(Boolean);
  }

  if (segments[0] === 'course') {
    if (segments.length < 2 || segments.length > 3) {
      return { name: 'notfound', path: rawHash };
    }
    const lessonId = segments[1];
    const lesson = lessonById.get(lessonId);
    if (!lesson) return { name: 'notfound', path: rawHash, lessonId };
    const rawStep = segments.length === 3 ? segments[2] : undefined;
    const step = resolveCourseStep(lesson, rawStep);
    const canonical = courseHash(lessonId, step);
    if (rawHash !== canonical) window.history.replaceState(null, '', canonical);
    return { name: 'course', lessonId, step };
  }

  if (segments[0] === 'case') {
    if (segments.length === 2 && segments[1] === caseStudy.id) return { name: 'case' };
    return { name: 'notfound', path: rawHash };
  }

  return { name: 'notfound', path: rawHash };
}

function updateTabs(route) {
  const onCourse = route.name === 'course';
  const onCase = route.name === 'case';
  ui.tabCourse.classList.toggle('is-active', onCourse);
  ui.tabCase.classList.toggle('is-active', onCase);
  if (onCourse) ui.tabCourse.setAttribute('aria-current', 'page');
  else ui.tabCourse.removeAttribute('aria-current');
  if (onCase) ui.tabCase.setAttribute('aria-current', 'page');
  else ui.tabCase.removeAttribute('aria-current');
}

function updateMenuButton(route) {
  const show = route.name === 'course';
  ui.menuBtn.hidden = !show;
  if (!show) {
    ui.menuBtn.setAttribute('aria-expanded', 'false');
  }
}

function scrollToTop() {
  window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
}

function handleRouteChange() {
  const route = resolveRoute();
  const previous = state.route;
  state.route = route;

  if (state.searchOpen) closeSearch({ restoreFocus: false });
  updateTabs(route);
  updateMenuButton(route);

  if (route.name === 'course') {
    const lesson = lessonById.get(route.lessonId);
    const stepIndex = route.step - 1;
    const sameLesson = previous.name === 'course'
      && previous.lessonId === route.lessonId
      && state.currentLessonId === route.lessonId
      && state.els !== null;
    if (state.drawerOpen) closeDrawer({ restoreFocus: false });

    if (sameLesson) {
      if (state.currentStep !== stepIndex) {
        applyStep(stepIndex, { updateUrl: false, announce: false });
      }
      document.title = `${lesson.title} · Scale Studio`;
    } else {
      mountCourse(route.lessonId, stepIndex);
      scrollToTop();
    }
    return;
  }

  // Case and not-found pages have no lesson player.
  if (state.drawerOpen) closeDrawer({ restoreFocus: false });
  disposeLesson();
  if (route.name === 'case') {
    renderCase();
    document.title = 'Hospital booking case · Scale Studio';
  } else {
    renderNotFound(route);
    document.title = 'Page not found · Scale Studio';
  }
  scrollToTop();
}

function navigateTo(hash) {
  if (window.location.hash === hash) {
    handleRouteChange();
  } else {
    window.location.hash = hash;
  }
}

// ── Sidebar template + updates ──────────────────────────────────────────────
function sidebarTemplate() {
  const completed = state.progress.completed;
  const completedSet = new Set(completed);
  const percent = Math.round((completed.length / lessons.length) * 100);

  const moduleHtml = modules.map((mod) => {
    const modDone = mod.lessons.filter((id) => completedSet.has(id)).length;
    const items = mod.lessons.map((id) => {
      const lesson = lessonById.get(id);
      const index = lessonIndex(id) + 1;
      const done = completedSet.has(id);
      const active = id === state.currentLessonId;
      return `
        <li>
          <a class="side-lesson${active ? ' is-active' : ''}${done ? ' is-done' : ''}" href="#/course/${lesson.id}" data-lesson-link="${lesson.id}"${active ? ' aria-current="true"' : ''}>
            <span class="side-lesson-num" aria-hidden="true">${pad2(index)}</span>
            <span class="side-lesson-title">${escapeHtml(lesson.title)}</span>
            <span class="side-status sr-only" data-side-status>${done ? ' (completed)' : ''}</span>
            <span class="side-check" aria-hidden="true">${done ? icon('check') : ''}</span>
          </a>
        </li>`;
    }).join('');

    return `
      <section class="side-module" aria-label="${escapeHtml(mod.id)} ${escapeHtml(mod.title)}">
        <h3 class="side-module-title">
          <span class="side-module-num">${escapeHtml(mod.id)}</span>
          <span class="side-module-sep" aria-hidden="true">·</span>
          <span class="side-module-name">${escapeHtml(mod.title)}</span>
          <span class="side-module-count" data-module-count="${mod.id}">${modDone}/${mod.lessons.length}</span>
        </h3>
        <ul class="side-lessons">${items}</ul>
      </section>`;
  }).join('');

  return `
    <button class="sidebar-backdrop" id="sidebarBackdrop" type="button" aria-label="Close course menu" tabindex="-1" hidden></button>
    <aside class="sidebar" id="courseSidebar" aria-label="Course navigation">
      <div class="sidebar-top">
        <div class="sidebar-head">
          <h2 class="sidebar-title">Course</h2>
          <button class="icon-btn sidebar-close" id="sidebarClose" type="button" aria-label="Close course menu">${icon('close')}</button>
        </div>
        <div class="sidebar-progress">
          <div class="progress-row">
            <span class="progress-text" id="progressText">${completed.length} of ${lessons.length} complete</span>
            <span class="progress-percent" id="progressPercent">${percent}%</span>
          </div>
          <div class="progress-track" id="progressBar" role="progressbar" aria-label="Course completion" aria-valuemin="0" aria-valuemax="${lessons.length}" aria-valuenow="${completed.length}">
            <span class="progress-fill" id="progressFill" style="width:${percent}%"></span>
          </div>
        </div>
      </div>

      <nav class="sidebar-scroll" aria-label="Lessons">
        ${moduleHtml}
      </nav>

      <div class="sidebar-foot">
        <button class="reset-btn" id="resetProgressBtn" type="button">${icon('reset')}<span>Reset progress</span></button>
        <a class="case-teaser" href="#${caseStudy.route.slice(1)}">
          <span class="case-teaser-icon" aria-hidden="true">${icon('arrowUpRight')}</span>
          <span class="case-teaser-copy">
            <span class="eyebrow eyebrow-tight">Interview case</span>
            <span class="case-teaser-title">Hospital booking platform</span>
            <span class="case-teaser-meta">Schema, scaling and trade-offs · next phase</span>
          </span>
        </a>
      </div>
    </aside>`;
}

function updateSidebar() {
  if (!state.els) return;
  const sidebar = state.els.sidebar;
  const completedSet = new Set(state.progress.completed);
  const count = completedSet.size;
  const percent = Math.round((count / lessons.length) * 100);

  const progressText = sidebar.querySelector('#progressText');
  const progressPercent = sidebar.querySelector('#progressPercent');
  const progressBar = sidebar.querySelector('#progressBar');
  const progressFill = sidebar.querySelector('#progressFill');
  if (progressText) progressText.textContent = `${count} of ${lessons.length} complete`;
  if (progressPercent) progressPercent.textContent = `${percent}%`;
  if (progressBar) progressBar.setAttribute('aria-valuenow', String(count));
  if (progressFill) progressFill.style.width = `${percent}%`;

  sidebar.querySelectorAll('[data-module-count]').forEach((span) => {
    const mod = modules.find((item) => item.id === span.dataset.moduleCount);
    if (!mod) return;
    const done = mod.lessons.filter((id) => completedSet.has(id)).length;
    span.textContent = `${done}/${mod.lessons.length}`;
  });

  sidebar.querySelectorAll('.side-lesson').forEach((link) => {
    const id = link.dataset.lessonLink;
    const done = completedSet.has(id);
    const active = id === state.currentLessonId;
    link.classList.toggle('is-done', done);
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
    const status = link.querySelector('[data-side-status]');
    const check = link.querySelector('.side-check');
    if (status) status.textContent = done ? ' (completed)' : '';
    if (check) check.innerHTML = done ? icon('check') : '';
  });
}

// ── Lesson view template ────────────────────────────────────────────────────
function stripButtonsTemplate(lesson, stepIndex) {
  return lesson.steps.map((step, i) => {
    const current = i === stepIndex;
    const done = i < stepIndex;
    return `
      <li>
        <button class="strip-step${current ? ' is-current' : ''}${done ? ' is-done' : ''}" type="button" data-step="${i}" aria-label="Step ${i + 1}: ${escapeHtml(step.title)}"${current ? ' aria-current="step"' : ''}>
          <span class="strip-num" aria-hidden="true">${i + 1}</span>
          <span class="strip-short">${escapeHtml(step.short)}</span>
        </button>
      </li>`;
  }).join('');
}

function courseTemplate(lesson, stepIndex) {
  const mod = moduleForLesson(lesson.id);
  const modulePos = mod.lessons.indexOf(lesson.id) + 1;
  const globalIndex = lessonIndex(lesson.id);
  const prevLesson = globalIndex > 0 ? lessons[globalIndex - 1] : null;
  const nextLesson = globalIndex < lessons.length - 1 ? lessons[globalIndex + 1] : null;
  const complete = state.progress.completed.includes(lesson.id);
  const isLast = stepIndex === lesson.steps.length - 1;

  const learnList = lesson.learn.map((item) => `<li>${icon('check')}<span>${formatInline(item)}</span></li>`).join('');
  const takeaways = lesson.takeaways.map((item) => `<li>${formatInline(item)}</li>`).join('');

  return `
    <div class="course-layout" id="courseLayout">
      ${sidebarTemplate()}
      <main class="main course-main" id="main" tabindex="-1">
        <article class="lesson-view" id="lessonView">
          <header class="lesson-header">
            <p class="eyebrow lesson-eyebrow">Module ${escapeHtml(mod.id)} · ${escapeHtml(mod.title)} <span class="eyebrow-sep" aria-hidden="true">—</span> Lesson ${modulePos} of ${mod.lessons.length}</p>
            <h1 class="lesson-title">${escapeHtml(lesson.title)}</h1>
            <p class="lesson-sub">${formatInline(lesson.subtitle)}</p>
            <ul class="meta-chips" aria-label="Lesson details">
              <li class="chip">${icon('clock')}<span>${lesson.minutes} min</span></li>
              <li class="chip">${icon('steps')}<span>${lesson.steps.length} steps</span></li>
              <li class="chip">${icon('gauge')}<span>${escapeHtml(lesson.level)}</span></li>
            </ul>
          </header>

          <div class="player-grid">
            <section class="stage-card" id="stageCard" aria-label="Interactive diagram">
              <div class="stage-toolbar">
                <div class="stage-toolbar-left">
                  <span class="eyebrow eyebrow-tight">Diagram</span>
                  <span class="toolbar-sep" aria-hidden="true">·</span>
                  <span class="toolbar-step" id="toolbarStep">Step ${stepIndex + 1} of ${lesson.steps.length}</span>
                </div>
                <div class="stage-toolbar-actions">
                  <button class="tool-btn" id="autoplayBtn" type="button" aria-pressed="false" aria-label="Autoplay steps">
                    <span class="tool-btn-icon" id="autoplayIcon">${icon('play')}</span><span id="autoplayLabel">Play</span>
                  </button>
                  <button class="tool-btn" id="fullscreenBtn" type="button" aria-label="Enter fullscreen diagram">
                    <span class="tool-btn-icon" id="fullscreenIcon">${icon('expand')}</span><span id="fullscreenLabel">Fullscreen</span>
                  </button>
                </div>
              </div>
              <div class="stage-shell" id="stageShell">
                <div class="stage-viewport" id="stageViewport">
                  <div class="stage-frame" id="stageFrame"></div>
                </div>
              </div>
              <div class="step-strip">
                <div class="step-strip-head">
                  <span class="eyebrow eyebrow-tight">In this lesson</span>
                  <span class="step-strip-meta">
                    <span class="stage-swipe-hint" id="stageSwipeHint" aria-hidden="true" hidden>${icon('arrowLeft')}<span>Swipe diagram</span>${icon('arrowRight')}</span>
                    <span class="step-strip-count" id="stripCount">${stepIndex + 1} / ${lesson.steps.length}</span>
                  </span>
                </div>
                <ol class="step-strip-list" id="stepStrip" aria-label="Lesson steps">
                  ${stripButtonsTemplate(lesson, stepIndex)}
                </ol>
              </div>
            </section>

            <aside class="step-panel" id="stepPanel" aria-labelledby="stepTitle">
              <div class="step-panel-main">
                <p class="eyebrow step-eyebrow" id="stepEyebrow">Step ${stepIndex + 1} of ${lesson.steps.length}</p>
                <h2 class="step-title" id="stepTitle" tabindex="-1">${escapeHtml(lesson.steps[stepIndex].title)}</h2>
                <div class="step-body prose" id="stepBody">${formatBlocks(lesson.steps[stepIndex].body)}</div>
                <div class="callout step-callout" id="stepCallout">
                  <span class="callout-label" id="calloutLabel">Trade-off</span>
                  <p id="calloutText">${formatInline(lesson.steps[stepIndex].takeaway)}</p>
                </div>
              </div>
              <div class="step-controls">
                <button class="btn btn-ghost" id="prevBtn" type="button"${stepIndex === 0 ? ' disabled' : ''}>${icon('arrowLeft')}<span>Back</span></button>
                <button class="btn btn-primary" id="nextBtn" type="button" data-action="${isLast ? 'finish' : 'next'}">
                  <span id="nextLabel">${isLast ? 'Finish lesson' : 'Next'}</span>
                  <span class="btn-icon" id="nextIcon">${icon(isLast ? 'arrowDown' : 'arrowRight')}</span>
                </button>
              </div>
              <p class="key-hints"><kbd>←</kbd><kbd>→</kbd> step <span class="hint-sep" aria-hidden="true">·</span> <kbd>/</kbd> search</p>
              <div class="step-learn">
                <h3 class="step-learn-title">You'll learn</h3>
                <ul class="learn-list">${learnList}</ul>
              </div>
            </aside>
          </div>

          <section class="takeaways card" id="takeaways" aria-labelledby="takeawaysTitle">
            <div class="section-heading">
              <span class="eyebrow">Keep these</span>
              <h2 id="takeawaysTitle" tabindex="-1">Key takeaways</h2>
            </div>
            <ol class="takeaways-list">${takeaways}</ol>
          </section>

          <section class="quiz card" aria-labelledby="quizTitle">
            <div class="section-heading">
              <span class="eyebrow">One question</span>
              <h2 id="quizTitle">Check yourself</h2>
            </div>
            <p class="quiz-question">${formatInline(lesson.quiz.question)}</p>
            <details class="quiz-details">
              <summary><span>Show model answer</span><span class="quiz-chevron" aria-hidden="true">${icon('chevronDown')}</span></summary>
              <div class="quiz-answer prose">${formatBlocks(lesson.quiz.answer)}</div>
            </details>
          </section>

          <section class="completion" id="completion" aria-label="Lesson completion">
            <div class="completion-main">
              <button class="btn btn-complete${complete ? ' is-complete' : ''}" id="completeBtn" type="button" aria-pressed="${complete}">
                <span class="complete-check" aria-hidden="true">${icon('check')}</span>
                <span id="completeLabel">${complete ? 'Lesson complete' : 'Mark lesson complete'}</span>
              </button>
              <p class="completion-status" id="completeStatus"></p>
            </div>
            <div class="completion-nav">
              ${prevLesson ? `<a class="prev-lesson" href="#/course/${prevLesson.id}">${icon('arrowLeft')}<span>Previous: ${escapeHtml(prevLesson.title)}</span></a>` : '<span class="prev-lesson is-empty" aria-hidden="true"></span>'}
              ${nextLesson ? `
                <a class="next-lesson" href="#/course/${nextLesson.id}">
                  <span class="next-lesson-copy">
                    <span class="eyebrow eyebrow-tight">Next lesson</span>
                    <span class="next-lesson-title">${escapeHtml(nextLesson.title)}</span>
                  </span>
                  <span class="next-lesson-arrow" aria-hidden="true">${icon('arrowRight')}</span>
                </a>` : `
                <div class="final-prompt" id="finalPrompt"${complete ? '' : ' hidden'}>
                  <span class="callout-label">Course complete</span>
                  <p>You reached the end of the eight lessons. Try the hospital booking case next. <a href="#/case/hospital-booking">Open the interview case →</a></p>
                </div>`}
            </div>
          </section>
        </article>
      </main>
    </div>`;
}

function collectLessonEls() {
  const byId = (id) => document.getElementById(id);
  return {
    layout: byId('courseLayout'),
    sidebar: byId('courseSidebar'),
    main: byId('main'),
    lessonView: byId('lessonView'),
    stageCard: byId('stageCard'),
    stageShell: byId('stageShell'),
    stageViewport: byId('stageViewport'),
    stageFrame: byId('stageFrame'),
    swipeHint: byId('stageSwipeHint'),
    stepStrip: byId('stepStrip'),
    stripCount: byId('stripCount'),
    toolbarStep: byId('toolbarStep'),
    autoplayBtn: byId('autoplayBtn'),
    autoplayIcon: byId('autoplayIcon'),
    autoplayLabel: byId('autoplayLabel'),
    fullscreenBtn: byId('fullscreenBtn'),
    fullscreenIcon: byId('fullscreenIcon'),
    fullscreenLabel: byId('fullscreenLabel'),
    stepEyebrow: byId('stepEyebrow'),
    stepTitle: byId('stepTitle'),
    stepBody: byId('stepBody'),
    stepCallout: byId('stepCallout'),
    calloutLabel: byId('calloutLabel'),
    calloutText: byId('calloutText'),
    prevBtn: byId('prevBtn'),
    nextBtn: byId('nextBtn'),
    nextLabel: byId('nextLabel'),
    nextIcon: byId('nextIcon'),
    completeBtn: byId('completeBtn'),
    completeLabel: byId('completeLabel'),
    completeStatus: byId('completeStatus'),
    finalPrompt: byId('finalPrompt'),
    sidebarClose: byId('sidebarClose'),
    sidebarBackdrop: byId('sidebarBackdrop'),
    resetProgressBtn: byId('resetProgressBtn'),
  };
}

function mountCourse(lessonId, stepIndex) {
  disposeLesson();
  const lesson = lessonById.get(lessonId);
  if (!lesson) return;
  const safeStep = clamp(stepIndex, 0, lesson.steps.length - 1);

  state.currentLessonId = lessonId;
  state.currentStep = safeStep;
  state.autoplay.playing = false;
  state.autoplay.timer = null;

  ui.app.innerHTML = courseTemplate(lesson, safeStep);
  state.els = collectLessonEls();

  bindLessonEvents();

  state.diagram = createDiagram(state.els.stageFrame, lesson.diagram, {
    reducedMotion: prefersReducedMotion,
    steps: lesson.steps,
  });

  applyStep(safeStep, { updateUrl: false, announce: false });
  updateCompletionUI({ announceChange: false });
  updateAutoplayButton();
  updateFullscreenButton();
  document.title = `${lesson.title} · Scale Studio`;
}

function disposeLesson() {
  stopAutoplay(false);
  if (state.pseudoFullscreen) exitPseudoFullscreen();
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
  if (state.diagram) {
    state.diagram.destroy();
    state.diagram = null;
  }
  if (state.drawerOpen) closeDrawer({ restoreFocus: false });
  state.els = null;
  state.currentLessonId = null;
  state.currentStep = 0;
  state.stageHintDismissed = false;
  state.stageProgrammaticScroll = false;
  document.body.classList.remove('no-scroll', 'fullscreen-open');
}

// ── Stage paging on narrow screens ───────────────────────────────────────────
// Below 768px the stage becomes a horizontal scroller with a readable, 720px-wide
// SVG. We centre the focused nodes for the current step, then let the reader pan.
function stageIsScrollable() {
  const viewport = state.els && state.els.stageViewport;
  return Boolean(viewport && viewport.scrollWidth > viewport.clientWidth + 4);
}

function updateStageHint() {
  if (!state.els) return;
  const { stageShell, swipeHint, stageViewport } = state.els;
  const scrollable = stageIsScrollable();
  const maxScroll = Math.max(0, stageViewport.scrollWidth - stageViewport.clientWidth);
  const atEnd = scrollable && stageViewport.scrollLeft >= maxScroll - 2;
  const showHint = scrollable && !state.stageHintDismissed;

  stageShell.classList.toggle('is-scrollable', scrollable);
  stageShell.classList.toggle('is-hint-dismissed', !scrollable || state.stageHintDismissed);
  stageShell.classList.toggle('is-at-end', atEnd);
  swipeHint.hidden = !showHint;
}

function centerStageOnFocus(stepIndex, { resetHint = false } = {}) {
  if (!state.els) return;
  if (resetHint) state.stageHintDismissed = false;
  const { stageFrame, stageViewport } = state.els;
  const svg = stageFrame.querySelector('svg');
  const lesson = lessonById.get(state.currentLessonId);
  if (!svg || !lesson) {
    updateStageHint();
    return;
  }

  if (!stageIsScrollable()) {
    if (stageViewport.scrollLeft !== 0) stageViewport.scrollLeft = 0;
    updateStageHint();
    return;
  }

  const step = lesson.steps[clamp(stepIndex, 0, lesson.steps.length - 1)];
  const viewBox = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width
    ? svg.viewBox.baseVal
    : { x: 0, y: 0, width: 1000, height: 580 };
  const scale = svg.getBoundingClientRect().width / viewBox.width;
  if (!(scale > 0)) {
    updateStageHint();
    return;
  }

  const nodes = new Map((lesson.diagram.nodes || []).map((node) => [node.id, {
    x: node.x,
    y: node.y,
    w: node.w ?? 150,
    h: node.h ?? 66,
  }]));
  const focused = (step.focus || []).map((id) => nodes.get(id)).filter(Boolean);
  let minX = viewBox.x;
  let maxX = viewBox.x + viewBox.width;
  if (focused.length) {
    minX = Math.min(...focused.map((node) => node.x));
    maxX = Math.max(...focused.map((node) => node.x + node.w));
  }

  const visibleUnits = stageViewport.clientWidth / scale;
  const padding = 24;
  let viewLeft;
  if (maxX - minX + padding * 2 <= visibleUnits) {
    viewLeft = (minX + maxX) / 2 - visibleUnits / 2;
  } else {
    // When the focused set is wider than the viewport, start at its left edge so
    // the reader sees where the flow begins and can swipe for the rest.
    viewLeft = minX - padding;
  }
  viewLeft = clamp(viewLeft, viewBox.x, viewBox.x + viewBox.width - visibleUnits);
  const maxScroll = Math.max(0, stageViewport.scrollWidth - stageViewport.clientWidth);
  const target = clamp(viewLeft * scale, 0, maxScroll);

  state.stageProgrammaticScroll = true;
  stageViewport.scrollLeft = target;
  window.requestAnimationFrame(() => {
    state.stageProgrammaticScroll = false;
  });
  updateStageHint();
}

// ── Step UI + navigation ────────────────────────────────────────────────────
function applyStep(stepIndex, { updateUrl = true, announce: shouldAnnounce = true, manual = false } = {}) {
  if (!state.els) return;
  const lesson = lessonById.get(state.currentLessonId);
  if (!lesson) return;
  if (manual && state.autoplay.playing) stopAutoplay();
  const index = clamp(stepIndex, 0, lesson.steps.length - 1);
  const step = lesson.steps[index];
  const els = state.els;
  const isLast = index === lesson.steps.length - 1;

  state.currentStep = index;
  if (updateUrl) {
    window.history.replaceState(null, '', courseHash(lesson.id, index + 1));
  }

  els.stepEyebrow.textContent = `Step ${index + 1} of ${lesson.steps.length}`;
  els.stepTitle.textContent = step.title;
  els.stepBody.innerHTML = formatBlocks(step.body);
  els.calloutLabel.textContent = step.callout === 'Remember' ? 'Remember' : 'Trade-off';
  els.calloutText.innerHTML = formatInline(step.takeaway);
  els.stepCallout.dataset.kind = step.callout === 'Remember' ? 'remember' : 'tradeoff';

  els.prevBtn.disabled = index === 0;
  els.nextBtn.dataset.action = isLast ? 'finish' : 'next';
  els.nextBtn.setAttribute('aria-label', isLast ? 'Finish lesson and go to key takeaways' : 'Next step');
  els.nextLabel.textContent = isLast ? 'Finish lesson' : 'Next';
  els.nextIcon.innerHTML = icon(isLast ? 'arrowDown' : 'arrowRight');
  els.nextBtn.classList.toggle('is-finish', isLast);

  els.stepStrip.querySelectorAll('.strip-step').forEach((button, i) => {
    const current = i === index;
    const done = i < index;
    button.classList.toggle('is-current', current);
    button.classList.toggle('is-done', done);
    if (current) button.setAttribute('aria-current', 'step');
    else button.removeAttribute('aria-current');
  });
  els.stripCount.textContent = `${index + 1} / ${lesson.steps.length}`;
  els.toolbarStep.textContent = `Step ${index + 1} of ${lesson.steps.length}`;

  // Keep the current strip button in view horizontally, without touching page scroll.
  const currentButton = els.stepStrip.querySelector('.strip-step.is-current');
  if (currentButton) {
    const listRect = els.stepStrip.getBoundingClientRect();
    const buttonRect = currentButton.getBoundingClientRect();
    if (buttonRect.left < listRect.left) {
      els.stepStrip.scrollLeft -= listRect.left - buttonRect.left + 10;
    } else if (buttonRect.right > listRect.right) {
      els.stepStrip.scrollLeft += buttonRect.right - listRect.right + 10;
    }
  }

  if (state.diagram) state.diagram.setStep(index);
  rememberVisit(lesson.id, index);
  centerStageOnFocus(index, { resetHint: true });

  if (shouldAnnounce) {
    const spokenTakeaway = String(step.takeaway || '').replace(/\*\*|`/g, '');
    announce(
      `Step ${index + 1} of ${lesson.steps.length}: ${step.title}. `
      + `${step.callout === 'Remember' ? 'Remember' : 'Trade-off'}: ${spokenTakeaway}`,
    );
  }

  if (state.autoplay.playing) {
    if (isLast) {
      stopAutoplay(false);
    } else {
      scheduleAutoplay();
    }
  }
}

function handleNext() {
  if (!state.els) return;
  const lesson = lessonById.get(state.currentLessonId);
  if (!lesson) return;
  // Next and ArrowRight are manual navigation: they always win over autoplay.
  if (state.autoplay.playing) stopAutoplay();
  if (state.currentStep < lesson.steps.length - 1) {
    applyStep(state.currentStep + 1, { updateUrl: true, announce: true });
  } else {
    scrollToTakeaways();
  }
}

function scrollToTakeaways() {
  const target = document.getElementById('takeaways');
  const heading = document.getElementById('takeawaysTitle');
  if (target) {
    target.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'start',
    });
  }
  if (heading) heading.focus({ preventScroll: true });
}

// ── Autoplay ────────────────────────────────────────────────────────────────
function updateAutoplayButton() {
  if (!state.els) return;
  const playing = state.autoplay.playing;
  const els = state.els;
  els.autoplayBtn.setAttribute('aria-pressed', String(playing));
  els.autoplayBtn.setAttribute('aria-label', playing ? 'Pause autoplay' : 'Autoplay steps');
  els.autoplayBtn.setAttribute('title', playing ? 'Pause autoplay' : 'Play steps automatically every 5 seconds');
  els.autoplayIcon.innerHTML = icon(playing ? 'pause' : 'play');
  els.autoplayLabel.textContent = playing ? 'Pause' : 'Play';
}

function scheduleAutoplay() {
  if (state.autoplay.timer) window.clearTimeout(state.autoplay.timer);
  state.autoplay.timer = window.setTimeout(() => {
    state.autoplay.timer = null;
    if (!state.autoplay.playing || !state.els) return;
    const lesson = lessonById.get(state.currentLessonId);
    if (!lesson) return;
    if (state.currentStep < lesson.steps.length - 1) {
      applyStep(state.currentStep + 1, { updateUrl: true, announce: true });
    } else {
      stopAutoplay();
    }
  }, AUTOPLAY_MS);
}

function stopAutoplay(updateButton = true) {
  if (state.autoplay.timer) {
    window.clearTimeout(state.autoplay.timer);
    state.autoplay.timer = null;
  }
  state.autoplay.playing = false;
  if (updateButton) updateAutoplayButton();
}

function toggleAutoplay() {
  if (!state.els) return;
  const lesson = lessonById.get(state.currentLessonId);
  if (!lesson) return;
  if (state.autoplay.playing) {
    stopAutoplay();
    announce('Autoplay paused.');
    return;
  }
  if (state.currentStep >= lesson.steps.length - 1) {
    applyStep(0, { updateUrl: true, announce: true });
  }
  state.autoplay.playing = true;
  updateAutoplayButton();
  scheduleAutoplay();
  announce('Autoplay on. Advancing every 5 seconds.');
}

// ── Completion + reset ──────────────────────────────────────────────────────
function updateCompletionUI({ announceChange = false } = {}) {
  if (!state.els) return;
  const lesson = lessonById.get(state.currentLessonId);
  if (!lesson) return;
  const els = state.els;
  const complete = state.progress.completed.includes(lesson.id);

  els.completeBtn.setAttribute('aria-pressed', String(complete));
  els.completeBtn.classList.toggle('is-complete', complete);
  els.completeLabel.textContent = complete ? 'Lesson complete' : 'Mark lesson complete';
  els.completeStatus.textContent = complete
    ? 'Completed — saved on this device.'
    : 'Finished the steps? Mark the lesson complete to update your progress.';
  if (els.finalPrompt) els.finalPrompt.hidden = !complete;

  updateSidebar();

  if (announceChange) {
    announce(complete ? 'Lesson marked complete.' : 'Lesson marked as not complete.');
  }
}

function toggleComplete() {
  if (!state.els) return;
  const lesson = lessonById.get(state.currentLessonId);
  if (!lesson) return;
  const completed = state.progress.completed;
  const index = completed.indexOf(lesson.id);
  if (index >= 0) completed.splice(index, 1);
  else completed.push(lesson.id);
  saveProgress();
  updateCompletionUI({ announceChange: true });
}

function resetProgress() {
  const confirmed = window.confirm('Reset all lesson progress on this device? Your theme choice is kept.');
  if (!confirmed) return;
  state.progress = emptyProgress();
  try {
    window.localStorage.removeItem(STORAGE_KEYS.progress);
  } catch {
    // Ignore storage failures; in-memory state is already reset.
  }
  updateSidebar();
  updateCompletionUI({ announceChange: false });
  announce('Progress reset.');
}

// ── Drawer (mobile sidebar) ─────────────────────────────────────────────────
function focusableIn(container) {
  const selector = 'a[href], button:not([disabled]), input:not([disabled]), summary, [tabindex]';
  // Result options are programmatically managed (tabindex="-1") and must never
  // become tab stops inside the modal focus trap.
  return [...container.querySelectorAll(selector)].filter((el) => el.getClientRects().length > 0 && el.tabIndex >= 0);
}

function trapFocus(event, container) {
  if (event.key !== 'Tab') return;
  const items = focusableIn(container);
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (event.shiftKey) {
    if (active === first || !container.contains(active)) {
      event.preventDefault();
      last.focus();
    }
  } else if (active === last || !container.contains(active)) {
    event.preventDefault();
    first.focus();
  }
}

function openDrawer() {
  if (state.drawerOpen || !state.els || state.route.name !== 'course') return;
  if (window.innerWidth >= DESKTOP_BREAKPOINT) return;
  if (state.searchOpen) closeSearch({ restoreFocus: false });
  state.drawerOpen = true;
  state.drawerReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : ui.menuBtn;
  state.els.layout.classList.add('drawer-open');
  document.body.classList.add('drawer-open', 'no-scroll');
  state.els.sidebarBackdrop.hidden = false;
  ui.menuBtn.setAttribute('aria-expanded', 'true');
  state.els.sidebarClose.focus({ preventScroll: true });
}

function closeDrawer({ restoreFocus = true } = {}) {
  if (!state.drawerOpen) return;
  state.drawerOpen = false;
  if (state.els) {
    state.els.layout.classList.remove('drawer-open');
    state.els.sidebarBackdrop.hidden = true;
  }
  document.body.classList.remove('drawer-open', 'no-scroll');
  ui.menuBtn.setAttribute('aria-expanded', 'false');
  if (restoreFocus) {
    const target = state.drawerReturnFocus;
    if (target && target.isConnected && !target.hidden) target.focus({ preventScroll: true });
    else if (!ui.menuBtn.hidden) ui.menuBtn.focus({ preventScroll: true });
  }
  state.drawerReturnFocus = null;
}

// ── Fullscreen ──────────────────────────────────────────────────────────────
function updateFullscreenButton() {
  if (!state.els) return;
  const active = Boolean(document.fullscreenElement) || state.pseudoFullscreen;
  state.els.fullscreenBtn.setAttribute('aria-label', active ? 'Exit fullscreen' : 'Enter fullscreen diagram');
  state.els.fullscreenBtn.setAttribute('title', active ? 'Exit fullscreen' : 'Fullscreen diagram');
  state.els.fullscreenIcon.innerHTML = icon(active ? 'collapse' : 'expand');
  state.els.fullscreenLabel.textContent = active ? 'Exit' : 'Fullscreen';
}

function enterPseudoFullscreen(card) {
  state.pseudoFullscreen = true;
  state.fullscreenCard = card;
  card.classList.add('is-pseudo-fullscreen');
  document.body.classList.add('fullscreen-open', 'no-scroll');
  updateFullscreenButton();
}

function exitPseudoFullscreen() {
  const card = state.fullscreenCard || (state.els && state.els.stageCard);
  if (card) card.classList.remove('is-pseudo-fullscreen');
  state.pseudoFullscreen = false;
  state.fullscreenCard = null;
  document.body.classList.remove('fullscreen-open', 'no-scroll');
  updateFullscreenButton();
  if (state.els && state.currentLessonId) centerStageOnFocus(state.currentStep, { resetHint: false });
}

async function toggleFullscreen() {
  if (!state.els) return;
  const card = state.els.stageCard;
  if (state.pseudoFullscreen) {
    exitPseudoFullscreen();
    return;
  }
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch {
      // Nothing else to do; the browser will keep or drop fullscreen itself.
    }
    return;
  }
  try {
    if (typeof card.requestFullscreen === 'function') {
      await card.requestFullscreen();
    } else {
      enterPseudoFullscreen(card);
    }
  } catch {
    enterPseudoFullscreen(card);
  }
}

// ── Search index, scoring and overlay ──────────────────────────────────────
function buildSearchIndex() {
  const index = [];
  lessons.forEach((lesson, order) => {
    const mod = moduleForLesson(lesson.id);
    const lessonText = [
      lesson.title,
      lesson.subtitle,
      mod.title,
      lesson.level,
      ...lesson.learn,
      ...lesson.takeaways,
      lesson.quiz.question,
      lesson.quiz.answer,
    ].join(' ');
    index.push({
      type: 'step',
      badge: 'Lesson',
      title: lesson.title,
      context: `Module ${mod.id} · ${mod.title} · ${lesson.minutes} min`,
      href: `#/course/${lesson.id}`,
      haystack: lessonText.toLowerCase(),
      order,
    });
    lesson.steps.forEach((step, stepIndex) => {
      const stepText = [
        step.title,
        step.short,
        step.body,
        step.takeaway,
        lesson.title,
        mod.title,
        step.callout || '',
      ].join(' ');
      index.push({
        type: 'step-item',
        badge: 'Step',
        title: step.title,
        context: `${lesson.title} · Step ${stepIndex + 1} of ${lesson.steps.length}`,
        href: `#/course/${lesson.id}/${stepIndex + 1}`,
        haystack: stepText.toLowerCase(),
        order,
        stepIndex,
      });
    });
  });

  // Normalise lesson entries to a distinct type while keeping one flat list.
  return index.map((item) => ({
    ...item,
    type: item.badge === 'Lesson' ? 'lesson' : 'step',
    typeRank: item.badge === 'Lesson' ? 0 : 1,
  }));
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let position = 0;
  while (count < 5) {
    const found = haystack.indexOf(needle, position);
    if (found === -1) break;
    count += 1;
    position = found + needle.length;
  }
  return count;
}

function runSearch(rawQuery) {
  const query = rawQuery.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!query) {
    const suggested = state.searchIndex
      .filter((item) => item.type === 'lesson')
      .map((item) => ({ ...item, score: 0 }));
    return {
      groups: [{ key: 'suggested', label: 'Suggested lessons', items: suggested }],
      flat: suggested,
      emptyQuery: true,
    };
  }

  const tokens = query.split(' ').filter(Boolean);
  const scored = [];
  for (const item of state.searchIndex) {
    if (!tokens.every((token) => item.haystack.includes(token))) continue;
    const title = item.title.toLowerCase();
    const context = item.context.toLowerCase();
    let score = 0;
    if (title === query) score += 140;
    else if (title.includes(query)) score += 75;
    else if (context.includes(query)) score += 40;
    for (const token of tokens) {
      if (title.includes(token)) score += 32;
      if (context.includes(token)) score += 9;
      score += Math.min(4, countOccurrences(item.haystack, token)) * 2;
    }
    if (item.type === 'lesson') score += 4;
    scored.push({ ...item, score });
  }

  scored.sort((a, b) => b.score - a.score || a.typeRank - b.typeRank || a.order - b.order || (a.stepIndex ?? 0) - (b.stepIndex ?? 0));

  const groups = [
    { key: 'lesson', label: 'Lessons', items: scored.filter((item) => item.type === 'lesson').slice(0, 5) },
    { key: 'step', label: 'Steps', items: scored.filter((item) => item.type === 'step').slice(0, 12) },
  ].filter((group) => group.items.length);

  // Put the strongest group first so Enter opens the best match, then keep types grouped.
  groups.sort((a, b) => Math.max(...b.items.map((i) => i.score)) - Math.max(...a.items.map((i) => i.score)));

  return { groups, flat: groups.flatMap((group) => group.items), emptyQuery: false };
}

function setSearchActive(index, { scroll = true } = {}) {
  const total = state.searchResults.length;
  if (total === 0) {
    state.searchActive = -1;
    ui.searchInput.setAttribute('aria-activedescendant', '');
    return;
  }
  state.searchActive = clamp(index, 0, total - 1);
  const buttons = ui.searchResults.querySelectorAll('.search-result');
  buttons.forEach((button, i) => {
    const active = i === state.searchActive;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-selected', String(active));
  });
  const activeButton = buttons[state.searchActive];
  if (activeButton) {
    ui.searchInput.setAttribute('aria-activedescendant', activeButton.id);
    if (scroll) {
      const box = ui.searchResults;
      const top = activeButton.offsetTop;
      const bottom = top + activeButton.offsetHeight;
      if (top < box.scrollTop) box.scrollTop = top - 8;
      else if (bottom > box.scrollTop + box.clientHeight) box.scrollTop = bottom - box.clientHeight + 8;
    }
  }
}

function makeSearchResultButton(result, flatIndex) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'search-result';
  button.id = `search-option-${flatIndex}`;
  button.dataset.index = String(flatIndex);
  button.setAttribute('role', 'option');
  button.setAttribute('aria-selected', 'false');
  button.tabIndex = -1;

  const badge = document.createElement('span');
  badge.className = `search-badge search-badge-${result.type}`;
  badge.textContent = result.badge;

  const copy = document.createElement('span');
  copy.className = 'search-result-copy';
  const title = document.createElement('span');
  title.className = 'search-result-title';
  title.textContent = result.title;
  const context = document.createElement('span');
  context.className = 'search-result-context';
  context.textContent = result.context;
  copy.append(title, context);

  const arrow = document.createElement('span');
  arrow.className = 'search-result-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.innerHTML = icon('arrowUpRight');

  button.append(badge, copy, arrow);
  button.addEventListener('mousemove', () => {
    if (state.searchActive !== flatIndex) setSearchActive(flatIndex, { scroll: false });
  });
  button.addEventListener('click', () => chooseSearchResult(result));
  return button;
}

function renderSearchResults(rawQuery = '') {
  const { groups, flat } = runSearch(rawQuery);
  state.searchGroups = groups;
  state.searchResults = flat;
  state.searchActive = -1;

  ui.searchResults.replaceChildren();

  if (flat.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'search-empty';
    const mark = document.createElement('span');
    mark.className = 'search-empty-mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML = icon('search');
    const heading = document.createElement('h3');
    heading.textContent = 'No matches';
    const body = document.createElement('p');
    body.textContent = `Nothing in the eight lessons matched “${rawQuery.trim()}”. Try a term like outbox, stampede, quorum or shard key.`;
    empty.append(mark, heading, body);
    ui.searchResults.append(empty);
    ui.searchCount.textContent = 'No results';
    ui.searchInput.setAttribute('aria-activedescendant', '');
    return;
  }

  let flatIndex = 0;
  for (const group of groups) {
    const section = document.createElement('div');
    section.className = 'search-group';
    section.setAttribute('role', 'group');
    const headingId = `search-group-${group.key}`;
    section.setAttribute('aria-labelledby', headingId);

    const heading = document.createElement('div');
    heading.className = 'search-group-label';
    heading.id = headingId;
    heading.setAttribute('role', 'presentation');
    heading.textContent = group.label;
    section.append(heading);

    for (const item of group.items) {
      const index = flatIndex;
      section.append(makeSearchResultButton(item, index));
      flatIndex += 1;
    }
    ui.searchResults.append(section);
  }

  if (rawQuery.trim() === '') {
    ui.searchCount.textContent = `${lessons.length} lessons to explore`;
  } else {
    const lessonHits = flat.filter((item) => item.type === 'lesson').length;
    const stepHits = flat.length - lessonHits;
    const parts = [];
    if (lessonHits) parts.push(plural(lessonHits, 'lesson'));
    if (stepHits) parts.push(plural(stepHits, 'step'));
    ui.searchCount.textContent = `${flat.length} ${flat.length === 1 ? 'result' : 'results'} · ${parts.join(' · ')}`;
  }
  setSearchActive(0, { scroll: false });
}

function chooseSearchResult(result) {
  if (!result) return;
  closeSearch({ restoreFocus: false });
  navigateTo(result.href);
}

function openSearch() {
  if (state.searchOpen) return;
  if (state.drawerOpen) closeDrawer({ restoreFocus: false });
  const active = document.activeElement;
  state.searchReturnFocus = active instanceof HTMLElement && active !== document.body ? active : ui.searchBtn;
  state.searchOpen = true;
  ui.searchOverlay.hidden = false;
  ui.searchBtn.setAttribute('aria-expanded', 'true');
  document.body.classList.add('no-scroll', 'search-open');
  ui.searchInput.value = '';
  renderSearchResults('');
  ui.searchInput.focus({ preventScroll: true });
}

function closeSearch({ restoreFocus = true } = {}) {
  if (!state.searchOpen) return;
  state.searchOpen = false;
  ui.searchOverlay.hidden = true;
  ui.searchBtn.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('no-scroll', 'search-open');
  ui.searchInput.setAttribute('aria-activedescendant', '');
  if (restoreFocus) {
    const target = state.searchReturnFocus;
    if (target && target.isConnected && !target.hidden) target.focus({ preventScroll: true });
    else ui.searchBtn.focus({ preventScroll: true });
  }
  state.searchReturnFocus = null;
}

// ── Standalone pages (case placeholder + not found) ─────────────────────────
function renderCase() {
  ui.app.innerHTML = `
    <main class="main standalone-main" id="main" tabindex="-1">
      <div class="standalone-wrap case-wrap">
        <header class="case-hero">
          <p class="eyebrow">${escapeHtml(caseStudy.eyebrow)}</p>
          <h1 class="case-title">${escapeHtml(caseStudy.title)}</h1>
          <p class="case-lede">A multi-tenant appointment system for hospitals and clinics: build it up from one table, then keep it correct while it grows.</p>
        </header>

        <div class="case-layout">
          <article class="card case-card">
            <span class="pill pill-accent">Next phase</span>
            <h2>This case opens in the next build</h2>
            <p>The eight lessons already give you the ladder. The case will put one product through it: a schema for hospitals, doctors, schedules and appointments; indexes for the booking query; the read and write path as load grows; and a trade-off card for each decision.</p>
            <p class="case-small">The case is not part of search or progress yet.</p>
            <a class="btn btn-primary" href="#/">${icon('arrowLeft')}<span>Back to the course</span></a>
          </article>

          <aside class="card case-plan-card" aria-labelledby="casePlanTitle">
            <h2 id="casePlanTitle">What it will cover</h2>
            <ol class="case-plan">
              <li><span class="case-plan-num">01</span><div><strong>Schema</strong><span>Tenants, doctors, schedules, slots and bookings under real constraints.</span></div></li>
              <li><span class="case-plan-num">02</span><div><strong>Query path</strong><span>The booking lookup, composite indexes and the N+1 traps around it.</span></div></li>
              <li><span class="case-plan-num">03</span><div><strong>Scale</strong><span>Caching, replicas, async reminders and where sharding starts to pay.</span></div></li>
              <li><span class="case-plan-num">04</span><div><strong>Trade-offs</strong><span>Short answers to “what breaks next?” with the cost named.</span></div></li>
            </ol>
          </aside>
        </div>
      </div>
    </main>`;
}

function renderNotFound(route) {
  const rawPath = route.path ? String(route.path) : '#/';
  ui.app.innerHTML = `
    <main class="main standalone-main" id="main" tabindex="-1">
      <div class="standalone-wrap notfound-wrap">
        <section class="card notfound-card">
          <span class="pill">404</span>
          <p class="eyebrow">Off the map</p>
          <h1>Page not found</h1>
          <p class="notfound-text">There is no lesson or page at <code>${escapeHtml(rawPath)}</code>. The address may be mistyped, or the lesson id may belong to a different course.</p>
          <div class="notfound-actions">
            <a class="btn btn-primary" href="#/">${icon('arrowLeft')}<span>Back to the course</span></a>
            <button class="btn btn-ghost" type="button" id="notfoundSearchBtn">${icon('search')}<span>Search lessons</span></button>
          </div>
        </section>
      </div>
    </main>`;
  const button = document.getElementById('notfoundSearchBtn');
  if (button) button.addEventListener('click', openSearch);
}

// ── Event wiring ────────────────────────────────────────────────────────────
function bindLessonEvents() {
  const els = state.els;
  if (!els) return;

  els.prevBtn.addEventListener('click', () => {
    if (state.currentStep > 0) applyStep(state.currentStep - 1, { updateUrl: true, announce: true, manual: true });
  });
  els.nextBtn.addEventListener('click', handleNext);

  els.stepStrip.addEventListener('click', (event) => {
    const button = event.target instanceof Element ? event.target.closest('.strip-step') : null;
    if (!button) return;
    const index = Number(button.dataset.step);
    if (!Number.isInteger(index) || index === state.currentStep) return;
    applyStep(index, { updateUrl: true, announce: true, manual: true });
  });

  els.autoplayBtn.addEventListener('click', toggleAutoplay);
  els.fullscreenBtn.addEventListener('click', () => {
    toggleFullscreen();
  });
  els.completeBtn.addEventListener('click', toggleComplete);

  // On narrow screens the stage scrolls sideways. The first manual pan dismisses
  // the "Swipe diagram" hint; our own focus-centring scroll is ignored.
  els.stageViewport.addEventListener('scroll', () => {
    if (state.stageProgrammaticScroll || !state.els) return;
    if (stageIsScrollable() && !state.stageHintDismissed) state.stageHintDismissed = true;
    updateStageHint();
  }, { passive: true });

  els.sidebarClose.addEventListener('click', () => closeDrawer());
  els.sidebarBackdrop.addEventListener('click', () => closeDrawer());
  els.resetProgressBtn.addEventListener('click', resetProgress);
}

function onGlobalKeydown(event) {
  // 1. Search overlay owns the keyboard while it is open.
  if (state.searchOpen) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeSearch();
      return;
    }
    if (event.key === 'Tab') {
      trapFocus(event, ui.searchDialog);
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      return;
    }
    if (event.target === ui.searchInput) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setSearchActive(state.searchActive + 1);
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setSearchActive(state.searchActive - 1);
        return;
      }
      if (event.key === 'Enter') {
        event.preventDefault();
        if (state.searchActive >= 0) chooseSearchResult(state.searchResults[state.searchActive]);
        return;
      }
    }
    return;
  }

  // 2. Mobile drawer traps focus and closes on Escape.
  if (state.drawerOpen) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer();
      return;
    }
    if (event.key === 'Tab' && state.els) {
      trapFocus(event, state.els.sidebar);
    }
    return;
  }

  // 3. Escape leaves the CSS fullscreen fallback.
  if (event.key === 'Escape' && state.pseudoFullscreen) {
    event.preventDefault();
    exitPseudoFullscreen();
    return;
  }

  const editable = isEditableTarget(event.target);

  // 4. Search shortcuts work outside text fields, even on standalone pages.
  if (!editable && !event.altKey) {
    const isK = event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey);
    if (isK || (event.key === '/' && !event.metaKey && !event.ctrlKey)) {
      event.preventDefault();
      openSearch();
      return;
    }
  }

  // 5. Step keys: only on the course player, never while typing or with modifiers.
  if (state.route.name !== 'course' || !state.els || editable) return;
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'ArrowLeft') {
    event.preventDefault();
    if (state.currentStep > 0) applyStep(state.currentStep - 1, { updateUrl: true, announce: true, manual: true });
  } else if (event.key === 'ArrowRight') {
    event.preventDefault();
    handleNext();
  }
}

function initTopbar() {
  ui.menuBtn.innerHTML = icon('menu');
  ui.searchBtnIcon.innerHTML = icon('search');
  ui.searchHeadIcon.innerHTML = icon('search');
  ui.searchClose.innerHTML = icon('close');

  const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || '');
  ui.searchKbd.textContent = isMac ? '⌘K' : 'Ctrl K';

  updateThemeButton();
  updateTabs(state.route);
}

function init() {
  if ('scrollRestoration' in window.history) {
    window.history.scrollRestoration = 'manual';
  }

  state.searchIndex = buildSearchIndex();
  initTopbar();

  // Theme
  ui.themeBtn.addEventListener('click', () => {
    setTheme(state.theme === 'dark' ? 'light' : 'dark', true);
  });

  // Search overlay
  ui.searchBtn.setAttribute('aria-expanded', 'false');
  ui.searchBtn.addEventListener('click', openSearch);
  ui.searchBackdrop.addEventListener('click', () => closeSearch());
  ui.searchClose.addEventListener('click', () => closeSearch());
  ui.searchInput.addEventListener('input', () => renderSearchResults(ui.searchInput.value));

  // Mobile drawer
  ui.menuBtn.addEventListener('click', openDrawer);

  // Skip link keeps the hash untouched and moves focus to main.
  ui.skipLink.addEventListener('click', (event) => {
    event.preventDefault();
    const main = document.getElementById('main');
    if (main) main.focus({ preventScroll: false });
  });

  document.addEventListener('keydown', onGlobalKeydown);

  // Native fullscreen changes (Esc, toolbar, element removal).
  document.addEventListener('fullscreenchange', () => {
    updateFullscreenButton();
    if (!document.fullscreenElement && !state.pseudoFullscreen && state.els) {
      centerStageOnFocus(state.currentStep, { resetHint: false });
    }
  });

  // Route changes from links, browser back/forward and manual hash edits.
  window.addEventListener('hashchange', handleRouteChange);

  // Close the drawer past the mobile breakpoint. Resize the stage only when the
  // width or the narrow/wide layout mode actually changes: mobile URL-bar
  // height changes must not re-centre the pan or resurrect a dismissed hint.
  let stageResizeTimer = null;
  let stageResizeWidth = window.innerWidth;
  let stageNarrowLayout = window.matchMedia('(max-width: 767px)').matches;
  window.addEventListener('resize', () => {
    if (state.drawerOpen && window.innerWidth >= DESKTOP_BREAKPOINT) closeDrawer({ restoreFocus: false });
    if (stageResizeTimer) window.clearTimeout(stageResizeTimer);
    stageResizeTimer = window.setTimeout(() => {
      stageResizeTimer = null;
      if (state.route.name !== 'course' || !state.els || state.pseudoFullscreen || document.fullscreenElement) return;
      const width = window.innerWidth;
      const narrow = window.matchMedia('(max-width: 767px)').matches;
      const layoutChanged = narrow !== stageNarrowLayout;
      const widthChanged = width !== stageResizeWidth;
      if (!layoutChanged && !widthChanged) return;
      stageNarrowLayout = narrow;
      stageResizeWidth = width;
      centerStageOnFocus(state.currentStep, { resetHint: layoutChanged });
    }, 90);
  });

  // System theme changes only apply while the visitor has no saved choice.
  const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
  const onSchemeChange = (event) => {
    if (readStoredTheme() === null) setTheme(event.matches ? 'dark' : 'light', false);
  };
  if (typeof darkQuery.addEventListener === 'function') darkQuery.addEventListener('change', onSchemeChange);

  const onMotionChange = (event) => {
    prefersReducedMotion = event.matches;
    document.querySelectorAll('.diagram-svg').forEach((svg) => svg.classList.toggle('is-reduced-motion', prefersReducedMotion));
  };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);

  handleRouteChange();
}

init();
