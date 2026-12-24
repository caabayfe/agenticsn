// The install panel (ADR-0077), over whatever screen is shown: what comes with the module, what
// is in the way, one confirm, the run and its result. It words what the use cases say.

import { flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { whileWorking } from "./in-use";
import type { Panel } from "./panel";
import type { State } from "./state";
import { failureView } from "./view-failure";
import { flowView, storyView } from "./view-module";
import { covers, staysOut, titles } from "./view-panel-covers";
import { needsView } from "./view-panel-needs";
import { notInstalled, paceChoice, planBody, totals } from "./view-panel-plan";
import { resultBody, stopActions } from "./view-panel-result";
import { pickView } from "./view-pick";
import { runView } from "./view-run";

// The runs the panel shows itself; any other is followed under the page.
export const followedInPanel = (state: State): boolean =>
  state.panel !== null &&
  state.working !== null &&
  ["needs", "signIn", "pull", "merge", "plan", "install", "how"].includes(state.working.asked);

interface Parts {
  readonly body: Markup;
  readonly foot: Markup;
}

const button = (action: string, text: string, state: State, kind = ""): Markup =>
  html`<button type="button" class="${kind}" data-do="${action}"${whileWorking(state)}>${text}</button>`;

// Back to the processes, for an install that started from them (ADR-0080).
const pickAgain = (state: State, panel: Extract<Panel, { answers: unknown }>): Markup =>
  panel.answers.picks === null ? NOTHING : button("pick-again", "Change what to install", state);

const checking = (state: State, panel: Extract<Panel, { kind: "planning" }>): Parts => ({
  body: covers(state, panel.chosen, panel.status.selected),
  foot:
    state.working === null
      ? html`${button("plan", "Check again", state, "primary big")}${panel.status.needs.length === 0 ? NOTHING : button("edit-install", "Change the answers", state)}${pickAgain(state, panel)}`
      : NOTHING,
});

const confirming = (state: State, panel: Extract<Panel, { kind: "plan" }>): Parts => {
  const { plan } = panel;
  const off = state.working !== null || plan.problems.length > 0;
  const has = (id: string) => state.board?.modules.find((m) => m.id === id)?.installed === true;
  const there = plan.modules.filter(has).length;
  return {
    body: html`${notInstalled(plan, panel.chosen)}${totals(state, plan, panel.pace)}${paceChoice(panel.pace, state.working !== null)}${planBody(plan, panel.text, { there, chosen: panel.chosen })}${covers(state, panel.chosen, plan.modules)}`,
    foot: html`<button type="button" class="write big" data-do="approve"${flag("disabled", off)}>Install on ${plan.instance}</button>
      ${button("plan", "Check again", state)}
      ${panel.status.needs.length === 0 ? NOTHING : button("edit-install", "Change the answers", state)}
      ${pickAgain(state, panel)}`,
  };
};

function running(state: State): Parts {
  if (state.working?.asked === "install") {
    return {
      body: html`<p>You can leave it. Keep this computer plugged in and its lid open, and do not stop the console: it does not go to sleep by itself meanwhile, but an empty battery ends that. If it is cut off, what is done stays done and <b>Continue</b> goes on.</p>`,
      foot: NOTHING,
    };
  }
  // With an error above it, the page knows how it ended.
  const lost = state.failure === null ? "The page lost sight of this install. " : "";
  return {
    body: html`<p>${lost}Continuing goes on from where it stopped: what is done is not done twice.</p>`,
    foot: button("continue", "Continue the install", state, "primary big"),
  };
}

function finished(state: State, panel: Extract<Panel, { kind: "result" }>): Parts {
  const { stopped } = panel.result;
  const [only] = panel.chosen;
  const busy = whileWorking(state);
  return {
    body: resultBody(state, panel),
    foot:
      stopped !== null
        ? html`${stopActions(state, panel.result)}${button("continue", "Continue the install", state, "primary big")}`
        : html`${button("checklist", "See what is left to do", state, "primary big")}<button type="button" data-do="close-panel">Close</button>${
            panel.chosen.length === 1 && only !== undefined
              ? html`<button type="button" data-do="about" data-value="${only}"${busy}>See it work</button>`
              : NOTHING
          }`,
  };
}

function parts(state: State, panel: Panel): Parts {
  switch (panel.kind) {
    case "pick":
      return pickView(state, panel.answers);
    case "asking":
      return { body: NOTHING, foot: NOTHING };
    case "needs": {
      const { status, answers, chosen } = panel;
      const asked = needsView({ status, answers, held: state.working !== null });
      return {
        // The questions first: under a long list nobody sees them (ADR-0078).
        body: html`${asked.body}${covers(state, chosen, status.selected)}${staysOut(state, chosen, status.selected)}`,
        foot: html`${asked.foot}${pickAgain(state, panel)}`,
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
  pick: "Install on",
  asking: "Install on",
  needs: "Install on",
  planning: "Install on",
  plan: "Install on",
  running: "Installing on",
  result: "Install on",
};

function titleOf(state: State, panel: Panel): string {
  if (panel.kind === "pick") return "Choose what to install";
  const [first] = panel.chosen;
  return panel.chosen.length === 1 && first !== undefined
    ? titles(state)(first)
    : `${state.pack ?? "The accelerator"}: ${panel.chosen.length} modules`;
}

export function panelView(state: State): Markup {
  const { panel, working, how } = state;
  if (panel === null || state.gone) return NOTHING;
  const { body, foot } = parts(state, panel);
  const title = titleOf(state, panel);
  const run = followedInPanel(state) && working !== null ? runView(working) : NOTHING;
  // An install has nothing else to show: its steps take the panel.
  const size = how !== null ? " wide" : panel.kind === "running" && working !== null ? " runs" : "";
  const beside =
    how === null
      ? NOTHING
      : html`<aside class="dside"><button type="button" class="quiet" data-do="how" data-value="">Hide</button><h2>${how.label}</h2>${panel.kind === "result" ? storyView(how) : NOTHING}${flowView(how)}</aside>`;
  return html`<div class="scrim"></div>
    <section class="drawer${size}" role="dialog" aria-modal="true" aria-labelledby="panel-title">
      ${beside}
      <header><div><p>${VERBS[panel.kind]} ${state.instance ?? ""}</p><h2 id="panel-title" tabindex="-1">${title}</h2></div>
        <button type="button" id="close-panel" class="x" data-do="close-panel" aria-label="Close">${icon("close", 18)}</button></header>
      <form data-form="plan"><div class="dbody">${failureView(state.failure)}${body}</div><footer class="dfoot">${foot}</footer></form>
      ${run}
    </section>`;
}
