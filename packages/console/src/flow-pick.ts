// Choosing what to install by process (ADR-0080): the install panel's first stage. The licences
// are asked here, because they decide what can be picked, and are not asked again. What the picks
// come to is asked of the console each time they change (ADR-0084).
import { outputOf } from "./api";
import { ask, askChoice, choiceKnown, toggled } from "./flow-ask";
import { remembered } from "./flow-settings";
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
  // Goes on with what is picked, and back to it from the questions or the plan.
  | { readonly type: "pick-done" }
  | { readonly type: "pick-again" };

const TYPES: readonly string[] = [
  "choose-install",
  "pick",
  "pick-module",
  "pick-all",
  "pick-open",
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
  "answer",
  "licence",
  "all-licences",
];
export const stillPicking = (state: State, type: string): boolean =>
  state.panel?.kind === "pick" && state.working?.asked === "choice" && WHILE_ASKED.includes(type);

type Picking = Extract<Panel, { readonly kind: "pick" }>;

const opened = (state: State, answers: Picking["answers"]): Step =>
  askChoice(
    {
      ...state,
      failure: null,
      how: null,
      panel: { kind: "pick", chosen: [], answers, choice: null, again: false },
    },
    answers,
  );

const choose = (state: State): Step =>
  state.board === null || !canInstall(state)
    ? only(state)
    : opened(state, { ...remembered(state), picks: NO_PICKS });

function picked(state: State, change: (picks: Picks, panel: Picking) => Picks): Step {
  const { panel } = state;
  if (panel?.kind !== "pick") return only(state);
  const picks = change(panel.answers.picks ?? NO_PICKS, panel);
  return askChoice(state, { ...panel.answers, picks });
}

function unfold(state: State, process: string): Step {
  const { panel } = state;
  if (panel?.kind !== "pick") return only(state);
  const picks = panel.answers.picks ?? NO_PICKS;
  const open = picks.open === process ? null : process;
  return only({
    ...state,
    panel: { ...panel, answers: { ...panel.answers, picks: { ...picks, open } } },
  });
}

// A module ticked again comes back with whatever was left out that it needs.
function withModule(picks: Picks, panel: Picking, id: string, on: boolean): Picks {
  const rows = (panel.choice?.processes ?? []).flatMap((p) => p.modules);
  const back = on ? [id, ...(rows.find((m) => m.id === id)?.waitsOn ?? [])] : [id];
  const without = picks.without.filter((w) => !back.includes(w));
  return { ...picks, without: on ? without : [...without, id] };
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
  if (panel?.kind !== "pick" || !choiceKnown(state) || !licencesAnswered(state)) {
    return only(state);
  }
  return ask(state, panel.choice?.modules ?? [], panel.answers);
}

function again(state: State): Step {
  const { panel } = state;
  const asked = panel?.kind === "needs" || panel?.kind === "planning" || panel?.kind === "plan";
  return !asked || panel.answers.picks === null ? only(state) : opened(state, panel.answers);
}

// What the picks come to. Picked further meanwhile, or closed, it is asked again or forgotten.
export function chosen(state: State, output: Record<string, unknown>): Step {
  const { panel } = state;
  const next: State = { ...state, working: null };
  if (panel?.kind !== "pick") return only(next);
  const { choice } = outputOf("choice", output);
  const known: State = { ...next, panel: { ...panel, choice, again: false } };
  return panel.again ? askChoice(known, panel.answers) : only(known);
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
    case "pick-done":
      return goOn(state);
    case "pick-again":
      return again(state);
  }
}
