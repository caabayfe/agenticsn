// The install plan and the install's result, as `accelerator install` gives them. The sections
// are the output's own; the full text the command prints is under them.
import type { Plan } from "./api";
import { counted, flag, html, listed, type Markup, NOTHING } from "./html";
import type { State } from "./state";

interface Planned {
  readonly plan: Plan;
  readonly text: string;
}

interface Ran {
  readonly result: Plan;
  readonly text: string;
}

const forModules = (modules: readonly string[]) => `for ${modules.join(", ")}`;

function missingField(field: Plan["missingFields"][number]): Markup {
  return html`<code>${field.field}</code>${field.from === null ? "" : ` (ships with ${field.from})`}${
    field.blocking ? html` <strong>blocks the install</strong>` : ""
  }<ul>${field.modules.map(
    (m) => html`<li>${m.module}${m.effect === null ? "" : `: ${m.effect}`}</li>`,
  )}</ul>`;
}

function sections(plan: Plan): Markup[] {
  return [
    listed(
      "Modules",
      plan.modules.map((m) => html`<code>${m}</code>`),
    ),
    listed(
      "Activates",
      plan.activates.map((c) => html`<code>${c.id}</code> ${forModules(c.modules)}`),
    ),
    listed(
      "Installs from the store",
      plan.installs.map(
        (c) =>
          html`<code>${c.id}</code> ${c.version}${c.demoData ? " with its demo data" : ""} ${forModules(c.modules)}`,
      ),
    ),
    listed(
      "Upgrades",
      plan.upgrades.map(
        (c) => html`<code>${c.id}</code> ${c.from} to ${c.to} ${forModules(c.modules)}`,
      ),
    ),
    listed(
      "Demo modules left out: this install does not use the demo data",
      plan.demoOnly.map((m) => html`<code>${m}</code>`),
    ),
    listed(
      "Left out",
      plan.skipped.map((m) => html`<code>${m.id}</code>: ${m.reason}`),
    ),
    listed("Missing fields", plan.missingFields.map(missingField)),
    listed(
      "Settings it sets",
      plan.settings.map(
        (s) =>
          html`<code>${s.property}</code> for ${s.module}: ${s.names}, from ${s.from}; ${s.onInstance}`,
      ),
    ),
    listed(
      "Warnings",
      plan.notes.map((n) => html`${n}`),
    ),
    setup(plan),
  ];
}

// The scheduled jobs someone runs once on the instance after the install (ADR-0062).
const setup = (plan: Plan): Markup =>
  listed(
    "After the install, run once on the instance (Execute Now), in this order",
    plan.setup.map((j) => html`<strong>${j.job}</strong> ${forModules(j.modules)}<br>${j.note}`),
    true,
  );

export const fullText = (text: string): Markup =>
  html`<details><summary>All of it, as the terminal prints it</summary><pre>${text}</pre></details>`;

const blocked = (problems: readonly string[]): Markup =>
  problems.length === 0
    ? NOTHING
    : html`<section class="notice problem"><h3>Blocked (${problems.length})</h3>
        <ul>${problems.map((p) => html`<li>${p}</li>`)}</ul>
        <p>Fix these, then plan again.</p></section>`;

// Said again where the plan is approved: the last step before the instance changes.
const demoData = (plan: Plan): Markup =>
  plan.dataSource === "demo"
    ? html`<p class="notice">This plan puts demo data into ${plan.instance}: fictional people, records and history. Approve it only for a demo instance of your own, never for a client's instance.</p>`
    : NOTHING;

export function planView(state: State, planned: Planned): Markup {
  const { plan } = planned;
  const busy = state.working !== null;
  return html`<section class="plan">
    <h2>Install plan: ${plan.pack} ${plan.version} on ${plan.instance}</h2>
    <p class="code">Plan <code>${plan.planId}</code>, written to <code>${plan.planPath}</code></p>
    ${demoData(plan)}
    ${blocked(plan.problems)}
    ${sections(plan)}
    <div class="actions">
      <button data-do="approve" class="primary"${flag("disabled", busy || plan.problems.length > 0)}>Approve and install</button>
      <button data-do="plan"${flag("disabled", busy)}>Plan again</button>
      <button data-do="board"${flag("disabled", busy)}>Back to the board</button>
    </div>
    <p class="hint">Approving runs exactly this plan. It changes ${plan.instance}.</p>
    ${fullText(planned.text)}
  </section>`;
}

const MARKS = { done: "✓", skipped: "–", stopped: "✗" } as const;

const stepRow = (step: Plan["steps"][number]): Markup =>
  html`<tr class="${step.outcome}">
    <td class="outcome">${MARKS[step.outcome]}</td>
    <td>${step.step}</td>
    <td class="seconds">${Math.round(step.seconds)} s</td>
    <td>${step.detail}</td>
  </tr>`;

export function resultView(state: State, ran: Ran): Markup {
  const { result } = ran;
  const { stopped } = result;
  const busy = state.working !== null;
  return html`<section class="result ${stopped === null ? "done" : "stopped"}">
    <h2>${
      stopped === null
        ? `Installed ${counted(result.modules.length, "module")} on ${result.instance}`
        : `The install stopped at ${stopped.step}`
    }</h2>
    ${stopped === null ? NOTHING : html`<p class="notice problem">${stopped.detail}</p>`}
    ${blocked(result.problems)}
    <table class="steps"><tbody>${result.steps.map(stepRow)}</tbody></table>
    ${result.reportPath === null ? NOTHING : html`<p>Report: <code>${result.reportPath}</code></p>`}
    ${stopped === null ? setup(result) : NOTHING}
    <div class="actions">
      ${
        stopped === null
          ? NOTHING
          : html`<button data-do="continue" class="primary"${flag("disabled", busy)}>Continue the install</button>`
      }
      <button data-do="board"${flag("disabled", busy)}>Back to the board</button>
    </div>
    ${fullText(ran.text)}
  </section>`;
}
