// The install panel (ADR-0077), over whatever screen is shown: what comes with the module, what
// is in the way, one confirm, the run and its result. It words what the use cases say.
import { namer } from "./groups";
import { flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import type { Panel } from "./panel";
import type { State } from "./state";
import { failureView } from "./view-failure";
import { flowView } from "./view-module";
import { needsView } from "./view-panel-needs";
import { notInstalled, planBody, resultBody } from "./view-panel-plan";
import { runView } from "./view-run";

// The runs the panel shows itself; any other is followed under the page.
export const followedInPanel = (state: State): boolean =>
  state.panel !== null &&
  state.working !== null &&
  ["needs", "signIn", "plan", "install", "how"].includes(state.working.asked);

function titles(state: State): (id: string) => string {
  const modules = state.board?.modules ?? [];
  const name = namer(modules);
  return (id) => {
    const module = modules.find((m) => m.id === id);
    return module === undefined ? id : name(module);
  };
}

// What the install covers: the modules asked for, what they bring with who needs it, and what
// the instance already has of it.
function covers(state: State, chosen: readonly string[], selected: readonly string[]): Markup {
  const name = titles(state);
  const modules = (state.board?.modules ?? []).filter((m) => selected.includes(m.id));
  const there = modules.filter((m) => m.installed);
  const fresh = selected.filter((id) => !there.some((m) => m.id === id));
  const why = (id: string) => {
    const by = modules.find((m) => m.id !== id && m.dependsOn.includes(id));
    return by === undefined ? "Needed by the others" : `Needed by ${name(by.id)}`;
  };
  const busy = flag("disabled", state.working !== null);
  const row = (id: string) => {
    const asked = chosen.includes(id);
    return html`<li${asked ? html` class="me"` : NOTHING}>${asked ? html`<i class="dot"></i>` : icon("needed", 14)}
      <span><b>${name(id)}</b> <code>${id}</code></span>
      <span class="why">${asked ? "You chose it" : why(id)}</span>
      <button id="how-${id}" class="link" data-do="how" data-value="${id}" aria-label="How ${name(id)} works"${busy}>How it works</button></li>`;
  };
  return html`<h3>What it installs (${fresh.length})</h3>
    <ul class="dl">${fresh.map(row)}</ul>
    ${
      there.length === 0
        ? NOTHING
        : html`<p class="hint">Already there, and brought up to this version with it: ${there.map((m) => name(m.id)).join(", ")}.</p>`
    }`;
}

interface Parts {
  readonly body: Markup;
  readonly foot: Markup;
}

const button = (action: string, text: string, state: State, kind = ""): Markup =>
  html`<button type="button" class="${kind}" data-do="${action}"${flag("disabled", state.working !== null)}>${text}</button>`;

const checking = (state: State, panel: Extract<Panel, { kind: "planning" }>): Parts => ({
  body: covers(state, panel.chosen, panel.status.selected),
  foot:
    state.working === null
      ? html`${button("plan", "Check again", state, "primary big")}${panel.status.needs.length === 0 ? NOTHING : button("edit-install", "Change the answers", state)}`
      : NOTHING,
});

const confirming = (state: State, panel: Extract<Panel, { kind: "plan" }>): Parts => {
  const { plan } = panel;
  const off = state.working !== null || plan.problems.length > 0;
  const has = (id: string) => state.board?.modules.find((m) => m.id === id)?.installed === true;
  const there = plan.modules.filter(has).length;
  return {
    body: html`${notInstalled(plan, panel.chosen)}${covers(state, panel.chosen, plan.modules)}${planBody(plan, panel.text, { there, chosen: panel.chosen })}`,
    foot: html`<button type="button" class="write big" data-do="approve"${flag("disabled", off)}>Install on ${plan.instance}</button>
      ${button("plan", "Check again", state)}
      ${panel.status.needs.length === 0 ? NOTHING : button("edit-install", "Change the answers", state)}`,
  };
};

function running(state: State): Parts {
  if (state.working !== null) {
    return {
      body: html`<p>You can close this panel: the install goes on, and the list says when it is done.</p>`,
      foot: NOTHING,
    };
  }
  return {
    body: html`<p>The page lost sight of this install. Continuing goes on from where it stopped: what is done is not done twice.</p>`,
    foot: button("continue", "Continue the install", state, "primary big"),
  };
}

function finished(state: State, panel: Extract<Panel, { kind: "result" }>): Parts {
  const { stopped } = panel.result;
  const [only] = panel.chosen;
  const busy = flag("disabled", state.working !== null);
  return {
    body: resultBody(panel.result, panel.text, panel.chosen),
    foot:
      stopped !== null
        ? button("continue", "Continue the install", state, "primary big")
        : html`<button type="button" class="primary big" data-do="close-panel">Done</button>${
            panel.chosen.length === 1 && only !== undefined
              ? html`<button type="button" data-do="about" data-value="${only}"${busy}>See it work</button>`
              : NOTHING
          }`,
  };
}

function parts(state: State, panel: Panel): Parts {
  switch (panel.kind) {
    case "asking":
      return { body: NOTHING, foot: NOTHING };
    case "needs": {
      const { status, answers, chosen } = panel;
      const asked = needsView({ status, answers, held: state.working !== null });
      return {
        // The questions first: under a long list nobody sees them (ADR-0078).
        body: html`${asked.body}${covers(state, chosen, status.selected)}`,
        foot: asked.foot,
      };
    }
    case "planning":
      return checking(state, panel);
    case "plan":
      return confirming(state, panel);
    case "running":
      return running(state);
    case "result":
      return finished(state, panel);
  }
}

const VERBS: Readonly<Record<Panel["kind"], string>> = {
  asking: "Install on",
  needs: "Install on",
  planning: "Install on",
  plan: "Install on",
  running: "Installing on",
  result: "Install on",
};

export function panelView(state: State): Markup {
  const { panel, working, how } = state;
  if (panel === null || state.gone) return NOTHING;
  const { body, foot } = parts(state, panel);
  const [first] = panel.chosen;
  const title =
    panel.chosen.length === 1 && first !== undefined
      ? titles(state)(first)
      : `${panel.chosen.length} modules`;
  const run = followedInPanel(state) && working !== null ? runView(working) : NOTHING;
  // An install has nothing else to show: its steps take the panel.
  const size = how !== null ? " wide" : panel.kind === "running" && working !== null ? " runs" : "";
  const beside =
    how === null
      ? NOTHING
      : html`<aside class="dside"><button type="button" class="quiet" data-do="how" data-value="">Hide</button><h2>${how.label}</h2>${flowView(how)}</aside>`;
  return html`<div class="scrim"></div>
    <section class="drawer${size}" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      ${beside}
      <header><div><p>${VERBS[panel.kind]} ${state.instance ?? ""}</p><h2 id="panel-title" tabindex="-1">${title}</h2></div>
        <button type="button" id="close-panel" class="x" data-do="close-panel" aria-label="Close">${icon("close", 18)}</button></header>
      <form data-form="plan"><div class="dbody">${failureView(state.failure)}${body}</div><footer class="dfoot">${foot}</footer></form>
      ${run}
    </section>`;
}
