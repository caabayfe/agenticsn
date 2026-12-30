// Rows on their way into a client's lists: which list each sheet is, which column is which, and
// what taking them would change (ADR-0092, decision 8).
import type { MatchedLists } from "./api";
import type { Incoming } from "./client-data";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { listIn } from "./workshop";

type Sheet = MatchedLists["sheets"][number];

function columns(state: State, sheet: Sheet, at: number): Markup {
  const { client } = state.workshop;
  const list = client === null || sheet.list === null ? undefined : listIn(client, sheet.list);
  if (list === undefined) return NOTHING;
  const busy = whileWorking(state);
  const choice = (label: string, chosen: string | null) =>
    html`<option value="${label}"${flag("selected", label === chosen)}>${label}</option>`;
  const missing = list.columns.filter((c) => c.required && sheet.missing.includes(c.label));
  return html`<details id="ls-columns-${at}"${flag("open", sheet.columns.some((c) => c.label === null) || missing.length > 0)}><summary>Their columns and ours</summary>
    <div class="ws-table"><table><thead><tr><th>In the file</th><th>First value</th><th>Our column</th></tr></thead><tbody>${sheet.columns.map(
      (column, i) =>
        html`<tr><td>${column.heading}</td><td class="hint">${column.sample}</td><td><select id="ls-column-${at}-${i}" aria-label="Our column for ${column.heading}" data-set="lists-column:${JSON.stringify({ sheet: sheet.sheet, heading: column.heading })}"${busy}><option value="">Leave it out</option>${list.columns.map((c) => choice(c.label, column.label))}</select></td></tr>`,
    )}</tbody></table></div></details>
    ${missing.length === 0 ? NOTHING : html`<p class="left-to">Needed, and not in the file: ${missing.map((c) => c.label).join(", ")}.</p>`}`;
}

function sheetView(state: State, sheet: Sheet, at: number, fixed: boolean): Markup {
  const lists = state.workshop.client?.lists ?? [];
  const says =
    sheet.list === null
      ? `${counted(sheet.rows, "row")}, not taken`
      : `${sheet.added} new, ${sheet.changed} changed, ${sheet.same} the same`;
  return html`<section class="ls-sheet">${
    fixed
      ? html`<p><b>${says}</b></p>`
      : html`<div class="ls-goes"><b>${sheet.sheet}</b><label for="ls-sheet-${at}">goes to</label>
          <select id="ls-sheet-${at}" data-set="lists-sheet:${sheet.sheet}"${whileWorking(state)}><option value="">No list: leave it out</option>${lists.map(
            (l) =>
              html`<option value="${l.name}"${flag("selected", l.name === sheet.list)}>${l.name}</option>`,
          )}</select><span class="hint">${says}</span></div>`
  }${columns(state, sheet, at)}</section>`;
}

export function incomingView(state: State, { from, sheets }: Incoming): Markup {
  const title = from.kind === "workbook" ? from.name : "The rows you pasted";
  if (sheets === null) return html`<div class="ws-form"><h4>${title}</h4><p>Reading it…</p></div>`;
  const busy = whileWorking(state);
  const shown = sheets.filter((s) => s.rows > 0);
  const changes = shown.reduce((sum, s) => sum + s.added + s.changed, 0);
  return html`<div class="ws-form" role="region" aria-label="What ${title} would change"><h4>${title}</h4>
    ${shown.length === 0 ? html`<p>It has no rows.</p>` : shown.map((sheet, i) => sheetView(state, sheet, i, from.kind === "rows"))}
    <div class="actions">${changes === 0 ? NOTHING : html`<button type="button" id="ls-take" class="primary" data-do="lists-take"${busy}>Take these rows</button>`}
      <button type="button" id="ls-drop" class="quiet" data-do="lists-drop"${busy}>${changes === 0 ? "Close" : "Cancel"}</button></div></div>`;
}
