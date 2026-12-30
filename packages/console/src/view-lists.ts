// A client's data (ADR-0092): their lists and the Excel files they come in, then what their
// instance has of them, then what was added.
import type { ClientWorkshop, WorkshopGuide } from "./api";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { comparedView, loadedView } from "./view-lists-compare";
import { incomingView } from "./view-lists-file";
import { workshopView } from "./view-workshop";
import { listEditor } from "./view-workshop-list";
import { listIn, type WorkshopList } from "./workshop";

const STEPS = { lists: "Their lists", compare: "Compare", result: "Result" } as const;

const steps = (state: State): Markup =>
  html`<ol class="ls-steps">${(["lists", "compare", "result"] as const).map(
    (at, i) =>
      html`<li${state.workshop.lists.at === at ? html` aria-current="step"` : NOTHING}><span>${i + 1}</span> ${STEPS[at]}</li>`,
  )}</ol>`;

// A file field that looks like a button: the browser's own has words of its own.
const chooseFile = (state: State): Markup =>
  html`<label class="ls-file" for="ls-file">Import an Excel file<input type="file" id="ls-file" accept=".xlsx" data-set="lists-file"${whileWorking(state)}></label>`;

const download = (state: State, id: string, rows: number, list: string): Markup => {
  const busy = whileWorking(state);
  return html`${
    rows === 0
      ? NOTHING
      : html`<button type="button" id="ls-down-${id}" data-do="lists-download" data-value="${list}"${busy}>Download with the ${counted(rows, "row")} so far</button>`
  }<button type="button" id="ls-empty-${id}" data-do="lists-download-empty" data-value="${list}"${busy}>Download it empty</button>`;
};

function excel(state: State, guide: WorkshopGuide, client: ClientWorkshop): Markup {
  const { file: chosen, incoming } = state.workshop.lists;
  const file = guide.files.find((f) => f.id === chosen) ?? guide.files[0];
  if (file === undefined) return NOTHING;
  const rows = file.lists.reduce((sum, name) => sum + (listIn(client, name)?.rows.length ?? 0), 0);
  return html`<section class="part ls-excel"><h2>Excel files for the client</h2>
    <p class="hint">One file for everything, or one for each process, to send to its owner. It is made when you press the button, so it is always the latest.</p>
    <label class="field" for="ls-pick">Which file</label>
    <select id="ls-pick" data-set="lists-pick"${whileWorking(state)}>${guide.files.map(
      (f) => html`<option value="${f.id}"${flag("selected", f.id === file.id)}>${f.title}</option>`,
    )}</select>
    <p class="hint">${counted(file.lists.length, "list")}: ${file.lists.join(", ")}.</p>
    <div class="actions">${download(state, "file", rows, "")}${chooseFile(state)}</div>
    ${incoming?.from.kind === "workbook" ? incomingView(state, incoming) : NOTHING}</section>`;
}

const GROUPS = [
  ["add", "Added to ServiceNow", "Only what is new is added. Nothing that is there changes."],
  ["install", "Our settings", "Not records of theirs: an install of the accelerator takes these."],
  ["hand", "For an administrator", "The page collects and checks these. A person sets them up."],
] as const;

function listRow(state: State, list: WorkshopList): Markup {
  const wrong = new Set(list.open.filter((o) => !o.unknown).map((o) => o.row)).size;
  const says =
    wrong > 0
      ? html`<span class="left-to">${counted(wrong, "row")} to correct</span>`
      : list.rows.length === 0
        ? html`<span class="hint">Empty</span>`
        : html`<span class="stands installed">${counted(list.rows.length, "row")}</span>`;
  return html`<li class="ls-list"><div><h4>${list.name}</h4><p class="hint">${list.say}</p></div>${says}
    <button id="ls-open-${list.name.replaceAll(/\W+/g, "-")}" data-do="lists-open" data-value="${list.name}"${whileWorking(state)}>Open</button></li>`;
}

function all(state: State, guide: WorkshopGuide, client: ClientWorkshop): Markup {
  const rows = client.lists.some((l) => l.kind === "add" && l.rows.length > 0);
  const { instance } = state;
  return html`${excel(state, guide, client)}
    ${GROUPS.map(([kind, title, why]) => {
      const lists = client.lists.filter((l) => l.kind === kind);
      return lists.length === 0
        ? NOTHING
        : html`<section class="part"><h2>${title}</h2><p class="hint">${why}</p><ul class="bare">${lists.map((l) => listRow(state, l))}</ul></section>`;
    })}
    <section class="part"><h2>Next: compare with ${instance ?? "their instance"}</h2>
      <p>${instance === null ? "Choose their instance first, at the side." : `See what is new, and what is already there. This changes nothing on ${instance}.`}</p>
      <div class="actions"><button id="ls-compare" class="primary" data-do="lists-compare"${flag("disabled", !rows || instance === null || state.working !== null)}>Compare</button>${rows ? NOTHING : html`<span class="hint">There are no rows to add yet.</span>`}</div></section>`;
}

function one(state: State, list: WorkshopList): Markup {
  return html`<p><button id="ls-all" class="quiet" data-do="lists-open" data-value=""${whileWorking(state)}>← All lists</button></p>
    ${listEditor(state, list)}
    <div class="actions">${download(state, "list", list.rows.length, list.name)}</div>`;
}

function step(state: State, guide: WorkshopGuide, client: ClientWorkshop): Markup {
  const { at, compared, loaded, open } = state.workshop.lists;
  if (at === "result" && loaded !== null) return loadedView(state, loaded);
  if (at === "compare" && compared !== null) return comparedView(state, compared);
  const list = open === null ? undefined : listIn(client, open);
  return list === undefined ? all(state, guide, client) : one(state, list);
}

export function listsView(state: State): Markup {
  const { guide, client, lists } = state.workshop;
  if (guide === null || client === null) return workshopView(state);
  return html`<article class="workshop"><p><button id="ws-clients" class="quiet" data-do="workshop-clients"${whileWorking(state)}>← All clients</button></p>
    <h1>${client.client}: their data</h1>${steps(state)}
    ${lists.note === null ? NOTHING : html`<p class="ls-note" role="status">${lists.note}</p>`}
    ${step(state, guide, client)}</article>`;
}
