// What is left to do after an install (ADR-0081): `accelerator checklist` says it, and the steps
// a person ticks are kept by `settings save`.

import { outputOf } from "./api";
import { instanceInUse } from "./in-use";
import { only, run, type State, type Step } from "./state";

export type ChecklistAction =
  // Opens the checklist, or reads the instance for it again.
  | { readonly type: "checklist" }
  | { readonly type: "step-done"; readonly step: string; readonly on: boolean };

export const isChecklistAction = <A extends { readonly type: string }>(
  action: A | ChecklistAction,
): action is ChecklistAction => action.type === "checklist" || action.type === "step-done";

function open(state: State): Step {
  const { pack, instance, screen } = state;
  if (pack === null || instance === null) return only(state);
  const list = screen.kind === "checklist" ? screen.list : null;
  const shown: State = { ...state, panel: null, how: null, screen: { kind: "checklist", list } };
  return run(shown, "checklist", { pack, instance });
}

function mark(state: State, step: string, on: boolean): Step {
  const { screen, instance, pack } = state;
  if (screen.kind !== "checklist" || screen.list === null) return only(state);
  const { jobs, steps } = screen.list;
  const done = [...jobs, ...steps].filter((s) => (s.id === step ? on : s.done)).map((s) => s.id);
  return run(state, "saveDone", { instance, pack, done });
}

export const checklistStep = (state: State, action: ChecklistAction): Step =>
  action.type === "checklist" ? open(state) : mark(state, action.step, action.on);

type Output = Record<string, unknown>;

export function listed(state: State, output: Output): Step {
  const next: State = { ...state, working: null };
  return state.screen.kind === "checklist"
    ? only({ ...next, screen: { kind: "checklist", list: outputOf("checklist", output) } })
    : only(next);
}

// What was kept is what the page shows: the instance is not read again for a tick.
export function marked(state: State, output: Output): Step {
  const settings = outputOf("saveDone", output);
  const next: State = { ...state, working: null, settings };
  const { screen } = state;
  if (screen.kind !== "checklist" || screen.list === null) return only(next);
  const url = instanceInUse(state)?.url;
  const kept = settings.done.find((d) => d.url === url && d.pack === state.pack)?.steps ?? [];
  const { list } = screen;
  const jobs = list.jobs.map((s) => ({ ...s, done: kept.includes(s.id) }));
  const steps = list.steps.map((s) => ({ ...s, done: kept.includes(s.id) }));
  return only({ ...next, screen: { kind: "checklist", list: { ...list, jobs, steps } } });
}
