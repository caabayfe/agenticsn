// Every instance of the person, in whatever workspace it is (ADR-0071, phase 2). The page asks
// `workspaces` and shows what it says; choosing an instance moves the page to its workspace.
// Where workspaces are kept and whether an instance is connected are the use case's to say.
import { outputOf, type Places } from "./api";
import type { ConnectForm } from "./connect";
import { withoutWorkspace } from "./flow-connect";
import { asking, catalogOf, enter, only, reading, type State, type Step } from "./state";

export type HomeAction =
  | { readonly type: "all-instances" }
  // A workspace, and the instance to work on in it; null for a workspace that has none yet.
  | { readonly type: "open-instance"; readonly workspace: string; readonly instance: string | null }
  // Goes on connecting an instance that is not connected, with the answers its profile holds.
  | { readonly type: "finish-instance"; readonly workspace: string; readonly instance: string };

const TYPES: readonly string[] = ["all-instances", "open-instance", "finish-instance"];

export const isHomeAction = <A extends { readonly type: string }>(
  action: A | HomeAction,
): action is HomeAction => TYPES.includes(action.type);

// The list, read each time it is shown: the console keeps nothing.
export function listing(state: State): Step {
  const shown: State = { ...state, failure: null, screen: { kind: "home" } };
  return { state: shown, effects: [asking(shown, "places", {})] };
}

// Back to the list from a workspace. The page leaves that workspace for the one the console
// was started in, if any: the console says which.
function home(state: State): Step {
  const left: State = {
    ...state,
    workspace: null,
    instance: null,
    pack: null,
    // Not read, which is not the same as none.
    instances: null,
    packs: null,
    invalid: [],
    board: null,
    ticked: [],
  };
  return { state: listing(left).state, effects: [catalogOf(left), ...listing(left).effects] };
}

const instanceAt = (places: Places | null, workspace: string, name: string) =>
  places?.workspaces.find((w) => w.path === workspace)?.instances.find((i) => i.name === name) ??
  null;

function finish(state: State, workspace: string, name: string): Step {
  const instance = instanceAt(state.places, workspace, name);
  if (instance === null) return only(state);
  // A test or production instance is acknowledged as read-only again, by the person.
  const form: ConnectForm = {
    url: instance.url,
    name: instance.name,
    kind: instance.kind,
    readOnly: false,
    username: instance.username,
    clientId: instance.clientId ?? "",
    path: "",
  };
  const there = enter(state, workspace, null);
  return reading({ ...there, failure: null, screen: { kind: "connect", form } });
}

export function homeStep(state: State, action: HomeAction): Step {
  switch (action.type) {
    case "all-instances":
      return home(state);
    case "open-instance": {
      const there = enter(state, action.workspace, action.instance);
      return reading({ ...there, failure: null, screen: { kind: "board" } });
    }
    case "finish-instance":
      return finish(state, action.workspace, action.instance);
  }
}

// What `workspaces` said. A person with no workspace yet starts by connecting an instance.
export function placed(state: State, output: Record<string, unknown>): Step {
  const places = outputOf("places", output);
  const next: State = { ...state, places };
  return places.workspaces.length === 0 && state.screen.kind === "home"
    ? withoutWorkspace(next)
    : only(next);
}
