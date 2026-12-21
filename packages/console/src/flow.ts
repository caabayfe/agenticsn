// The page's screens and what each action asks the console to run. It holds no product logic
// (ADR-0071, decision 3): what an install needs, what a plan holds and how an install continues
// all come from the use cases' output. A step is pure: it gives the next state and the use
// cases to run, as data.

import { type Answers, installInput, unanswered } from "./answers";
import type { Asked, RunEvent } from "./api";
import { ARRANGING, type BoardAction, boardStep, isBoardAction } from "./flow-board";
import { type ConnectAction, connectStep, isConnectAction } from "./flow-connect";
import { type HomeAction, homeStep, isHomeAction, listing } from "./flow-home";
import { RESULTS } from "./flow-results";
import {
  canInstall,
  catalogOf,
  only,
  readBoard,
  readNeeds,
  readWorkspace,
  run,
  type State,
  type Step,
  selectable,
  tickedWithOthers,
} from "./state";

type FlowAction =
  // The page opens; its address may name the workspace it was serving.
  | { readonly type: "start"; readonly workspace?: string }
  // What the console offers, and the workspace it says it serves for the page.
  | {
      readonly type: "catalog";
      readonly version: string;
      readonly installOn: readonly string[];
      readonly workspace: string | null;
    }
  | { readonly type: "choose"; readonly instance?: string; readonly pack?: string }
  | { readonly type: "tick"; readonly module: string; readonly on: boolean }
  // `demo`: with the profile's demo modules, as `--profile` with `--demo` (ADR-0048).
  | { readonly type: "profile"; readonly profile: string; readonly demo?: boolean }
  | { readonly type: "clear" }
  | { readonly type: "enable" }
  | { readonly type: "answer"; readonly answers: Partial<Answers> }
  | { readonly type: "licence"; readonly licence: string; readonly on: boolean }
  | { readonly type: "sign-in" }
  | { readonly type: "secret"; readonly secret: string }
  | { readonly type: "refresh" }
  | { readonly type: "plan" }
  | { readonly type: "approve" }
  | { readonly type: "continue" }
  | { readonly type: "stop" }
  | { readonly type: "board" }
  | { readonly type: "about"; readonly module: string | null }
  | { readonly type: "close" }
  | { readonly type: "event"; readonly asked: keyof Asked; readonly event: RunEvent }
  | { readonly type: "gone" };

export type Action = FlowAction | BoardAction | ConnectAction | HomeAction;

type Catalog = Extract<FlowAction, { type: "catalog" }>;

function start(state: State, workspace: string | undefined): Step {
  const named = { ...state, workspace: workspace ?? null };
  return { state: named, effects: [catalogOf(named)] };
}

// The console's first answer says where the page works: in a workspace, whose instances and
// accelerators it then reads, or in none, and the page lists the person's instances to choose
// from. Later answers only say what it offers there.
function catalogued(state: State, catalog: Catalog): Step {
  const { version, installOn, workspace } = catalog;
  if (state.version !== null) return only({ ...state, version, installOn, workspace });
  if (workspace === null && state.workspace !== null) {
    // The workspace the address names is gone: the one the console was started in, if any.
    return start(state, undefined);
  }
  const next = { ...state, version, installOn, workspace };
  return workspace === null ? listing({ ...next, instances: [], packs: [] }) : readWorkspace(next);
}

function choose(state: State, chosen: { instance?: string; pack?: string }): Step {
  return readBoard({
    ...state,
    instance: chosen.instance ?? state.instance,
    pack: chosen.pack ?? state.pack,
    board: null,
    ticked: [],
    folded: [],
    opened: null,
    screen: { kind: "board" },
  });
}

function tick(state: State, id: string, on: boolean): Step {
  const module = state.board?.modules.find((m) => m.id === id);
  if (module === undefined || !selectable(state, module)) return only(state);
  const others = state.ticked.filter((t) => t !== id);
  return only({ ...state, ticked: on ? [...others, id] : others });
}

function tickProfile(state: State, profile: string, demo: boolean): Step {
  const ids = state.board?.profiles[profile] ?? [];
  const wanted = demo ? selectable : tickedWithOthers;
  const added = (state.board?.modules ?? [])
    .filter((m) => ids.includes(m.id) && wanted(state, m) && !state.ticked.includes(m.id))
    .map((m) => m.id);
  return only({ ...state, ticked: [...state.ticked, ...added] });
}

// An answer. Choosing the data source asks again whose instance it is: saying so for one choice
// says nothing for the next.
const answered = (answers: Answers, given: Partial<Answers>): Answers => ({
  ...answers,
  ...(given.data === undefined ? {} : { notClient: false }),
  ...given,
});

function answer(state: State, change: (answers: Answers) => Answers): Step {
  const { screen } = state;
  return screen.kind === "enable"
    ? only({ ...state, screen: { ...screen, answers: change(screen.answers) } })
    : only(state);
}

const toggled = (list: readonly string[], value: string, on: boolean): string[] => [
  ...list.filter((v) => v !== value),
  ...(on ? [value] : []),
];

