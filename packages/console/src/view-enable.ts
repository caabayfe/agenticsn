// What the ticked modules' install still needs from the person. `accelerator status` says
// which questions there are; this asks them.
import { type Answers, demoModules, unanswered } from "./answers";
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

// `a`, `b`: ids, as code.
const named = (ids: readonly string[]): Markup[] =>
  ids.map((id, index) => html`${index === 0 ? "" : ", "}<code>${id}</code>`);

// The client's own data: its folder, and the demo modules that cannot come with it.
function ownData(need: Need, answers: Answers): Markup {
  const demo = demoModules(need);
  return html`<label class="field" for="folder">The folder with the data templates, outside the workspace</label>
    <input type="text" id="folder" data-set="folder" value="${answers.folder}" size="60" required>
    ${
      demo.length === 0
        ? NOTHING
        : html`<p class="notice problem told">Demo modules are installed only with the demo data: ${named(demo)}. Go back to the board and untick them, or choose the demo data.</p>`
    }`;
}

// What the demo data brings for this selection, as status says it, and whose instance it is:
// the plan waits for that answer (owner, 2026-12-20: no demo on a client's instance).
function demoData(need: Need, asking: Asking): Markup {
  const { status, answers } = asking;
  const applications = need.demo?.applications ?? [];
  const demo = demoModules(need);
  const brought = [
    ...(demo.length === 0 ? [] : [html`<li>Demo modules: ${named(demo)}</li>`]),
    ...(applications.length === 0
      ? []
      : [
          html`<li>ServiceNow applications installed with their own demo data: ${named(applications)}</li>`,
        ]),
  ];
  return html`<div class="notice">
    <p class="told">This install puts fictional people, records and history into ${status.instance}. snagentic does not remove them afterwards.</p>
    ${brought.length === 0 ? NOTHING : html`<ul>${brought}</ul>`}
    <label class="choice"><input type="checkbox" id="not-client" data-set="not-client" required${flag("checked", answers.notClient)}> ${status.instance} is not a client's instance</label>
  </div>`;
}

// Where the selection's data comes from. The client's own is listed first and neither is
// chosen for the person.
const data = (need: Need, asking: Asking): Markup => {
  const { answers } = asking;
  return html`<label class="choice"><input type="radio" id="data-folder" name="data" data-set="data" value="folder"${flag("checked", answers.data === "folder")}> The client's own data, from a folder on this computer</label>
    ${answers.data === "folder" ? ownData(need, answers) : NOTHING}
    <label class="choice"><input type="radio" id="data-demo" name="data" data-set="data" value="demo"${flag("checked", answers.data === "demo")}> The accelerator's demo data: fictional people, records and history</label>
    <p class="hint">Only for a demo instance of your own, never for a client's instance.</p>
    ${answers.data === "demo" ? demoData(need, asking) : NOTHING}`;
};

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
    ? questions(held, "Data", data(need, asking))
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
