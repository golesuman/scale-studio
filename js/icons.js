// Original line-icon set for Scale Studio.
// Node icons are 24x24 markup without the outer <svg>; UI icons are full SVGs.
// All paths are drawn on a 24x24 grid and inherit currentColor.

const stroke = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';

export const NODE_ICONS = {
  users: `<g ${stroke}><circle cx="9" cy="8" r="3"/><path d="M3.5 19c.4-3.2 2.6-5 5.5-5s5.1 1.8 5.5 5"/><circle cx="17" cy="9" r="2.2"/><path d="M16 14.2c2.4.1 4 1.7 4.5 4.3"/></g>`,
  browser: `<g ${stroke}><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M3 9h18"/><circle cx="6.2" cy="6.8" r=".7" fill="currentColor" stroke="none"/><circle cx="8.6" cy="6.8" r=".7" fill="currentColor" stroke="none"/><path d="M7 12.8h6.5M7 16h9.5"/></g>`,
  cdn: `<g ${stroke}><circle cx="12" cy="12" r="8.5"/><ellipse cx="12" cy="12" rx="3.8" ry="8.5"/><path d="M3.5 12h17M5.2 7.5h13.6M5.2 16.5h13.6"/></g>`,
  lb: `<g ${stroke}><path d="M12 3.5v6M12 9.5 5 14v2.6M12 9.5l7 4.5v2.6M12 9.5v7.6"/><path d="m3 15 2 2.1L7 15M10 15l2 2.1 2-2.1M17 15l2 2.1 2-2.1"/></g>`,
  server: `<g ${stroke}><rect x="4" y="4" width="16" height="6.5" rx="1.8"/><rect x="4" y="13.5" width="16" height="6.5" rx="1.8"/><path d="M7.3 7.25h.01M7.3 16.75h.01" stroke-width="2.6"/><path d="M11.5 7.25h4.5M11.5 16.75h4.5"/></g>`,
  db: `<g ${stroke}><ellipse cx="12" cy="6" rx="7.5" ry="3"/><path d="M4.5 6v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3V6"/><path d="M4.5 12v6c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-6"/></g>`,
  replica: `<g ${stroke}><ellipse cx="10.5" cy="8" rx="6.5" ry="2.6"/><path d="M4 8v9c0 1.4 2.9 2.6 6.5 2.6s6.5-1.2 6.5-2.6V8"/><path d="M4 12.5c0 1.4 2.9 2.6 6.5 2.6 1 0 2-.1 2.9-.3"/><path d="M18 14v-6M15.6 10.5 18 8.1l2.4 2.4"/></g>`,
  cache: `<g ${stroke}><path d="M13 2.8 5.5 13.2h5.2L10.7 21l7.8-10.6h-5.4L13 2.8Z"/></g>`,
  queue: `<g ${stroke}><rect x="3.5" y="4.5" width="17" height="4" rx="1.3"/><rect x="3.5" y="10" width="17" height="4" rx="1.3"/><rect x="3.5" y="15.5" width="17" height="4" rx="1.3"/><path d="M6.8 6.5h.01M6.8 12h.01M6.8 17.5h.01" stroke-width="2.4"/></g>`,
  worker: `<g ${stroke}><circle cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="6.4"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M18.4 5.6l-1.9 1.9M7.5 16.5l-1.9 1.9"/></g>`,
  store: `<g ${stroke}><path d="M5 4.5h11.5A2.5 2.5 0 0 1 19 7v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5H19"/><path d="M9 8.5h6M9 11.5h4"/></g>`,
  monitor: `<g ${stroke}><path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 14 4-5M4 17h16M7 20h10"/><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none"/></g>`,
  notify: `<g ${stroke}><path d="M21 3.5 3.5 10.2l6.3 2.8 2.7 6.5L21 3.5Z"/><path d="m9.8 13 4.7-4.6"/></g>`,
  alert: `<g ${stroke}><path d="M12 4 3.2 19.2h17.6L12 4Z"/><path d="M12 9.5V14"/><circle cx="12" cy="16.8" r=".9" fill="currentColor" stroke="none"/></g>`,
  // Reserved for the Phase 2 interview case; usable by any diagram today.
  lock: `<g ${stroke}><rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><circle cx="12" cy="15.5" r="1.3"/></g>`,
  tenant: `<g ${stroke}><path d="M4 20V8.5l6-3V20M10 20V10l10-3.5V20M3 20h18"/><path d="M13.5 11.5h3M13.5 14.5h3M13.5 17.5h3M6.8 10.5h.01M6.8 13.5h.01M6.8 16.5h.01" stroke-width="2.1"/></g>`,
  calendar: `<g ${stroke}><rect x="3.5" y="5.5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/><path d="M8 14h2M14 14h2M8 17h2"/></g>`,
  warehouse: `<g ${stroke}><path d="M3 20V9l9-5 9 5v11"/><path d="M3 20h18M7 20v-7h10v7M7 16.5h10M10 13v7M14 13v7"/></g>`,
  global: `<g ${stroke}><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.5 2.3 4 5.2 4 8.5s-1.5 6.2-4 8.5c-2.5-2.3-4-5.2-4-8.5s1.5-6.2 4-8.5Z"/></g>`,
  audit: `<g ${stroke}><rect x="5" y="4.5" width="14" height="16" rx="2.5"/><path d="M9 4.5V3.5h6v1M8.5 12l2.4 2.4 4.6-4.8"/></g>`,
  default: `<g ${stroke}><rect x="5" y="5" width="14" height="14" rx="3.5"/><path d="M9 12h6"/></g>`,
};

export function nodeIconMarkup(kind) {
  return NODE_ICONS[kind] || NODE_ICONS.default;
}

const UI = {
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  play: '<path d="M8 5.2v13.6L18.8 12 8 5.2Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8.2 5.5v13M15.8 5.5v13" stroke-width="2.8"/>',
  expand: '<path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/>',
  collapse: '<path d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/>',
  arrowLeft: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  arrowUpRight: '<path d="M7 17 17 7M8 7h9v9"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 6.5"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  book: '<path d="M4 5.5c2.7-.8 5.3-.6 8 1 2.7-1.6 5.3-1.8 8-1v13c-2.7-.8-5.3-.6-8 1-2.7-1.6-5.3-1.8-8-1v-13Z"/><path d="M12 6.5v13"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  steps: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 14 4-5M4 17h16M7 20h10"/><circle cx="12" cy="14" r="1.4" fill="currentColor" stroke="none"/>',
  reset: '<path d="M4 5v5h5"/><path d="M4.7 10a8 8 0 1 1 1.8 7.4"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6h.01"/>',
  layers: '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z"/><path d="m3 12 9 4.5 9-4.5"/>',
  spark: '<path d="M12 3.5 14 9l5.5 2-5.5 2-2 5.5-2-5.5L4.5 11 10 9l2-5.5Z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
};

export function icon(name, className = 'icon') {
  const body = UI[name] || UI.info;
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}
