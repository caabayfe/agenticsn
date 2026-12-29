import type { InstallInput } from "./api";
import { only, readWorkspace, type State, type Step } from "./state";

// A page opened on a run goes to the accelerator and the instance the run works on (ADR-0090): a
// workspace may hold several, and only the console knows which. Then it reads them, and
// `rejoined` follows the run.
export function found(state: State, input: InstallInput | null): Step {
  if (state.board !== null || state.instances !== null) return only(state);
  if (input === null) return readWorkspace({ ...state, following: null });
  return readWorkspace({ ...state, instance: input.instance, pack: input.pack });
}

// A page opened again while its install runs finds it again (ADR-0079), whatever the reports say
// yet: it follows the run from its first event, and the console says what it was asked.
export function rejoined(state: State): Step {
  const { following, pack, instance } = state;
  if (following === null || state.panel !== null || state.working !== null) return only(state);
  if (pack === null || instance === null) return only(state);
  const input: InstallInput = state.board?.unfinished?.continueWith ?? { pack, instance };
  const working = { asked: "install", lines: [], secret: null, stopping: false, input } as const;
  return {
    state: { ...state, working, panel: { kind: "running", chosen: [], input } },
    effects: [{ kind: "follow", asked: "install", run: following }],
  };
}

export function askedAgain(state: State, input: InstallInput): Step {
  const { panel, working } = state;
  if (panel?.kind !== "running" || working?.asked !== "install") return only(state);
  const chosen = input.modules ?? panel.chosen;
  return only({ ...state, working: { ...working, input }, panel: { ...panel, chosen, input } });
}
