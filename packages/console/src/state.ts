// The page's state, and the use cases a step asks the console to run, as data.

import type { Answers } from "./answers";
import {
  type Asked,
  type Failure,
  type InstallInput,
  type Instance,
  type InvalidPack,
  type Module,
  type Onboarded,
  type Pack,
  type Places,
  type Plan,
  type Progress,
  type Sheet,
  type Status,
  USE_CASE,
} from "./api";
import type { ConnectForm } from "./connect";
import type { GroupBy, Show } from "./groups";

export type Screen =
  | { readonly kind: "board" }
  // Every instance of the person, in whatever workspace it is.
  | { readonly kind: "home" }
  // What the ticked modules' install still needs from the person.
  | { readonly kind: "enable"; readonly status: Status; readonly answers: Answers }
  // `text` is the output as the terminal prints it: the page shows all of it under its own
  // sections, so nothing the command says is missing from the page.
  | {
      readonly kind: "plan";
      readonly input: InstallInput;
      readonly plan: Plan;
      readonly text: string;
    }
  | {
      readonly kind: "result";
      readonly input: InstallInput;
      readonly result: Plan;
      readonly text: string;
    }
  // What a module provides, or the pack, opened from the board; the board stays as it was.
  | { readonly kind: "sheet"; readonly sheet: Sheet }
  // Connecting an instance: what the person has answered so far.
  | { readonly kind: "connect"; readonly form: ConnectForm }
  // What connecting it came to: every step, or the one it stopped at. The answers stay, to
  // continue with them.
  | {
      readonly kind: "connected";
      readonly form: ConnectForm;
      readonly result: Onboarded;
      readonly text: string;
    };

// The run the page follows.
export interface Working {
  readonly asked: keyof Asked;
  readonly lines: readonly Progress[];
  // The run waits for a secret: its prompt. The secret itself is never in the state.
  readonly secret: string | null;
  readonly stopping: boolean;
  // What a plan or an install run was asked.
  readonly input: InstallInput | null;
}

export interface State {
  readonly version: string | null;
  // The workspace every run works in: the one the console was started in, the one the page's
  // address names, or the one a connected instance made. Null: none yet.
  readonly workspace: string | null;
  // The person's workspaces and their instances, as last read. Null until then.
  readonly places: Places | null;
  // The instances the console offers `accelerator install` for: the development ones
  // (ADR-0012). Null until the console has said.
  readonly installOn: readonly string[] | null;
  readonly instances: readonly Instance[] | null;
  readonly packs: readonly Pack[] | null;
  // The workspace's packs that are not valid: named on the board, never offered.
  readonly invalid: readonly InvalidPack[];
  readonly instance: string | null;
  readonly pack: string | null;
  readonly board: Status | null;
  readonly ticked: readonly string[];
  // How the board is arranged: its grouping, whether it shows what is installed, the groups
  // the person folded and the module whose details are open.
  readonly groupBy: GroupBy;
  readonly show: Show;
  readonly folded: readonly string[];
  readonly opened: string | null;
  readonly screen: Screen;
  readonly working: Working | null;
  readonly failure: Failure | null;
  // The console no longer answers.
  readonly gone: boolean;
}

export const INITIAL: State = {
  version: null,
  workspace: null,
  places: null,
  installOn: null,
  instances: null,
  packs: null,
  invalid: [],
  instance: null,
  pack: null,
  board: null,
  ticked: [],
  groupBy: "process",
  show: "all",
  folded: [],
  opened: null,
  screen: { kind: "board" },
  working: null,
  failure: null,
  gone: false,
};

export type Effect =
  // Ask the console what it offers, in a workspace when one is named.
  | { readonly kind: "catalog"; readonly workspace?: string }
  | {
      readonly kind: "run";
      readonly asked: keyof Asked;
      readonly useCase: string;
      readonly input: Record<string, unknown>;
      // The workspace the run works in; without one, wherever the console was started.
      readonly workspace?: string;
    }
  | { readonly kind: "secret"; readonly asked: keyof Asked; readonly secret: string }
  | { readonly kind: "cancel"; readonly asked: keyof Asked };

export interface Step {
  readonly state: State;
  readonly effects: readonly Effect[];
}

export const only = (state: State): Step => ({ state, effects: [] });

const inWorkspace = (state: State): { readonly workspace?: string } =>
  state.workspace === null ? {} : { workspace: state.workspace };

export const asking = (
  state: State,
  asked: keyof Asked,
  input: Record<string, unknown>,
): Effect => ({ kind: "run", asked, useCase: USE_CASE[asked], input, ...inWorkspace(state) });

// What the console offers in the page's workspace.
export const catalogOf = (state: State): Effect => ({ kind: "catalog", ...inWorkspace(state) });

// The workspace's instances and accelerators: read at the start, and again once it has changed.
export const readWorkspace = (state: State): Step => ({
  state,
  effects: [asking(state, "instances", {}), asking(state, "packs", {})],
});

// The page in a workspace: nothing it read in another one holds.
export function enter(state: State, workspace: string, instance: string | null): State {
  const moved = workspace !== state.workspace;
  return {
    ...state,
    workspace,
    instance,
    pack: moved ? null : state.pack,
    instances: null,
    packs: null,
    invalid: [],
    board: null,
    ticked: [],
  };
}

// Reads the page's workspace again: what the console offers there, its instances and packs.
export const reading = (state: State): Step => ({
  state,
  effects: [catalogOf(state), ...readWorkspace(state).effects],
});

// Runs a use case the page then follows.
export function run(
  state: State,
  asked: keyof Asked,
  input: Record<string, unknown>,
  install: InstallInput | null = null,
): Step {
  const working = { asked, lines: [], secret: null, stopping: false, input: install };
  return { state: { ...state, failure: null, working }, effects: [asking(state, asked, input)] };
}

// Whether the console installs on the chosen instance: it offers the install only for
// development instances, so the page never decides that itself.
export const canInstall = (state: State): boolean =>
  state.instance !== null && (state.installOn ?? []).includes(state.instance);

// A module the person can tick: not installed, installable, on an instance that can be changed.
export const selectable = (state: State, module: Module): boolean =>
  !module.installed && module.installable && canInstall(state);

// A module a profile or a whole group ticks. Never a demo module: the person ticks that one, or
// asks for a profile with its demo modules (owner, 2026-12-20: demo is never a default).
export const tickedWithOthers = (state: State, module: Module): boolean =>
  selectable(state, module) && !module.demo;

// Reads the chosen pack on the chosen instance, once both are chosen.
export function readBoard(state: State): Step {
  const { pack, instance } = state;
  return pack === null || instance === null ? only(state) : run(state, "board", { pack, instance });
}

// Asks what the ticked modules' install still needs.
export function readNeeds(state: State): Step {
  const { pack, instance, ticked } = state;
  return run(state, "needs", { pack, instance, modules: [...ticked] });
}
