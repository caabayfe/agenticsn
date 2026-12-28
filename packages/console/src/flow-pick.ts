// Choosing what to install by process (ADR-0080), in the form that asks everything once
// (ADR-0082). The licences are asked here, because they decide what can be picked. What the picks
// come to is asked of the console each time they change (ADR-0084).
import { outputOf } from "./api";
import { answer, askChoice, openForm, toggled } from "./flow-ask";
import { formDone } from "./flow-form";
import { remembered } from "./flow-settings";
import type { Limit } from "./limits";
import type { Panel } from "./panel";
import { NO_PICKS, type Picks } from "./picks";
import { canInstall, only, type State, type Step } from "./state";

export type PickAction =
  | { readonly type: "choose-install" }
  | { readonly type: "pick"; readonly process: string; readonly on: boolean }
  | { readonly type: "pick-module"; readonly module: string; readonly on: boolean }
  | { readonly type: "pick-all"; readonly on: boolean }
  // Lists a process's modules, or folds them.
  | { readonly type: "pick-open"; readonly process: string }
  // What the set-up may do without asking again.
  | { readonly type: "allow"; readonly limit: Limit; readonly on: boolean }
  // Goes on with the form as it is answered, and back to it from the plan.
  | { readonly type: "pick-done" }
  | { readonly type: "pick-again" };

const TYPES: readonly string[] = [
  "choose-install",
  "pick",
  "pick-module",
  "pick-all",
  "pick-open",
  "allow",
  "pick-done",
  "pick-again",
];

export const isPickAction = <A extends { readonly type: string }>(
  action: A | PickAction,
): action is PickAction => TYPES.includes(action.type);

// What a person goes on picking and answering while the console works out the last pick.
const WHILE_ASKED: readonly string[] = [
  "pick",
  "pick-module",
  "pick-all",
  "pick-open",
  "allow",
  "answer",
  "licence",
  "all-licences",
];
export const stillPicking = (state: State, type: string): boolean =>
  state.panel?.kind === "form" && state.working?.asked === "choice" && WHILE_ASKED.includes(type);

type Picking = Extract<Panel, { readonly kind: "form" }>;

const choose = (state: State): Step =>
  state.board === null || !canInstall(state)
    ? only(state)
    : openForm(state, [], { ...remembered(state), picks: NO_PICKS });

function picked(state: State, change: (picks: Picks, panel: Picking) => Picks): Step {
  const { panel } = state;
  if (panel?.kind !== "form") return only(state);
  const picks = change(panel.answers.picks ?? NO_PICKS, panel);
  return askChoice(state, { ...panel.answers, picks });
}

function unfold(state: State, process: string): Step {
  const { panel } = state;
  if (panel?.kind !== "form") return only(state);
  const picks = panel.answers.picks ?? NO_PICKS;
  const open = picks.open === process ? null : process;
  return only({
    ...state,
    panel: { ...panel, answers: { ...panel.answers, picks: { ...picks, open } } },
  });
}

// A module ticked again comes back with whatever was left out that it needs.
function withModule(picks: Picks, panel: Picking, id: string, on: boolean): Picks {
  const rows = (panel.asks?.processes ?? []).flatMap((p) => p.modules);
  const back = on ? [id, ...(rows.find((m) => m.id === id)?.waitsOn ?? [])] : [id];
  const without = picks.without.filter((w) => !back.includes(w));
  return { ...picks, without: on ? without : [...without, id] };
}

// Back to the form, as it was answered. It stays open: there can be something to allow.
function again(state: State): Step {
  const { panel } = state;
  return panel?.kind === "planning" || panel?.kind === "plan"
    ? openForm(state, panel.answers.picks === null ? panel.chosen : [], panel.answers)
    : only(state);
}

// What the form comes to. Changed further meanwhile, or closed, it is asked again or forgotten.
export function chosen(state: State, output: Record<string, unknown>): Step {
  const { panel } = state;
  const next: State = { ...state, working: null };
  if (panel?.kind !== "form") return only(next);
  const { choice, selected, needs, unknown } = outputOf("choice", output);
  const named = { processes: [], modules: panel.chosen, total: 0, selected, needs };
  const asks = { ...(choice ?? named), unknown };
  const known: State = { ...next, panel: { ...panel, asks, again: false, first: false } };
  if (panel.again) return askChoice(known, panel.answers);
  return panel.first && needs.length === 0 ? formDone(known) : only(known);
}

export function pickStep(state: State, action: PickAction): Step {
  switch (action.type) {
    case "choose-install":
      return choose(state);
    case "pick":
      return picked(state, (picks) => ({
        ...picks,
        processes: toggled(picks.processes, action.process, action.on),
      }));
    case "pick-module":
      return picked(state, (picks, panel) => withModule(picks, panel, action.module, action.on));
    case "pick-all": {
      const all = (state.board?.processes ?? []).map((p) => p.id);
      return picked(state, () => ({ ...NO_PICKS, processes: action.on ? all : [] }));
    }
    case "pick-open":
      return unfold(state, action.process);
    case "allow":
      return answer(state, (answers) => ({
        ...answers,
        allow: toggled(answers.allow, action.limit, action.on),
      }));
    case "pick-done":
      return formDone(state);
    case "pick-again":
      return again(state);
  }
}
