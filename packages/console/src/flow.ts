// The page's screens and what each action asks the console to run. It holds no product logic
// (ADR-0071, decision 3): what an install needs, what a plan holds and how an install continues
// all come from the use cases' output. A step is pure: it gives the next state and the use
// cases to run, as data.

import type { RunEvent, RunName } from "./api";
import { ARRANGING, type BoardAction, boardStep, isBoardAction } from "./flow-board";
import { type ChecklistAction, checklistStep, isChecklistAction } from "./flow-checklist";
import { type ConnectAction, connectStep, isConnectAction } from "./flow-connect";
import { type HomeAction, homeStep, isHomeAction, listing } from "./flow-home";
import { type InstallAction, installStep, isInstallAction, lost } from "./flow-install";
import { isPickAction, type PickAction, pickStep } from "./flow-pick";
import { RESULTS } from "./flow-results";
import { isSettingsAction, type SettingsAction, settingsStep } from "./flow-settings";
import { isTaskAction, type TaskAction, taskStep } from "./flow-tasks";
import {
  asking,
  catalogOf,
  only,
  readBoard,
  readWorkspace,
  run,
  type State,
  type Step,
  selectable,
  tickedWithOthers,
} from "./state";
import type { Offer } from "./tasks";

type FlowAction =
  // The page opens; its address may name the workspace it was serving, and the install it followed.
  | { readonly type: "start"; readonly workspace?: string; readonly run?: string }
  // What the console offers, and the workspace it says it serves for the page.
  | {
      readonly type: "catalog";
      readonly version: string;
      readonly installOn: readonly string[];
      readonly offers?: readonly Offer[];
      readonly workspace: string | null;
    }
  | { readonly type: "choose"; readonly instance?: string; readonly pack?: string }
  | { readonly type: "tick"; readonly module: string; readonly on: boolean }
  // `demo`: with the profile's demo modules, as `--profile` with `--demo` (ADR-0048).
  | { readonly type: "profile"; readonly profile: string; readonly demo?: boolean }
  | { readonly type: "clear" }
  | { readonly type: "sign-in" }
  | { readonly type: "secret"; readonly secret: string }
  | { readonly type: "refresh" }
  | { readonly type: "stop" }
  | { readonly type: "board" }
  | { readonly type: "about"; readonly module: string | null }
  | { readonly type: "close" }
  | { readonly type: "event"; readonly asked: RunName; readonly event: RunEvent }
  | { readonly type: "gone" };

export type Action =
  | FlowAction
  | BoardAction
  | ChecklistAction
  | ConnectAction
  | HomeAction
  | InstallAction
  | PickAction
  | SettingsAction
  | TaskAction;

type Catalog = Extract<FlowAction, { type: "catalog" }>;

function start(state: State, workspace: string | undefined): Step {
  const named = { ...state, workspace: workspace ?? null };
  return { state: named, effects: [catalogOf(named)] };
}

// The console's first answer says where the page works: in a workspace, whose instances and
// accelerators it then reads, or in none, and the page lists the person's instances to choose
// from. Later answers only say what it offers there.
function catalogued(state: State, catalog: Catalog): Step {
  const { version, installOn, workspace, offers = [] } = catalog;
  if (state.version !== null) {
    const said = { ...state, version, installOn, offers, workspace };
    // Back at the list of every instance: what the console's own workspace holds is read again.
    const unread = workspace !== null && state.instances === null && state.screen.kind === "home";
    return unread ? readWorkspace(said) : only(said);
  }
  if (workspace === null && state.workspace !== null) {
    // The workspace the address names is gone: the one the console was started in, if any.
    return start(state, undefined);
  }
  const next = { ...state, version, installOn, offers, workspace };
  const shown =
    workspace === null ? listing({ ...next, instances: [], packs: [] }) : readWorkspace(next);
  return { ...shown, effects: [...shown.effects, asking(next, "settings", {})] };
}

function choose(state: State, chosen: { instance?: string; pack?: string }): Step {
  return readBoard({
    ...state,
    instance: chosen.instance ?? state.instance,
    pack: chosen.pack ?? state.pack,
    board: null,
    ticked: [],
    unfolded: [],
    query: "",
    selecting: false,
    panel: null,
    how: null,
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

// Opens the sheet of one of the pack's modules, or the pack's own (ADR-0073).
function about(state: State, module: string | null): Step {
  const { pack } = state;
  if (pack === null || !["board", "sheet", "checklist"].includes(state.screen.kind))
    return only(state);
  return run(
    { ...state, panel: null, how: null },
    "sheet",
    module === null ? { pack } : { pack, module },
  );
}

// Back from a sheet: the board is as the person left it.
const closed = (state: State): Step =>
  only(state.screen.kind === "sheet" ? { ...state, screen: { kind: "board" } } : state);

function onEvent(state: State, asked: RunName, event: RunEvent): Step {
  const following = state.working?.asked === asked ? state.working : null;
  if (event.type === "result") return RESULTS[asked](state, event.output, event.text);
  if (event.type === "error") {
    // A run the person stopped ended as they asked: nothing failed.
    const stopped = following?.stopping === true && event.code === "cancelled";
    const working = following === null ? state.working : null;
    const ended = { ...state, failure: stopped ? null : event, working };
    return asked === "install" ? lost(ended) : only(ended);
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
  "close-panel",
  "show-run",
  "following",
  "asked",
  "not-followed",
  ...ARRANGING,
];

function taken(state: State, action: FlowAction): Step {
  switch (action.type) {
    case "start":
      return start({ ...state, following: action.run ?? null }, action.workspace);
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
    case "sign-in":
      return toInstance(state, "signIn");
    case "refresh":
      return toInstance(state, "pull");
    case "secret":
      return secret(state, action.secret);
    case "stop":
      return stop(state);
    case "board":
      return readBoard({ ...state, screen: { kind: "board" }, ticked: [], selecting: false });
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
  if (isTaskAction(action)) return taskStep(state, action);
  if (isSettingsAction(action)) return settingsStep(state, action);
  if (isInstallAction(action)) return installStep(state, action);
  if (isChecklistAction(action)) return checklistStep(state, action);
  if (isPickAction(action)) return pickStep(state, action);
  return isBoardAction(action) ? boardStep(state, action) : taken(state, action);
}
