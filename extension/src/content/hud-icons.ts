const paths: Record<string, string> = {
  mark: '<path d="M4 5h7l5 7-5 7H4l5-7-5-7Z"/><path d="m16 5 5 7-5 7"/>',
  settings: '<path d="m9 3-.6 2.1-2 .9-2-.5-2 3.5L4 10.5v3L2.4 15l2 3.5 2-.5 2 .9L9 21h4l.6-2.1 2-.9 2 .5 2-3.5-1.6-1.5v-3L19.6 9l-2-3.5-2 .5-2-.9L13 3Z"/><circle cx="11" cy="12" r="3"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6m3 10v-2a6 6 0 0 0-2-4.5"/>',
  crown: '<path d="m3 7 4 4 5-7 5 7 4-4-2 12H5L3 7Z"/>',
  invite: '<path d="M12 16V3m-5 5 5-5 5 5M5 13v7h14v-7"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  join: '<path d="M13 4h7v16h-7M3 12h13m-5-5 5 5-5 5"/>',
  leave: '<path d="M10 4H3v16h7m4-13 5 5-5 5m-6-5h11"/>',
  sync: '<path d="M4 9a8 8 0 0 1 13-3l3 3m0-6v6h-6M20 15a8 8 0 0 1-13 3l-3-3m0 6v-6h6"/>',
  solo: '<circle cx="12" cy="7" r="3"/><path d="M6 21v-3a6 6 0 0 1 12 0v3"/>',
  send: '<path d="m3 4 18 8-18 8 4-8-4-8Zm4 8h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="m8 4 12 8-12 8V4Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
};
export function icon(name: string, className = ''): string {
  return `<svg class="icon ${className}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? paths.mark}</svg>`;
}
