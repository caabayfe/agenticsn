// The one form of an install (ADR-0082): the sign-in, the licences, the processes, the data and
// what it may do without asking again. `accelerator status` says which questions there are.
import { type Answers, demoModules } from "./answers";
import type { Need, Status } from "./api";
import { choiceKnown, licencesAsked } from "./flow-ask";
import { missing } from "./flow-form";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { INSIDE_LIMITS, LIMITS } from "./limits";
import type { Panel } from "./panel";
import type { State } from "./state";
import { howToTick, licenceTicks } from "./view-licences";
import { covers, staysOut } from "./view-panel-covers";
import { processesView } from "./view-pick";

type Form = Extract<Panel, { readonly kind: "form" }>;

interface Asking {
  readonly status: Status;
  readonly answers: Answers;
  // A run is followed: the questions wait for it.
  readonly held: boolean;
  readonly made: State["madeFiles"];
}

// A held fieldset disables every control in it.
const questions = (held: boolean, legend: string, body: Markup): Markup =>
  html`<fieldset${flag("disabled", held)}><legend>${legend}</legend>${body}</fieldset>`;

const signIn = (status: Status): Markup =>
  html`<p>This computer holds no password for ${status.instance}.</p>
    <button type="button" data-do="sign-in">Sign in to ${status.instance}</button>`;

// The licences to tick, and the answer that there is none (ADR-0078).
const licences = (all: Status["licences"], { answers, held }: Asking): Markup =>
  all.length === 0
    ? NOTHING
    : questions(
        held,
        "The client's licences",
        html`<p>${howToTick(all)} What needs one you do not tick is left out.</p>
    ${licenceTicks(all, answers.licences, "licence")}
    <label class="choice"><input type="checkbox" id="no-licences" data-set="no-licences"${flag("checked", answers.noLicences)}> The client has none of these</label>
    ${
      all.length < 2
        ? NOTHING
        : html`<button type="button" class="link" data-do="all-licences">Tick them all</button>`
    }`,
      );

// `a`, `b`: ids, as code.
const named = (ids: readonly string[]): Markup[] =>
  ids.map((id, index) => html`${index === 0 ? "" : ", "}<code>${id}</code>`);

// The files the workshop made, by client and day.
const madeFiles = (made: State["madeFiles"], folder: string): Markup =>
  made.length === 0
    ? NOTHING
    : html`<label class="field" for="made-files">The files made in the workshop</label>
    <select id="made-files" data-set="folder">
      <option value=""${flag("selected", !made.some((m) => m.folder === folder))}>Choose…</option>
      ${made.map(
        (m) =>
          html`<option value="${m.folder}"${flag("selected", m.folder === folder)}>${m.client}, ${m.at}</option>`,
      )}
    </select>`;

// The client's own data: its folder, and the demo modules that cannot come with it.
function ownData(need: Need, { answers, made }: Asking): Markup {
  const demo = demoModules(need);
  return html`${madeFiles(made, answers.folder)}<label class="field" for="folder">The folder with the data templates, outside the workspace</label>
    <input type="text" id="folder" data-set="folder" value="${answers.folder}" size="60" required>
    ${
      demo.length === 0
        ? NOTHING
        : html`<p class="notice problem told">Demo modules are installed only with the demo data: ${named(demo)}. Leave them out, or choose the demo data.</p>`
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
    ${answers.data === "folder" ? ownData(need, asking) : NOTHING}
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

// A question about the data, as status asks it; the sign-in and the licences come before.
function question(need: Need, asking: Asking): Markup {
  const { answers, held } = asking;
  if (need.kind === "data-source") return questions(held, "Data", data(need, asking));
  return need.kind === "domain" ? questions(held, "Domain", domain(need, answers)) : NOTHING;
}

const sum = (total: number): Markup =>
  total === 0
    ? html`<p class="pick-sum">Nothing is chosen yet.</p>`
    : html`<p class="pick-sum"><b>${counted(total, "module")} to install</b>, with what they need. The rest can be added later.</p>`;

const limits = ({ allow }: Answers, held: boolean): Markup =>
  questions(
    held,
    "What it may do without asking you again",
    html`<p>Tick what you agree to now, and it installs without stopping. Leave all of it unticked to see the plan first.</p>
    ${Object.entries(LIMITS).map(
      ([id, { label, hint }]) =>
        html`<label class="choice limit"><input type="checkbox" id="allow-${id}" data-set="allow" value="${id}"${flag(
          "checked",
          allow.some((a) => a === id),
        )}> <span>${label}<span class="hint">${hint}</span></span></label>`,
    )}
    <p class="hint">Whatever you tick, it never replaces what someone changed on the instance. It always asks before it runs a job that changes records.</p>`,
  );

// The form's one button. It is no submit button: Enter in the folder's field must not install.
function go(state: State, panel: Form): Markup {
  const [first] = missing(state, panel);
  const off = flag("disabled", !choiceKnown(state) || missing(state, panel, true).length > 0);
  const button = (kind: string, text: string) =>
    html`<button type="button" id="pick-done" class="${kind} big" data-do="pick-done"${off}>${text}</button>`;
  const waits = first === undefined ? NOTHING : html`<p class="hint">To go on, ${first}.</p>`;
  return panel.answers.allow.length === 0
    ? html`${button("primary", "Check the install")}${waits}<p class="hint">The check changes nothing. You see the plan and confirm it.</p>`
    : html`${button("write", `Install on ${state.instance ?? ""}`)}${waits}<p class="hint">${INSIDE_LIMITS}</p>`;
}

export function formView(
  state: State,
  panel: Form,
): { readonly body: Markup; readonly foot: Markup } {
  const { board, working } = state;
  const { answers, asks, chosen } = panel;
  if (board === null || asks === null) return { body: NOTHING, foot: NOTHING };
  const held = working !== null && working.asked !== "choice";
  const asking = { status: board, answers, held, made: state.madeFiles };
  const { needs, selected, total, unknown } = asks;
  const byProcess = answers.picks !== null;
  return {
    // The questions first: under a long list nobody sees them (ADR-0078).
    body: html`${
      unknown.length === 0
        ? NOTHING
        : html`<p class="notice problem">The accelerator has no module named ${unknown.join(", ")}.</p>`
    }${needs.some((n) => n.kind === "sign-in") ? questions(held, "Sign in", signIn(board)) : NOTHING}${licences(licencesAsked(state, panel), asking)}
      ${byProcess ? processesView(state, panel) : NOTHING}
      ${needs.map((n) => question(n, asking))}${limits(answers, held)}
      ${byProcess ? NOTHING : html`${covers(state, chosen, selected)}${staysOut(state, chosen, selected)}`}`,
    foot: html`${byProcess ? sum(total) : NOTHING}${go(state, panel)}`,
  };
}
