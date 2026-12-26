// Scale Studio diagram engine.
// Builds one SVG scene per lesson (or any host container) and toggles state per step.
// No singleton DOM ids: every instance gets its own marker ids.

import { nodeIconMarkup } from './icons.js';
import { NOTE_METRICS, measureNote, wrapText } from './text.js';

const NS = 'http://www.w3.org/2000/svg';
const DEFAULT_VIEWBOX = [0, 0, 1000, 580];
const DEFAULT_W = 150;
const DEFAULT_H = 66;
const NODE_PAD = 6;
const EDGE_OFFSET = 3.6;

// Unique marker ids only; scene state is created per instance.
let instanceCounter = 0;

const KIND_PALETTE = {
  users: 'peach',
  browser: 'sky',
  cdn: 'sky',
  lb: 'sand',
  server: 'lilac',
  db: 'mint',
  replica: 'mint',
  cache: 'rose',
  queue: 'sand',
  worker: 'peach',
  store: 'sand',
  monitor: 'sky',
  notify: 'rose',
  alert: 'rose',
  lock: 'sand',
  tenant: 'peach',
  calendar: 'sky',
  warehouse: 'lilac',
  global: 'sky',
  audit: 'stone',
};

function el(name, attrs = {}, text = null) {
  const node = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value === null || value === undefined) continue;
    node.setAttribute(key, String(value));
  }
  if (text !== null) node.textContent = text;
  return node;
}

function insideRoundedRect(px, py, hx, hy, radius) {
  const qx = Math.abs(px) - (hx - radius);
  const qy = Math.abs(py) - (hy - radius);
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - radius <= 0;
}

// Where a ray from the node centre leaves the padded, rounded card.
function anchorToward(node, target, pad = NODE_PAD) {
  const cx = node.x + node.w / 2;
  const cy = node.y + node.h / 2;
  let dx = target.x - cx;
  let dy = target.y - cy;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const hx = node.w / 2 + pad;
  const hy = node.h / 2 + pad;
  const radius = Math.min(14 + pad, Math.min(hx, hy));
  let lo = 0;
  let hi = Math.max(hx, hy) * 2;
  for (let i = 0; i < 34; i += 1) {
    const mid = (lo + hi) / 2;
    if (insideRoundedRect(dx * mid, dy * mid, hx, hy, radius)) lo = mid;
    else hi = mid;
  }
  return { x: cx + dx * lo, y: cy + dy * lo };
}

function controlsFor(edge, from, to) {
  const bend = Number.isFinite(edge.bend) ? edge.bend : 0;
  const ca = { x: from.x + from.w / 2, y: from.y + from.h / 2 };
  const cb = { x: to.x + to.w / 2, y: to.y + to.h / 2 };
  const dx = cb.x - ca.x;
  const dy = cb.y - ca.y;
  const len = Math.hypot(dx, dy) || 1;
  return {
    ca,
    cb,
    nx: -dy / len,
    ny: dx / len,
    bend,
    bidirectional: Boolean(edge.bidirectional),
  };
}

