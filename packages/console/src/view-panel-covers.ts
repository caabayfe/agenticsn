// What an install covers, and what it leaves alone. A few modules are listed; many are counted by
// process, each folded: 52 rows hide what a person has to decide (ADR-0079).

import type { Module } from "./api";
import { groupsOf, namer } from "./groups";
import { counted, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { whileWorking } from "./in-use";
import { type State, whole } from "./state";

const FEW = 8;

export function titles(state: State): (id: string) => string {
  const modules = state.board?.modules ?? [];
  const name = namer(modules);
  return (id) => {
    const module = modules.find((m) => m.id === id);
    return module === undefined ? id : name(module);
  };
}

interface ByProcess {
  readonly title: string;
  readonly ids: readonly string[];
}

// These modules by process, in the accelerator's order; those the board does not know, last.
export function byProcess(state: State, ids: readonly string[]): ByProcess[] {
  const { board } = state;
  const groups = board === null ? [] : groupsOf(board, "process");
  const known = groups.map((g) => ({
    title: g.title,
    ids: g.modules.filter((m) => ids.includes(m.id)).map((m) => m.id),
  }));
  const named = known.flatMap((g) => g.ids);
  const rest = { title: "Other modules", ids: ids.filter((id) => !named.includes(id)) };
  return [...known, rest].filter((g) => g.ids.length > 0);
}

// The modules asked for, what they bring with who needs it, and what the instance already has.
export function covers(
  state: State,
  chosen: readonly string[],
  selected: readonly string[],
): Markup {
  const name = titles(state);
  const modules = (state.board?.modules ?? []).filter((m) => selected.includes(m.id));
  const there = modules.filter((m) => m.installed);
  const fresh = selected.filter((id) => !there.some((m) => m.id === id));
  const why = (id: string) => {
    const by = modules.find((m) => m.id !== id && m.dependsOn.includes(id));
    return by === undefined ? "Needed by the others" : `Needed by ${name(by.id)}`;
  };
  const busy = whileWorking(state);
  const row = (id: string) => {
    const asked = chosen.includes(id);
    return html`<li${asked ? html` class="me"` : NOTHING}>${asked ? html`<i class="dot"></i>` : icon("needed", 14)}
      <span><b>${name(id)}</b> <code>${id}</code></span>
      <span class="why">${asked ? "You chose it" : why(id)}</span>
      <button type="button" id="how-${id}" class="link" data-do="how" data-value="${id}" aria-label="How ${name(id)} works"${busy}>How it works</button></li>`;
  };
  const rows = (ids: readonly string[]) => html`<ul class="dl">${ids.map(row)}</ul>`;
  return html`<h3>What it installs (${fresh.length})</h3>
    ${
      fresh.length <= FEW
        ? rows(fresh)
        : byProcess(state, fresh).map(
            (g) =>
              html`<details class="proc"><summary>${g.title} <span class="pcount">${g.ids.length}</span></summary>${rows(g.ids)}</details>`,
          )
    }
    ${
      there.length === 0
        ? NOTHING
        : html`<p class="hint">Already there, and brought up to this version with it: ${there.map((m) => name(m.id)).join(", ")}.</p>`
    }`;
}

const BY_NAME = "In no process of the accelerator: installed only by name";

const REASONS: Readonly<Record<Module["state"], string>> = {
  "not-entitled": "Need a licensed product the instance does not have",
  blocked: "Need something the install cannot bring",
  unknown: "Not read yet: read the instance again",
  "not-ready": "Still being finished: the accelerator does not offer them yet",
  ready: BY_NAME,
  "needs-components": BY_NAME,
};

// Installing the whole accelerator says what it does not install, and why.
export function staysOut(
  state: State,
  chosen: readonly string[],
  selected: readonly string[],
): Markup {
  const modules = state.board?.modules ?? [];
  const all = whole(state);
  if (chosen.length < 2 || all.length === 0 || all.some((m) => !chosen.includes(m.id)))
    return NOTHING;
  const out = modules.filter((m) => !m.installed && !selected.includes(m.id));
  if (out.length === 0) return NOTHING;
  const reasons = Map.groupBy(out, (m) =>
    m.demo ? "Demo modules: choose them with Select several" : REASONS[m.state],
  );
  return html`<h3>What stays out (${out.length})</h3>${[...reasons].map(
    ([reason, these]) =>
      html`<details class="proc"><summary>${reason} <span class="pcount">${these.length}</span></summary><p>${these.map((m, i) => html`${i === 0 ? "" : ", "}<code>${m.id}</code>`)}</p></details>`,
  )}`;
}

export const inProcesses = (state: State, ids: readonly string[]): string => {
  const processes = byProcess(state, ids).length;
  return `${counted(ids.length, "module")}${processes < 2 ? "" : ` in ${processes} processes`}`;
};