// The plan: from the answers, or the same plan again.
function plan(state: State): Step {
  const { screen, pack, instance } = state;
  if (screen.kind === "plan") return run(state, "plan", screen.input, screen.input);
  if (screen.kind !== "enable" || pack === null || instance === null) return only(state);
  if (unanswered(screen.status, screen.answers).length > 0) return only(state);
  const input = installInput({ pack, instance, modules: state.ticked }, screen);
  return run(state, "plan", input, input);
}

// Runs exactly the plan the page shows: its id is the approval (ADR-0038).
function approve(state: State): Step {
  const { screen } = state;
  if (screen.kind !== "plan" || screen.plan.problems.length > 0) return only(state);
  const input = { ...screen.input, sync: false, confirm: screen.plan.planId };
  return run(state, "install", input, input);
}

// An install that stopped continues by running it again (ADR-0038): the one the page just
// followed, or the one the board says has not finished.
function continued(state: State): Step {
  const { screen } = state;
  if (screen.kind === "result" && screen.result.stopped !== null) {
    return run(state, "install", screen.input, screen.input);
  }
  const input = state.board?.unfinished?.continueWith ?? null;
  return screen.kind === "board" && input !== null && canInstall(state)
    ? run(state, "install", input, input)
    : only(state);
}

// Opens the sheet of one of the pack's modules, or the pack's own (ADR-0073).
function about(state: State, module: string | null): Step {
  const { pack } = state;
  if (pack === null || state.screen.kind !== "board") return only(state);
  return run(state, "sheet", module === null ? { pack } : { pack, module });
}

// Back from a sheet: the board is as the person left it.
const closed = (state: State): Step =>
  only(state.screen.kind === "sheet" ? { ...state, screen: { kind: "board" } } : state);

function onEvent(state: State, asked: keyof Asked, event: RunEvent): Step {
  const following = state.working?.asked === asked ? state.working : null;
  if (event.type === "result") return RESULTS[asked](state, event.output, event.text);
  if (event.type === "error") {
    // A run the person stopped ended as they asked: nothing failed.
    const stopped = following?.stopping === true && event.code === "cancelled";
    const working = following === null ? state.working : null;
    return only({ ...state, failure: stopped ? null : event, working });
  }
  if (following === null) return only(state);
  const working =
    event.type === "secret"
      ? { ...following, secret: event.prompt }
      : { ...following, lines: [...following.lines, event] };
  return only({ ...state, working });
}

function secret(state: State, value: string): Step {
  const { working } = state;
  if (working === null || working.secret === null || value === "") return only(state);
  return {
    state: { ...state, working: { ...working, secret: null } },
    effects: [{ kind: "secret", asked: working.asked, secret: value }],
  };
}

function stop(state: State): Step {
  const { working } = state;
  if (working === null || working.stopping) return only(state);
  return {
    state: { ...state, working: { ...working, stopping: true } },
    effects: [{ kind: "cancel", asked: working.asked }],
  };
}

const toInstance = (state: State, asked: "signIn" | "pull"): Step =>
  state.instance === null ? only(state) : run(state, asked, { instance: state.instance });

// What a run being followed still lets through: its events, a secret for it, a stop.
const DURING_A_RUN: readonly Action["type"][] = [
  "event",
  "catalog",
  "secret",
  "stop",
  "gone",
  ...ARRANGING,
];

function taken(state: State, action: FlowAction): Step {
  switch (action.type) {
    case "start":
      return start(state, action.workspace);
    case "catalog":
      return catalogued(state, action);
    case "choose":
      return choose(state, action);
    case "tick":
      return tick(state, action.module, action.on);
    case "profile":
      return tickProfile(state, action.profile, action.demo === true);
    case "clear":
      return only({ ...state, ticked: [] });
    case "enable":
      return state.ticked.length > 0 && canInstall(state) ? readNeeds(state) : only(state);
    case "answer":
      return answer(state, (answers) => answered(answers, action.answers));
    case "licence":
      return answer(state, (answers) => ({
        ...answers,
        licences: toggled(answers.licences, action.licence, action.on),
      }));
    case "sign-in":
      return toInstance(state, "signIn");
    case "refresh":
      return toInstance(state, "pull");
    case "secret":
      return secret(state, action.secret);
    case "plan":
      return plan(state);
    case "approve":
      return approve(state);
    case "continue":
      return continued(state);
    case "stop":
      return stop(state);
    case "board":
      return readBoard({ ...state, screen: { kind: "board" }, ticked: [], failure: null });
    case "about":
      return about(state, action.module);
    case "close":
      return closed(state);
    case "event":
      return onEvent(state, action.asked, action.event);
    case "gone":
      return only({ ...state, gone: true, working: null });
  }
}

export function step(state: State, action: Action): Step {
  const busy = state.working !== null && !DURING_A_RUN.includes(action.type);
  if (state.gone || busy) return only(state);
  if (isConnectAction(action)) return connectStep(state, action);
  if (isHomeAction(action)) return homeStep(state, action);
  return isBoardAction(action) ? boardStep(state, action) : taken(state, action);
}
