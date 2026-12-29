// Connecting an instance, as markup (ADR-0071, phase 2). The form asks what `onboard` takes;
// the result shows what `onboard` said: its steps, its workspace and how the instance answered.
import type { Instance, Onboarded } from "./api";
import type { ConnectForm } from "./connect";
import { flag, html, type Markup, NOTHING } from "./html";
import type { State } from "./state";
import { fullText } from "./view-panel-plan";

// A compile error when `onboard` takes another kind of instance.
const KINDS: Readonly<Record<Instance["kind"], string>> = {
  development: "Development: snagentic can change it",
  test: "Test: read only",
  production: "Production: read only",
};

const kindsOf = (chosen: Instance["kind"]): Markup[] =>
  Object.entries(KINDS).map(
    ([kind, label]) =>
      html`<option value="${kind}"${flag("selected", kind === chosen)}>${label}</option>`,
  );

const text = (name: string, label: string, value: string, required: boolean): Markup =>
  html`<label class="field" for="connect-${name}">${label}</label>
    <input type="text" id="connect-${name}" data-set="connect-${name}" value="${value}" autocomplete="off" spellcheck="false"${required ? " required" : ""}>`;

// Asked only for an instance snagentic must never change: the person says the user cannot, and
// `onboard` then checks it (ADR-0012).
const readOnly = (form: ConnectForm): Markup =>
  form.kind === "development"
    ? NOTHING
    : html`<label class="choice"><input type="checkbox" id="connect-read-only" data-set="connect-read-only" required${flag("checked", form.readOnly)}> The user below can only read this instance</label>
      <p class="hint">snagentic checks it too, and stops when the user holds a role that can change the instance.</p>`;

const theInstance = (form: ConnectForm): Markup =>
  html`<legend>The instance</legend>
    ${text("url", "Its address", form.url, true)}
    <p class="hint">Its name, as in <code>dev12345</code>, or its whole address, as in <code>https://acme.service-now.com</code>.</p>
    ${text("name", "A short name for it", form.name, true)}
    <p class="hint">How you will call it here, for example <code>dev</code>: lower-case letters, digits and hyphens.</p>
    <label class="field" for="connect-kind">What it is</label>
    <select id="connect-kind" data-set="connect-kind">${kindsOf(form.kind)}</select>
    ${readOnly(form)}`;

const whoSignsIn = (form: ConnectForm): Markup =>
  html`<legend>Who signs in</legend>
    ${text("username", "Your user on the instance", form.username, true)}
    <p class="hint">The password is asked next, on this page. It goes to this computer's keychain once the instance has accepted it, and nowhere else.</p>
`;

// What few people need: folded, so nobody stops at it, and open once something is in it. Where
// the configuration is kept is `onboard`'s to decide; the page says what an empty answer means.
const moreOptions = (state: State, form: ConnectForm): Markup =>
  html`<details id="connect-more"${flag("open", form.clientId !== "" || form.path !== "")}><summary>More options: OAuth, and another folder</summary>
    ${text("client", "OAuth client id, when the instance signs in with one", form.clientId, false)}
    <p class="hint">Leave it empty to sign in with a password. With one, the user is the OAuth application's user and its client secret is asked instead.</p>
    ${text("path", "Folder", form.path, false)}
    <p class="hint">${
      state.workspace === null
        ? html`Leave it empty for a folder in <code>${state.settings?.workspaces.folder ?? "~/snagentic"}</code> under the short name.`
        : "Name one only to give the instance a workspace of its own. Leave it empty to use this workspace."
    }</p></details>`;

// Where its configuration goes, said without a question.
const theWorkspace = (state: State): Markup =>
  state.workspace === null
    ? html`<p class="hint">snagentic makes a workspace for the instance: a folder on this computer that holds a copy of its configuration.</p>`
    : html`<p>The instance is added to this workspace: <code>${state.workspace}</code>.</p>`;

