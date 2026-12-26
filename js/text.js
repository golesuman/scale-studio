// Shared text measurement for the diagram engine and the data validator.
// Node-safe: no DOM access, no globals, deterministic output.

export const NOTE_METRICS = Object.freeze({
  maxChars: 38,
  charWidth: 6.95,
  paddingX: 37,
  lineHeight: 15,
  paddingY: 15,
  maxLines: 3,
});

/**
 * Greedy word wrap with hard-splitting for over-long words.
 * If the text needs more than `maxLines`, overflow words are joined onto the
 * last allowed line instead of being silently dropped.
 */
export function wrapText(text, maxChars, maxLines = 3) {
  const words = String(text ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let line = '';

  const pushWord = (word) => {
    let rest = word;
    while (rest.length > maxChars) {
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    if (!rest) return;
    const candidate = line ? `${line} ${rest}` : rest;
    if (candidate.length <= maxChars) {
      line = candidate;
    } else {
      lines.push(line);
      line = rest;
    }
  };

  for (const word of words) pushWord(word);
  if (line) lines.push(line);

  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines - 1);
    head.push(lines.slice(maxLines - 1).join(' '));
    return head;
  }
  return lines.length ? lines : [''];
}

/** Geometry for a diagram note pill. `x`/`y` in the data are the pill centre. */
export function measureNote(text) {
  const lines = wrapText(text, NOTE_METRICS.maxChars, NOTE_METRICS.maxLines);
  const maxLen = Math.max(...lines.map((line) => line.length), 1);
  return {
    lines,
    maxLen,
    width: maxLen * NOTE_METRICS.charWidth + NOTE_METRICS.paddingX,
    height: lines.length * NOTE_METRICS.lineHeight + NOTE_METRICS.paddingY,
  };
}
