// The six pictures of a story (ADR-0093), drawn from words alone.
import type { Story } from "./flow-story";
import { html, type Markup, NOTHING } from "./html";

type Picture = Story["scenes"][number]["picture"];

const ARROW = html`<svg viewBox="0 0 34 20" aria-hidden="true"><path d="M2 10h27M21 3l8 7-8 7"/></svg>`;

const buttons = (picture: Picture): Markup =>
  picture.buttons.length === 0
    ? NOTHING
    : html`<div class="st-buttons">${picture.buttons.map((text) => html`<span>${text}</span>`)}</div>`;

const note = (picture: Picture): Markup =>
  picture.note === null ? NOTHING : html`<p class="st-note">${picture.note}</p>`;

const title = (picture: Picture): Markup => html`<p class="st-title">${picture.title}</p>`;

const form = (picture: Picture): Markup =>
  html`${title(picture)}${picture.rows.map(
    (row) => html`<p class="st-label">${row.name}</p><p class="st-box">${row.text}</p>`,
  )}${buttons(picture)}`;

const clock = (picture: Picture): Markup =>
  html`${title(picture)}<svg class="st-clock" aria-hidden="true"><rect width="100%" height="24" y="5"/>${picture.rows.map(
    (row) => html`<line x1="${row.share ?? 100}%" x2="${row.share ?? 100}%" y1="0" y2="34"/>`,
  )}</svg><dl class="st-times">${picture.rows.map(
    (row) => html`<div><dt>${row.name}</dt><dd>${row.text}</dd></div>`,
  )}</dl>${note(picture)}`;

const ticket = (picture: Picture): Markup =>
  html`${title(picture)}${picture.rows.map(
    (row) => html`<p class="st-box${row.mark ? " marked" : ""}"><b>${row.name}</b> ${row.text}</p>`,
  )}${note(picture)}`;

const days = (picture: Picture): Markup =>
  html`${title(picture)}<ol class="st-days">${picture.days.map(
    (day, i) =>
      html`<li${i === picture.days.length - 1 ? html` class="marked"` : NOTHING}>${day.slice(0, 2)}</li>`,
  )}</ol>${note(picture)}`;

const email = (picture: Picture): Markup =>
  html`${note(picture)}${title(picture)}${picture.rows.map((row) => html`<p class="st-box">${row.text}</p>`)}${buttons(picture)}`;

// A route is one step after another, each from one card to the next.
const route = (picture: Picture): Markup =>
  html`${title(picture)}${picture.rows.map(
    (row) =>
      html`<div class="st-route"><p class="st-card">${row.name}</p>${ARROW}<p class="st-card">${row.text}</p></div>`,
  )}${note(picture)}`;

const DRAWN = { form, clock, ticket, days, email } as const;

export function pictureView(picture: Picture): Markup {
  return picture.kind === "route"
    ? html`<div class="st-picture">${route(picture)}</div>`
    : html`<div class="st-picture"><div class="st-card">${DRAWN[picture.kind](picture)}</div></div>`;
}
