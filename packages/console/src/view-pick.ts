// Choosing what to install (ADR-0080): the licences first, then the processes, each with its
// modules to leave out one by one. It words what the choice comes to, which the console works out.
import type { Answers } from "./answers";
import type { Choice, Status } from "./api";
import { choiceKnown } from "./flow-ask";
import { licencesAnswered } from "./flow-pick";
import { namer } from "./groups";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import type { Panel } from "./panel";
import { NO_PICKS, type Picks } from "./picks";
import type { State } from "./state";
import { licenceChoices } from "./view-panel-needs";

type Row = Choice["processes"][number];
type Process = Status["processes"][number];
// How the accelerator's processes and modules are called, by id.
interface Names {
  readonly process: (id: string) => string;
  readonly module: (id: string) => string;
}

const and = (names: readonly string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

const UNLICENSED = "a licence that is not ticked";

// What a process comes to, in one line.
function said(row: Row, on: boolean, names: Names): string {
  const { modules, unlicensed, count, neededBy, installed } = row;
  if (modules.length === 0 && count === 0) {
    if (unlicensed > 0) return `Needs ${UNLICENSED}`;
    return installed > 0 ? "Nothing left to install" : "Nothing here can be installed";
  }
  const there = installed === 0 ? "" : `, ${installed} already there`;
  const more =
    unlicensed === 0 ? "" : `. ${unlicensed} ${unlicensed === 1 ? "needs" : "need"} ${UNLICENSED}`;
  if (on) return `${count} of ${counted(modules.length, "module")}${there}${more}`;
  if (count === 0) return `${counted(modules.length, "module")}${there}${more}`;
  const one = count === 1;
  return `${counted(count, "module")} ${one ? "comes" : "come"} along: ${and(neededBy.map(names.process))} ${neededBy.length === 1 ? "needs" : "need"} ${one ? "it" : "them"}`;
}

// What it brings along, and what it leaves out until the rest is there.
function around({ brings, modules }: Row, names: Names): Markup {
  const waiting = modules.filter((m) => m.waits !== null).length;
  return html`${brings.length === 0 ? NOTHING : html`<p class="brings">Also brings ${and(brings.map((b) => `${b.count} from ${names.process(b.id)}`))}.</p>`}${
    waiting === 0
      ? NOTHING
      : html`<p class="brings">${counted(waiting, "module")} left out until what ${waiting === 1 ? "it needs" : "they need"} is picked or installed.</p>`
  }`;
}

function moduleTick(module: Row["modules"][number], without: Picks["without"], names: Names) {
  const { id, waitsOn, waits } = module;
  const out =
    waitsOn.length > 0
      ? `Left out: it needs ${and(waitsOn.map(names.module))}`
      : waits === null
        ? ""
        : `Left out: it ${waits}`;
  const on = module.on && !without.includes(id);
  return html`<li><label class="choice"><input type="checkbox" id="pick-module-${id}" data-set="pick-module" value="${id}"${flag("checked", on)}${flag("disabled", waits !== null)}> <span>${names.module(id)}${out === "" ? NOTHING : html` <span class="why-out">${out}</span>`}</span></label></li>`;
}

function processRow(process: Process, row: Row, picks: Picks, names: Names): Markup {
  const { id, label, when } = process;
  const on = picks.processes.includes(id) && row.modules.length > 0;
  const open = picks.open === id;
  return html`<li class="pick-row">
    <div class="pick-line"><label class="choice"><input type="checkbox" id="pick-${id}" data-set="pick" value="${id}"${flag("checked", on)}${flag("disabled", row.modules.length === 0)}> <span><b>${label}</b>${when === undefined ? NOTHING : html`<span class="hint">${when}</span>`}<span class="hint">${said(row, on, names)}</span></span></label>
    ${on ? html`<button type="button" id="open-${id}" class="quiet pick-open" data-do="pick-open" data-value="${id}" aria-expanded="${String(open)}" aria-label="Choose the modules of ${label}">${open ? "Hide" : "Choose modules"}</button>` : NOTHING}</div>
    ${on ? around(row, names) : NOTHING}
    ${on && open ? html`<ul class="pick-modules">${row.modules.map((m) => moduleTick(m, picks.without, names))}</ul>` : NOTHING}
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

const sum = (total: number): Markup =>
  total === 0
    ? html`<p class="pick-sum">Nothing is chosen yet.</p>`
    : html`<p class="pick-sum"><b>${counted(total, "module")} to install</b>, with what they need. The rest can be added later.</p>`;

function namesOf(board: Status | null): Names {
  const modules = board?.modules ?? [];
  const naming = namer(modules);
  return {
    process: (id) => board?.processes.find((p) => p.id === id)?.label ?? id,
    module: (id) => {
      const module = modules.find((m) => m.id === id);
      return module === undefined ? id : naming(module);
    },
  };
}

export function pickView(
  state: State,
  { answers, choice }: Extract<Panel, { kind: "pick" }>,
): { readonly body: Markup; readonly foot: Markup } {
  const picks = answers.picks ?? NO_PICKS;
  const names = namesOf(state.board);
  const rows = (state.board?.processes ?? []).flatMap((process) => {
    const row = choice?.processes.find((p) => p.id === process.id);
    return row === undefined ? [] : [processRow(process, row, picks, names)];
  });
  const answered = licencesAnswered(state);
  const ready = choiceKnown(state) && choice !== null && choice.modules.length > 0;
  return {
    body: html`${licences(state, answers)}
      <h3>Processes</h3>
      <p class="pick-all"><button type="button" id="pick-everything" data-do="pick-all" data-value="on">Pick all</button> <button type="button" id="pick-nothing" data-do="pick-all" data-value="off">Clear</button></p>
      <ul class="picks">${rows}</ul>
      <p class="hint">${icon("lock", 13)} Demo modules are never picked here: choose them with Select several.</p>`,
    foot: html`${choice === null ? NOTHING : sum(choice.total)}<button type="button" id="pick-done" class="primary big" data-do="pick-done"${flag("disabled", !ready || !answered)}>Continue</button>
      ${answered ? NOTHING : html`<p class="hint">Answer the licences first.</p>`}`,
  };
}
