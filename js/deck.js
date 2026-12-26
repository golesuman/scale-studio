// Scale Studio — compact, reusable animated deck for the interview case.
// Independent from the lesson player: its own step state, Prev/Next/Play, dots,
// per-deck aria-live region and reduced-motion handling. One deck owns one diagram
// instance through createDiagram(); several decks can live on the same page.

import { createDiagram } from './diagram.js';
import { formatBlocks, formatInline } from './format.js';
import { icon } from './icons.js';

export const DECK_AUTOPLAY_MS = 6000;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function createDeck(root, deck, options = {}) {
  if (!root || !deck || !Array.isArray(deck.steps) || deck.steps.length === 0) {
    return { destroy() {}, setStep() {}, get step() { return 0; } };
  }

  const steps = deck.steps;
  const els = {
    count: root.querySelector('[data-deck-count]'),
    eyebrow: root.querySelector('[data-deck-eyebrow]'),
    title: root.querySelector('[data-deck-title]'),
    body: root.querySelector('[data-deck-body]'),
    callout: root.querySelector('[data-deck-callout]'),
    calloutLabel: root.querySelector('[data-deck-callout-label]'),
    takeaway: root.querySelector('[data-deck-takeaway]'),
    prev: root.querySelector('[data-deck-prev]'),
    next: root.querySelector('[data-deck-next]'),
    play: root.querySelector('[data-deck-play]'),
    playIcon: root.querySelector('[data-deck-play-icon]'),
    playLabel: root.querySelector('[data-deck-play-label]'),
    dots: [...root.querySelectorAll('[data-deck-step]')],
    live: root.querySelector('[data-deck-live]'),
    viewport: root.querySelector('[data-deck-viewport]'),
  };

  let index = 0;
  let playing = false;
  let timer = null;
  let destroyed = false;

  const diagram = createDiagram(root.querySelector('[data-deck-frame]'), deck.diagram, {
    steps,
    reducedMotion: Boolean(options.reducedMotion),
  });

  // On narrow screens the diagram keeps a readable 720px width inside a horizontal
  // scroller. Start each step centred on its focused nodes so the story is in view.
  function centerOnFocus(step) {
    const viewport = els.viewport;
    const svg = diagram.element;
    if (!viewport || !svg) return;
    if (viewport.scrollWidth <= viewport.clientWidth + 4) {
      viewport.scrollLeft = 0;
      return;
    }
    const box = svg.viewBox && svg.viewBox.baseVal && svg.viewBox.baseVal.width
      ? svg.viewBox.baseVal
      : { x: 0, y: 0, width: 1000, height: 580 };
    const scale = svg.getBoundingClientRect().width / box.width;
    if (!(scale > 0)) return;
    const nodes = new Map((deck.diagram.nodes || []).map((node) => [node.id, node]));
    const focused = (step.focus || []).map((id) => nodes.get(id)).filter(Boolean);
    let minX = box.x;
    let maxX = box.x + box.width;
    if (focused.length) {
      minX = Math.min(...focused.map((node) => node.x));
      maxX = Math.max(...focused.map((node) => node.x + (node.w ?? 150)));
    }
    const visibleUnits = viewport.clientWidth / scale;
    const span = maxX - minX;
    const viewLeft = span + 48 <= visibleUnits
      ? (minX + maxX) / 2 - visibleUnits / 2
      : minX - 24;
    const maxScroll = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    const target = clamp(viewLeft * scale, 0, maxScroll);
    viewport.scrollLeft = target;
  }

  function updatePlayButton() {
    if (!els.play) return;
    els.play.setAttribute('aria-pressed', String(playing));
    els.play.setAttribute('aria-label', playing ? 'Pause deck autoplay' : 'Autoplay deck steps');
    els.play.title = playing ? 'Pause' : 'Play steps automatically every 6 seconds';
    if (els.playIcon) els.playIcon.innerHTML = icon(playing ? 'pause' : 'play');
    if (els.playLabel) els.playLabel.textContent = playing ? 'Pause' : 'Play';
  }

  function stopPlayback({ updateButton = true } = {}) {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
    playing = false;
    if (updateButton && !destroyed) updatePlayButton();
  }

  function schedule() {
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      if (!playing || destroyed) return;
      if (index < steps.length - 1) apply(index + 1, { manual: false });
      else stopPlayback();
    }, DECK_AUTOPLAY_MS);
  }

  function say(message) {
    if (els.live) els.live.textContent = message;
  }

  function apply(nextIndex, { announce = true, manual = false } = {}) {
    if (destroyed) return;
    if (manual && playing) stopPlayback();
    index = clamp(Number(nextIndex) || 0, 0, steps.length - 1);
    const step = steps[index];
    const label = step.callout === 'Remember' ? 'Remember' : 'Trade-off';

    if (els.count) els.count.textContent = `Step ${index + 1} of ${steps.length}`;
    if (els.eyebrow) els.eyebrow.textContent = `Step ${index + 1} of ${steps.length}`;
    if (els.title) els.title.textContent = step.title;
    if (els.body) els.body.innerHTML = formatBlocks(step.body);
    if (els.callout) els.callout.dataset.kind = label === 'Remember' ? 'remember' : 'tradeoff';
    if (els.calloutLabel) els.calloutLabel.textContent = label;
    if (els.takeaway) els.takeaway.innerHTML = formatInline(step.takeaway);

    if (els.prev) els.prev.disabled = index === 0;
    if (els.next) els.next.disabled = index === steps.length - 1;

    els.dots.forEach((dot, i) => {
      const current = i === index;
      dot.classList.toggle('is-current', current);
      dot.classList.toggle('is-done', i < index);
      if (current) dot.setAttribute('aria-current', 'step');
      else dot.removeAttribute('aria-current');
    });

    diagram.setStep(index);
    centerOnFocus(step);

    if (announce) {
      const spoken = String(step.takeaway || '').replace(/\*\*|`/g, '');
      say(`Step ${index + 1} of ${steps.length}: ${step.title}. ${label}: ${spoken}`);
    }

    if (playing) {
      if (index === steps.length - 1) stopPlayback();
      else schedule();
    }
  }

  function togglePlay() {
    if (playing) {
      stopPlayback();
      say('Deck autoplay paused.');
      return;
    }
    if (index >= steps.length - 1) apply(0, { announce: false });
    playing = true;
    updatePlayButton();
    schedule();
    say('Deck autoplay on. Advancing every 6 seconds.');
  }

  function onKeydown(event) {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]')) return;
    event.preventDefault();
    if (event.key === 'ArrowLeft') {
      if (index > 0) apply(index - 1, { manual: true });
    } else if (index < steps.length - 1) {
      apply(index + 1, { manual: true });
    }
  }

  if (els.prev) els.prev.addEventListener('click', () => apply(index - 1, { manual: true }));
  if (els.next) els.next.addEventListener('click', () => apply(index + 1, { manual: true }));
  if (els.play) els.play.addEventListener('click', togglePlay);
  els.dots.forEach((dot, i) => {
    dot.addEventListener('click', () => apply(i, { manual: true }));
  });
  root.addEventListener('keydown', onKeydown);

  updatePlayButton();
  apply(0, { announce: false });

  return {
    destroy() {
      destroyed = true;
      stopPlayback({ updateButton: false });
      root.removeEventListener('keydown', onKeydown);
      diagram.destroy();
    },
    setStep(nextIndex, opts) {
      apply(nextIndex, opts);
    },
    get step() {
      return index;
    },
  };
}
