// Where a module stands on the instance, on its own page: its state and its Install button, what
// it lacks, the modules it needs and those that need it. All of it is `accelerator status`'.

import type { Module, Status } from "./api";
import { namer } from "./groups";
import { html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { doing, standing } from "./view-modules";

function related(state: State, board: Status, title: string, modules: readonly Module[]): Markup {
  if (modules.length === 0) return NOTHING;
  const name = namer(board.modules);
  return html`<div class="related"><h3>${title}</h3><ul>${modules.map(
    (m) =>
      html`<li><button class="link" data-do="about" data-value="${m.id}"${whileWorking(state)}>${name(m)}</button> ${standing(state, board, m)}</li>`,
  )}</ul></div>`;
}

export function standingOn(state: State, id: string | null): Markup {
  const { board } = state;
  const module = board?.modules.find((m) => m.id === id);
  if (board === null || module === undefined) return NOTHING;
  const licence = (l: string) => board.licences.find((b) => b.id === l)?.label ?? l;
  const facts = [
    ...module.components.map((c) => html`${c.kind} <code>${c.id}</code>: ${c.state}`),
    ...module.waitsOn.map((w) => html`Waits on <code>${w}</code>`),
    ...module.licences.map((l) => html`Licence: ${licence(l)}`),
    ...(module.demo ? [html`Demo module: installed only with the demo data`] : []),
    ...(module.report === null ? [] : [html`Report: <code>${module.report}</code>`]),
  ];
  // Several are chosen on the Modules page; here the button installs this one.
  const alone: State = { ...state, selecting: false };
  return html`<section class="standing" aria-label="On ${board.instance}">
    <div class="now"><span>On <b>${board.instance}</b></span>${doing(alone, board, module)}</div>
    ${facts.length === 0 ? NOTHING : html`<ul class="facts">${facts.map((f) => html`<li>${f}</li>`)}</ul>`}
    ${related(
      state,
      board,
      "It needs",
      board.modules.filter((m) => module.dependsOn.includes(m.id)),
    )}
    ${related(
      state,
      board,
      "Needed by",
      board.modules.filter((m) => m.dependsOn.includes(module.id)),
    )}
  </section>`;
}
