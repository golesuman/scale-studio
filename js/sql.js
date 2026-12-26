// Tiny, safe SQL highlighter for the interview case code cards.
// Single pass over the raw text: every token is HTML-escaped before it is wrapped,
// and the alternation below is the only thing that decides markup, so SQL text can
// never inject HTML. Highlights keywords, single-quoted strings and `--` comments.

import { escapeHtml } from './format.js';

const KEYWORDS = [
  'action', 'add', 'after', 'all', 'alter', 'always', 'and', 'as', 'asc', 'at', 'before', 'begin', 'between',
  'bigint', 'bigserial', 'boolean', 'by', 'cascade', 'case', 'check', 'coalesce', 'column', 'commit',
  'concurrently', 'constraint', 'count', 'create', 'date_trunc', 'default', 'deferrable', 'deferred', 'delete',
  'desc', 'distinct', 'drop', 'each', 'else', 'end', 'exclude', 'execute', 'exists', 'false', 'for', 'foreign',
  'from', 'function', 'generated', 'greatest', 'group', 'having', 'identity', 'if', 'in', 'index', 'initially',
  'insert', 'integer', 'interval', 'into', 'is', 'join', 'jsonb', 'key', 'language', 'least', 'left', 'like',
  'limit', 'not', 'now', 'null', 'numeric', 'on', 'only', 'or', 'order', 'over', 'partition', 'primary', 'range',
  'references', 'returning', 'returns', 'row', 'select', 'serial', 'set', 'sum', 'table', 'text', 'then',
  'timestamp', 'timestamptz', 'trigger', 'true', 'union', 'unique', 'update', 'using', 'uuid', 'values',
  'varchar', 'when', 'where', 'with', 'without', 'zone',
];

const TOKEN_RE = new RegExp(
  [
    '(--[^\\n]*)',                    // 1 comment
    "('(?:''|[^'])*')",              // 2 string literal
    `\\b(${KEYWORDS.join('|')})\\b`, // 3 keyword
  ].join('|'),
  'gi',
);

export function highlightSql(sql) {
  const source = String(sql ?? '');
  let out = '';
  let last = 0;
  TOKEN_RE.lastIndex = 0;
  let match = TOKEN_RE.exec(source);
  while (match) {
    out += escapeHtml(source.slice(last, match.index));
    if (match[1] !== undefined) {
      out += `<span class="tok-com">${escapeHtml(match[1])}</span>`;
    } else if (match[2] !== undefined) {
      out += `<span class="tok-str">${escapeHtml(match[2])}</span>`;
    } else {
      out += `<span class="tok-kw">${escapeHtml(match[3])}</span>`;
    }
    last = match.index + match[0].length;
    match = TOKEN_RE.exec(source);
  }
  out += escapeHtml(source.slice(last));
  return out;
}
