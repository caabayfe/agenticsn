// Line icons, drawn in the page: it loads nothing from outside (ADR-0071). Each is markup
// written here, never data.
import { html, type Markup } from "./html";

const SHAPES = {
  instances: html`<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>`,
  modules: html`<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><path d="M17 14v6M14 17h6"/>`,
  settings: html`<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>`,
  sets: html`<path d="M4 8.5 12 4l8 4.5-8 4.5z"/><path d="M4 8.5v7L12 20l8-4.5v-7M12 13v7"/>`,
  plugin: html`<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>`,
  search: html`<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>`,
  health: html`<path d="M3 12.5h4l2.5-6 4 11 2.5-5h5"/>`,
  tasks: html`<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>`,
  list: html`<path d="m4 6 1.5 1.5L8 5M4 12l1.5 1.5L8 11M4 18l1.5 1.5L8 17M12 6.5h8M12 12.5h8M12 18.5h8"/>`,
  check: html`<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  close: html`<path d="M6 6l12 12M18 6 6 18"/>`,
  alert: html`<path d="M12 6.5v7M12 17.5h.01"/>`,
  lock: html`<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>`,
  chevron: html`<path d="m6 9 6 6 6-6"/>`,
  flow: html`<rect x="3" y="4" width="8" height="6" rx="1.8"/><rect x="13" y="14" width="8" height="6" rx="1.8"/><path d="M11 7h3a3 3 0 0 1 3 3v4"/>`,
  needed: html`<path d="M6 5v6a3 3 0 0 0 3 3h9"/><path d="m14 10 4 4-4 4"/>`,
  people: html`<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.5a6.5 6.5 0 0 1 13 0M16 5.5a3.5 3.5 0 0 1 0 6.5M18.5 14.5a6.5 6.5 0 0 1 3 5"/>`,
  process: html`<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5"/>`,
} as const;

export type Icon = keyof typeof SHAPES;

export const icon = (name: Icon, size = 16): Markup =>
  html`<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${SHAPES[name]}</svg>`;