function pathForSide(edge, from, to, side) {
  const { ca, cb, nx, ny, bend, bidirectional } = controlsFor(edge, from, to);
  const offset = (bidirectional ? 1 : 0) * side * EDGE_OFFSET;
  const forward = side >= 0;
  const start = forward ? ca : cb;
  const end = forward ? cb : ca;
  const startShift = { x: start.x + nx * offset, y: start.y + ny * offset };
  const endShift = { x: end.x + nx * offset, y: end.y + ny * offset };
  let ctrl = null;
  if (bend) {
    ctrl = {
      x: (ca.x + cb.x) / 2 + nx * bend * 2 + nx * offset,
      y: (ca.y + cb.y) / 2 + ny * bend * 2 + ny * offset,
    };
  }
  const startNode = forward ? from : to;
  const endNode = forward ? to : from;
  const p1 = anchorToward(startNode, ctrl || endShift);
  const p2 = anchorToward(endNode, ctrl || startShift);
  const d = ctrl
    ? `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${ctrl.x.toFixed(2)} ${ctrl.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`
    : `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} L ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  const length = ctrl
    ? Math.hypot(ctrl.x - p1.x, ctrl.y - p1.y) + Math.hypot(p2.x - ctrl.x, p2.y - ctrl.y)
    : Math.hypot(p2.x - p1.x, p2.y - p1.y);
  return { d, forward, length };
}

function edgeLabelPoint(edge, from, to) {
  const { ca, cb, nx, ny, bend } = controlsFor(edge, from, to);
  if (!bend) return { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const cx = (ca.x + cb.x) / 2 + nx * bend * 2;
  const cy = (ca.y + cb.y) / 2 + ny * bend * 2;
  return {
    x: 0.25 * ca.x + 0.5 * cx + 0.25 * cb.x,
    y: 0.25 * ca.y + 0.5 * cy + 0.25 * cb.y,
  };
}

function flowToken(token) {
  const match = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(String(token).trim());
  if (!match) return null;
  const [, a, op, b] = match;
  return { a, op, b, pair: [a, b].sort().join('|') };
}

export function createDiagram(container, diagram, options = {}) {
  const uid = `sd${++instanceCounter}`;
  const steps = Array.isArray(options.steps) ? options.steps : Array.isArray(diagram.steps) ? diagram.steps : [];
  const [vbX, vbY, vbW, vbH] = Array.isArray(diagram.viewBox) ? diagram.viewBox : DEFAULT_VIEWBOX;

  const nodeMap = new Map();
  for (const raw of diagram.nodes || []) {
    nodeMap.set(raw.id, { ...raw, w: raw.w ?? DEFAULT_W, h: raw.h ?? DEFAULT_H });
  }

  const svg = el('svg', {
    class: `diagram-svg${options.reducedMotion ? ' is-reduced-motion' : ''}`,
    viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    role: 'img',
    preserveAspectRatio: 'xMidYMid meet',
    'aria-label': `Diagram: ${diagram.label || 'System diagram'}`,
  });

  // ── defs: arrow markers unique to this instance ───────────────────────────
  const defs = el('defs');
  const makeMarker = (suffix, fillVar) => {
    const marker = el('marker', {
      id: `${uid}-${suffix}`,
      viewBox: '0 0 10 10',
      refX: 8.1,
      refY: 5,
      markerWidth: 10.5,
      markerHeight: 10.5,
      markerUnits: 'userSpaceOnUse',
      orient: 'auto',
    });
    marker.append(el('path', { d: 'M 0.8 1.5 L 8.8 5 L 0.8 8.5 Z', fill: fillVar }));
    return marker;
  };
  defs.append(makeMarker('arrow', 'var(--edge)'), makeMarker('arrow-active', 'var(--accent)'));
  svg.append(defs);

  // ── groups (behind everything) ────────────────────────────────────────────
  const groupLayer = el('g', { class: 'diagram-groups' });
  const groupStates = [];
  for (const group of diagram.groups || []) {
    const g = el('g', { class: 'diagram-group', 'data-group': group.id });
    g.append(
      el('rect', {
        class: 'group-box',
        x: group.x,
        y: group.y,
        width: group.w,
        height: group.h,
        rx: 10,
      }),
      el('text', { class: 'group-label', x: group.x + 16, y: group.y + 22 }, group.label),
    );
    groupLayer.append(g);
    groupStates.push({ group, g });
  }
  svg.append(groupLayer);

  // ── edges ─────────────────────────────────────────────────────────────────
  const edgeLayer = el('g', { class: 'diagram-edges' });
  const edgeStates = [];
  for (const edge of diagram.edges || []) {
    const from = nodeMap.get(edge.from);
    const to = nodeMap.get(edge.to);
    if (!from || !to) continue;
    const g = el('g', {
      class: `diagram-edge${edge.bidirectional ? ' is-bidirectional' : ''}${edge.dashed ? ' is-dashed' : ''}`,
      'data-edge': `${edge.from}-${edge.to}`,
    });
    const paths = [];
    const sides = edge.bidirectional ? [1, -1] : [1];
    for (const side of sides) {
      const geo = pathForSide(edge, from, to, side);
      const path = el('path', {
        class: 'edge-path',
        d: geo.d,
        'marker-end': `url(#${uid}-arrow)`,
        'data-dir': geo.forward ? 'forward' : 'reverse',
      });
      g.append(path);
      paths.push(path);
    }
    let labelEl = null;
    if (edge.label) {
      const point = edgeLabelPoint(edge, from, to);
      labelEl = el('text', { class: 'edge-label', x: point.x, y: point.y, 'text-anchor': 'middle' }, edge.label);
      g.append(labelEl);
    }
    edgeLayer.append(g);
    edgeStates.push({ edge, g, paths, labelEl });
  }
  svg.append(edgeLayer);

  // ── nodes ─────────────────────────────────────────────────────────────────
  const nodeLayer = el('g', { class: 'diagram-nodes' });
  const nodeStates = [];
  for (const raw of diagram.nodes || []) {
    const node = nodeMap.get(raw.id);
    const { w, h } = node;
    const palette = node.palette || KIND_PALETTE[node.kind] || 'stone';
    const g = el('g', {
      class: 'diagram-node',
      transform: `translate(${node.x} ${node.y})`,
      'data-node': node.id,
      'data-palette': palette,
      'data-kind': node.kind || 'default',
    });
    const inner = el('g', { class: 'node-inner' });
    inner.append(
      el('rect', { class: 'node-shadow', x: 1, y: 2, width: w, height: h, rx: 8 }),
      el('rect', { class: 'node-card', x: 0, y: 0, width: w, height: h, rx: 8 }),
      el('rect', { class: 'node-accent', x: 0, y: 8, width: 3, height: h - 16, rx: 1.5 }),
      el('rect', { class: 'node-icon-tile', x: 10, y: (h - 26) / 2, width: 26, height: 26, rx: 6 }),
      el('circle', { class: 'node-dot', cx: 13, cy: 10.5, r: 2.4 }),
    );

    const glyph = el('g', {
      class: 'node-glyph',
      transform: `translate(11 ${(h - 24) / 2})`,
    });
    // Icon markup is static data from js/icons.js, never user content.
    glyph.innerHTML = nodeIconMarkup(node.kind);
    inner.append(glyph);

    const maxChars = Math.max(6, Math.floor((w - 50) / 7.05));
    const labelLines = wrapText(node.label, maxChars, 2);
    const cxText = 44;
    const cy = h / 2;
    const sub = node.sub ? String(node.sub) : '';
    let labelYs;
    let subY = null;
    if (sub) {
      if (labelLines.length === 1) {
        labelYs = [cy - 4];
        subY = cy + 11.5;
      } else {
        labelYs = [cy - 11, cy + 2.5];
        subY = cy + 16.5;
      }
    } else if (labelLines.length === 1) {
      labelYs = [cy + 4];
    } else {
      labelYs = [cy - 3.5, cy + 10.5];
    }
    labelLines.forEach((line, i) => {
      inner.append(el('text', { class: 'node-label', x: cxText, y: labelYs[i] ?? cy }, line));
    });
    if (sub) {
      inner.append(el('text', { class: 'node-sub', x: cxText, y: subY }, sub));
    }

    const badge = el('g', { class: 'node-down-badge', transform: `translate(${w - 5} 5)` });
    badge.append(
      el('circle', { cx: 0, cy: 0, r: 10 }),
      el('path', { d: 'M -3.4 -3.4 L 3.4 3.4 M 3.4 -3.4 L -3.4 3.4' }),
    );
    g.append(inner, badge);
    nodeLayer.append(g);
    nodeStates.push({ id: node.id, node, g });
  }
  svg.append(nodeLayer);

  // ── notes layer (rebuilt per step) ────────────────────────────────────────
  const notesLayer = el('g', { class: 'diagram-notes-layer' });
  svg.append(notesLayer);

  function drawNotes(notes) {
    const layer = el('g', { class: 'diagram-notes' });
    notes.forEach((note, index) => {
      const tone = ['info', 'good', 'warn', 'bad'].includes(note.tone) ? note.tone : 'info';
      const { lines, width: w, height: h } = measureNote(note.text);
      const x = Number.isFinite(note.x) ? note.x : vbX + vbW / 2;
      const y = Number.isFinite(note.y) ? note.y : vbY + vbH / 2;

      const outer = el('g', { class: 'diagram-note', transform: `translate(${x} ${y})`, 'data-tone': tone });
      const inner = el('g', { class: `note-pill tone-${tone}` });
      inner.style.animationDelay = `${index * 45}ms`;
      const radius = Math.min(6, h / 2);
      inner.append(
        el('rect', { class: 'note-shadow', x: -w / 2 + 1.5, y: -h / 2 + 2, width: w, height: h, rx: radius }),
        el('rect', { class: 'note-box', x: -w / 2, y: -h / 2, width: w, height: h, rx: radius }),
        el('rect', { class: 'note-bar', x: -w / 2 + 0.5, y: -h / 2 + 4.5, width: 2.5, height: h - 9, rx: 1.25 }),
        el('circle', { class: 'note-dot', cx: -w / 2 + 14.5, cy: 0, r: 2.8 }),
      );
      const firstBaseline = (-lines.length * NOTE_METRICS.lineHeight) / 2 + 11;
      lines.forEach((line, i) => {
        inner.append(
          el('text', { class: 'note-text', x: -w / 2 + 24.5, y: firstBaseline + i * NOTE_METRICS.lineHeight }, line),
        );
      });
      outer.append(inner);
      layer.append(outer);
    });
    notesLayer.replaceChildren(layer);
  }

  function setStep(index) {
    const safeIndex = Math.max(0, Math.min(steps.length - 1, Number(index) || 0));
    const step = steps[safeIndex] || {};
    const focusSet = new Set(step.focus || []);
    const downSet = new Set(step.down || []);
    const allFocused = focusSet.size === 0;

    for (const state of nodeStates) {
      const focused = allFocused || focusSet.has(state.id);
      const down = downSet.has(state.id);
      state.g.classList.toggle('is-focus', focused && !down);
      state.g.classList.toggle('is-down', down);
      state.g.classList.toggle('is-dim', !focused && !down);
    }

    for (const state of groupStates) {
      const { group } = state;
      const hasFocus = allFocused || nodeStates.some(({ id, node }) => {
        if (!focusSet.has(id)) return false;
        const cx = node.x + node.w / 2;
        const cy = node.y + node.h / 2;
        return cx >= group.x && cx <= group.x + group.w && cy >= group.y && cy <= group.y + group.h;
      });
      state.g.classList.toggle('is-dim', !hasFocus);
    }

    const activeDirected = new Set();
    const activePairs = new Set();
    for (const token of step.flow || []) {
      const parsed = flowToken(token);
      if (!parsed) continue;
      if (parsed.op === '<>') activePairs.add(parsed.pair);
      else activeDirected.add(`${parsed.a}>${parsed.b}`);
    }

    for (const state of edgeStates) {
      const { edge, g, paths } = state;
      let active;
      if (edge.bidirectional) {
        const pair = [edge.from, edge.to].sort().join('|');
        active = activePairs.has(pair) || activeDirected.has(`${edge.from}>${edge.to}`) || activeDirected.has(`${edge.to}>${edge.from}`);
      } else {
        active = activeDirected.has(`${edge.from}>${edge.to}`);
      }
      g.classList.toggle('is-active', active);
      g.classList.toggle('is-dim', !active);
      for (const path of paths) {
        path.setAttribute('marker-end', `url(#${uid}-${active ? 'arrow-active' : 'arrow'})`);
      }
    }

    drawNotes(Array.isArray(step.notes) ? step.notes : []);

    if (steps.length) {
      const downLabels = [...downSet].map((id) => {
        const node = nodeMap.get(id);
        return node && node.label ? node.label : id;
      });
      const downSuffix = downLabels.length ? `. Down: ${downLabels.join(', ')}` : '';
      svg.setAttribute(
        'aria-label',
        `Diagram: ${diagram.label || 'System diagram'}. Step ${safeIndex + 1} of ${steps.length}: ${step.title || ''}${downSuffix}`.trim(),
      );
    } else {
      svg.setAttribute('aria-label', `Diagram: ${diagram.label || 'System diagram'}`);
    }
    return safeIndex;
  }

  container.replaceChildren(svg);
  container.classList.add('has-diagram');
  setStep(0);

  return {
    setStep,
    destroy() {
      container.replaceChildren();
      container.classList.remove('has-diagram');
    },
    get element() {
      return svg;
    },
  };
}
