// The board's modules in groups: by process, or by the licence each is listed under (ADR-0072).
// The page only arranges. Which process a module belongs to and which licence covers it are
// the status's to say (ADR-0071, decision 3).
import type { Module, Status } from "./api";

export type GroupBy = "process" | "licence";
// All the modules, or the ones still to install.
export type Show = "all" | "left";

export interface Group {
  // What a fold, and a tick of the whole group, name it by.
  readonly key: string;
  readonly title: string;
  // What the title leaves unsaid; empty when there is nothing to add.
  readonly note: string;
  readonly modules: readonly Module[];
}

export interface Tally {
  readonly total: number;
  readonly installed: number;
  // Not installed, and the install can add it now.
  readonly ready: number;
  // Not installed: it needs a licensed product the instance does not have.
  readonly licensed: number;
  readonly blocked: number;
  // Not installed: its process is still being finished (ADR-0089).
  readonly unfinished: number;
  // Not installed, and the instance has not been read.
  readonly unread: number;
}

// A label's name and the rest: "ITSM Advanced: problem, change" is a title and what it covers.
export function titled(label: string): { readonly title: string; readonly note: string } {
  const at = label.indexOf(": ");
  return at < 0
    ? { title: label, note: "" }
    : { title: label.slice(0, at), note: label.slice(at + 2) };
}

// A pack may name no process: both of ADR-0072's keys are optional.
export const namesProcesses = (board: Status): boolean => board.processes.length > 0;

// The grouping the board shows: the one chosen, or by licence for a pack that names no process.
// By process, such a pack would be one group holding every module, which says nothing.
export const groupingOf = (board: Status, chosen: GroupBy): GroupBy =>
  namesProcesses(board) ? chosen : "licence";

function byProcess(board: Status): Group[] {
  const listed = board.processes.map((p) => p.id);
  return [
    ...board.processes.map((p) => ({
      key: `process:${p.id}`,
      title: p.label,
      note: "",
      modules: board.modules.filter((m) => m.process === p.id),
    })),
    {
      key: "process:",
      title: "Other modules",
      note: "",
      modules: board.modules.filter((m) => m.process === null || !listed.includes(m.process)),
    },
  ];
}

function byLicence(board: Status): Group[] {
  const listed = board.licences.map((l) => l.id);
  const others = board.modules
    .map((m) => m.licenceGroup)
    .filter((id): id is string => id !== null && !listed.includes(id));
  const licences = [...board.licences, ...[...new Set(others)].map((id) => ({ id, label: id }))];
  return [
    {
      key: "licence:",
      title: "No licence needed",
      note: "Nothing these modules need is licensed separately.",
      modules: board.modules.filter((m) => m.licenceGroup === null),
    },
    ...licences.map((l) => ({
      key: `licence:${l.id}`,
      ...titled(l.label),
      modules: board.modules.filter((m) => m.licenceGroup === l.id),
    })),
  ];
}

// Every module once, in the groups that hold any.
export const groupsOf = (board: Status, by: GroupBy): Group[] =>
  (groupingOf(board, by) === "process" ? byProcess(board) : byLicence(board)).filter(
    (g) => g.modules.length > 0,
  );

export const shownOf = (modules: readonly Module[], show: Show): readonly Module[] =>
  show === "left" ? modules.filter((m) => !m.installed) : modules;

export function tally(modules: readonly Module[]): Tally {
  const left = modules.filter((m) => !m.installed);
  const inState = (...states: Module["state"][]) =>
    left.filter((m) => states.includes(m.state)).length;
  return {
    total: modules.length,
    installed: modules.length - left.length,
    ready: inState("ready", "needs-components"),
    licensed: inState("not-entitled"),
    blocked: inState("blocked"),
    unfinished: inState("not-ready"),
    unread: inState("unknown"),
  };
}

// A module's name on the board. What every label of the pack starts with, up to a colon
// ("ITSM accelerator: "), is said once in the board's title and not on each module.
export function namer(modules: readonly Module[]): (module: Module) => string {
  const first = modules[0]?.label ?? "";
  const at = first.indexOf(": ");
  const start = at < 0 ? "" : first.slice(0, at + 2);
  const shared =
    start !== "" &&
    modules.length > 1 &&
    modules.every((m) => m.label.startsWith(start) && m.label.length > start.length);
  return (module) => {
    if (!shared) return module.label;
    const name = module.label.slice(start.length);
    return name.charAt(0).toUpperCase() + name.slice(1);
  };
}

// The other way a module is read: its licence on a board by process, its process on a board
// by licence. Empty when it has none.
export function tagger(board: Status, by: GroupBy): (module: Module) => string {
  const process = new Map(board.processes.map((p) => [p.id, p.label]));
  const licence = new Map(board.licences.map((l) => [l.id, titled(l.label).title]));
  const shown = groupingOf(board, by);
  return (module) =>
    shown === "process"
      ? module.licenceGroup === null
        ? ""
        : (licence.get(module.licenceGroup) ?? module.licenceGroup)
      : module.process === null
        ? ""
        : (process.get(module.process) ?? module.process);
}
