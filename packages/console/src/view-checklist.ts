// The checklist after an install (ADR-0081): what is left to the person first, then what
// snagentic checked, what to try, and the way to the next instance.

import type { Checklist } from "./api";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { instanceInUse, whileWorking } from "./in-use";
import type { State } from "./state";
import { problemView } from "./view-failure";
import { titles } from "./view-panel-covers";
import { blocksView } from "./view-sheet-blocks";

// A list of the instance in use, filtered to one record by its name.
function inServiceNow(state: State, table: string, name: string): Markup {
  const url = instanceInUse(state)?.url;
  if (url === undefined || !url.startsWith("https://")) return NOTHING;
  const query = encodeURIComponent(`name=${name}`);
  return html`<a class="open-sn" href="${url}/${table}_list.do?sysparm_query=${query}" target="_blank" rel="noopener noreferrer">Open in ServiceNow</a>`;
}

const SETTING = {
  unset: "Not set: it is empty, or as ServiceNow ships it",
  missing: "The instance has no such setting: its plugin may be missing",
} as const;

function settings(state: State, list: Checklist, name: (id: string) => string): Markup[] {
  return list.settings.flatMap((s) =>
    s.fact === "held" || s.fact === "unread"
      ? []
      : [
          html`<li class="todo"><div><b class="todo-note">${s.note}</b><span class="hint">Setting <code>${s.property}</code>, for ${name(s.module)}</span><span class="left-to">${SETTING[s.fact]}</span></div>${inServiceNow(state, "sys_properties", s.property)}</li>`,
        ],
  );
}

const components = (list: Checklist, name: (id: string) => string): Markup[] =>
  (list.components ?? [])
    .filter((c) => !c.active)
    .map(
      (c) =>
        html`<li class="todo"><div><b>${c.kind === "plugin" ? "Plugin" : "Application"} <code>${c.id}</code> is not active, or is older than needed</b><span class="hint">Needed by ${c.modules.map(name).join(", ")}. If it was changed since, read the instance again on the Modules page.</span></div></li>`,
    );

const tick = (state: State, step: { readonly id: string; readonly done: boolean }): Markup =>
  html`<label class="choice"><input type="checkbox" id="done-${step.id}" data-set="step-done" value="${step.id}"${flag("checked", step.done)}${whileWorking(state)}> Done</label>`;

const jobs = (state: State, list: Checklist): Markup[] =>
  list.jobs.map(
    (j) =>
      html`<li class="todo${j.done ? " is-done" : ""}"><div><b>Run the job ${j.job} once</b><span class="hint">${j.note}. Open it and choose Execute Now.</span></div>${inServiceNow(state, "sysauto_script", j.job)}${tick(state, j)}</li>`,
  );

const under = (title: Markup): Markup => html`<h4>${title}</h4>`;

const sheets = (state: State, list: Checklist, name: (id: string) => string): Markup[] =>
  list.steps.map(
    (s) =>
      html`<li class="todo${s.done ? " is-done" : ""}"><details id="note-${s.module}"><summary>${name(s.module)}</summary>${blocksView(s.blocks, 0, s.blocks.length, under)}</details>${tick(state, s)}</li>`,
  );

const toDo = (list: Checklist): number =>
  list.settings.filter((s) => s.fact === "unset" || s.fact === "missing").length +
  (list.components ?? []).filter((c) => !c.active).length +
  [...list.jobs, ...list.steps].filter((s) => !s.done).length;

function forYou(state: State, list: Checklist): Markup {
  const name = titles(state);
  const found = [...settings(state, list, name), ...components(list, name), ...jobs(state, list)];
  const steps = sheets(state, list, name);
  return html`<section class="part"><h2>For you to do</h2>
    ${found.length + steps.length === 0 ? html`<p>Nothing: these modules leave nothing to do by hand.</p>` : NOTHING}
    ${found.length === 0 ? NOTHING : html`<ul class="bare todos">${found}</ul>`}
    ${
      steps.length === 0
        ? NOTHING
        : html`<h3>From the modules' own notes</h3><p class="hint">Open each one: some only say what to look at. snagentic cannot check these, so tick them yourself. The ticks are kept on this computer.</p><ul class="bare todos">${steps}</ul>`
    }</section>`;
}

const checkedLine = (good: boolean, what: string, note: string): Markup =>
  html`<li class="ck-line"><i class="${good ? "ck-good" : "ck-open"}">${icon(good ? "check" : "alert", 15)}</i><span><b>${what}</b><span class="hint">${note}</span></span></li>`;

function checked(state: State, list: Checklist): Markup {
  const held = list.settings.filter((s) => s.fact === "held").length;
  const known = list.components ?? [];
  const active = known.filter((c) => c.active).length;
  const lines = [
    checkedLine(
      true,
      counted(list.modules.length, "module"),
      "In this workspace's install reports",
    ),
    list.components === null
      ? checkedLine(false, "Plugins not known", "The instance has not been read yet")
      : checkedLine(
          active === known.length,
          `${active} of ${counted(known.length, "plugin and application", "plugins and applications")}`,
          "Active when the instance was last read",
        ),
    ...(list.settings.length === 0
      ? []
      : [
          list.unread === null
            ? checkedLine(
                held === list.settings.length,
                `${held} of ${counted(list.settings.length, "setting")}`,
                "Set, read on the instance just now",
              )
            : checkedLine(false, "Settings not read", "See above"),
        ]),
  ];
  return html`<section class="part"><h2>Checked for you</h2><ul class="bare checked">${lines}</ul>
    <button id="check-again" data-do="checklist"${whileWorking(state)}>Check again</button></section>`;
}

function tries(state: State, list: Checklist): Markup {
  if (list.tries.length === 0) return NOTHING;
  const name = titles(state);
  const busy = whileWorking(state);
  return html`<section class="part"><h2>Try it</h2><p>Each of these says, step by step, how to see it work.</p>
    <ul class="bare tries">${list.tries.map((id) => html`<li><button class="link" id="try-${id}" data-do="about" data-value="${id}"${busy}>${name(id)}</button></li>`)}</ul></section>`;
}

function next(state: State): Markup {
  if (!state.offers.some((o) => o.name === "update-sets list")) return NOTHING;
  const opens = JSON.stringify({ name: "update-sets list", values: {}, run: true });
  return html`<section class="part"><h2>Next: move it to test</h2>
    <p>Each module is in an update set of its own. Complete them on this instance and move them as you move any other.</p>
    <button id="see-sets" data-do="task" data-value="${opens}"${whileWorking(state)}>See the update sets</button></section>`;
}

export function checklistView(state: State, list: Checklist | null): Markup {
  if (list === null) {
    return html`<h1>Checklist</h1>${state.failure === null ? html`<p>Checking the instance…</p>` : html`<button data-do="checklist" class="primary">Check again</button>`}`;
  }
  if (list.modules.length === 0) {
    return html`<h1>Checklist</h1><p>No module of ${list.pack} is installed on ${list.instance} yet. This page says what is left to do once one is.</p>
      <button data-do="board" class="primary">Go to the modules</button>`;
  }
  const left = toDo(list);
  return html`<article class="checklist"><h1>Checklist</h1>
    <p class="bridge">${list.pack} ${list.version} on ${list.instance}. <b>${left === 0 ? "Nothing is left for you." : `${counted(left, "thing")} left for you.`}</b></p>
    ${
      list.unread === null
        ? NOTHING
        : html`${problemView(list.unread, false)}<p class="hint">Until then, the settings below are not checked. The rest of the list holds.</p>`
    }
    ${forYou(state, list)}${checked(state, list)}${tries(state, list)}${next(state)}</article>`;
}
