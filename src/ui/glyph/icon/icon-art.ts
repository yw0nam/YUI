/**
 * The sticker icons, drawn on a 32 grid: each name stands for one thing on every surface. A shape with
 * a fill gets a filled outline behind it, an open line a stroked one, so an open line carries no `fill`.
 */
export const ICON_ART = {
  // Settings pages
  conn: '<path d="M12.4 5.6V11M19.6 5.6V11" stroke-width="2.6"/><path d="M8 11h16v3.6a8 8 0 0 1-16 0z" fill="var(--yui-icon-sky)"/><path d="M16 22.6v4.2" stroke-width="2.6"/><path d="M16 18.8c-1.8-1.3-2.7-2.2-2.7-3.4a1.5 1.5 0 0 1 2.7-.7 1.5 1.5 0 0 1 2.7.7c0 1.2-.9 2.1-2.7 3.4z" fill="var(--yui-icon-rose)" stroke="none"/>',
  voice:
    '<path d="M5.5 13h4.3l6.4-5v16l-6.4-5H5.5z" fill="var(--yui-icon-lilac)"/><path d="M20 12.3a5.2 5.2 0 0 1 0 7.4M23.2 9.2a9.6 9.6 0 0 1 0 13.6" stroke="var(--yui-icon-rose)" stroke-width="2.4"/>',
  persona:
    '<circle cx="16" cy="11.4" r="6.2" fill="var(--yui-icon-cream)"/><path d="M9.8 11.8a6.2 6.2 0 0 1 12.4 0c-3 0-5.2-.9-6.6-2.7-1.3 1.7-3.2 2.6-5.8 2.7z" fill="var(--yui-icon-plum)" stroke-width="1.5"/><g fill="var(--yui-icon-line)" stroke="none"><circle cx="13.6" cy="13.7" r="1.1"/><circle cx="18.4" cy="13.7" r="1.1"/></g><rect x="5.2" y="16.6" width="21.6" height="9.8" rx="2.8" fill="var(--yui-icon-blush)"/><path d="M9.6 21.5h6.4" stroke-width="2.2"/><path d="M21.4 24c-1.9-1.3-2.8-2.3-2.8-3.4a1.5 1.5 0 0 1 2.8-.7 1.5 1.5 0 0 1 2.8.7c0 1.1-.9 2.1-2.8 3.4z" fill="var(--yui-icon-rose)" stroke="none"/>',
  char: '<path d="M14.2 14.4C11.4 9.6 5.6 8 5.6 11.4v7.4c0 3.4 5.8 1.9 8.6-1.2zM17.8 14.4c2.8-4.8 8.6-6.4 8.6-3v7.4c0 3.4-5.8 1.9-8.6-1.2z" fill="var(--yui-icon-rose)"/><path d="M14 18.6l-3.2 7 3.4-.8 1.2 1.6 1-7.2zM18 18.6l3.2 7-3.4-.8-1.2 1.6-1-7.2z" fill="var(--yui-icon-blush)"/><rect x="13.1" y="12.4" width="5.8" height="7" rx="2.2" fill="var(--yui-icon-blush)"/>',
  history:
    '<path d="M9.4 5.4h12.8a2.8 2.8 0 0 1 2.8 2.8v15.6a2.8 2.8 0 0 1-2.8 2.8H9.4a2.8 2.8 0 0 1-2.8-2.8V8.2a2.8 2.8 0 0 1 2.8-2.8z" fill="var(--yui-icon-lilac)"/><path d="M9.4 5.4h1.8v21.2H9.4a2.8 2.8 0 0 1-2.8-2.8V8.2a2.8 2.8 0 0 1 2.8-2.8z" fill="var(--yui-icon-rose)"/><path d="M18.1 10.4c-2.6 0-4.3 1.5-4.3 3.5 0 1.2.6 2.2 1.7 2.8l-.3 2.3 2.4-1.5h.5c2.6 0 4.3-1.6 4.3-3.6s-1.7-3.5-4.3-3.5z" fill="var(--yui-icon-cream)" stroke-width="1.5"/>',
  people:
    '<circle cx="21.8" cy="11.8" r="3.4" fill="var(--yui-icon-lilac)"/><path d="M17.4 24.8v-6.6c1.2-.8 2.7-1.2 4.4-1.2 3.3 0 5 2.2 5.2 6 0 1.2-.6 1.8-1.6 1.8z" fill="var(--yui-icon-lilac)"/><circle cx="12.2" cy="11" r="4.2" fill="var(--yui-icon-mint)"/><path d="M4.8 24c.3-4.7 3-7 7.4-7s7.1 2.3 7.4 7c.1 1.2-.5 1.8-1.5 1.8H6.3c-1 0-1.6-.6-1.5-1.8z" fill="var(--yui-icon-mint)"/>',
  mic: '<rect x="11.2" y="5.2" width="9.6" height="13.6" rx="4.8" fill="var(--yui-icon-peach)"/><path d="M8 15.6a8 8 0 0 0 16 0M16 23.6v3M12.2 26.6h7.6" stroke-width="2.2"/><path d="M13.6 10.6h4.8M13.6 13.6h4.8" stroke-width="1.5"/>',
  shield:
    '<path d="M16 5.2l9.2 3v6.6c0 5.6-3.7 9.3-9.2 11.9-5.5-2.6-9.2-6.3-9.2-11.9V8.2z" fill="var(--yui-icon-mint)"/><path d="M11.8 15.4l3.2 3.2 5.4-5.8" stroke-width="2.6"/>',
  plugin:
    '<path d="M6.4 11h5.2a3 3 0 1 1 5.6 0h5v5a3 3 0 1 1 0 5.6v4.2H6.4z" fill="var(--yui-icon-mint)"/>',
  proactive:
    '<path d="M13.8 8.6c-5.1 0-8.6 3.2-8.6 7.5 0 2.6 1.3 4.7 3.6 6l-.7 4.2 4.4-2.6c.4.1.9.1 1.3.1 5.1 0 8.6-3.4 8.6-7.7s-3.5-7.5-8.6-7.5z" fill="var(--yui-icon-peach)"/><g fill="var(--yui-icon-line)" stroke="none"><circle cx="10.8" cy="14.8" r="1.5"/><circle cx="16.8" cy="14.8" r="1.5"/></g><path d="M11.2 18.4c1.2 1.5 4 1.5 5.2 0" stroke-width="2"/><path d="M20.4 7.2l1-2M23.6 10.2l2.2-1.5M25 14.2l1.8-.2" stroke="var(--yui-icon-rose)" stroke-width="2.4"/>',
  move: '<path d="M5.8 11.2c1.8 1.4 4.3 1 5.4-1.4l6.3 5.8c2.4 2 5.4 2 7.5 2.8 1.6.6 1.8 2 1.8 3.8H5.8z" fill="var(--yui-icon-mint)"/><path d="M5.4 21.4h21.4v1.8a2.2 2.2 0 0 1-2.2 2.2H7.6a2.2 2.2 0 0 1-2.2-2.2z" fill="var(--yui-icon-cream)"/><path d="M14 13.2l-2 2M16.8 15.6l-2 2" stroke="var(--yui-icon-rose)" stroke-width="2.2"/>',
  general:
    '<rect x="5.2" y="6.8" width="21.6" height="8" rx="4" fill="var(--yui-icon-mint)"/><circle cx="22.6" cy="10.8" r="2.7" fill="var(--yui-icon-cream)"/><rect x="5.2" y="17.4" width="21.6" height="8" rx="4" fill="var(--yui-icon-butter)"/><circle cx="9.4" cy="21.4" r="2.7" fill="var(--yui-icon-cream)"/>',
  // Character menu
  talk: '<path d="M16 6C9.8 6 5.5 9.8 5.5 14.7c0 3 1.7 5.6 4.4 7.1L9 26l5.1-2.6c.6.1 1.3.1 1.9.1 6.2 0 10.5-3.9 10.5-8.8S22.2 6 16 6z" fill="var(--yui-icon-blush)"/><path d="M16 19.6c-3-2.1-4.7-3.8-4.7-5.8a2.5 2.5 0 0 1 4.7-1.2 2.5 2.5 0 0 1 4.7 1.2c0 2-1.7 3.7-4.7 5.8z" fill="var(--yui-icon-rose)" stroke="none"/>',
  rest: '<path d="M19.6 5.8a10.4 10.4 0 1 0 6.8 14.6A9 9 0 0 1 19.6 5.8z" fill="var(--yui-icon-butter)"/>',
  focus:
    '<path d="M16 8.6V5.4M13 5h6M23 10.8l2-2" stroke-width="2.6"/><circle cx="16" cy="17.4" r="9.2" fill="var(--yui-icon-sky)"/><circle cx="16" cy="17.4" r="5.8" fill="var(--yui-icon-cream)" stroke-width="1.4"/><path d="M16 14v3.6l2.4 1.5" stroke-width="2"/>',
  aside:
    '<rect x="6.2" y="5.6" width="12.8" height="20.8" rx="2.4" fill="var(--yui-icon-peach)"/><circle cx="15.4" cy="16.2" r="1.1" fill="var(--yui-icon-line)" stroke="none"/><path d="M20.6 16h6M24.2 13l3 3-3 3" stroke="var(--yui-icon-rose)" stroke-width="2.6"/>',
  thru: '<path d="M8 6.4l15 8.4-6.6 1.6-3 6.4z" fill="var(--yui-icon-sky)"/><path d="M19.4 20.4l1.6 1.7M23.2 24.5l1.6 1.7" stroke-width="2.4"/>',
  gear: '<path d="M24.0 14.1L26.7 14.2L26.7 17.8L24.0 17.9L23.0 20.3L24.9 22.3L22.3 24.9L20.3 23.0L17.9 24.0L17.8 26.7L14.2 26.7L14.1 24.0L11.7 23.0L9.7 24.9L7.1 22.3L9.0 20.3L8.0 17.9L5.3 17.8L5.3 14.2L8.0 14.1L9.0 11.7L7.1 9.7L9.7 7.1L11.7 9.0L14.1 8.0L14.2 5.3L17.8 5.3L17.9 8.0L20.3 9.0L22.3 7.1L24.9 9.7L23.0 11.7Z" fill="var(--yui-icon-butter)"/><circle cx="16" cy="16" r="3.4" fill="var(--yui-icon-cream)"/>',
  look: '<path d="M11.4 6.6L5.4 10.4l2.7 5.2 2.7-1.2v11h10.4v-11l2.7 1.2 2.7-5.2-6-3.8c-.9 2-2.5 3-4.6 3s-3.7-1-4.6-3z" fill="var(--yui-icon-peach)"/>',
  "voice-off":
    '<path d="M5.4 12.6h5l8.2-6v18.8l-8.2-6h-5z" fill="var(--yui-icon-cream)"/><path d="M8 5.6l17.2 19.3a1.2 1.2 0 0 1-1.8 1.6L6.2 7.2A1.2 1.2 0 0 1 8 5.6z" fill="var(--yui-icon-rose)" stroke-width="1.6"/>',
  pace0:
    '<rect x="12.5" y="13.399999999999999" width="7" height="12" rx="2.8" fill="var(--yui-icon-butter)"/>',
  pace1:
    '<rect x="8" y="13.399999999999999" width="7" height="12" rx="2.8" fill="var(--yui-icon-butter)"/><rect x="17" y="9.399999999999999" width="7" height="16" rx="2.8" fill="var(--yui-icon-peach)"/>',
  pace2:
    '<rect x="3.7" y="13.399999999999999" width="7" height="12" rx="2.8" fill="var(--yui-icon-butter)"/><rect x="12.5" y="9.399999999999999" width="7" height="16" rx="2.8" fill="var(--yui-icon-peach)"/><rect x="21.3" y="5.399999999999999" width="7" height="20" rx="2.8" fill="var(--yui-icon-rose)"/>',
  threads:
    '<rect x="9.2" y="5.2" width="13.6" height="13" rx="2.6" fill="var(--yui-icon-cream)"/><path d="M12.8 9.4h6.4M12.8 13h4" stroke-width="2"/><path d="M5.2 16.4h5.4c.9 0 1.3.6 1.6 1.3.5 1.2 1.7 1.9 3.8 1.9s3.3-.7 3.8-1.9c.3-.7.7-1.3 1.6-1.3h5.4v6.8a3 3 0 0 1-3 3H8.2a3 3 0 0 1-3-3z" fill="var(--yui-icon-lilac)"/>',
  letter:
    '<rect x="4.6" y="7.6" width="22.8" height="17.4" rx="3.6" fill="var(--yui-icon-cream)"/><path d="M5.6 10l8.4 7c1.2 1 2.8 1 4 0l8.4-7"/><path d="M16 23c-2.7-1.8-4.1-3.3-4.1-5a2.15 2.15 0 0 1 4.1-1 2.15 2.15 0 0 1 4.1 1c0 1.7-1.4 3.2-4.1 5z" fill="var(--yui-icon-rose)" stroke-width="1.5"/>',
  uni: '<path d="M14 6h9.2a3.4 3.4 0 0 1 3.4 3.4v5.4a3.4 3.4 0 0 1-3.4 3.4h-.4l.5 3.6-4-3.6H14a3.4 3.4 0 0 1-3.4-3.4V9.4A3.4 3.4 0 0 1 14 6z" fill="var(--yui-icon-mint)"/><path d="M8.6 11.6h9a3.4 3.4 0 0 1 3.4 3.4v4.6a3.4 3.4 0 0 1-3.4 3.4H13L9 26.6V23h-.4a3.4 3.4 0 0 1-3.4-3.4V15a3.4 3.4 0 0 1 3.4-3.4z" fill="var(--yui-icon-blush)"/>',
  reset:
    '<path d="M24.4 18.6A8.8 8.8 0 1 1 22 9.6" stroke-width="5.4"/><path d="M24.4 18.6A8.8 8.8 0 1 1 22 9.6" stroke="var(--yui-icon-sky)" stroke-width="2.2"/><path d="M25.8 5.4v7.2h-7.2z" fill="var(--yui-icon-sky)"/>',
  off: '<path d="M16 16v8" stroke-width="2.6"/><path d="M11.6 5.6h8.8l4.6 10.6H7z" fill="var(--yui-icon-lilac)"/><path d="M12 23.4h8a2.2 2.2 0 0 1 2.2 2.2v.8H9.8v-.8a2.2 2.2 0 0 1 2.2-2.2z" fill="var(--yui-icon-cream)"/><path d="M21.4 16.4v2.6" stroke-width="2"/><circle cx="21.4" cy="20.4" r="1.5" fill="var(--yui-icon-rose)" stroke-width="1.5"/>',
  quit: '<circle cx="16" cy="16" r="10.4" fill="var(--yui-icon-ember)"/><path d="M16 9v6.4M11.6 12.2a6.2 6.2 0 1 0 8.8 0" stroke="var(--yui-icon-cream)" stroke-width="2.5"/>',
  // The status label
  padlock:
    '<path d="M17 14.2v-3.4a4.7 4.7 0 0 1 9.4 0v2.8" stroke-width="2.8"/><rect x="5.2" y="14.2" width="15.8" height="12.2" rx="3" fill="var(--yui-icon-butter)"/><circle cx="13.1" cy="19.2" r="1.7" fill="var(--yui-icon-line)" stroke="none"/><path d="M13.1 19.6v2.8" stroke-width="2.2"/>',
  eye: '<path d="M4.8 16C7.6 11 11.4 8.6 16 8.6S24.4 11 27.2 16c-2.8 5-6.6 7.4-11.2 7.4S7.6 21 4.8 16z" fill="var(--yui-icon-cream)"/><circle cx="16" cy="16" r="4.4" fill="var(--yui-icon-sky)"/><circle cx="16" cy="16" r="1.7" fill="var(--yui-icon-line)" stroke="none"/>',
  capture:
    '<path d="M5.6 11V8.4a2.8 2.8 0 0 1 2.8-2.8H11M21 5.6h2.6a2.8 2.8 0 0 1 2.8 2.8V11M26.4 21v2.6a2.8 2.8 0 0 1-2.8 2.8H21M11 26.4H8.4a2.8 2.8 0 0 1-2.8-2.8V21" stroke-width="2.6"/><rect x="9.8" y="9.8" width="12.4" height="12.4" rx="2.6" fill="var(--yui-icon-sky)"/><path d="M16 12.4l1.1 2.5 2.5 1.1-2.5 1.1-1.1 2.5-1.1-2.5-2.5-1.1 2.5-1.1z" fill="var(--yui-icon-cream)" stroke="none"/>',
  "mic-off":
    '<rect x="11.2" y="5.2" width="9.6" height="13.6" rx="4.8" fill="var(--yui-icon-cream)"/><path d="M8 15.6a8 8 0 0 0 16 0M16 23.6v3M12.2 26.6h7.6" stroke-width="2.2"/><path d="M8 5.6l17.2 19.3a1.2 1.2 0 0 1-1.8 1.6L6.2 7.2A1.2 1.2 0 0 1 8 5.6z" fill="var(--yui-icon-rose)" stroke-width="1.6"/>',
  term: '<rect x="5" y="7" width="22" height="18" rx="3.8" fill="var(--yui-icon-plum)"/><path d="M10 12.6l3.4 3-3.4 3" stroke="var(--yui-icon-butter)" stroke-width="2.4"/><path d="M16.4 19.4h5.2" stroke="var(--yui-icon-cream)" stroke-width="2.4"/>',
  break:
    '<path d="M20.6 15h2.2a3.2 3.2 0 0 1 0 6.4h-2.6" stroke-width="2.4"/><path d="M5.6 12.4h15.2v7.2a6.4 6.4 0 0 1-6.4 6.4H12a6.4 6.4 0 0 1-6.4-6.4z" fill="var(--yui-icon-peach)"/><path d="M6.5 13.3h13.4v2.8H6.5z" fill="var(--yui-icon-cream)" stroke="none"/><path d="M10.6 8.8c-1.2-1.4 1.2-2.2 0-3.8M15.8 8.8c-1.2-1.4 1.2-2.2 0-3.8" stroke="var(--yui-icon-rose)" stroke-width="2.2"/>',
  // The notebook above her head: remembering, with window pictures, paused, and in need of a look
  note: '<rect x="7" y="4.8" width="17" height="21.8" rx="3" fill="var(--yui-icon-sky)"/><path d="M12.6 10h7M12.6 14.6h4.4" stroke-width="2.1"/><path d="M4.8 10h4.4M4.8 15.7h4.4M4.8 21.4h4.4" stroke-width="2.3"/><path d="M15.6 27.2l1.3-5 7.6-7.6a2.35 2.35 0 0 1 3.4 3.4l-7.6 7.6z" fill="var(--yui-icon-butter)"/><path d="M22.7 16.4l3.4 3.4"/>',
  "note-pic":
    '<rect x="7" y="4.8" width="17" height="21.8" rx="3" fill="var(--yui-icon-sky)"/><path d="M12.6 10h7" stroke-width="2.1"/><path d="M4.8 10h4.4M4.8 15.7h4.4M4.8 21.4h4.4" stroke-width="2.3"/><rect x="14.2" y="15.8" width="13.4" height="10.4" rx="2.6" fill="var(--yui-icon-rose)"/><circle cx="20.9" cy="21" r="2.7" fill="var(--yui-icon-cream)"/>',
  "note-paused":
    '<rect x="7" y="4.8" width="17" height="21.8" rx="3" fill="var(--yui-icon-cream)"/><path d="M4.8 10h4.4M4.8 15.7h4.4M4.8 21.4h4.4" stroke-width="2.3"/><path d="M13.6 11.4v8.6M19.2 11.4v8.6" stroke-width="3.2"/>',
  "note-fail":
    '<rect x="7" y="4.8" width="17" height="21.8" rx="3" fill="var(--yui-icon-sky)"/><path d="M12.6 10h7" stroke-width="2.1"/><path d="M4.8 10h4.4M4.8 15.7h4.4M4.8 21.4h4.4" stroke-width="2.3"/><path d="M19.6 14.6a2 2 0 0 1 3.5 0l5.4 9.7a2 2 0 0 1-1.7 3H15.9a2 2 0 0 1-1.7-3z" fill="var(--yui-icon-ember)"/><path d="M21.35 18v3.4" stroke="var(--yui-icon-cream)" stroke-width="2.4"/><circle cx="21.35" cy="24.4" r="1.3" fill="var(--yui-icon-cream)" stroke="none"/>',
  // Its menu
  pause:
    '<rect x="8" y="6.4" width="5.8" height="19.2" rx="2.4" fill="var(--yui-icon-lilac)"/><rect x="18.2" y="6.4" width="5.8" height="19.2" rx="2.4" fill="var(--yui-icon-lilac)"/>',
  play: '<path d="M10 7.6c0-1.6 1.7-2.5 3-1.7l12 8.4c1.1.8 1.1 2.6 0 3.4l-12 8.4c-1.3.8-3-.1-3-1.7z" fill="var(--yui-icon-mint)"/>',
  bin: '<path d="M8.4 11h15.2l-1.2 13a2.8 2.8 0 0 1-2.8 2.6h-7.2A2.8 2.8 0 0 1 9.6 24z" fill="var(--yui-icon-blush)"/><path d="M13.4 15.2l.4 7M18.6 15.2l-.4 7" stroke-width="2"/><path d="M12.6 7.4V6.8A1.8 1.8 0 0 1 14.4 5h3.2a1.8 1.8 0 0 1 1.8 1.8v.6"/><rect x="6" y="7.4" width="20" height="4" rx="1.9" fill="var(--yui-icon-rose)"/>',
  hide: '<rect x="5" y="6.4" width="19.6" height="16.4" rx="3.2" fill="var(--yui-icon-sky)"/><path d="M5 11.6h19.6"/><circle cx="22" cy="21.6" r="5.6" fill="var(--yui-icon-cream)"/><path d="M18.2 25.4l7.6-7.6" stroke="var(--yui-icon-rose)" stroke-width="2.6"/><circle cx="22" cy="21.6" r="5.6"/>',
  // Plugins, requests and warnings
  seal: '<path d="M11.2 18.4l-2.2 8 3.8-1.2 2.4 2 .8-5.4.8 5.4 2.4-2 3.8 1.2-2.2-8z" fill="var(--yui-icon-blush)"/><path d="M13.5 6.6A2.7 2.7 0 0 1 18.5 6.6A2.7 2.7 0 0 1 22.4 9.9A2.7 2.7 0 0 1 23.3 14.9A2.7 2.7 0 0 1 20.8 19.3A2.7 2.7 0 0 1 16 21A2.7 2.7 0 0 1 11.2 19.3A2.7 2.7 0 0 1 8.7 14.9A2.7 2.7 0 0 1 9.6 9.9A2.7 2.7 0 0 1 13.5 6.6z" fill="var(--yui-icon-rose)"/><path d="M12.4 13.6l2.6 2.6 4.6-5" stroke="var(--yui-icon-cream)" stroke-width="2.6"/>',
  folder:
    '<path d="M5.2 10a2.8 2.8 0 0 1 2.8-2.8h4.8l2.8 3H24a2.8 2.8 0 0 1 2.8 2.8v9.4a2.8 2.8 0 0 1-2.8 2.8H8a2.8 2.8 0 0 1-2.8-2.8z" fill="var(--yui-icon-butter)"/><path d="M5.2 14.8h21.6"/>',
  agent:
    '<path d="M16 10V6.8" stroke-width="2.2"/><circle cx="16" cy="5.9" r="1.8" fill="var(--yui-icon-rose)"/><rect x="6" y="10" width="20" height="14.6" rx="5.4" fill="var(--yui-icon-sky)"/><g fill="var(--yui-icon-line)" stroke="none"><circle cx="12" cy="16.4" r="1.7"/><circle cx="20" cy="16.4" r="1.7"/></g><path d="M13.6 20.4h4.8" stroke-width="2"/>',
  key: '<path d="M17.2 14H27v6.4h-3.6v-2.8h-2.2v2.8h-4z" fill="var(--yui-icon-butter)"/><circle cx="11.6" cy="16" r="6.4" fill="var(--yui-icon-butter)"/><circle cx="10.6" cy="16" r="1.9" fill="var(--yui-icon-cream)"/>',
  warn: '<path d="M14.1 6.7a2.2 2.2 0 0 1 3.8 0l9 15.7a2.2 2.2 0 0 1-1.9 3.3H7a2.2 2.2 0 0 1-1.9-3.3z" fill="var(--yui-icon-ember)"/><path d="M16 12.2v5.8" stroke="var(--yui-icon-cream)" stroke-width="2.8"/><circle cx="16" cy="21.8" r="1.6" fill="var(--yui-icon-cream)" stroke="none"/>',
  ask: '<path d="M16 6C9.8 6 5.5 9.8 5.5 14.7c0 3 1.7 5.6 4.4 7.1L9 26l5.1-2.6c.6.1 1.3.1 1.9.1 6.2 0 10.5-3.9 10.5-8.8S22.2 6 16 6z" fill="var(--yui-icon-butter)"/><path d="M13 12.2a3 3 0 1 1 4.4 2.7c-1 .5-1.4 1-1.4 2" stroke-width="2.4"/><circle cx="16" cy="19.8" r="1.4" fill="var(--yui-icon-line)" stroke="none"/>',
  // Things to do and sheets
  together:
    '<rect x="6.6" y="7" width="18.8" height="19.4" rx="3.4" fill="var(--yui-icon-butter)"/><rect x="11.8" y="4.8" width="8.4" height="4.8" rx="2.2" fill="var(--yui-icon-cream)"/><path d="M16 20.6c-3.6-2.5-5.3-4.3-5.3-6.3a2.8 2.8 0 0 1 5.3-1.2 2.8 2.8 0 0 1 5.3 1.2c0 2-1.7 3.8-5.3 6.3z" fill="var(--yui-icon-rose)" stroke="none"/><path d="M12.6 23h6.8" stroke-width="2"/>',
  sun: '<path d="M16 4.8v2M16 25.2v2M4.8 16h2M25.2 16h2M8.1 8.1l1.4 1.4M22.5 22.5l1.4 1.4M23.9 8.1l-1.4 1.4M9.5 22.5l-1.4 1.4" stroke="var(--yui-icon-sun)" stroke-width="2.6"/><circle cx="16" cy="16" r="6.2" fill="var(--yui-icon-butter)"/>',
  bell: '<path d="M16 5.6a7 7 0 0 0-7 7c0 5-2.4 6.6-2.4 8.8h18.8c0-2.2-2.4-3.8-2.4-8.8a7 7 0 0 0-7-7z" fill="var(--yui-icon-peach)"/><path d="M12.8 24.2a3.3 3.3 0 0 0 6.4 0" stroke-width="2.2"/>',
  doc: '<path d="M9.6 5.4h8.8l6.4 6.2v12.2a2.8 2.8 0 0 1-2.8 2.8H9.6a2.8 2.8 0 0 1-2.8-2.8V8.2a2.8 2.8 0 0 1 2.8-2.8z" fill="var(--yui-icon-cream)"/><path d="M18.2 5.6v6.2h6.4z" fill="var(--yui-icon-sky)"/><path d="M11 16.4h9.4M11 21h6.4" stroke-width="2.1"/>',
} as const satisfies Record<string, string>;

export type IconName = keyof typeof ICON_ART;
