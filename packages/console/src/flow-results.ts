// What the page does with the output of each use case it asked for.

import { NO_ANSWERS } from "./answers";
import { type Asked, outputOf } from "./api";
import { connected } from "./flow-connect";
import { placed } from "./flow-home";
import { only, readBoard, readNeeds, type State, type Step } from "./state";

type Output = Record<string, unknown>;
type Result = (state: State, output: Output, text: string) => Step;

// The one to preselect: the only one there is, else the only one that fits.
const sole = <T>(all: readonly T[], fits: (item: T) => boolean): T | undefined => {
  const candidates = all.length === 1 ? all : all.filter(fits);
  return candidates.length === 1 ? candidates[0] : undefined;
};

// Reads the board once the instance and the pack are both known, unless it is being read or
// another screen is in front of it.
const boardWhenChosen = (state: State): Step =>
  state.board === null && state.working === null && state.screen.kind === "board"
    ? readBoard(state)
    : only(state);

function instances(state: State, output: Output): Step {
  const all = outputOf("instances", output).instances;
  // People enable modules on development: the only development instance is the default.
  const chosen = state.instance ?? sole(all, (i) => i.kind === "development")?.name ?? null;
  return boardWhenChosen({ ...state, instances: all, instance: chosen });
}

function packs(state: State, output: Output): Step {
  const { packs: all, invalid } = outputOf("packs", output);
  const chosen = state.pack ?? sole(all, () => false)?.id ?? null;
  return boardWhenChosen({ ...state, packs: all, invalid, pack: chosen });
}

function board(state: State, output: Output): Step {
  const status = outputOf("board", output);
  const known = new Set(status.modules.filter((m) => !m.installed).map((m) => m.id));
  const ticked = state.ticked.filter((id) => known.has(id));
  return only({ ...state, board: status, ticked, working: null });
}

function needs(state: State, output: Output): Step {
  const status = outputOf("needs", output);
  // Asked again after a sign-in: the answers given so far stay.
  const answers = state.screen.kind === "enable" ? state.screen.answers : NO_ANSWERS;
  return only({ ...state, working: null, screen: { kind: "enable", status, answers } });
}

// After a sign-in the page asks again what it was showing: the needs, or the board.
const signedIn = (state: State): Step =>
  state.screen.kind === "enable"
    ? readNeeds({ ...state, working: null })
    : readBoard({ ...state, working: null });

function planned(state: State, output: Output, text: string): Step {
  const input = state.working?.input ?? null;
  if (input === null) return only({ ...state, working: null });
  const plan = outputOf("plan", output);
  return only({ ...state, working: null, screen: { kind: "plan", input, plan, text } });
}

function installed(state: State, output: Output, text: string): Step {
  const input = state.working?.input ?? null;
  if (input === null) return only({ ...state, working: null });
  const result = outputOf("install", output);
  const screen = { kind: "result" as const, input, result, text };
  return only({ ...state, working: null, ticked: [], screen });
}

export const RESULTS: Readonly<Record<keyof Asked, Result>> = {
  instances,
  packs,
  board,
  needs,
  signIn: signedIn,
  pull: (state) => readBoard({ ...state, working: null }),
  plan: planned,
  install: installed,
  sheet: (state, output) =>
    only({ ...state, working: null, screen: { kind: "sheet", sheet: outputOf("sheet", output) } }),
  connect: connected,
  places: placed,
};
