#!/usr/bin/env node
// Data contract checks for Scale Studio course content.
// Run: node tests/validate-data.mjs

import { modules, lessons, lessonById, lessonOrder, caseStudy } from '../js/lessons.js';
import { measureNote } from '../js/text.js';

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

// ── Report ──────────────────────────────────────────────────────────────────
const totalMinutes = lessons.reduce((sum, lesson) => sum + (lesson.minutes || 0), 0);
console.log('Scale Studio data validation');
console.log(`  lessons: ${lessons.length}, modules: ${modules.length}, total minutes: ${totalMinutes}`);
console.log(`  steps: ${totals.steps}, diagram nodes: ${totals.nodes}, edges: ${totals.edges}, notes: ${totals.notes}, quizzes: ${totals.quizzes}`);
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
