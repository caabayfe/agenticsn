// Choosing what to install (ADR-0080): the licences first, then the processes, each with its
// modules to leave out one by one. It words what the choice comes to.
import type { Answers } from "./answers";
import { licencesAnswered } from "./flow-pick";
import { namer } from "./groups";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { type Choice, choiceOf, type PickedModule, type Row } from "./pick";
import { NO_PICKS } from "./picks";
import type { State } from "./state";
import { licenceChoices } from "./view-panel-needs";

const and = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const UNLICENSED = "a licence that is not ticked";

// What a process comes to, in one line.
function said(row: Row): string {
  const { modules, unlicensed, count, neededBy, installed } = row;
  if (modules.length === 0 && count === 0) {
    if (unlicensed > 0) return `Needs ${UNLICENSED}`;
    return installed > 0 ? "Nothing left to install" : "Nothing here can be installed";
  }
  const there = installed === 0 ? "" : `, ${installed} already there`;
  const more =
    unlicensed === 0 ? "" : `. ${unlicensed} ${unlicensed === 1 ? "needs" : "need"} ${UNLICENSED}`;
  if (row.on) return `${count} of ${counted(modules.length, "module")}${there}${more}`;
  if (count === 0) return `${counted(modules.length, "module")}${there}${more}`;
  const one = count === 1;
  return `${counted(count, "module")} ${one ? "comes" : "come"} along: ${and(neededBy)} ${neededBy.length === 1 ? "needs" : "need"} ${one ? "it" : "them"}`;
}

const brought = ({ key, brings, narrow }: Row): Markup =>
  html`${brings.length === 0 ? NOTHING : html`<p class="brings">Also brings ${and(brings.map((b) => `${b.count} from ${b.title}`))}.</p>`}${
    narrow === "no"
      ? NOTHING
      : html`<label class="choice brings"><input type="checkbox" id="only-${key}" data-set="pick-only" value="${key}"${flag("checked", narrow === "is")}> <span>Only for the processes ticked</span></label>`
  }`;

function moduleTick({ module, on, waitsOn }: PickedModule, name: (id: string) => string): Markup {
  const why = waitsOn.length === 0 ? "" : `Left out: it needs ${and(waitsOn.map(name))}`;
  return html`<li><label class="choice"><input type="checkbox" id="pick-module-${module.id}" data-set="pick-module" value="${module.id}"${flag("checked", on)}> <span>${name(module.id)}${why === "" ? NOTHING : html` <span class="why-out">${why}</span>`}</span></label></li>`;
}

function process(row: Row, open: boolean, name: (id: string) => string): Markup {
  return html`<li class="pick-row">
    <div class="pick-line"><label class="choice"><input type="checkbox" id="pick-${row.key}" data-set="pick" value="${row.key}"${flag("checked", row.on)}${flag("disabled", row.modules.length === 0)}> <span><b>${row.title}</b><span class="hint">${said(row)}</span></span></label>
    ${row.on ? html`<button type="button" id="open-${row.key}" class="quiet pick-open" data-do="pick-open" data-value="${row.key}" aria-expanded="${String(open)}" aria-label="Choose the modules of ${row.title}">${open ? "Hide" : "Choose modules"}</button>` : NOTHING}</div>
    ${row.on ? brought(row) : NOTHING}
    ${row.on && open ? html`<ul class="pick-modules">${row.modules.map((m) => moduleTick(m, name))}</ul>` : NOTHING}
  </li>`;
}

const licences = (state: State, answers: Answers): Markup => {
  const all = state.board?.licences ?? [];
  return all.length === 0
    ? NOTHING
    : html`<fieldset><legend>The client's licences</legend>
      <p>They decide what you can pick. Tick every one the client has, the smaller ones too.</p>
      ${licenceChoices(all, answers)}</fieldset>`;
};

const sum = (choice: Choice): Markup =>
  choice.total === 0
    ? html`<p class="pick-sum">Nothing is chosen yet.</p>`
    : html`<p class="pick-sum"><b>${counted(choice.total, "module")} to install</b>, with what they need. The rest can be added later.</p>`;

export function pickView(
  state: State,
  answers: Answers,
): { readonly body: Markup; readonly foot: Markup } {
  const picks = answers.picks ?? NO_PICKS;
  const choice = choiceOf(state, picks, answers.licences);
  const modules = state.board?.modules ?? [];
  const naming = namer(modules);
  const name = (id: string) => {
    const module = modules.find((m) => m.id === id);
    return module === undefined ? id : naming(module);
  };
  const answered = licencesAnswered(state);
  return {
    body: html`${licences(state, answers)}
      <h3>Processes</h3>
      <p class="pick-all"><button type="button" id="pick-everything" data-do="pick-all" data-value="on">Pick all</button> <button type="button" id="pick-nothing" data-do="pick-all" data-value="off">Clear</button></p>
      <ul class="picks">${choice.rows.map((r) => process(r, picks.open === r.key, name))}</ul>
      <p class="hint">${icon("lock", 13)} Demo modules are never picked here: choose them with Select several.</p>`,
    foot: html`${sum(choice)}<button type="button" id="pick-done" class="primary big" data-do="pick-done"${flag("disabled", choice.chosen.length === 0 || !answered)}>Continue</button>
      ${answered ? NOTHING : html`<p class="hint">Answer the licences first.</p>`}`,
  };
}
