#!/usr/bin/env node
// Data contract checks for Scale Studio course content.
// Run: node tests/validate-data.mjs

import { modules, lessons, lessonById, lessonOrder, caseStudy } from '../js/lessons.js';
import { measureNote } from '../js/text.js';
import { caseData, caseSectionIds, caseSearchEntries } from '../js/case.js';
import { highlightSql } from '../js/sql.js';

const errors = [];
const warnings = [];
let checks = 0;

function fail(message) {
  errors.push(message);
}
function ok(condition, message) {
  checks += 1;
  if (!condition) fail(message);
  return condition;
}
function words(text) {
  return String(text)
    .replace(/\*\*/g, '')
    .replace(/`/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}
function roundRectOverlap(a, b, gap = 0) {
  return (
    a.x < b.x + b.w + gap &&
    a.x + a.w + gap > b.x &&
    a.y < b.y + b.h + gap &&
    a.y + a.h + gap > b.y
  );
}

// Note geometry comes from the same module the diagram engine uses, so wrapping
// (including over-long words and overflow lines) cannot drift between the two.
function noteBox(note) {
  const { width, height, lines } = measureNote(note.text);
  return { x: note.x - width / 2, y: note.y - height / 2, w: width, h: height, lines: lines.length };
}

// ── Course structure ────────────────────────────────────────────────────────
ok(Array.isArray(lessons) && lessons.length === 8, `expected 8 lessons, found ${lessons?.length}`);
ok(Array.isArray(modules) && modules.length === 4, 'expected 4 modules');
ok(lessonById instanceof Map && lessonById.size === 8, 'lessonById should hold 8 unique ids');
ok(lessonOrder.length === 8, 'lessonOrder should hold 8 ids');
ok(caseStudy && caseStudy.route === '#/case/hospital-booking', 'caseStudy metadata is required for Phase 2 links');

const expectedOrder = [
  'one-server-to-many',
  'load-balancing',
  'caching',
  'replication',
  'sharding',
  'queues',
  'consistency',
  'optimization-ladder',
];
ok(JSON.stringify(lessonOrder) === JSON.stringify(expectedOrder), 'lesson ids or order differ from the course outline');

const moduleLessonIds = modules.flatMap((mod) => mod.lessons);
ok(JSON.stringify(moduleLessonIds) === JSON.stringify(expectedOrder), 'modules must list every lesson once, in order');
modules.forEach((mod, i) => {
  ok(/^\d{2}$/.test(mod.id), `module ${i + 1} needs a two-digit id`);
  ok(words(mod.title).length >= 1 && words(mod.title).length <= 4, `module ${mod.id} title should be 1–4 words`);
  mod.lessons.forEach((id) => ok(lessonById.has(id), `module ${mod.id} references unknown lesson "${id}"`));
});

// ── Per-lesson checks ───────────────────────────────────────────────────────
const totals = { steps: 0, nodes: 0, edges: 0, notes: 0, quizzes: 0 };
const seenLessonIds = new Set();
const seenTitles = new Set();

for (const [li, lesson] of lessons.entries()) {
  const at = `lesson ${li + 1} (${lesson.id || 'missing id'})`;
  ok(typeof lesson.id === 'string' && /^[a-z0-9-]+$/.test(lesson.id), `${at}: id must be kebab-case`);
  ok(!seenLessonIds.has(lesson.id), `${at}: duplicate lesson id`);
  seenLessonIds.add(lesson.id);
  ok(lessonById.get(lesson.id) === lesson, `${at}: lessonById points at the wrong object`);

  for (const field of ['title', 'subtitle', 'level']) {
    ok(typeof lesson[field] === 'string' && lesson[field].trim().length > 0, `${at}: missing ${field}`);
  }
  ok(!seenTitles.has(lesson.title), `${at}: duplicate lesson title "${lesson.title}"`);
  seenTitles.add(lesson.title);
  const titleWords = words(lesson.title).length;
  ok(titleWords >= 1 && titleWords <= 9, `${at}: title length looks wrong (${titleWords} words)`);
  ok(Number.isFinite(lesson.minutes) && lesson.minutes >= 1 && lesson.minutes <= 60, `${at}: minutes must be 1–60`);
  ok(words(lesson.subtitle).length >= 6, `${at}: subtitle is too short`);

  ok(Array.isArray(lesson.learn) && lesson.learn.length === 3, `${at}: learn must have 3 bullets`);
  lesson.learn.forEach((item, i) => ok(words(item).length >= 4, `${at}: learn[${i}] is empty or too short`));
  ok(Array.isArray(lesson.takeaways) && lesson.takeaways.length === 3, `${at}: takeaways must have 3 bullets`);
  lesson.takeaways.forEach((item, i) => ok(words(item).length >= 6, `${at}: takeaways[${i}] is too short`));

  ok(lesson.quiz && typeof lesson.quiz.question === 'string' && typeof lesson.quiz.answer === 'string', `${at}: quiz question and answer are required`);
  if (lesson.quiz) {
    totals.quizzes += 1;
    ok(words(lesson.quiz.question).length >= 8, `${at}: quiz question is too short`);
    const answerWords = words(lesson.quiz.answer).length;
    ok(answerWords >= 40 && answerWords <= 80, `${at}: quiz answer must be 40–80 words (found ${answerWords})`);
  }

  // ── Steps ────────────────────────────────────────────────────────────────
  ok(Array.isArray(lesson.steps) && (lesson.steps.length === 5 || lesson.steps.length === 6), `${at}: lessons need exactly 5 or 6 steps`);
  const steps = lesson.steps || [];
  const stepTitles = new Set();
  steps.forEach((step, si) => {
    const sat = `${at} step ${si + 1}`;
    totals.steps += 1;
    for (const field of ['short', 'title', 'body', 'takeaway']) {
      ok(typeof step[field] === 'string' && step[field].trim().length > 0, `${sat}: missing ${field}`);
    }
    if (typeof step.short === 'string') {
      const shortWords = words(step.short).length;
      ok(shortWords >= 1 && shortWords <= 2, `${sat}: short label must be 1–2 words ("${step.short}")`);
    }
    if (typeof step.title === 'string') {
      const tw = words(step.title).length;
      ok(tw >= 4 && tw <= 8, `${sat}: title must be 4–8 words (found ${tw}: "${step.title}")`);
      ok(!stepTitles.has(step.title), `${sat}: duplicate step title "${step.title}"`);
      stepTitles.add(step.title);
    }
    if (typeof step.body === 'string') {
      const bw = words(step.body).length;
      ok(bw >= 35 && bw <= 75, `${sat}: body must be 35–75 words (found ${bw})`);
      if (!/\d/.test(step.body)) warnings.push(`${sat}: body has no digit (make sure it states a concrete rule)`);
    }
    if (typeof step.takeaway === 'string') {
      const tw = words(step.takeaway).length;
      ok(tw >= 10 && tw <= 46, `${sat}: takeaway should be 1–2 sentences (found ${tw} words)`);
      const sentences = step.takeaway.split(/[.!?](?:\s|$)/).filter((s) => s.trim().length > 0);
      ok(sentences.length >= 1 && sentences.length <= 2, `${sat}: takeaway must be 1–2 sentences (found ${sentences.length})`);
    }
    if (step.callout !== undefined) {
      ok(['Trade-off', 'Remember'].includes(step.callout), `${sat}: callout must be "Trade-off" or "Remember"`);
    }
    ok(Array.isArray(step.focus) && step.focus.length > 0, `${sat}: focus must name at least one node`);
    ok(step.flow === undefined || Array.isArray(step.flow), `${sat}: flow must be an array when present`);
    ok(step.down === undefined || Array.isArray(step.down), `${sat}: down must be an array when present`);
    ok(step.notes === undefined || Array.isArray(step.notes), `${sat}: notes must be an array when present`);
  });

  // ── Diagram ──────────────────────────────────────────────────────────────
  const diagram = lesson.diagram;
  if (!ok(diagram && Array.isArray(diagram.nodes) && Array.isArray(diagram.edges), `${at}: diagram with nodes and edges is required`)) {
    continue;
  }
  const [vbX, vbY, vbW, vbH] = Array.isArray(diagram.viewBox) ? diagram.viewBox : [0, 0, 1000, 580];
  ok(vbX === 0 && vbY === 0 && vbW >= 600 && vbH >= 320, `${at}: viewBox should start at 0,0 and be at least 600x320`);
  ok(typeof diagram.label === 'string' && words(diagram.label).length >= 2, `${at}: diagram label is required`);
  ok(diagram.nodes.length >= 2, `${at}: diagram needs at least two nodes`);
  ok(diagram.edges.length >= 1, `${at}: diagram needs at least one edge`);

  const nodes = new Map();
  for (const node of diagram.nodes) {
    ok(typeof node.id === 'string' && /^[a-z][a-zA-Z0-9-]*$/.test(node.id), `${at}: node id "${node.id}" must start lowercase and use letters, digits or hyphens`);
    ok(!nodes.has(node.id), `${at}: duplicate node id "${node.id}"`);
    ok(typeof node.label === 'string' && node.label.trim().length > 0, `${at}: node "${node.id}" needs a label`);
    ok(typeof node.kind === 'string' && node.kind.trim().length > 0, `${at}: node "${node.id}" needs a kind`);
    const w = node.w ?? 150;
    const h = node.h ?? 66;
    ok(Number.isFinite(node.x) && Number.isFinite(node.y), `${at}: node "${node.id}" needs numeric x and y`);
    ok(w >= 110 && h >= 50, `${at}: node "${node.id}" is too small (${w}x${h})`);
    ok(node.x >= 20, `${at}: node "${node.id}" x=${node.x} is inside the left margin`);
    ok(node.y >= 20, `${at}: node "${node.id}" y=${node.y} is inside the top margin`);
    ok(node.x + w <= vbW - 20, `${at}: node "${node.id}" overflows the right margin (${node.x + w} > ${vbW - 20})`);
    ok(node.y + h <= vbH - 20, `${at}: node "${node.id}" overflows the bottom margin (${node.y + h} > ${vbH - 20})`);
    ok(node.sub === undefined || (typeof node.sub === 'string' && node.sub.length <= 22), `${at}: node "${node.id}" sub-label is too long`);
    nodes.set(node.id, { ...node, w, h });
    totals.nodes += 1;
  }
  // No two nodes may overlap (plus breathing room for shadows).
  const nodeList = [...nodes.values()];
  for (let i = 0; i < nodeList.length; i += 1) {
    for (let j = i + 1; j < nodeList.length; j += 1) {
      ok(!roundRectOverlap(nodeList[i], nodeList[j], 10), `${at}: nodes "${nodeList[i].id}" and "${nodeList[j].id}" are too close or overlap`);
    }
  }

  // Groups.
  const groupIds = new Set();
  for (const group of diagram.groups || []) {
    ok(typeof group.id === 'string' && !groupIds.has(group.id), `${at}: group ids must be unique ("${group.id}")`);
    groupIds.add(group.id);
    ok(typeof group.label === 'string' && group.label.length > 0, `${at}: group "${group.id}" needs a label`);
    ok([group.x, group.y, group.w, group.h].every(Number.isFinite), `${at}: group "${group.id}" needs numeric bounds`);
    ok(group.x >= 20 && group.y >= 20 && group.x + group.w <= vbW - 20 && group.y + group.h <= vbH - 20, `${at}: group "${group.id}" must stay inside margins`);
    const inside = nodeList.filter((n) => n.x >= group.x && n.y >= group.y && n.x + n.w <= group.x + group.w && n.y + n.h <= group.y + group.h);
    ok(inside.length >= 1, `${at}: group "${group.id}" contains no nodes`);
    // The label sits at the top-left; keep it clear of nodes.
    const labelBox = { x: group.x + 10, y: group.y + 6, w: Math.min(group.w - 20, group.label.length * 6.9 + 12), h: 20 };
    inside.forEach((n) => ok(!roundRectOverlap(labelBox, n, 2), `${at}: group "${group.id}" label overlaps node "${n.id}"`));
  }

  // Edges.
  const edgeByDir = new Map();
  const edgeByPair = new Map();
  for (const edge of diagram.edges) {
    totals.edges += 1;
    const { from, to } = edge;
    ok(nodes.has(from), `${at}: edge from unknown node "${from}"`);
    ok(nodes.has(to), `${at}: edge to unknown node "${to}"`);
    ok(from !== to, `${at}: edge "${from}" cannot point at itself`);
    const pair = [from, to].sort().join('|');
    ok(!edgeByPair.has(pair), `${at}: duplicate edge pair ${from}–${to} (use bidirectional instead)`);
    edgeByPair.set(pair, edge);
    const directedKey = `${from}>${to}`;
    ok(!edgeByDir.has(directedKey), `${at}: duplicate directed edge ${directedKey}`);
    edgeByDir.set(directedKey, edge);
    if (edge.bidirectional) ok(typeof edge.bidirectional === 'boolean', `${at}: bidirectional must be boolean`);
    if (edge.bend !== undefined) ok(Number.isFinite(edge.bend) && Math.abs(edge.bend) <= 220, `${at}: bend must be a number within ±220 on ${from}–${to}`);
    if (edge.dashed !== undefined) ok(typeof edge.dashed === 'boolean', `${at}: dashed must be boolean on ${from}–${to}`);
    if (edge.label !== undefined) ok(typeof edge.label === 'string' && edge.label.length > 0 && edge.label.length <= 16, `${at}: edge label on ${from}–${to} must be 1–16 characters`);
  }

  const resolveFlow = (token) => {
    const match = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(token);
    if (!match) return false;
    const [, a, op, b] = match;
    if (!nodes.has(a) || !nodes.has(b) || a === b) return false;
    if (op === '<>') {
      const edge = edgeByPair.get([a, b].sort().join('|'));
      return Boolean(edge && edge.bidirectional);
    }
    if (edgeByDir.has(`${a}>${b}`)) return true;
    const reverse = edgeByPair.get([a, b].sort().join('|'));
    return Boolean(reverse && reverse.bidirectional);
  };

  // Step references + flow tokens.
  let recommendsCallout = 0;
  steps.forEach((step, si) => {
    const sat = `${at} step ${si + 1}`;
    const focus = new Set(step.focus || []);
    const down = new Set(step.down || []);
    for (const id of focus) ok(nodes.has(id), `${sat}: focus references unknown node "${id}"`);
    for (const id of down) {
      ok(nodes.has(id), `${sat}: down references unknown node "${id}"`);
      ok(!focus.has(id), `${sat}: node "${id}" cannot be both focused and down`);
    }
    ok(focus.size > 0, `${sat}: needs at least one focused node`);
    if (step.callout === 'Remember') recommendsCallout += 1;
    const allowedFlowNodes = new Set([...focus, ...down]);
    for (const token of step.flow || []) {
      ok(resolveFlow(token), `${sat}: flow token "${token}" does not map to a diagram edge`);
      const match = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(token);
      if (!match) continue;
      const [, a, , b] = match;
      if (nodes.has(a) && nodes.has(b)) {
        ok(allowedFlowNodes.has(a) && allowedFlowNodes.has(b), `${sat}: flow "${token}" must only touch focused or down nodes`);
        ok(!down.has(a) && !down.has(b), `${sat}: flow "${token}" must not touch a down node`);
      }
    }
    const tokens = new Set(step.flow || []);
    ok(tokens.size === (step.flow || []).length, `${sat}: duplicate flow tokens`);
    const downIds = [...down];
    for (let i = 0; i < downIds.length; i += 1) {
      const first = nodes.get(downIds[i]);
      for (let j = i + 1; j < downIds.length; j += 1) {
        const second = nodes.get(downIds[j]);
        if (!first || !second) continue; // unknown ids were already reported above
        ok(!(first.x < second.x + second.w && first.x + first.w > second.x && first.y < second.y + second.h && first.y + first.h > second.y), `${sat}: down nodes "${downIds[i]}" and "${downIds[j]}" overlap`);
      }
    }

    // Notes: geometry, containment, collision with nodes and each other.
    const noteRects = [];
    for (const [ni, note] of (step.notes || []).entries()) {
      const nat = `${sat} note ${ni + 1}`;
      totals.notes += 1;
      ok(typeof note.text === 'string' && words(note.text).length >= 2, `${nat}: needs text`);
      ok(['info', 'good', 'warn', 'bad'].includes(note.tone), `${nat}: tone must be info | good | warn | bad`);
      ok(Number.isFinite(note.x) && Number.isFinite(note.y), `${nat}: needs numeric x and y`);
      const box = noteBox(note);
      noteRects.push({ ...box, nat });
      ok(box.x >= 8 && box.y >= 8 && box.x + box.w <= vbW - 8 && box.y + box.h <= vbH - 8, `${nat}: note "${note.text}" is outside the viewBox (x ${box.x.toFixed(1)}–${(box.x + box.w).toFixed(1)}, y ${box.y.toFixed(1)}–${(box.y + box.h).toFixed(1)})`);
      for (const n of nodeList) {
        ok(!roundRectOverlap(box, n, 3), `${nat}: note "${note.text}" overlaps or crowds node "${n.id}"`);
      }
    }
    for (let i = 0; i < noteRects.length; i += 1) {
      for (let j = i + 1; j < noteRects.length; j += 1) {
        ok(!roundRectOverlap(noteRects[i], noteRects[j], 4), `${sat}: ${noteRects[i].nat} and ${noteRects[j].nat} overlap`);
      }
    }
  });

  // Every diagram node should be referenced by some step (focus or down), so none is dead weight.
  const referenced = new Set(steps.flatMap((step) => [...(step.focus || []), ...(step.down || [])]));
  for (const id of nodes.keys()) ok(referenced.has(id), `${at}: node "${id}" is never focused or marked down`);
  // Every edge should be exercised by at least one flow token, unless a step explicitly ...
  const usedEdges = new Set();
  for (const step of steps) {
    for (const token of step.flow || []) {
      const m = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(token);
      if (!m) continue;
      const [, a, op, b] = m;
      if (op === '<>') {
        const e = edgeByPair.get([a, b].sort().join('|'));
        if (e) usedEdges.add(e);
      } else {
        const e = edgeByDir.get(`${a}>${b}`) || edgeByPair.get([a, b].sort().join('|'));
        if (e) usedEdges.add(e);
      }
    }
  }
  for (const edge of diagram.edges) {
    ok(usedEdges.has(edge), `${at}: edge ${edge.from}–${edge.to} is never active in any step flow`);
  }
  if (!steps.some((s) => s.callout === 'Remember')) warnings.push(`${at}: no step uses the Remember callout`);
}

// ── Interview case (sections 1–10) ──────────────────────────────────────────
const caseTotals = { deckSteps: 0, deckNodes: 0, deckEdges: 0, ledger: 0, probes: 0, drills: 0, drillOptions: 0 };

function validateDeck(deck, at, expectedSteps) {
  if (!ok(deck && typeof deck === 'object', `${at}: deck is required`)) return;
  ok(typeof deck.eyebrow === 'string' && words(deck.eyebrow).length >= 2, `${at}: deck eyebrow is required`);
  ok(typeof deck.title === 'string' && words(deck.title).length >= 3, `${at}: deck title is required`);
  ok(typeof deck.label === 'string' && words(deck.label).length >= 3, `${at}: deck diagram label is required`);
  ok(Array.isArray(deck.steps) && deck.steps.length === expectedSteps, `${at}: deck needs exactly ${expectedSteps} steps (found ${deck.steps?.length})`);
  ok(Array.isArray(deck.nodes) && deck.nodes.length >= 2, `${at}: deck needs at least two nodes`);
  ok(Array.isArray(deck.edges) && deck.edges.length >= 1, `${at}: deck needs at least one edge`);
  if (!Array.isArray(deck.nodes) || !Array.isArray(deck.edges) || !Array.isArray(deck.steps)) return;

  const [vbX, vbY, vbW, vbH] = Array.isArray(deck.viewBox) ? deck.viewBox : [0, 0, 1000, 580];
  ok(vbX === 0 && vbY === 0 && vbW >= 600 && vbH >= 320, `${at}: deck viewBox should start at 0,0 and be at least 600x320`);

  const nodes = new Map();
  for (const node of deck.nodes) {
    ok(typeof node.id === 'string' && /^[a-z][a-zA-Z0-9-]*$/.test(node.id), `${at}: deck node id "${node.id}" must be lowercase kebab/camel`);
    ok(!nodes.has(node.id), `${at}: duplicate deck node id "${node.id}"`);
    ok(typeof node.label === 'string' && node.label.trim().length > 0, `${at}: deck node "${node.id}" needs a label`);
    ok(typeof node.kind === 'string' && node.kind.trim().length > 0, `${at}: deck node "${node.id}" needs a kind`);
    const w = node.w ?? 150;
    const h = node.h ?? 66;
    ok(Number.isFinite(node.x) && Number.isFinite(node.y), `${at}: deck node "${node.id}" needs numeric x and y`);
    ok(w >= 110 && h >= 50, `${at}: deck node "${node.id}" is too small (${w}x${h})`);
    ok(node.x >= 20 && node.y >= 20 && node.x + w <= vbW - 20 && node.y + h <= vbH - 20, `${at}: deck node "${node.id}" is outside the viewBox margins`);
    ok(node.sub === undefined || (typeof node.sub === 'string' && node.sub.length <= 22), `${at}: deck node "${node.id}" sub-label is too long`);
    nodes.set(node.id, { ...node, w, h });
    caseTotals.deckNodes += 1;
  }
  const nodeList = [...nodes.values()];
  for (let i = 0; i < nodeList.length; i += 1) {
    for (let j = i + 1; j < nodeList.length; j += 1) {
      ok(!roundRectOverlap(nodeList[i], nodeList[j], 10), `${at}: deck nodes "${nodeList[i].id}" and "${nodeList[j].id}" overlap or crowd each other`);
    }
  }

  const edgeByDir = new Map();
  const edgeByPair = new Map();
  for (const edge of deck.edges) {
    caseTotals.deckEdges += 1;
    ok(nodes.has(edge.from) && nodes.has(edge.to), `${at}: deck edge ${edge.from}–${edge.to} references an unknown node`);
    ok(edge.from !== edge.to, `${at}: deck edge "${edge.from}" cannot point at itself`);
    const pair = [edge.from, edge.to].sort().join('|');
    ok(!edgeByPair.has(pair), `${at}: duplicate deck edge pair ${edge.from}–${edge.to}`);
    edgeByPair.set(pair, edge);
    edgeByDir.set(`${edge.from}>${edge.to}`, edge);
    ok(edge.label === undefined || (typeof edge.label === 'string' && edge.label.length <= 16), `${at}: deck edge label on ${edge.from}–${edge.to} must be 1–16 characters`);
  }

  const resolveFlow = (token) => {
    const match = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(token);
    if (!match) return false;
    const [, a, op, b] = match;
    if (!nodes.has(a) || !nodes.has(b) || a === b) return false;
    if (op === '<>') {
      const edge = edgeByPair.get([a, b].sort().join('|'));
      return Boolean(edge && edge.bidirectional);
    }
    if (edgeByDir.has(`${a}>${b}`)) return true;
    const reverse = edgeByPair.get([a, b].sort().join('|'));
    return Boolean(reverse && reverse.bidirectional);
  };

  const referenced = new Set();
  const usedEdges = new Set();
  const stepTitles = new Set();
  deck.steps.forEach((step, si) => {
    const sat = `${at} step ${si + 1}`;
    caseTotals.deckSteps += 1;
    for (const field of ['short', 'title', 'body', 'takeaway']) {
      ok(typeof step[field] === 'string' && step[field].trim().length > 0, `${sat}: missing ${field}`);
    }
    if (typeof step.short === 'string') {
      const sw = words(step.short).length;
      ok(sw >= 1 && sw <= 3, `${sat}: short label must be 1–3 words ("${step.short}")`);
    }
    if (typeof step.title === 'string') {
      const tw = words(step.title).length;
      ok(tw >= 4 && tw <= 9, `${sat}: deck step title must be 4–9 words (found ${tw})`);
      ok(!stepTitles.has(step.title), `${sat}: duplicate deck step title "${step.title}"`);
      stepTitles.add(step.title);
    }
    if (typeof step.body === 'string') {
      const bw = words(step.body).length;
      ok(bw >= 40 && bw <= 90, `${sat}: deck body must be 40–90 words (found ${bw})`);
    }
    if (typeof step.takeaway === 'string') {
      const tw = words(step.takeaway).length;
      ok(tw >= 8 && tw <= 46, `${sat}: deck takeaway should be 8–46 words (found ${tw})`);
      const sentences = step.takeaway.split(/[.!?](?:\s|$)/).filter((s) => s.trim().length > 0);
      ok(sentences.length >= 1 && sentences.length <= 2, `${sat}: deck takeaway must be 1–2 sentences`);
    }
    ok(Array.isArray(step.focus) && step.focus.length > 0, `${sat}: focus must name at least one node`);
    ok(step.flow === undefined || Array.isArray(step.flow), `${sat}: flow must be an array`);
    ok(step.down === undefined || Array.isArray(step.down), `${sat}: down must be an array`);
    ok(step.notes === undefined || Array.isArray(step.notes), `${sat}: notes must be an array`);

    const focus = new Set(step.focus || []);
    const down = new Set(step.down || []);
    for (const id of focus) {
      ok(nodes.has(id), `${sat}: focus references unknown node "${id}"`);
      referenced.add(id);
    }
    for (const id of down) {
      ok(nodes.has(id), `${sat}: down references unknown node "${id}"`);
      ok(!focus.has(id), `${sat}: node "${id}" cannot be both focused and down`);
      referenced.add(id);
    }
    const allowed = new Set([...focus, ...down]);
    const tokens = new Set(step.flow || []);
    ok(tokens.size === (step.flow || []).length, `${sat}: duplicate flow tokens`);
    for (const token of step.flow || []) {
      ok(resolveFlow(token), `${sat}: flow token "${token}" does not map to a deck edge`);
      const match = /^([a-zA-Z0-9-]+)(<>|>)([a-zA-Z0-9-]+)$/.exec(token);
      if (!match) continue;
      const [, a, , b] = match;
      if (nodes.has(a) && nodes.has(b)) {
        ok(allowed.has(a) && allowed.has(b), `${sat}: flow "${token}" must only touch focused or down nodes`);
        ok(!down.has(a) && !down.has(b), `${sat}: flow "${token}" must not touch a down node`);
      }
      const edge = edgeByDir.get(`${a}>${b}`) || edgeByPair.get([a, b].sort().join('|'));
      if (edge) usedEdges.add(edge);
    }
    const downIds = [...down];
    for (let i = 0; i < downIds.length; i += 1) {
      for (let j = i + 1; j < downIds.length; j += 1) {
        const first = nodes.get(downIds[i]);
        const second = nodes.get(downIds[j]);
        if (first && second) ok(!roundRectOverlap(first, second), `${sat}: down nodes "${downIds[i]}" and "${downIds[j]}" overlap`);
      }
    }

    const noteRects = [];
    for (const [ni, note] of (step.notes || []).entries()) {
      const nat = `${sat} note ${ni + 1}`;
      ok(typeof note.text === 'string' && words(note.text).length >= 2, `${nat}: needs text`);
      ok(['info', 'good', 'warn', 'bad'].includes(note.tone), `${nat}: tone must be info | good | warn | bad`);
      ok(Number.isFinite(note.x) && Number.isFinite(note.y), `${nat}: needs numeric x and y`);
      const box = noteBox(note);
      noteRects.push({ ...box, nat });
      ok(box.x >= 8 && box.y >= 8 && box.x + box.w <= vbW - 8 && box.y + box.h <= vbH - 8, `${nat}: note "${note.text}" is outside the deck viewBox`);
      for (const n of nodeList) ok(!roundRectOverlap(box, n, 3), `${nat}: note "${note.text}" overlaps or crowds node "${n.id}"`);
    }
    for (let i = 0; i < noteRects.length; i += 1) {
      for (let j = i + 1; j < noteRects.length; j += 1) {
        ok(!roundRectOverlap(noteRects[i], noteRects[j], 4), `${sat}: ${noteRects[i].nat} and ${noteRects[j].nat} overlap`);
      }
    }
  });
  for (const id of nodes.keys()) ok(referenced.has(id), `${at}: deck node "${id}" is never focused or marked down`);
  for (const edge of deck.edges) ok(usedEdges.has(edge), `${at}: deck edge ${edge.from}–${edge.to} is never active in any step`);
}

const caseMeta = caseData && caseData.meta;
ok(caseMeta && words(caseMeta.eyebrow).length >= 4, 'case: meta eyebrow is required');
ok(caseMeta && typeof caseMeta.title === 'string' && words(caseMeta.title).length >= 4, 'case: meta title is required');
ok(caseMeta && typeof caseMeta.prompt === 'string' && words(caseMeta.prompt).length >= 25, 'case: interviewer prompt is required');
ok(caseMeta && Array.isArray(caseMeta.chips) && caseMeta.chips.length >= 3, 'case: meta chips are required');
ok(caseMeta && Array.isArray(caseMeta.ctas) && caseMeta.ctas.length === 2, 'case: two hero CTAs are required');
if (caseMeta && Array.isArray(caseMeta.ctas)) {
  caseMeta.ctas.forEach((cta, i) => ok(caseMeta.ctas[i].label && String(caseMeta.ctas[i].href).startsWith('#/case/hospital-booking'), `case: CTA ${i + 1} must link to a case route`));
}

const expectedCaseSections = ['clarify', 'requirements', 'data-model', 'api', 'scale', 'sharding', 'tradeoffs', 'probes', 'drill', 'close'];
ok(Array.isArray(caseData?.sections) && caseData.sections.length === 10, `case: expected 10 sections, found ${caseData?.sections?.length}`);
ok(JSON.stringify(caseSectionIds) === JSON.stringify(expectedCaseSections), 'case: section ids or order differ from the brief');
const caseSections = new Map((caseData?.sections || []).map((section) => [section.id, section]));
(caseData?.sections || []).forEach((section, i) => {
  const at = `case section ${section.id || i + 1}`;
  ok(section.num === String(i + 1).padStart(2, '0'), `${at}: num should be ${String(i + 1).padStart(2, '0')}`);
  for (const field of ['id', 'toc', 'eyebrow', 'heading', 'lead', 'searchTitle', 'keywords']) {
    ok(typeof section[field] === 'string' && section[field].trim().length > 0, `${at}: missing ${field}`);
  }
  ok(words(section.heading).length >= 3, `${at}: heading is too short`);
  ok(words(section.lead).length >= 12, `${at}: lead is too short`);
});

// 01 Clarify
{
  const section = caseSections.get('clarify');
  ok(section && Array.isArray(section.rows) && section.rows.length === 8, 'case clarify: expected 8 rows');
  ok(section && Array.isArray(section.columns) && section.columns.length === 5, 'case clarify: expected 5 columns');
  (section?.rows || []).forEach((row, i) => {
    const at = `case clarify row ${i + 1}`;
    for (const field of ['question', 'why', 'assumption', 'differs']) {
      ok(typeof row[field] === 'string' && words(row[field]).length >= 6, `${at}: ${field} is missing or too short`);
    }
  });
}

// 02 Requirements
{
  const section = caseSections.get('requirements');
  ok(section && Array.isArray(section.functional) && section.functional.length >= 6, 'case requirements: functional list is too short');
  ok(section && Array.isArray(section.nonFunctional) && section.nonFunctional.length >= 6, 'case requirements: non-functional list is too short');
  (section?.functional || []).forEach((item, i) => ok(words(item).length >= 6, `case requirements: functional[${i}] is too short`));
  (section?.nonFunctional || []).forEach((item, i) => ok(words(item).length >= 6, `case requirements: non-functional[${i}] is too short`));
  ok(section && Array.isArray(section.estimates) && section.estimates.length >= 4, 'case requirements: estimation cards are missing');
  (section?.estimates || []).forEach((est, i) => {
    for (const field of ['label', 'math', 'result', 'note']) {
      ok(typeof est[field] === 'string' && est[field].trim().length > 0, `case estimate ${i + 1}: missing ${field}`);
    }
    ok(/\d/.test(est.math + est.result), `case estimate ${i + 1}: show the math with a number`);
  });
  const estimateText = (section?.estimates || []).map((est) => `${est.math} ${est.result}`).join(' ');
  ok(estimateText.includes('1.5M'), 'case estimates: 1.5M appointments per day is derived');
  ok(estimateText.includes('17') && estimateText.includes('170'), 'case estimates: average (~17/s) and burst (~170/s) write rates are derived');
  ok(estimateText.includes('20') && estimateText.includes('3,400'), 'case estimates: 20:1 reads and burst reads are derived');
  ok(estimateText.includes('110 GB'), 'case estimates: yearly storage is derived');
  ok(section?.estimateConclusion && /Storage is never the problem/.test(section.estimateConclusion.title), 'case requirements: the conclusion names the real bottleneck');
}

// 03 Data model
{
  const section = caseSections.get('data-model');
  const cards = section?.sqlCards || [];
  ok(cards.length >= 3, 'case data-model: expected at least 3 SQL code cards');
  cards.forEach((card, i) => {
    ok(typeof card.label === 'string' && card.label.trim().length > 0, `case data-model card ${i + 1}: label is required`);
    ok(typeof card.title === 'string' && card.title.trim().length > 0, `case data-model card ${i + 1}: title is required`);
    ok(typeof card.sql === 'string' && card.sql.trim().length > 20, `case data-model card ${i + 1}: DDL is empty`);
  });
  const ddl = cards.map((card) => card.sql).join('\n');
  const requiredDdl = [
    'CREATE TABLE hospitals',
    'CREATE TABLE doctors',
    'hospital_id  bigint NOT NULL REFERENCES hospitals (id)',
    'CREATE TABLE patients',
    'UNIQUE (hospital_id, phone)',
    'CREATE TABLE appointments',
    'starts_at       timestamptz NOT NULL',
    'duration_min    integer NOT NULL DEFAULT 15 CHECK (duration_min > 0)',
    'CREATE UNIQUE INDEX appointments_doctor_slot',
    "WHERE status IN ('booked', 'held')",
    'CREATE INDEX appointments_hospital_doctor_start ON appointments (hospital_id, doctor_id, starts_at)',
    'CREATE INDEX appointments_patient_start         ON appointments (patient_id, starts_at)',
    'CREATE INDEX appointments_hospital_start        ON appointments (hospital_id, starts_at)',
    'CREATE TABLE appointment_events',
    'CREATE TABLE audit_log',
  ];
  requiredDdl.forEach((needle) => ok(ddl.includes(needle), `case data-model: DDL is missing "${needle}"`));
  ok(section && Array.isArray(section.decisions) && section.decisions.length === 4, 'case data-model: expected 4 decision callouts');
  (section?.decisions || []).forEach((item, i) => {
    ok(typeof item.title === 'string' && words(item.title).length >= 3, `case data-model decision ${i + 1}: title is required`);
    ok(typeof item.text === 'string' && words(item.text).length >= 20, `case data-model decision ${i + 1}: text is too short`);
    ok(['remember', 'tradeoff'].includes(item.kind), `case data-model decision ${i + 1}: kind must be remember or tradeoff`);
  });
  validateDeck(section?.deck, 'case data-model', 5);
}

// 04 API
{
  const section = caseSections.get('api');
  const endpoints = section?.endpoints || [];
  ok(endpoints.length === 4, `case api: expected 4 endpoints (found ${endpoints.length})`);
  endpoints.forEach((endpoint, i) => {
    for (const field of ['method', 'path', 'purpose', 'success', 'errors', 'notes']) {
      ok(typeof endpoint[field] === 'string' && endpoint[field].trim().length > 0, `case api endpoint ${i + 1}: missing ${field}`);
    }
    ok(['GET', 'POST', 'PATCH', 'PUT', 'DELETE'].includes(endpoint.method), `case api endpoint ${i + 1}: unexpected method`);
    ok(endpoint.path.startsWith('/v1/'), `case api endpoint ${i + 1}: path must start with /v1/`);
  });
  const paths = endpoints.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join('\n');
  ok(paths.includes('POST /v1/appointments'), 'case api: POST /v1/appointments is documented');
  ok(paths.includes('GET /v1/doctors/{id}/availability?from='), 'case api: availability is a range query, not ?date=');
  ok(!paths.includes('/availability?date='), 'case api: availability must not use ?date=');
  ok(paths.includes('GET /v1/hospitals/{id}/agenda?date='), 'case api: hospital agenda endpoint is documented');
  ok(paths.includes('PATCH /v1/appointments/{id}'), 'case api: PATCH /v1/appointments/{id} is documented');
  const apiText = JSON.stringify(endpoints);
  ['Idempotency-Key', '201', '409', '422', '429'].forEach((needle) => ok(apiText.includes(needle), `case api: endpoints should mention ${needle}`));
  ok(Array.isArray(section?.writePath) && section.writePath.length === 9, 'case api: the numbered write path needs 9 steps');
  (section?.writePath || []).forEach((step, i) => {
    ok(typeof step.title === 'string' && step.title.trim().length > 0, `case api write step ${i + 1}: title is required`);
    ok(typeof step.text === 'string' && words(step.text).length >= 12, `case api write step ${i + 1}: text is too short`);
  });
  ok(section?.writePath?.[0]?.title === 'Authenticate', 'case api: write path starts with auth');
  ok(/SMS/.test(section?.writePath?.[section.writePath.length - 1]?.title || ''), 'case api: write path ends with SMS/email');
  ok(Array.isArray(section?.notes) && section.notes.length >= 4, 'case api: API notes are missing');
}

// 05 Scale
{
  const section = caseSections.get('scale');
  validateDeck(section?.deck, 'case scale', 6);
  ok(Array.isArray(section?.breaks) && section.breaks.length >= 4, 'case scale: 10×/100× break cards are missing');
  (section?.breaks || []).forEach((item, i) => {
    ok(['10×', '100×'].includes(item.scale), `case scale break ${i + 1}: scale must be 10× or 100×`);
    ok(typeof item.title === 'string' && words(item.title).length >= 2, `case scale break ${i + 1}: title is required`);
    ok(typeof item.text === 'string' && words(item.text).length >= 15, `case scale break ${i + 1}: text is too short`);
  });
}

// 06 Sharding
{
  const section = caseSections.get('sharding');
  ok(Array.isArray(section?.ladder) && section.ladder.length === 5, 'case sharding: the ladder needs 5 rungs');
  (section?.ladder || []).forEach((step, i) => {
    ok(typeof step.title === 'string' && words(step.title).length >= 2, `case sharding rung ${i + 1}: title is required`);
    ok(typeof step.text === 'string' && words(step.text).length >= 12, `case sharding rung ${i + 1}: text is too short`);
  });
  const keys = section?.shardKeys || [];
  ok(keys.length === 4, 'case sharding: expected 4 shard key candidates');
  ok(keys.some((row) => row.key === 'hospital_id' && row.fit === 'chosen'), 'case sharding: hospital_id must be the chosen key');
  ['doctor_id', 'patient_id', 'starts_at'].forEach((key) => ok(keys.some((row) => row.key === key && row.fit !== 'chosen'), `case sharding: ${key} should be rejected as the top-level key`));
  keys.forEach((row, i) => {
    ok(typeof row.label === 'string' && row.label.trim().length > 0, `case sharding key ${i + 1}: verdict label is required`);
    ok(typeof row.why === 'string' && words(row.why).length >= 12, `case sharding key ${i + 1}: reason is too short`);
  });
  ok(section?.chosen && words(section.chosen.title).length >= 3, 'case sharding: chosen design title is required');
  ok(Array.isArray(section?.chosen?.points) && section.chosen.points.length >= 4, 'case sharding: chosen design needs at least 4 points');
  ok(section?.whenNotToShard && /When NOT to shard/i.test(section.whenNotToShard.label || ''), 'case sharding: when-not-to-shard callout is required');
  ok(section?.whenNotToShard && words(section.whenNotToShard.text).length >= 20, 'case sharding: when-not-to-shard text is too short');
}

// 07 Trade-offs
{
  const section = caseSections.get('tradeoffs');
  const groups = section?.groups || [];
  ok(groups.length === 3, `case tradeoffs: expected 3 groups (found ${groups.length})`);
  const seenDecisions = new Set();
  groups.forEach((group, gi) => {
    ok(typeof group.eyebrow === 'string' && group.eyebrow.trim().length > 0, `case tradeoffs group ${gi + 1}: eyebrow is required`);
    ok(['Data & correctness', 'Reads & speed', 'Scale & operations'].includes(group.eyebrow), `case tradeoffs group ${gi + 1}: unexpected eyebrow "${group.eyebrow}"`);
    (group.cards || []).forEach((card, ci) => {
      const at = `case tradeoff ${group.eyebrow} card ${ci + 1}`;
      caseTotals.ledger += 1;
      for (const field of ['decision', 'chosen', 'why', 'cost', 'rejected', 'revisit']) {
        ok(typeof card[field] === 'string' && words(card[field]).length >= (field === 'decision' ? 3 : 8), `${at}: ${field} is missing or too short`);
      }
      ok(!seenDecisions.has(card.decision), `${at}: duplicate decision "${card.decision}"`);
      seenDecisions.add(card.decision);
    });
  });
  ok(caseTotals.ledger === 12, `case tradeoffs: expected 12 ledger cards (found ${caseTotals.ledger})`);
}

// 08 Probes
{
  const section = caseSections.get('probes');
  const items = section?.items || [];
  ok(items.length === 8, `case probes: expected 8 accordions (found ${items.length})`);
  items.forEach((item, i) => {
    caseTotals.probes += 1;
    ok(typeof item.question === 'string' && words(item.question).length >= 4, `case probe ${i + 1}: question is required`);
    const aw = words(item.answer).length;
    ok(aw >= 60 && aw <= 100, `case probe ${i + 1}: answer must be 60–100 words (found ${aw})`);
  });
}

// 09 Drill
{
  const section = caseSections.get('drill');
  const drills = section?.drills || [];
  ok(drills.length === 5, `case drill: expected 5 scenarios (found ${drills.length})`);
  const ids = new Set();
  drills.forEach((drill, i) => {
    const at = `case drill ${i + 1}`;
    caseTotals.drills += 1;
    ok(typeof drill.id === 'string' && /^[a-z0-9-]+$/.test(drill.id) && !ids.has(drill.id), `${at}: id must be unique kebab-case`);
    ids.add(drill.id);
    ok(typeof drill.title === 'string' && words(drill.title).length >= 3, `${at}: title is required`);
    ok(typeof drill.scenario === 'string' && words(drill.scenario).length >= 12, `${at}: scenario is too short`);
    ok(Array.isArray(drill.options) && drill.options.length >= 3 && drill.options.length <= 4, `${at}: needs 3–4 options`);
    let best = 0;
    let weak = 0;
    let acceptable = 0;
    (drill.options || []).forEach((option, oi) => {
      caseTotals.drillOptions += 1;
      ok(['best', 'acceptable', 'weak'].includes(option.verdict), `${at} option ${oi + 1}: verdict is invalid`);
      ok(typeof option.text === 'string' && words(option.text).length >= 4, `${at} option ${oi + 1}: text is too short`);
      ok(typeof option.feedback === 'string' && words(option.feedback).length >= 15, `${at} option ${oi + 1}: feedback is too short`);
      if (option.verdict === 'best') best += 1;
      if (option.verdict === 'weak') weak += 1;
      if (option.verdict === 'acceptable') acceptable += 1;
    });
    ok(best === 1, `${at}: exactly one option must be the best answer (found ${best})`);
    ok(weak >= 1, `${at}: at least one option must be a weak answer`);
    ok(acceptable >= 1, `${at}: at least one option should be acceptable`);
    ok(typeof drill.model === 'string' && words(drill.model).length >= 40, `${at}: model answer is too short`);
    ok(typeof drill.signal === 'string' && words(drill.signal).length >= 15, `${at}: weak-answer signal is too short`);
  });
}

// 10 Close
{
  const section = caseSections.get('close');
  ok(Array.isArray(section?.answerArc) && section.answerArc.length >= 6, 'case close: the answer arc is missing');
  (section?.answerArc || []).forEach((item, i) => {
    ok(typeof item.title === 'string' && words(item.title).length >= 2, `case close arc ${i + 1}: title is required`);
    ok(typeof item.text === 'string' && words(item.text).length >= 12, `case close arc ${i + 1}: text is too short`);
  });
  ok(Array.isArray(section?.shipFirst) && section.shipFirst.length >= 4, 'case close: ship-first list is missing');
  ok(Array.isArray(section?.at10x) && section.at10x.length >= 4, 'case close: at-10× list is missing');
  ok(section?.alert && typeof section.alert.title === 'string' && /p95/.test(section.alert.title) && /canary/i.test(section.alert.title), 'case close: the day-one alert must name booking p95 and the duplicate-booking canary');
  ok(section?.alert && typeof section.alert.sql === 'string' && section.alert.sql.includes('HAVING count(*) > 1'), 'case close: the canary SQL must look for duplicate active rows');
  ok(section?.alert && Array.isArray(section.alert.rules) && section.alert.rules.length >= 2, 'case close: alert rules are missing');
  const links = section?.lessonLinks || [];
  ok(links.length >= 5, 'case close: links back to the course lessons are missing');
  const linkIds = links.map((link) => link.id);
  ['caching', 'replication', 'sharding', 'queues', 'optimization-ladder'].forEach((id) => ok(linkIds.includes(id), `case close: missing link to lesson "${id}"`));
  links.forEach((link) => {
    ok(lessonById.has(link.id), `case close: lesson link references unknown lesson "${link.id}"`);
    ok(typeof link.why === 'string' && link.why.trim().length > 0, `case close: lesson link ${link.id} needs a reason`);
  });
}

// Search entries + safe SQL highlighting.
{
  const entries = caseSearchEntries();
  ok(entries.length === 11, `case search: expected 11 entries (home + 10 sections), found ${entries.length}`);
  ok(entries.every((entry) => entry.badge === 'Case' && entry.type === 'case'), 'case search: every case entry needs the Case badge');
  ok(entries[0].href === '#/case/hospital-booking', 'case search: home entry links to the case route');
  entries.slice(1).forEach((entry, i) => ok(entry.href === `#/case/hospital-booking/${expectedCaseSections[i]}`, `case search: section entry ${i + 1} has the wrong href`));
  ok(entries.some((entry) => entry.haystack.includes('hospital')), 'case search: "hospital" must match a case entry');
  ok(entries.some((entry) => entry.haystack.includes('double-booking')), 'case search: "double-booking" must match a case entry');

  const hostile = `<img src=x onerror="alert(1)"> ' <b>bold</b>`;
  const highlighted = highlightSql(hostile);
  ok(!highlighted.includes('<img') && !highlighted.includes('<b>'), 'sql highlighter: raw HTML is escaped');
  ok(highlighted.includes('&lt;img') && highlighted.includes('&lt;b&gt;'), 'sql highlighter: escaped text survives');
  const sample = highlightSql("SELECT id FROM appointments WHERE status IN ('booked', 'held'); -- comment");
  ok(sample.includes('<span class="tok-kw">SELECT</span>'), 'sql highlighter: keywords are wrapped');
  ok(sample.includes('<span class="tok-str">&#39;booked&#39;</span>'), 'sql highlighter: strings are wrapped and escaped');
  ok(sample.includes('<span class="tok-com">-- comment</span>'), 'sql highlighter: comments are wrapped');
}

// ── Report ──────────────────────────────────────────────────────────────────
const totalMinutes = lessons.reduce((sum, lesson) => sum + (lesson.minutes || 0), 0);
console.log('Scale Studio data validation');
console.log(`  lessons: ${lessons.length}, modules: ${modules.length}, total minutes: ${totalMinutes}`);
console.log(`  steps: ${totals.steps}, diagram nodes: ${totals.nodes}, edges: ${totals.edges}, notes: ${totals.notes}, quizzes: ${totals.quizzes}`);
console.log(`  case: 10 sections, deck steps: ${caseTotals.deckSteps}, deck nodes: ${caseTotals.deckNodes}, deck edges: ${caseTotals.deckEdges}, ledger cards: ${caseTotals.ledger}, probes: ${caseTotals.probes}, drills: ${caseTotals.drills} (${caseTotals.drillOptions} options)`);
console.log(`  checks run: ${checks}`);

if (warnings.length) {
  console.log(`\nWarnings (${warnings.length}):`);
  warnings.forEach((w) => console.log(`  - ${w}`));
}

if (errors.length) {
  console.error(`\nFAIL — ${errors.length} problem${errors.length === 1 ? '' : 's'}:`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log('\nPASS — course data is internally consistent.');
