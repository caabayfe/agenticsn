// A list a client gives, as a table: a row at a time, or copied from a spreadsheet.
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { incomingView } from "./view-lists-file";
import type { Draft, WorkshopList } from "./workshop";

type Column = WorkshopList["columns"][number];

const name = (column: Column): string => (column.required ? `${column.label} *` : column.label);

function cellField(column: Column, at: number, row: number, value: string): Markup {
  const { asks, label, example } = column;
  // A row of its own: the page then starts each new row in its first field.
  const id = `ws-row-${row}-${at}`;
  const first = flag("autofocus", at === 0);
  const field = html`<label class="field" for="${id}">${name(column)}</label>`;
  if (asks.closed) {
    return html`<div>${field}<select id="${id}"${first} data-set="workshop-cell:${at}"><option value=""${flag("selected", value === "")}>Choose…</option>${asks.choices.map(
      (c) => html`<option value="${c}"${flag("selected", c === value)}>${c}</option>`,
    )}</select></div>`;
  }
  const hint = asks.hint ?? (example === null ? null : `such as ${example}`);
  return html`<div>${field}<input type="text" id="${id}"${first} data-set="workshop-cell:${at}" value="${value}" list="ws-names-${at}" autocomplete="off" aria-label="${label}">
    <datalist id="ws-names-${at}">${asks.choices.map((c) => html`<option value="${c}"></option>`)}</datalist>${hint === null ? NOTHING : html`<p class="hint">${hint}</p>`}</div>`;
}

function rowForm(
  state: State,
  list: WorkshopList,
  draft: Extract<Draft, { readonly kind: "row" }>,
): Markup {
  const busy = whileWorking(state);
  return html`<form data-form="workshop-save" class="ws-form"><h4>${draft.row === null ? "A new row" : `Row ${draft.row}`}</h4>
    <div class="ws-cells">${list.columns.map((column, at) => cellField(column, at, draft.row ?? list.rows.length + 1, draft.cells[at] ?? ""))}</div>
    <div class="actions"><button type="submit" class="primary"${busy}>${draft.row === null ? "Add" : "Save"}</button>
      <button type="button" class="quiet" data-do="workshop-cancel"${busy}>${draft.row === null ? "Done" : "Cancel"}</button></div></form>`;
}

function pasteForm(
  state: State,
  list: WorkshopList,
  draft: Extract<Draft, { readonly kind: "paste" }>,
): Markup {
  const busy = whileWorking(state);
  return html`<form data-form="workshop-save" class="ws-form"><h4>Copy rows from a spreadsheet</h4>
    <p class="hint">The columns, in this order. Copy them into a spreadsheet to ask the client for the list:</p>
    <pre>${list.columns.map(name).join("\t")}</pre>
    <label class="field" for="ws-paste">Paste the rows here</label>
    <textarea id="ws-paste" autofocus data-set="workshop-write:text" rows="6" spellcheck="false">${draft.text}</textarea>
    <p class="hint">With their headings, the columns can be in any order and have other names: you match them next.</p>
    <div class="actions"><button type="submit" class="primary"${busy}>Next: check the columns</button>
      ${list.rows.length === 0 ? NOTHING : html`<button type="button" data-do="workshop-replace"${busy}>Use them instead of the ${counted(list.rows.length, "row")} here</button>`}
      <button type="button" class="quiet" data-do="workshop-cancel"${busy}>Cancel</button></div></form>`;
}

const LOOKED_FOR = "The comparison looks for it in their ServiceNow";

function rows(state: State, list: WorkshopList): Markup {
  if (list.rows.length === 0) return NOTHING;
  const busy = whileWorking(state);
  const line = (cells: readonly string[], i: number): Markup => {
    const row = i + 1;
    const open = list.open.filter((o) => o.row === row);
    // A name no list has is a mistake only if their ServiceNow does not have it either.
    const wrong = open.map((o) => (o.unknown ? `${o.what}. ${LOOKED_FOR}` : o.what));
    const isWrong = open.some((o) => !o.unknown);
    const at = JSON.stringify({ list: list.name, row });
    return html`<tr${isWrong ? html` class="wrong"` : NOTHING}><td class="hint">${row}</td>${cells.map((text) => html`<td>${text}</td>`)}
      <td class="actions"><button type="button" class="link" data-do="workshop-row" data-value="${at}" aria-label="Change row ${row}"${busy}>Change</button> <button type="button" class="link" data-do="workshop-remove" data-value="${at}" aria-label="Remove row ${row}"${busy}>Remove</button></td></tr>
      ${wrong.length === 0 ? NOTHING : html`<tr class="why"><td></td><td colspan="${list.columns.length + 1}" class="${isWrong ? "left-to" : "hint"}">${wrong.join(". ")}</td></tr>`}`;
  };
  return html`<div class="ws-table"><table><thead><tr><th></th>${list.columns.map((c) => html`<th>${name(c)}</th>`)}<th></th></tr></thead><tbody>${list.rows.map(line)}</tbody></table></div>`;
}

export function listEditor(state: State, list: WorkshopList): Markup {
  const { draft, lists } = state.workshop;
  const { incoming } = lists;
  const busy = whileWorking(state);
  const listed = draft?.kind === "row" || draft?.kind === "paste" ? draft : null;
  const mine = listed?.list === list.name ? listed : null;
  const id = list.name.replaceAll(/\W+/g, "-");
  return html`<section class="ws-list"><h4>${list.name} <span class="hint">${list.rows.length === 0 ? "empty" : counted(list.rows.length, "row")}</span></h4>
    <p class="hint">${list.say}.</p>${rows(state, list)}
    ${
      incoming?.from.kind === "rows" && incoming.from.list === list.name
        ? incomingView(state, incoming)
        : mine === null
          ? html`<div class="actions"><button type="button" id="ws-add-${id}" data-do="workshop-row" data-value="${JSON.stringify({ list: list.name })}"${busy}>Add a row</button>
            <button type="button" id="ws-paste-${id}" data-do="workshop-paste" data-value="${list.name}"${busy}>Paste from a spreadsheet</button></div>`
          : mine.kind === "row"
            ? rowForm(state, list, mine)
            : pasteForm(state, list, mine)
    }</section>`;
}
