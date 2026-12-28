// What an install came to (ADR-0079): installed by process, with what is left to do by hand; or
// where it stopped, in the use case's own plain words, with what the page can do about it.

import type { Plan } from "./api";
import { counted, duration, flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { whileWorking } from "./in-use";
import type { Panel } from "./panel";
import type { State } from "./state";
import { byProcess, titles } from "./view-panel-covers";
import { blocked, fullText, notInstalled, setup } from "./view-panel-plan";

const MARKS = { done: "✓", skipped: "–", stopped: "✗" } as const;

const stepRow = (step: Plan["steps"][number]): Markup =>
  html`<tr class="${step.outcome}">
    <td class="outcome">${MARKS[step.outcome]}</td>
    <td>${step.step}</td>
    <td class="seconds">${Math.round(step.seconds)} s</td>
    <td>${step.detail}</td>
  </tr>`;

const SKIP = "skip module ";
const SET_ASIDE = "set aside module ";

// The modules the run left out with this step, unless a later run of it delivered them: for a
// component the instance refused, or for a record someone changed there (ADR-0082).
const leftBy = (prefix: string, result: Plan) =>
  result.steps
    .filter((s) => s.step.startsWith(prefix))
    .map((s) => ({ id: s.step.slice(prefix.length), reason: s.detail }))
    .filter(
      ({ id }) => !result.steps.some((s) => s.step === `module ${id}` && s.outcome === "done"),
    );

function installedList(state: State, ids: readonly string[]): Markup {
  if (ids.length < 2) return NOTHING;
  const name = titles(state);
  const busy = whileWorking(state);
  return html`<h3>What is there now</h3>${byProcess(state, ids).map(
    (g) =>
      html`<details class="proc"><summary>${g.title} <span class="pcount">${g.ids.length}</span></summary><ul class="dl">${g.ids.map(
        (id) =>
          html`<li>${icon("check", 14)}<span><b>${name(id)}</b></span><button type="button" id="how-${id}" class="link" data-do="how" data-value="${id}" aria-label="See ${name(id)} work"${busy}>See it work</button></li>`,
      )}</ul></details>`,
  )}`;
}

// What the person decides at the end, once for all of them.
const setAside = (instance: string, aside: ReturnType<typeof leftBy>): Markup =>
  aside.length === 0
    ? NOTHING
    : html`<section class="notice"><h3>For you to decide (${aside.length})</h3>
        <p>Someone changed, on ${instance}, a record these modules change too. Their version stays, and these modules were not installed.</p>
        <ul>${aside.map((m) => html`<li><code>${m.id}</code>: ${m.reason}</li>`)}</ul>
        <p>To install one, put its record back as ServiceNow ships it, then install the module. To keep the instance's version, leave the module out.</p></section>`;

function ended(state: State, result: Plan, chosen: readonly string[]): Markup {
  const aside = leftBy(SET_ASIDE, result);
  const waits = (id: string) => aside.some((m) => m.id === id);
  const out = leftBy(SKIP, result);
  const kept = result.modules.filter((id) => !waits(id) && !out.some((o) => o.id === id));
  const others = result.skipped.filter((s) => !chosen.includes(s.id) && !waits(s.id));
  const left = [...out, ...others];
  const seconds = result.steps.reduce((n, s) => n + s.seconds, 0);
  return html`<div class="okhero"><span class="okmark">${icon("check", 22)}</span><p><b>Installed ${counted(kept.length, "module")}</b>on ${result.instance}, in ${duration(seconds)} of work</p></div>
    ${setAside(result.instance, aside)}
    ${setup(result)}
    ${notInstalled(
      result,
      chosen.filter((id) => !waits(id)),
    )}
    ${
      left.length === 0
        ? NOTHING
        : html`<h3>Left out (${left.length})</h3><ul>${left.map((o) => html`<li><code>${o.id}</code>: ${o.reason}</li>`)}</ul>`
    }
    ${installedList(state, kept)}`;
}

const TOGETHER = "modules already installed: ";

// The modules the finished steps cover: each on its own, and those there before in one step.
const finishedModules = (result: Plan): number =>
  new Set(
    result.steps
      .filter((s) => s.outcome !== "stopped")
      .flatMap(({ step }) =>
        step.startsWith(TOGETHER)
          ? step.slice(TOGETHER.length).split(", ")
          : step.startsWith("module ")
            ? [step]
            : [],
      )
      .map((name) => name.replace(/^module /, "")),
  ).size;

// A reason snagentic has no plain words for is all there is to read: open, unless it is long.
const SHORT = 300;

function halted(result: Plan, stopped: NonNullable<Plan["stopped"]>): Markup {
  const { stop } = result;
  const open = (stop?.kind ?? "other") === "other" && stopped.detail.length <= SHORT;
  return html`<section class="notice problem" role="alert"><h3>${stop?.says ?? "The install stopped."}</h3>
      <p>${stop?.next ?? ""}</p>
      <p class="hint">${counted(finishedModules(result), "module")} of ${result.modules.length} finished. What is done is not done twice.</p></section>
    <details class="reason"${flag("open", open)}><summary>The install stopped at ${stopped.step}: details</summary><p class="stop-detail">${stopped.detail}</p></details>`;
}

// What the page can do about a stop, before it goes on.
export function stopActions(state: State, result: Plan): Markup {
  const busy = whileWorking(state);
  if (result.stop?.action === "sign-in") {
    return html`<button type="button" data-do="sign-in"${busy}>Sign in to ${result.instance}</button>`;
  }
  return result.stop?.action === "read-again"
    ? html`<button type="button" data-do="read-again"${busy}>Read the instance again</button>`
    : NOTHING;
}

export function resultBody(
  state: State,
  { result, text, chosen }: Extract<Panel, { readonly kind: "result" }>,
): Markup {
  const { stopped } = result;
  return html`${stopped === null ? ended(state, result, chosen) : halted(result, stopped)}
    ${blocked(result.problems)}
    <details><summary>Its steps (${result.steps.length})</summary><table class="steps"><tbody>${result.steps.map(stepRow)}</tbody></table></details>
    ${result.reportPath === null ? NOTHING : html`<p>Report: <code>${result.reportPath}</code></p>`}
    ${fullText(text)}`;
}