export function connectView(state: State, form: ConnectForm): Markup {
  const held = state.working !== null;
  const group = (body: Markup): Markup =>
    html`<fieldset${flag("disabled", held)}>${body}</fieldset>`;
  return html`<form data-form="connect" class="connect">
    <h1>Connect an instance</h1>
    <p>snagentic signs in, checks that the instance answers and reads its configuration into a workspace on this computer. It reads the instance and changes nothing on it.</p>
    ${group(theInstance(form))}
    ${group(whoSignsIn(form))}
    ${theWorkspace(state)}
    ${group(moreOptions(state, form))}
    <div class="actions">
      <button type="submit" class="primary"${flag("disabled", held)}>Connect</button>
      ${state.workspace === null || held ? NOTHING : html`<button type="button" data-do="board">Back to the modules</button>`}
    </div>
    <p class="hint">The first read of a large instance takes a while. If it stops, connect again with the same answers: it goes on from where it stopped.</p>
  </form>`;
}

// `onboard` names its steps in its own words; the ones known here are said more plainly.
const STEPS: Readonly<Record<string, string>> = {
  workspace: "the workspace",
  profile: "the instance's profile",
  "sign-in": "the sign-in",
  doctor: "the checks",
  pull: "reading the instance's configuration",
  integrate: "putting it in the workspace",
};

const named = (step: string): string => STEPS[step] ?? step;

const stepRow = (step: Onboarded["steps"][number]): Markup =>
  html`<tr class="done">
    <td class="outcome">✓</td>
    <td>${named(step.step)}</td>
    <td>${step.did === "already" ? "already there" : "done"}</td>
  </tr>`;

// Why it stopped: how the instance answered, or the checks that failed.
function reason(result: Onboarded): Markup {
  if (result.stoppedAt === null) return NOTHING;
  const { message, hint } = result.answer;
  return html`<div class="notice problem" role="alert">
    ${message === undefined ? NOTHING : html`<p class="told">${message}</p>`}
    ${hint === undefined ? NOTHING : html`<p>${hint}</p>`}
    ${
      result.failedChecks.length === 0
        ? NOTHING
        : html`<p class="told">These checks failed:</p><ul>${result.failedChecks.map((check) => html`<li>${check}</li>`)}</ul>`
    }
  </div>`;
}

const kept = (paths: readonly string[]): Markup =>
  paths.length === 0
    ? NOTHING
    : html`<p>These files were already in the folder and were kept as they are. Read them before a coding agent uses them:</p>
      <ul>${paths.map((path) => html`<li><code>${path}</code></li>`)}</ul>`;

interface Connected {
  readonly result: Onboarded;
  readonly text: string;
}

export function connectedView(state: State, connected: Connected): Markup {
  const { result } = connected;
  const busy = state.working !== null;
  const stopped = result.stoppedAt;
  return html`<section class="result ${stopped === null ? "done" : "stopped"}">
    <h1>${
      stopped === null
        ? `${result.instance} is connected`
        : `Connecting ${result.instance} stopped at ${named(stopped)}`
    }</h1>
    ${reason(result)}
    <table class="steps"><tbody>${result.steps.map(stepRow)}</tbody></table>
    ${result.root === null ? NOTHING : html`<p>Workspace: <code>${result.root}</code></p>`}
    ${kept(result.agentWarnings ?? [])}
    <div class="actions">
      ${
        stopped === null
          ? html`<button data-do="board" class="primary"${flag("disabled", busy)}>Go to its modules</button>`
          : html`<button data-do="connect" class="primary"${flag("disabled", busy)}>Connect again</button>
            <button data-do="connect-edit"${flag("disabled", busy)}>Change the answers</button>`
      }
    </div>
    ${stopped === null ? NOTHING : html`<p class="hint">Connecting again goes on from where it stopped: what is done is not done twice.</p>`}
    ${fullText(connected.text)}
  </section>`;
}
