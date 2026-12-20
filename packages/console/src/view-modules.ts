// A group of the board and its modules, one tile each.
import type { Module, Status } from "./api";
import { type Group, shownOf, tally } from "./groups";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { type State, selectable, tickedWithOthers } from "./state";

const STATES: Readonly<Record<Module["state"] | "installed", string>> = {
  installed: "Installed",
  ready: "Ready",
  "needs-components": "Ready: the install activates what it needs",
  "not-entitled": "Needs a licensed product",
  blocked: "Blocked",
  unknown: "Not read yet",
};

export const stateOf = (module: Module) => (module.installed ? "installed" : module.state);

// What a tile needs besides its module.
export interface Tiles {
  readonly state: State;
  readonly board: Status;
  readonly name: (module: Module) => string;
  readonly tag: (module: Module) => string;
}

function details(module: Module, board: Status): Markup[] {
  const label = (id: string) => board.licences.find((l) => l.id === id)?.label ?? id;
  return [
    html`Module <code>${module.id}</code>`,
    ...(module.dependsOn.length === 0 ? [] : [html`Needs ${module.dependsOn.join(", ")}`]),
    ...module.components.map((c) => html`${c.kind} <code>${c.id}</code>: ${c.state}`),
    ...(module.waitsOn.length === 0 ? [] : [html`Waits on ${module.waitsOn.join(", ")}`]),
    ...module.licences.map((id) => html`Licence: ${label(id)}`),
    ...(module.demo ? [html`Demo module: installed only with the demo data`] : []),
    ...(module.report === null ? [] : [html`Report: <code>${module.report}</code>`]),
  ];
}

// The tick of a module that can be installed; a mark for one that cannot.
function pick(tiles: Tiles, module: Module): Markup {
  const { state } = tiles;
  if (!selectable(state, module)) {
    return html`<span class="sign" aria-hidden="true">${module.installed ? "✓" : "·"}</span>`;
  }
  const ticked = state.ticked.includes(module.id);
  return html`<input type="checkbox" id="module-${module.id}" data-set="module" value="${module.id}"${flag("checked", ticked)}${flag("disabled", state.working !== null)}>`;
}

// What the module provides, as its sheet opens (ADR-0073); a module nothing describes says so.
const summary = (module: Module): Markup =>
  module.summary === null
    ? html`<p class="summary none">No description yet</p>`
    : html`<p class="summary">${module.summary}</p>`;

function tile(tiles: Tiles, module: Module): Markup {
  const kind = stateOf(module);
  const open = tiles.state.opened === module.id;
  const busy = tiles.state.working !== null;
  const tag = tiles.tag(module);
  const name = selectable(tiles.state, module)
    ? html`<label class="name" for="module-${module.id}">${tiles.name(module)}</label>`
    : html`<span class="name">${tiles.name(module)}</span>`;
  return html`<li class="tile ${kind}${open ? " open" : ""}" data-module="${module.id}">
    ${pick(tiles, module)}
    <div class="what">
      ${name}
      <span class="tags"><span class="chip">${STATES[kind]}</span>${module.demo ? html`<span class="demo">Demo</span>` : NOTHING}${tag === "" ? NOTHING : html`<span class="tag">${tag}</span>`}</span>
    </div>
    <span class="more">
      <button id="about-${module.id}" class="quiet" data-do="about" data-value="${module.id}"${flag("disabled", busy)}>About</button>
      <button id="detail-${module.id}" class="quiet" data-do="detail" data-value="${module.id}" aria-expanded="${String(open)}">${open ? "Hide" : "Details"}</button>
    </span>
    ${summary(module)}
    ${open ? html`<ul class="details">${details(module, tiles.board).map((d) => html`<li>${d}</li>`)}</ul>` : NOTHING}
  </li>`;
}

// "1 needs", "2 need".
export const needing = (count: number): string => (count === 1 ? "needs" : "need");

// "22 modules: 20 installed, 2 ready".
function counts(group: Group): string {
  const { total, installed, ready, licensed, blocked } = tally(group.modules);
  const parts = [
    ...(installed === 0 ? [] : [`${installed} installed`]),
    ...(ready === 0 ? [] : [`${ready} ready`]),
    ...(licensed === 0 ? [] : [`${licensed} ${needing(licensed)} a licensed product`]),
    ...(blocked === 0 ? [] : [`${blocked} blocked`]),
  ];
  return `${counted(total, "module")}${parts.length === 0 ? "" : `: ${parts.join(", ")}`}`;
}

// The modules of the group its tick adds: those that can be ticked and are not, demo ones apart.
const untickedIn = (state: State, group: Group): number =>
  group.modules.filter((m) => tickedWithOthers(state, m) && !state.ticked.includes(m.id)).length;

export function groupView(tiles: Tiles, group: Group): Markup {
  const { state } = tiles;
  const shown = shownOf(group.modules, state.show);
  if (shown.length === 0) return NOTHING;
  const folded = state.folded.includes(group.key);
  const { total, installed } = tally(group.modules);
  const free = untickedIn(state, group);
  return html`<section class="group${folded ? " folded" : ""}">
    <div class="group-head">
      <button id="fold-${group.key}" class="fold" data-do="fold" data-value="${group.key}" aria-expanded="${String(!folded)}"><span class="caret" aria-hidden="true">${folded ? "▸" : "▾"}</span> ${group.title}</button>
      <span class="count">${counts(group)}</span>
      <progress max="${total}" value="${installed}" aria-label="${installed} of ${total} installed"></progress>
      ${
        free === 0
          ? NOTHING
          : html`<button class="quiet" data-do="tick-group" data-value="${group.key}"${flag("disabled", state.working !== null)}>Tick the ${free} ready</button>`
      }
    </div>
    ${group.note === "" || folded ? NOTHING : html`<p class="note">${group.note}</p>`}
    ${folded ? NOTHING : html`<ul class="tiles">${shown.map((m) => tile(tiles, m))}</ul>`}
  </section>`;
}
