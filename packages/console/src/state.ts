// The page's state, and the use cases a step asks the console to run, as data.

import {
  type Checklist,
  type Failure,
  type InstallInput,
  type Instance,
  type InvalidPack,
  type Module,
  type Onboarded,
  type Pack,
  type Places,
  type Progress,
  type RunName,
  type Settings,
  type Sheet,
  type Status,
  USE_CASE,
  type WorkshopGuide,
} from "./api";
import type { ConnectForm } from "./connect";
import type { GroupBy, Show } from "./groups";
import type { Panel } from "./panel";
import type { SettingsForm } from "./settings-form";
import type { Offer, Values } from "./tasks";
import { NO_WORKSHOP, type WorkshopPlace } from "./workshop";

type Screen =
  | { readonly kind: "board" }
  // Every instance of the person, in whatever workspace it is.
  | { readonly kind: "home" }
  // What a module provides, or the pack, opened from the board; the board stays as it was.
  | {
      readonly kind: "sheet";
      readonly sheet: Sheet;
      // Where closing it goes back to.
      readonly from: "board" | "workshop";
    }
  // What is left to do after an install; null until it is read.
  | { readonly kind: "checklist"; readonly list: Checklist | null }
  // Leading a client through the accelerator; where the person is in it is kept beside.
  | { readonly kind: "workshop" }
  // A client's lists, to and from Excel and into their instance (ADR-0092).
  | { readonly kind: "lists" }
  // Every command, and one of them as a form with what it last gave (ADR-0071, phase 3).
  | { readonly kind: "tasks" }
  | {
      readonly kind: "task";
      readonly name: string;
      readonly values: Values;
      // It changes something: the page says what and waits for a yes.
      readonly confirming: boolean;
      readonly notClient: boolean;
      readonly result: {
        readonly output: Record<string, unknown>;
        readonly text: string;
      } | null;
    }
  // The saved settings, as they are being edited. Null until they are read.
  | { readonly kind: "settings"; readonly form: SettingsForm | null; readonly saved: boolean }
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
  readonly asked: RunName;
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
  // What this computer remembers for the person (ADR-0076). Null until it is read.
  readonly settings: Settings | null;
  // The instances the console offers `accelerator install` for: the development ones
  // (ADR-0012). Null until the console has said.
  readonly installOn: readonly string[] | null;
  // The commands the console offers in the workspace, with their options.
  readonly offers: readonly Offer[];
  readonly instances: readonly Instance[] | null;
  readonly packs: readonly Pack[] | null;
  // The workspace's packs that are not valid: named on the board, never offered.
  readonly invalid: readonly InvalidPack[];
  readonly instance: string | null;
  readonly pack: string | null;
  readonly board: Status | null;
  // Choosing several modules to install at once, and the ones chosen so far.
  readonly selecting: boolean;
  readonly ticked: readonly string[];
  // How the board is arranged: its grouping, whether it shows what is installed, what the
  // person searches for and the groups they opened.
  readonly groupBy: GroupBy;
  readonly show: Show;
  readonly query: string;
  readonly unfolded: readonly string[];
  readonly screen: Screen;
  // The install panel, over whatever screen is shown (ADR-0077), and the sheet read beside it.
  readonly panel: Panel | null;
  readonly how: Sheet | null;
  readonly workshop: WorkshopPlace;
  // The files the workshop made for an install, as last read for the install's form.
  readonly madeFiles: WorkshopGuide["made"];
  readonly working: Working | null;
  // The console's run of the install that is going on: the page's address keeps it, so a reload
  // finds the install again.
  readonly following: string | null;
  readonly failure: Failure | null;
  // The console no longer answers.
  readonly gone: boolean;
}

export const INITIAL: State = {
  version: null,
  workspace: null,
  places: null,
  settings: null,
  installOn: null,
  offers: [],
  instances: null,
  packs: null,
  invalid: [],
  instance: null,
  pack: null,
  board: null,
  selecting: false,
  ticked: [],
  groupBy: "process",
  show: "all",
  query: "",
  unfolded: [],
  screen: { kind: "board" },
  panel: null,
  how: null,
  workshop: NO_WORKSHOP,
  madeFiles: [],
  working: null,
  following: null,
  failure: null,
  gone: false,
};

export type Effect =
  // Ask the console what it offers, in a workspace when one is named.
  | { readonly kind: "catalog"; readonly workspace?: string }
  | {
      readonly kind: "run";
      readonly asked: RunName;
      readonly useCase: string;
      readonly input: Record<string, unknown>;
      // The workspace the run works in; without one, wherever the console was started.
      readonly workspace?: string;
    }
  // What a run the address names was asked: the page has to be where that run works first.
  | { readonly kind: "look"; readonly run: string }
  // Follow a run that is already going on, from its first event.
  | { readonly kind: "follow"; readonly asked: "install"; readonly run: string }
  // A file for the person's downloads, as base64.
  | { readonly kind: "download"; readonly name: string; readonly content: string }
  | { readonly kind: "secret"; readonly asked: RunName; readonly secret: string }
  | { readonly kind: "cancel"; readonly asked: RunName };

export interface Step {
  readonly state: State;
  readonly effects: readonly Effect[];
}

export const only = (state: State): Step => ({ state, effects: [] });

const inWorkspace = (state: State): { readonly workspace?: string } =>
  state.workspace === null ? {} : { workspace: state.workspace };

export const asking = (
  state: State,
  asked: Exclude<RunName, "task">,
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
    selecting: false,
    ticked: [],
    query: "",
    unfolded: [],
    panel: null,
    how: null,
    workshop: moved ? NO_WORKSHOP : state.workshop,
    following: null,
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
  asked: Exclude<RunName, "task">,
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

// A module a whole group ticks. Never a demo module: the person ticks that one (owner,
// 2026-12-20: demo is never a default).
export const tickedWithOthers = (state: State, module: Module): boolean =>
  selectable(state, module) && !module.demo;

// The whole accelerator on this instance: what can be installed of its processes. A module in
// none, where the accelerator has some, is installed only by name: its test harness (ADR-0084).
export function whole(state: State): readonly Module[] {
  const { board } = state;
  if (board === null) return [];
  const listed = board.processes.length > 0;
  return board.modules.filter((m) => tickedWithOthers(state, m) && (!listed || m.process !== null));
}

// Reads the chosen pack on the chosen instance, once both are chosen.
export function readBoard(state: State): Step {
  const { pack, instance } = state;
  return pack === null || instance === null ? only(state) : run(state, "board", { pack, instance });
}
