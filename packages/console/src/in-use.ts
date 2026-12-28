import type { Instance } from "./api";
import { flag } from "./html";
import type { State } from "./state";

// The instance the page works on, as the workspace knows it.
export const instanceInUse = (state: State): Instance | undefined =>
  state.instances?.find((i) => i.name === state.instance);

// A control that waits while a command runs.
export const whileWorking = (state: State): string => flag("disabled", state.working !== null);
