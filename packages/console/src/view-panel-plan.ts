// The install's plan and its result, as `accelerator install` gives them. What the person
// confirms is in the open; the rest, and the text the command prints, are folded under it.
import type { Plan } from "./api";
import { counted, duration, flag, html, listed, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import type { State } from "./state";
import { inProcesses } from "./view-panel-covers";

const forModules = (modules: readonly string[]) => `for ${modules.join(", ")}`;

function missingField(field: Plan["missingFields"][number]): Markup {
  return html`<code>${field.field}</code>${field.from === null ? "" : ` (ships with ${field.from})`}${
    field.blocking ? html` <strong>blocks the install</strong>` : ""
  }<ul>${field.modules.map(
    (m) => html`<li>${m.module}${m.effect === null ? "" : `: ${m.effect}`}</li>`,
  )}</ul>`;
}

// What no module's update set takes back: said where the person confirms, never folded.
const components = (plan: Plan): Markup[] => [
  ...plan.activates.map((c) => html`Activates <code>${c.id}</code> ${forModules(c.modules)}`),
  ...plan.installs.map(
    (c) =>
      html`Installs <code>${c.id}</code> ${c.version} from the store${c.demoData ? " with its demo data" : ""} ${forModules(c.modules)}`,
  ),
];

// The plan's other sections, under a fold: read by whoever wants all of it before confirming.
const sections = (plan: Plan): Markup[] => [
  listed(
    "Store applications brought to their latest version",
    plan.updates.map(
      (u) =>
        html`<code>${u.scope}</code> ${u.from} to ${u.to}${u.major ? ", a major version" : ""}`,
    ),
  ),
  listed("Fields the instance lacks", plan.missingFields.map(missingField)),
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
];

// The scheduled jobs someone runs once on the instance after the install (ADR-0062).
export const setup = (plan: Plan): Markup =>
  listed(
    "After the install, run once on the instance (Execute Now), in this order",
    plan.setup.map((j) => html`<strong>${j.job}</strong> ${forModules(j.modules)}<br>${j.note}`),
    true,
  );

export const fullText = (text: string): Markup =>
  html`<details><summary>All of it, as the terminal prints it</summary><pre>${text}</pre></details>`;

export const blocked = (problems: readonly string[]): Markup =>
  problems.length === 0
    ? NOTHING
    : html`<section class="notice problem"><h3>Blocked (${problems.length})</h3>
        <ul>${problems.map((p) => html`<li>${p}</li>`)}</ul>
        <p>Fix these, then check again.</p></section>`;

// Said again where the install is confirmed: the last step before the instance changes.
const demoData = (plan: Plan): Markup =>
  plan.dataSource === "demo"
    ? html`<p class="notice">This plan puts demo data into ${plan.instance}: fictional people, records and history. Install it only for a demo instance of your own, never for a client's instance.</p>`
    : NOTHING;

type Line = "ok" | "warn" | "bad";
const LINE = { ok: "check", warn: "alert", bad: "close" } as const;

const check = (line: Line, title: string, said: Markup): Markup =>
  html`<li class="ck ${line}"><span class="m">${icon(LINE[line], 13)}</span><b>${title}</b><div>${said}</div></li>`;

function dataLine(plan: Plan): Markup {
  if (plan.dataSource === "demo") return check("warn", "Data", demoData(plan));
  return check(
    "ok",
    "Data",
    plan.dataSource === "directory"
      ? html`The client's own, from the folder you named.`
      : html`These modules load no data.`,
  );
}

// The size of it, before any detail (ADR-0079). The time is the use case's estimate.
export function totals(state: State, plan: Plan, pace: Plan["pace"]): Markup {
  const has = (id: string) => state.board?.modules.find((m) => m.id === id)?.installed === true;
  const fresh = plan.modules.filter((id) => !has(id));
  const { low, high } = plan.time[pace];
  const updated = plan.updates.length;
  const total = (value: string, text: string, kind = "") =>
    html`<li class="${kind}"><b>${value}</b> ${text}</li>`;
  return html`<ul class="totals">
    ${total(inProcesses(state, fresh), "to install")}
    ${plan.activates.length === 0 ? NOTHING : total(counted(plan.activates.length, "plugin"), "turned on for good", "warn")}
    ${plan.installs.length === 0 ? NOTHING : total(counted(plan.installs.length, "store application"), "installed", "warn")}
    ${updated === 0 ? NOTHING : total(counted(updated, "store application"), "brought to the latest version", "warn")}
    ${plan.rows === 0 ? NOTHING : total(counted(plan.rows, "row"), plan.dataSource === "demo" ? "of demo data" : "of the client's data")}
    ${total(`${duration(low)} to ${duration(high)}`, "about, on this instance")}
  </ul>`;
}

export const paceChoice = (pace: Plan["pace"], held: boolean): Markup =>
  html`<label class="choice"><input type="checkbox" id="gentle" data-set="gentle"${flag("checked", pace === "gentle")}${flag("disabled", held)}> Rest between modules, and wait if the instance stops answering</label>
    <p class="hint">Slower. A developer instance goes offline under a long load.</p>`;

// The modules the person chose that this plan leaves out, said before anything else: the plan
// can hold many others, which those need. Many share one reason, so it is said once.
export function notInstalled(plan: Plan, chosen: readonly string[]): Markup {
  const out = chosen.filter((id) => !plan.modules.includes(id));
  if (out.length === 0) return NOTHING;
  const all = out.length === chosen.length;
  const reasons = Map.groupBy(
    out,
    (id) => plan.skipped.find((s) => s.id === id)?.reason ?? "it is a demo module",
  );
  const title =
    chosen.length === 1
      ? "The module you chose will not be installed"
      : `${all ? "None" : out.length} of the ${chosen.length} modules you chose will ${all ? "" : "not "}be installed`;
  return html`<section class="notice${all ? " problem" : ""}"><h3>${title}</h3>
    <ul>${[...reasons].map(([reason, ids]) => html`<li>${ids.map((id, i) => html`${i === 0 ? "" : ", "}<code>${id}</code>`)}: ${reason}</li>`)}</ul></section>`;
}

const items = (all: readonly Markup[]): Markup =>
  html`<ul>${all.map((i) => html`<li>${i}</li>`)}</ul>`;

// The rest of what is left out: what the person did not choose themselves.
function leftOut(plan: Plan, chosen: readonly string[]): Markup {
  const all = [
    ...plan.skipped
      .filter((m) => !chosen.includes(m.id))
      .map((m) => html`<code>${m.id}</code>: ${m.reason}`),
    ...plan.demoOnly
      .filter((id) => !chosen.includes(id))
      .map(
        (m) => html`<code>${m}</code>: a demo module, and this install does not use the demo data`,
      ),
  ];
  return all.length === 0 ? NOTHING : check("warn", "Left out", items(all));
}

// The update sets and settings a plan makes, in one sentence.
function creates(plan: Plan, there: number): string {
  const fresh = plan.modules.length - there;
  const parts = [
    ...(fresh > 0 ? [counted(fresh, "update set")] : []),
    ...(there > 0 ? ["one update set for what is already there, brought up to this version"] : []),
    ...(plan.settings.length > 0 ? [counted(plan.settings.length, "setting")] : []),
  ];
  const last = parts.at(-1) ?? "Nothing";
  return `${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${last}` : last}.`;
}

// What is in the way, what cannot be undone and where the data comes from. `there`: how many of
// the plan's modules the instance already has.
export function planBody(
  plan: Plan,
  text: string,
  at: { readonly there: number; readonly chosen: readonly string[] },
): Markup {
  const changes = components(plan);
  const more =
    plan.updates.length + plan.missingFields.length + plan.settings.length + plan.notes.length;
  return html`${blocked(plan.problems)}
    <h3>Before it installs</h3>
    <ul class="checks">
      ${plan.problems.length > 0 ? NOTHING : check("ok", "Instance", html`${plan.instance} was read again just now. Nothing is in the way.`)}
      ${
        changes.length === 0
          ? check("ok", "Plugins", html`Nothing to activate or install from the store.`)
          : check(
              "warn",
              "Plugins",
              html`<p>As in ServiceNow, this cannot be undone.</p>${items(changes)}`,
            )
      }
      ${dataLine(plan)}
      ${leftOut(plan, at.chosen)}
    </ul>
    <h3>What it creates on ${plan.instance}</h3>
    <p>${creates(plan, at.there)}</p>
    ${setup(plan)}
    ${more === 0 ? NOTHING : html`<details><summary>Store updates, settings, warnings and missing fields (${more})</summary>${sections(plan)}</details>`}
    ${fullText(text)}
    <p class="hint">Plan <code>${plan.planId}</code>, kept in <code>${plan.planPath}</code></p>`;
}
