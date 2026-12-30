// What stands around every screen: the navigator with the instance in use, and the bar over the
// page that says where the person is, on what kind of instance and as whom (ADR-0077).

import { flag, html, type Markup, NOTHING } from "./html";
import { type Icon, icon } from "./icons";
import { instanceInUse } from "./in-use";
import type { State } from "./state";
import type { Values } from "./tasks";
import { EVERYDAY } from "./view-tasks";

const KINDS = {
  development: "Development",
  test: "Test, read only",
  production: "Production, read only",
} as const;

export const kindOf = (state: State): keyof typeof KINDS | null =>
  (state.screen.kind === "home" ? undefined : instanceInUse(state)?.kind) ?? null;

function options(
  all: readonly { readonly value: string; readonly label: string }[],
  chosen: string | null,
): Markup {
  return html`<option value=""${flag("selected", chosen === null)}>Choose…</option>${all.map(
    (o) =>
      html`<option value="${o.value}"${flag("selected", o.value === chosen)}>${o.label}</option>`,
  )}`;
}

// The instance in use wears the colour of its kind, as teams tint their own instances.
function instanceCard(state: State): Markup {
  const instance = instanceInUse(state);
  const kind = kindOf(state);
  if (instance === undefined || kind === null) return NOTHING;
  return html`<div class="icard ${kind}">
    <span class="ik">${kind === "development" ? html`<i class="kdot"></i>` : icon("lock", 13)}${KINDS[kind]}</span>
    <strong>${instance.name}</strong>
    <span class="ih">${instance.url.replace(/^https:\/\//, "")}</span>
  </div>`;
}

// What is worked on: the workspace's instance and accelerator, chosen where there are several.
function choices(state: State, locked: boolean): Markup {
  if (state.screen.kind === "home") return NOTHING;
  const instances = (state.instances ?? []).map((i) => ({
    value: i.name,
    label: `${i.name} (${i.kind})`,
  }));
  const packs = (state.packs ?? []).map((p) => ({ value: p.id, label: `${p.id} ${p.version}` }));
  return html`${
    instances.length < 2 && state.instance !== null
      ? NOTHING
      : html`<label>Instance
      <select id="instance" data-set="instance"${flag("disabled", locked)}>${options(instances, state.instance)}</select></label>`
  }${
    packs.length < 2 && state.pack !== null
      ? NOTHING
      : html`<label>Accelerator
      <select id="pack" data-set="pack"${flag("disabled", locked)}>${options(packs, state.pack)}</select></label>`
  }`;
}

interface Place {
  readonly action: string;
  readonly icon: Icon;
  readonly title: string;
  readonly here: boolean;
  // What the action opens, when it opens one of several.
  readonly opens?: { readonly name: string; readonly values: Values; readonly run: boolean };
}

const item = (place: Place, locked: boolean): Markup =>
  html`<button id="go-${place.opens?.name ?? place.action}" class="ni" data-do="${place.action}"${place.opens === undefined ? NOTHING : html` data-value="${JSON.stringify(place.opens)}"`}${place.here ? html` aria-current="page"` : NOTHING}${flag("disabled", locked)}>${icon(place.icon, 17)}${place.title}</button>`;

// The everyday reads of the instance in use, of those the console offers.
function everyday(state: State, locked: boolean): Markup {
  const { screen } = state;
  if (state.instance === null) return NOTHING;
  return html`${EVERYDAY.filter((e) => state.offers.some((o) => o.name === e.name)).map((e) =>
    item(
      {
        action: "task",
        icon: e.icon,
        title: e.title,
        here: screen.kind === "task" && screen.name === e.name,
        opens: { name: e.name, values: e.values, run: e.run },
      },
      locked,
    ),
  )}`;
}

// The checklist, once the instance has a module of the accelerator.
const checklist = (state: State, locked: boolean): Markup =>
  state.board?.modules.some((m) => m.installed) === true
    ? item(
        {
          action: "checklist",
          icon: "list",
          title: "Checklist",
          here: state.screen.kind === "checklist",
        },
        locked,
      )
    : NOTHING;

// The client workshop and the client's data, where the accelerator has them.
const workshop = (state: State, locked: boolean): Markup => {
  const { kind } = state.screen;
  if (state.packs?.find((p) => p.id === state.pack)?.workshop !== true) return NOTHING;
  return html`${item({ action: "workshop", icon: "people", title: "Workshop", here: kind === "workshop" }, locked)}${item({ action: "lists", icon: "process", title: "Client data", here: kind === "lists" }, locked)}`;
};

// A command the navigator names by itself is not also shown as one of all the tasks.
const inTasks = ({ screen }: State): boolean =>
  screen.kind === "tasks" ||
  (screen.kind === "task" && !EVERYDAY.some((e) => e.name === screen.name));

export function navigator(state: State): Markup {
  const locked = state.working !== null || state.gone;
  const { kind } = state.screen;
  const modules = kind === "board" || kind === "sheet";
  return html`<div class="brand"><span class="mark" aria-hidden="true"></span>snagentic<span class="ver">${state.version ?? ""}</span></div>
    ${item({ action: "all-instances", icon: "instances", title: "Instances", here: kind === "home" }, locked)}
    ${
      state.workspace === null
        ? NOTHING
        : html`${instanceCard(state)}<div class="choices">${choices(state, locked)}</div>
          <div class="places">${item({ action: "board", icon: "modules", title: "Modules", here: modules }, locked)}${workshop(state, locked)}${checklist(state, locked)}${everyday(state, locked)}</div>
`
    }
    <div class="foot">${state.offers.length === 0 ? NOTHING : item({ action: "tasks", icon: "tasks", title: "All tasks", here: inTasks(state) }, locked)}${item({ action: "open-settings", icon: "settings", title: "Settings", here: kind === "settings" }, locked)}
      ${state.workspace === null ? NOTHING : html`<p class="where">Workspace <code>${state.workspace}</code></p>`}</div>`;
}

const TITLES: Readonly<Record<State["screen"]["kind"], string>> = {
  home: "Instances",
  board: "Modules",
  sheet: "Modules",
  checklist: "Checklist",
  workshop: "Workshop",
  lists: "Client data",
  settings: "Settings",
  tasks: "All tasks",
  task: "All tasks",
  connect: "Connect an instance",
  connected: "Connect an instance",
};

const title = (screen: State["screen"]): string =>
  (screen.kind === "task" ? EVERYDAY.find((e) => e.name === screen.name)?.title : undefined) ??
  TITLES[screen.kind];

export function topbar(state: State): Markup {
  const kind = kindOf(state);
  const instance = instanceInUse(state);
  const here =
    kind === null || instance === undefined
      ? NOTHING
      : html`${instance.name} <span class="sep">/</span> `;
  return html`<p class="crumbs">${here}<b>${title(state.screen)}</b></p>
    ${kind === null || instance === undefined ? NOTHING : html`<span class="kpill ${kind}">${KINDS[kind]}</span><span class="as">acting as <strong>${instance.username}</strong></span>`}`;
}
