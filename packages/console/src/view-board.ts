// The board: a pack's modules on an instance, as `accelerator status` gives them.
import type { Module, Status, Unfinished } from "./api";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { canInstall, type State, selectable } from "./state";

const STATES: Readonly<Record<Module["state"] | "installed", string>> = {
  installed: "Installed",
  ready: "Ready",
  "needs-components": "Ready: the install activates what it needs",
  "not-entitled": "Needs a licensed product this instance does not have",
  blocked: "Blocked",
  unknown: "Not read yet",
};

const stateOf = (module: Module) => (module.installed ? "installed" : module.state);

function details(module: Module, board: Status): Markup[] {
  const label = (id: string) => board.licences.find((l) => l.id === id)?.label ?? id;
  return [
    ...(module.dependsOn.length === 0 ? [] : [html`Needs ${module.dependsOn.join(", ")}`]),
    ...module.components.map((c) => html`${c.kind} <code>${c.id}</code>: ${c.state}`),
    ...(module.waitsOn.length === 0 ? [] : [html`Waits on ${module.waitsOn.join(", ")}`]),
    ...(module.licences.length === 0
      ? []
      : [html`Licence: ${module.licences.map(label).join(", ")}`]),
    ...(module.demo ? [html`Demo module: installed only with the demo data`] : []),
    ...(module.report === null ? [] : [html`Report: <code>${module.report}</code>`]),
  ];
}

function row(state: State, board: Status, module: Module): Markup {
  const ticked = state.ticked.includes(module.id);
  const locked = !selectable(state, module) || state.working !== null;
  return html`<tr class="${stateOf(module)}">
    <td><input type="checkbox" id="module-${module.id}" data-set="module" value="${module.id}"${flag("checked", ticked)}${flag("disabled", locked)}></td>
    <td>
      <label for="module-${module.id}"><strong>${module.label}</strong> <code>${module.id}</code></label>
      <ul class="details">${details(module, board).map((d) => html`<li>${d}</li>`)}</ul>
    </td>
    <td><span class="chip">${STATES[stateOf(module)]}</span></td>
  </tr>`;
}

// An instant to the minute. The page has no time zone of its own to turn it into.
const when = (instant: string): string =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*Z$/.test(instant)
    ? `${instant.slice(0, 10)} ${instant.slice(11, 16)} UTC`
    : instant;

// An install that has not finished, and the way to continue it where there is one.
function unfinished(state: State, install: Unfinished | null): Markup {
  if (install === null) return NOTHING;
  const { last } = install;
  const where =
    last === null
      ? "It has not finished."
      : last.outcome === "stopped"
        ? `It stopped at ${last.step}: ${last.detail}`
        : `Its last step was ${last.step}.`;
  const can = install.continueWith !== null && canInstall(state);
  return html`<section class="notice unfinished">
    <h3>An install has not finished</h3>
    <p>${install.pack ?? "A pack"} (${install.modules.join(", ")}), started ${when(install.startedAt)}, plan <code>${install.planId}</code>. ${where}</p>
    ${
      can
        ? html`<button data-do="continue" class="primary"${flag("disabled", state.working !== null)}>Continue the install</button>`
        : html`<p class="hint">Continue it from a terminal: run the same accelerator install again.</p>`
    }
  </section>`;
}

function actions(state: State, board: Status): Markup {
  if (!canInstall(state)) {
    return html`<p class="notice">Only a development instance can be changed. This one is ${board.kind}: its modules can be read here, not installed.</p>`;
  }
  const busy = state.working !== null;
  const profiles = Object.keys(board.profiles);
  return html`<div class="actions">
    <button data-do="enable" class="primary"${flag("disabled", busy || state.ticked.length === 0)}>Enable ${counted(state.ticked.length, "module")}…</button>
    <button data-do="clear"${flag("disabled", busy || state.ticked.length === 0)}>Clear</button>
    ${
      profiles.length === 0
        ? NOTHING
        : html`<span class="profiles">Tick a profile: ${profiles.map(
            (p) =>
              html`<button data-do="profile" data-value="${p}"${flag("disabled", busy)}>${p}</button> `,
          )}</span>`
    }
  </div>`;
}

export function boardView(state: State, board: Status): Markup {
  const busy = state.working !== null;
  return html`<section class="board">
    <h2>${board.pack} ${board.version} on ${board.instance}</h2>
    <p class="who">
      <span class="kind ${board.kind}">${board.kind}</span> acting as <strong>${board.username}</strong>
      <button data-do="sign-in" class="quiet"${flag("disabled", busy)}>Sign in</button>
      <button data-do="refresh" class="quiet"${flag("disabled", busy)}>Read the instance again</button>
    </p>
    ${unfinished(state, board.unfinished)}
    ${
      board.pulled
        ? NOTHING
        : html`<p class="notice">The instance has not been read yet, so the modules' states are not known. Use “Read the instance again”.</p>`
    }
    <table class="modules">
      <thead><tr><th></th><th>Module</th><th>On this instance</th></tr></thead>
      <tbody>${board.modules.map((m) => row(state, board, m))}</tbody>
    </table>
    ${actions(state, board)}
    <p class="hint">“Installed” is what the install reports committed in this workspace show.</p>
  </section>`;
}
