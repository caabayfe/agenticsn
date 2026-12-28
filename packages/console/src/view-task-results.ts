// What the everyday reads show as a table. Any other command shows what the terminal prints. The
// console checked each output against its use case's schema before it sent it (executeUseCase).

import { outputOf, type TaskOutputs } from "./api";
import { counted, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import type { Values } from "./tasks";

const SHOWN = 200;

// A button that opens another command, filled in, and runs it where it only reads.
export const opens = (state: State, label: string, name: string, values: Values): Markup =>
  html`<button data-do="task" data-value="${JSON.stringify({ name, values, run: true })}"${whileWorking(state)}>${label}</button>`;

const table = (heads: readonly string[], rows: readonly Markup[]): Markup =>
  html`<div class="across"><table class="instances"><thead><tr>${heads.map((h) => html`<th>${h}</th>`)}</tr></thead><tbody>${rows.slice(0, SHOWN)}</tbody></table></div>${
    rows.length > SHOWN
      ? html`<p class="hint">The first ${SHOWN} of ${rows.length}. Narrow the search to see the others.</p>`
      : NOTHING
  }`;

const nothing = (text: string): Markup => html`<p>${text}</p>`;

function updateSets(state: State, output: TaskOutputs["update-sets list"]): Markup {
  const { instance, updateSets: sets } = output;
  if (sets.length === 0) return nothing("No update set is open or was changed lately.");
  return table(
    ["Update set", "State", "Application", "Owner", "Updates", ""],
    sets.map(
      (
        set,
      ) => html`<tr><td><strong>${set.name}</strong>${set.isDefault ? html` <span class="tag">default</span>` : NOTHING}<br><span class="hint">changed ${set.updatedOn}</span></td>
        <td>${set.state}</td><td>${set.application}</td><td>${set.owner}</td><td>${set.updates}</td>
        <td class="actions">${opens(state, "Open", "update-sets show", { instance, id: set.sysId })}${opens(state, "Export", "update-sets export", { instance, id: set.sysId })}</td></tr>`,
    ),
  );
}

function updateSet(state: State, output: TaskOutputs["update-sets show"]): Markup {
  const { instance, updateSet: set, updates } = output;
  return html`<div class="title"><h2>${set.name}</h2>${opens(state, "Export", "update-sets export", { instance, id: set.sysId })}</div>
    <p class="hint">${set.state}, ${set.application}, ${set.owner}, ${counted(set.updates, "update")}</p>
    ${
      updates.length === 0
        ? nothing("It holds no update.")
        : table(
            ["What", "Type", "Action", "Changed by"],
            updates.map(
              (u) =>
                html`<tr><td><strong>${u.targetName}</strong><br><code>${u.name}</code></td><td>${u.type}</td><td>${u.action}</td><td>${u.updatedBy}<br><span class="hint">${u.updatedOn}</span></td></tr>`,
            ),
          )
    }`;
}

const exported = (_state: State, output: TaskOutputs["update-sets export"]): Markup =>
  html`<section class="notice"><h2>${output.name} is exported</h2>
    <p>${counted(output.updates, "update")}, in <code>${output.path}</code></p>
    ${
      output.withheld.length === 0
        ? NOTHING
        : html`<p>Left out because they hold a secret. Move them by hand:</p><ul>${output.withheld.map((w) => html`<li>${w.target}: ${w.reason}</li>`)}</ul>`
    }</section>`;

function plugins(_state: State, output: TaskOutputs["plugins list"]): Markup {
  const rows = [
    ...output.storeApps.map((a) => ({ ...a, id: a.scope, kind: "Store application" })),
    ...output.plugins.map((p) => ({ ...p, kind: "Plugin" })),
  ];
  return html`<p class="hint">As last read${output.asOf === null ? "" : ` on ${output.asOf} UTC`}: ${counted(output.storeApps.length, "store application")} and ${counted(output.plugins.length, "plugin")}.</p>
    ${
      rows.length === 0
        ? nothing("None matches.")
        : table(
            ["Name", "What it is", "Version", "State"],
            rows.map(
              (r) =>
                html`<tr><td><strong>${r.name}</strong><br><code>${r.id}</code></td><td>${r.kind}</td><td>${r.version}</td><td>${r.active ? "Active" : "Inactive"}</td></tr>`,
            ),
          )
    }`;
}

function found(state: State, output: TaskOutputs["find"]): Markup {
  if (output.records.length === 0) return nothing("Nothing found. Try fewer or other words.");
  const { instance } = output;
  return html`<p class="hint">${output.total} found${output.more ? `, the first ${output.records.length} shown` : ""}.</p>${table(
    ["Record", "Kind", "Table", "Scope", ""],
    output.records.map(
      (
        r,
      ) => html`<tr><td><strong>${r.name}</strong>${r.active ? NOTHING : html` <span class="tag">inactive</span>`}${(r.matches ?? []).slice(0, 3).map((m) => html`<br><code>${m.line}: ${m.text}</code>`)}</td>
        <td>${r.className}</td><td>${r.table ?? ""}</td><td>${r.scope}</td>
        <td class="actions">${opens(state, "Explain", "describe", { target: r.path, instance })}</td></tr>`,
    ),
  )}`;
}

const STATES = {
  ok: { icon: icon("check", 15), kind: "installed", text: "Good" },
  warn: { icon: icon("alert", 15), kind: "warned", text: "Look at this" },
  fail: { icon: icon("close", 15), kind: "blocked", text: "Failed" },
} as const;

function health(_state: State, output: TaskOutputs["doctor"]): Markup {
  return html`<p>${output.ok ? "Everything needed works." : "Something needed does not work: it is marked Failed."}</p>
    ${table(
      ["Check", "Result", "What it says"],
      output.checks.map((check) => {
        const said =
          check.status === "ok" || check.status === "warn" || check.status === "fail"
            ? STATES[check.status]
            : { icon: NOTHING, kind: "", text: check.status };
        return html`<tr><td><strong>${check.name}</strong></td><td><span class="stands ${said.kind}">${said.icon}${said.text}</span></td><td>${check.detail}${check.hint === null ? NOTHING : html`<br><span class="hint">${check.hint}</span>`}</td></tr>`;
      }),
    )}`;
}

type Views = {
  readonly [K in keyof TaskOutputs]: (state: State, output: TaskOutputs[K]) => Markup;
};

const VIEWS: Views = {
  "update-sets list": updateSets,
  "update-sets show": updateSet,
  "update-sets export": exported,
  "plugins list": plugins,
  find: found,
  doctor: health,
};

const shownAs = <K extends keyof TaskOutputs>(
  name: K,
  state: State,
  output: Record<string, unknown>,
): Markup => VIEWS[name](state, outputOf(name, output));

const hasView = (name: string): name is keyof TaskOutputs => Object.hasOwn(VIEWS, name);

export const resultOf = (
  state: State,
  name: string,
  result: { readonly output: Record<string, unknown>; readonly text: string },
): Markup =>
  hasView(name)
    ? shownAs(name, state, result.output)
    : html`<pre class="said-all">${result.text}</pre>`;
