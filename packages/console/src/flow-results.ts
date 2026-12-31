// What the page does with the output of each use case it asked for.

import { outputOf, type RunName } from "./api";
import { filesListed } from "./flow-ask";
import { listed, marked } from "./flow-checklist";
import { connected } from "./flow-connect";
import { placed } from "./flow-home";
import { howSaid, installed, planned, pulled, signedIn } from "./flow-install";
import { listsCompared, listsLoaded, listsMade, listsRead, listsTaken } from "./flow-lists";
import { chosen } from "./flow-pick";
import { rejoined } from "./flow-rejoin";
import { settingsRead, settingsSaved, usedBefore } from "./flow-settings";
import { taskDone } from "./flow-tasks";
import { workshopMade, workshopSaid, workshopSaved } from "./flow-workshop";
import { only, readBoard, type State, type Step } from "./state";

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
  const chosen = state.pack ?? sole(all, (p) => p.id === usedBefore(state))?.id ?? null;
  return boardWhenChosen({ ...state, packs: all, invalid, pack: chosen });
}

function board(state: State, output: Output): Step {
  const status = outputOf("board", output);
  const known = new Set(status.modules.filter((m) => !m.installed).map((m) => m.id));
  const ticked = state.ticked.filter((id) => known.has(id));
  return rejoined({ ...state, board: status, ticked, working: null });
}

// A sheet opened from the workshop goes back to it, also through another sheet.
const cameFrom = (screen: State["screen"]): "board" | "workshop" =>
  screen.kind === "sheet" ? screen.from : screen.kind === "workshop" ? "workshop" : "board";

export const RESULTS: Readonly<Record<RunName, Result>> = {
  instances,
  packs,
  board,
  choice: chosen,
  signIn: signedIn,
  pull: pulled,
  merge: (state) => readBoard({ ...state, working: null }),
  plan: planned,
  install: installed,
  how: howSaid,
  sheet: (state, output) => {
    const from = cameFrom(state.screen);
    const screen = { kind: "sheet", sheet: outputOf("sheet", output), from } as const;
    return only({ ...state, working: null, screen });
  },
  connect: connected,
  places: placed,
  settings: settingsRead("settings"),
  keepLicences: settingsRead("keepLicences"),
  saveSettings: settingsSaved,
  checklist: listed,
  saveDone: marked,
  workshop: workshopSaid,
  madeFiles: filesListed,
  saveWorkshop: workshopSaved,
  finishWorkshop: workshopMade,
  exportLists: listsMade,
  readLists: listsRead,
  takeLists: listsTaken,
  compareLists: listsCompared,
  loadLists: listsLoaded,
  task: taskDone,
};
