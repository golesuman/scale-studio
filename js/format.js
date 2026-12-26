// Shared, HTML-safe text formatting for course steps, decks and the interview case.
// Everything is escaped first; only `code` spans and **bold** are interpreted.

export function escapeHtml(value) {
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
export function formatInline(text) {
  const safe = escapeHtml(text).replace(/\r\n?/g, '\n');
  return inlineFormat(safe).replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

export function formatBlocks(text) {
  const safe = escapeHtml(text).replace(/\r\n?/g, '\n').trim();
  return safe
    .split(/\n{2,}/)
    .map((para) => `<p>${inlineFormat(para).replace(/\n/g, '<br>')}</p>`)
    .join('');
}
