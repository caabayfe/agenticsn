// Connecting an instance from the page (ADR-0071, phase 2). The page asks `onboard` and shows
// what it says (ADR-0056): where the workspace is, the steps, and how the instance answered.
// What a workspace is, where it goes and how a stopped run continues are `onboard`'s.
import { outputOf } from "./api";
import { type ConnectForm, incomplete, NO_CONNECTION, onboardInput } from "./connect";
import { catalogOf, only, readWorkspace, run, type State, type Step } from "./state";

export type ConnectAction =
  | { readonly type: "add-instance" }
  | { readonly type: "connect-answer"; readonly answers: Partial<ConnectForm> }
  | { readonly type: "connect" }
  // Back to the answers, from what connecting came to.
  | { readonly type: "connect-edit" };

const TYPES: readonly string[] = ["add-instance", "connect-answer", "connect", "connect-edit"];

export const isConnectAction = <A extends { readonly type: string }>(
  action: A | ConnectAction,
): action is ConnectAction => TYPES.includes(action.type);

const asking = (state: State, form: ConnectForm = NO_CONNECTION): State => ({
  ...state,
  failure: null,
  screen: { kind: "connect", form },
});

// A console that serves no workspace has nothing to read: it starts by connecting an instance.
export const withoutWorkspace = (state: State): Step =>
  only({ ...asking(state), instances: [], packs: [] });

const answersOf = (state: State): ConnectForm | null =>
  state.screen.kind === "connect" || state.screen.kind === "connected" ? state.screen.form : null;

// Runs `onboard` with the answers: the first time, or again after a stop. It skips what is
// already done.
function connect(state: State): Step {
  const form = answersOf(state);
  if (form === null || incomplete(form)) return only(state);
  return run(asking(state, form), "connect", onboardInput(form));
}

export function connectStep(state: State, action: ConnectAction): Step {
  const form = answersOf(state);
  switch (action.type) {
    case "add-instance":
      return only(state.screen.kind === "board" ? asking(state) : state);
    case "connect-answer":
      return only(
        state.screen.kind === "connect"
          ? asking(state, { ...state.screen.form, ...action.answers })
          : state,
      );
    case "connect":
      return connect(state);
    case "connect-edit":
      return only(state.screen.kind === "connected" && form !== null ? asking(state, form) : state);
  }
}

// What `onboard` said. The page now serves the workspace it names; its instances changed even
// when the run stopped, so they are read again. A finished run's instance is the chosen one.
export function connected(state: State, output: Record<string, unknown>, text: string): Step {
  const result = outputOf("connect", output);
  const form = answersOf(state) ?? NO_CONNECTION;
  const shown: State = {
    ...state,
    working: null,
    screen: { kind: "connected", form, result, text },
  };
  if (result.root === null) return only(shown);
  const moved = result.root !== state.workspace;
  const chosen = result.stoppedAt === null ? result.instance : moved ? null : state.instance;
  const next: State = {
    ...shown,
    workspace: result.root,
    instance: chosen,
    pack: moved ? null : state.pack,
    instances: null,
    packs: null,
    invalid: [],
    board: null,
    ticked: [],
  };
  return { state: next, effects: [catalogOf(next), ...readWorkspace(next).effects] };
}
