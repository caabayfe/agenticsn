// Every command as a form (ADR-0071, phase 3). A command that only reads runs at once; one that
// changes anything first says what it does and asks (decision 6).
import { catalogOf, only, readWorkspace, type State, type Step } from "./state";
import {
  bringsDemo,
  inputOf,
  missing,
  type Offer,
  OWN_SCREENS,
  startOf,
  type Values,
} from "./tasks";

export type TaskAction =
  | { readonly type: "tasks" }
  // Opens a command, filled in; `run` starts it where it only reads.
  | {
      readonly type: "task";
      readonly name: string;
      readonly values: Values;
      readonly run: boolean;
    }
  | { readonly type: "task-answer"; readonly field: string; readonly value: string | boolean }
  | { readonly type: "task-not-client"; readonly on: boolean }
  | { readonly type: "task-run" }
  | { readonly type: "task-confirm" }
  | { readonly type: "task-edit" };

const TYPES: readonly string[] = [
  "tasks",
  "task",
  "task-answer",
  "task-not-client",
  "task-run",
  "task-confirm",
  "task-edit",
];

export const isTaskAction = <A extends { readonly type: string }>(
  action: A | TaskAction,
): action is TaskAction => TYPES.includes(action.type);

type TaskScreen = Extract<State["screen"], { readonly kind: "task" }>;

export const offered = (state: State, name: string): Offer | undefined =>
  Object.hasOwn(OWN_SCREENS, name) ? undefined : state.offers.find((o) => o.name === name);

function start(state: State, screen: TaskScreen, offer: Offer, confirmed: boolean): Step {
  const input = inputOf(offer, screen.values, confirmed);
  const working = { asked: "task", lines: [], secret: null, stopping: false, input: null } as const;
  const shown: State = {
    ...state,
    failure: null,
    working,
    screen: { ...screen, confirming: false, notClient: false, result: null },
  };
  const { workspace } = state;
  const where = workspace === null ? {} : { workspace };
  return {
    state: shown,
    effects: [{ kind: "run", asked: "task", useCase: offer.name, input, ...where }],
  };
}

function open(state: State, action: Extract<TaskAction, { type: "task" }>): Step {
  const offer = offered(state, action.name);
  if (offer === undefined) return only(state);
  const screen: TaskScreen = {
    kind: "task",
    name: offer.name,
    values: startOf(offer, state, action.values),
    confirming: false,
    notClient: false,
    result: null,
  };
  const shown: State = { ...state, panel: null, how: null, failure: null, screen };
  const now = action.run && offer.readOnly && missing(offer, screen.values).length === 0;
  return now ? start(shown, screen, offer, false) : only(shown);
}

function press(state: State, screen: TaskScreen, offer: Offer): Step {
  if (missing(offer, screen.values).length > 0) return only(state);
  return offer.readOnly
    ? start(state, screen, offer, false)
    : only({ ...state, failure: null, screen: { ...screen, confirming: true, result: null } });
}

const mayRun = (screen: TaskScreen): boolean =>
  screen.confirming && (!bringsDemo(screen.values) || screen.notClient);

export function taskStep(state: State, action: TaskAction): Step {
  const { screen } = state;
  if (action.type === "tasks") {
    return only({ ...state, panel: null, how: null, failure: null, screen: { kind: "tasks" } });
  }
  if (action.type === "task") return open(state, action);
  if (screen.kind !== "task") return only(state);
  const offer = offered(state, screen.name);
  if (offer === undefined) return only(state);
  switch (action.type) {
    case "task-answer": {
      const values = { ...screen.values, [action.field]: action.value };
      return only({ ...state, screen: { ...screen, values, confirming: false } });
    }
    case "task-not-client":
      return only({ ...state, screen: { ...screen, notClient: action.on } });
    case "task-run":
      return press(state, screen, offer);
    case "task-confirm":
      return mayRun(screen) ? start(state, screen, offer, true) : only(state);
    case "task-edit":
      return only({ ...state, screen: { ...screen, confirming: false } });
  }
}

// A command ended. One that changed something may have changed what the page holds: the
// workspace is read again.
export function taskDone(state: State, output: Record<string, unknown>, text: string): Step {
  const next: State = { ...state, working: null };
  const { screen } = next;
  if (screen.kind !== "task") return only(next);
  const shown: State = { ...next, screen: { ...screen, result: { output, text } } };
  if (offered(state, screen.name)?.readOnly !== false || shown.workspace === null) {
    return only(shown);
  }
  return { state: shown, effects: [catalogOf(shown), ...readWorkspace(shown).effects] };
}
