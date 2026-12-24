// Choosing what to install by process (ADR-0080): the install panel's first stage. The licences
// are asked here, because they decide what can be picked, and are not asked again.
import { ask, toggled } from "./flow-ask";
import { remembered } from "./flow-settings";
import { groupsOf } from "./groups";
import { choiceOf, withModule } from "./pick";
import { NO_PICKS, type Picks } from "./picks";
import { canInstall, only, type State, type Step } from "./state";

export type PickAction =
  | { readonly type: "choose-install" }
  | { readonly type: "pick"; readonly process: string; readonly on: boolean }
  | { readonly type: "pick-module"; readonly module: string; readonly on: boolean }
  | { readonly type: "pick-all"; readonly on: boolean }
  // Lists a process's modules, or folds them.
  | { readonly type: "pick-open"; readonly process: string }
  // Keeps a process to the ones ticked: no other comes along for it.
  | { readonly type: "pick-only"; readonly process: string; readonly on: boolean }
  // Goes on with what is picked, and back to it from the questions or the plan.
  | { readonly type: "pick-done" }
  | { readonly type: "pick-again" };

const TYPES: readonly string[] = [
  "choose-install",
  "pick",
  "pick-module",
  "pick-all",
  "pick-open",
  "pick-only",
  "pick-done",
  "pick-again",
];

export const isPickAction = <A extends { readonly type: string }>(
  action: A | PickAction,
): action is PickAction => TYPES.includes(action.type);

function choose(state: State): Step {
  if (state.board === null || !canInstall(state)) return only(state);
  const answers = { ...remembered(state), picks: NO_PICKS };
  return only({ ...state, failure: null, how: null, panel: { kind: "pick", chosen: [], answers } });
}

function picked(state: State, change: (picks: Picks) => Picks): Step {
  const { panel } = state;
  if (panel?.kind !== "pick") return only(state);
  const picks = change(panel.answers.picks ?? NO_PICKS);
  return only({ ...state, panel: { ...panel, answers: { ...panel.answers, picks } } });
}

// Whether the licences are answered, where the accelerator has any (ADR-0078).
export const licencesAnswered = (state: State): boolean => {
  const { panel, board } = state;
  if (panel?.kind !== "pick") return false;
  const { licences, noLicences } = panel.answers;
  return (board?.licences.length ?? 0) === 0 || licences.length > 0 || noLicences;
};

function goOn(state: State): Step {
  const { panel } = state;
  if (panel?.kind !== "pick" || !licencesAnswered(state)) return only(state);
  const { answers } = panel;
  return ask(state, choiceOf(state, answers.picks ?? NO_PICKS, answers.licences).chosen, answers);
}

function again(state: State): Step {
  const { panel } = state;
  const asked = panel?.kind === "needs" || panel?.kind === "planning" || panel?.kind === "plan";
  if (!asked || panel.answers.picks === null) return only(state);
  const { answers } = panel;
  return only({ ...state, failure: null, how: null, panel: { kind: "pick", chosen: [], answers } });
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
      return picked(state, (picks) => withModule(state, picks, action.module, action.on));
    case "pick-all": {
      const all = state.board === null ? [] : groupsOf(state.board, "process").map((g) => g.key);
      return picked(state, () => ({ ...NO_PICKS, processes: action.on ? all : [] }));
    }
    case "pick-open":
      return picked(state, (picks) => ({
        ...picks,
        open: picks.open === action.process ? null : action.process,
      }));
    case "pick-only":
      return picked(state, (picks) => ({
        ...picks,
        only: toggled(picks.only, action.process, action.on),
      }));
    case "pick-done":
      return goOn(state);
    case "pick-again":
      return again(state);
  }
}
