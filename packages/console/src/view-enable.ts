// What the ticked modules' install still needs from the person. `accelerator status` says
// which questions there are; this asks them.
import { type Answers, unanswered } from "./answers";
import type { Need, Status } from "./api";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import type { State } from "./state";

interface Asking {
  readonly status: Status;
  readonly answers: Answers;
  // A run is followed: the questions wait for it.
  readonly held: boolean;
}

// A held fieldset disables every control in it.
const questions = (held: boolean, legend: string, body: Markup): Markup =>
  html`<fieldset${flag("disabled", held)}><legend>${legend}</legend>${body}</fieldset>`;

const signIn = (status: Status): Markup =>
  html`<p>This computer holds no password for ${status.instance}.</p>
    <button type="button" data-do="sign-in">Sign in to ${status.instance}</button>`;

const licences = (need: Need, answers: Answers): Markup =>
  html`
    <p>Tick the ones the client has. A module that needs a licence the client does not have is left out.</p>
    ${(need.licences ?? []).map(
      (l) =>
        html`<label class="choice"><input type="checkbox" id="licence-${l.id}" data-set="licence" value="${l.id}"${flag("checked", answers.licences.includes(l.id))}> ${l.label}</label>`,
    )}`;

const data = (answers: Answers): Markup =>
  html`<label class="choice"><input type="radio" id="data-demo" name="data" data-set="data" value="demo"${flag("checked", answers.data === "demo")}> The accelerator's demo data (fictional)</label>
    <label class="choice"><input type="radio" id="data-folder" name="data" data-set="data" value="folder"${flag("checked", answers.data === "folder")}> The client's own data, from a folder on this computer</label>
    ${
      answers.data === "folder"
        ? html`<label class="field" for="folder">The folder with the data templates, outside the workspace</label>
            <input type="text" id="folder" data-set="folder" value="${answers.folder}" size="60" required>`
        : NOTHING
    }`;

const domain = (need: Need, answers: Answers): Markup =>
  html`<label class="field" for="domain">The instance separates data by domain. The data goes into</label>
    <select id="domain" data-set="domain" required>
      <option value=""${flag("selected", answers.domain === "")}>Choose…</option>
      ${(need.domains ?? []).map(
        (d) => html`<option value="${d}"${flag("selected", d === answers.domain)}>${d}</option>`,
      )}
    </select>`;

function question(need: Need, asking: Asking): Markup {
  const { status, answers, held } = asking;
  if (need.kind === "sign-in") return questions(held, "Sign in", signIn(status));
  if (need.kind === "licences") {
    return questions(held, "The client's licences", licences(need, answers));
  }
  return need.kind === "data-source"
    ? questions(held, "Data", data(answers))
    : questions(held, "Domain", domain(need, answers));
}

// What the install covers: each module with what it provides (ADR-0073), the ones the ticked
// modules depend on included.
function selected(state: State, status: Status): Markup {
  const module = (id: string) => status.modules.find((m) => m.id === id);
  return html`<ul class="selected">${status.selected.map((id) => {
    const summary = module(id)?.summary ?? null;
    return html`<li><strong>${module(id)?.label ?? id}</strong> <code>${id}</code>${state.ticked.includes(id) ? "" : " (needed by the others)"}${
      summary === null ? NOTHING : html`<span class="summary">${summary}</span>`
    }</li>`;
  })}</ul>`;
}

export function enableView(state: State, screen: Omit<Asking, "held">): Markup {
  const { status, answers } = screen;
  const asking = { status, answers, held: state.working !== null };
  // The folder's text is the field's to require: see answers.ts.
  const waiting = unanswered(status, answers, true).length > 0 || status.unknown.length > 0;
  return html`<form data-form="plan" class="enable">
    <h2>Enable ${counted(status.selected.length, "module")} on ${status.instance}</h2>
    ${selected(state, status)}
    ${
      status.unknown.length === 0
        ? NOTHING
        : html`<p class="notice problem">The accelerator has no module named ${status.unknown.join(", ")}.</p>`
    }
    ${status.needs.length === 0 ? html`<p>The install needs nothing more from you.</p>` : status.needs.map((need) => question(need, asking))}
    <div class="actions">
      <button type="submit" class="primary"${flag("disabled", waiting || state.working !== null)}>Make the plan</button>
      <button type="button" data-do="board"${flag("disabled", state.working !== null)}>Back to the board</button>
    </div>
    <p class="hint">The plan first reads the instance as it is now. Nothing changes on the instance until you approve the plan.</p>
  </form>`;
}
