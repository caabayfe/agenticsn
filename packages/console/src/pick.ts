// What a person picks to install, by process (ADR-0080), and what that comes to. It only follows
// what `accelerator status` says of each module: its process, what it depends on, the licences
// it needs and whether the instance can take it. The plan still decides what is installed.
import type { Module } from "./api";
import { type Group, groupsOf } from "./groups";
import type { Picks } from "./picks";
import { type State, whole } from "./state";

export interface PickedModule {
  readonly module: Module;
  readonly on: boolean;
  // The modules left out by name that keep it out.
  readonly waitsOn: readonly string[];
}

export interface Brought {
  readonly key: string;
  readonly title: string;
  readonly count: number;
}

export interface Row {
  readonly key: string;
  readonly title: string;
  readonly on: boolean;
  readonly installed: number;
  // Its modules the instance can take under the licences ticked, and how many more need another.
  readonly modules: readonly PickedModule[];
  readonly unlicensed: number;
  // How many of its modules would be installed, picked or needed.
  readonly count: number;
  // What it brings from processes that are not ticked; the shared one goes without saying.
  readonly brings: readonly Brought[];
  // It can be kept to the processes ticked, or already is.
  readonly narrow: "no" | "can" | "is";
  // The ticked processes that need its modules, where it is not ticked itself.
  readonly neededBy: readonly string[];
}

export interface Choice {
  readonly rows: readonly Row[];
  // What is asked for, in the accelerator's order; what it needs is added by the install.
  readonly chosen: readonly string[];
  // How many modules that comes to, with what they need, without the ones already there.
  readonly total: number;
}

// Each module with every module it depends on, itself included.
function reaches(modules: readonly Module[]): (id: string) => ReadonlySet<string> {
  const byId = new Map(modules.map((m) => [m.id, m]));
  const known = new Map<string, ReadonlySet<string>>();
  return (id) => {
    const found = known.get(id) ?? new Set<string>();
    if (known.has(id)) return found;
    const reached = new Set<string>();
    const left = [id];
    for (let next = left.pop(); next !== undefined; next = left.pop()) {
      if (reached.has(next)) continue;
      reached.add(next);
      left.push(...(byId.get(next)?.dependsOn ?? []));
    }
    known.set(id, reached);
    return reached;
  };
}

interface Reading {
  readonly groups: readonly Group[];
  readonly reach: (id: string) => ReadonlySet<string>;
  readonly keyOf: (id: string) => string | undefined;
}

function readingOf(state: State): Reading {
  const { board } = state;
  const groups = board === null ? [] : groupsOf(board, "process");
  const keys = new Map(groups.flatMap((g) => g.modules.map((m) => [m.id, g.key] as const)));
  return { groups, reach: reaches(board?.modules ?? []), keyOf: (id) => keys.get(id) };
}

// The processes other than its own that a group's modules need, of those that can be picked: a
// demo module kept with the foundations needs what it shows.
const needsOf = (
  reading: Reading,
  group: Group,
  can: readonly Module[],
): ReadonlySet<string | undefined> =>
  new Set(
    group.modules
      .filter((m) => can.includes(m))
      .flatMap((m) => [...reading.reach(m.id)].map(reading.keyOf))
      .filter((key) => key !== group.key),
  );

// A process that needs no other and that several need: the accelerator's shared foundations.
function sharedIn(reading: Reading, can: readonly Module[]): ReadonlySet<string> {
  const needs = new Map(reading.groups.map((g) => [g.key, needsOf(reading, g, can)]));
  const users = (key: string) => [...needs.values()].filter((n) => n.has(key)).length;
  return new Set(
    reading.groups
      .map((g) => g.key)
      .filter((key) => (needs.get(key)?.size ?? 0) === 0 && users(key) > 1),
  );
}

export function choiceOf(state: State, picks: Picks, licences: readonly string[]): Choice {
  const reading = readingOf(state);
  const { groups, reach, keyOf } = reading;
  const can = whole(state);
  const shared = sharedIn(reading, can);
  const covered = (m: Module) => m.licences.every((l) => licences.includes(l));
  const waitsOn = (m: Module) => picks.without.filter((id) => id !== m.id && reach(m.id).has(id));
  const ticked = (key: string | undefined) => key !== undefined && picks.processes.includes(key);
  // It brings no process along that is not ticked, the shared one aside.
  const within = (m: Module) =>
    [...reach(m.id)]
      .map(keyOf)
      .every((key) => key === keyOf(m.id) || ticked(key) || shared.has(key ?? ""));
  const kept = (m: Module) => within(m) || !picks.only.includes(keyOf(m.id) ?? "");
  const free = (m: Module) => !picks.without.includes(m.id) && waitsOn(m).length === 0 && kept(m);
  const chosen = can.filter((m) => ticked(keyOf(m.id)) && covered(m) && free(m));
  const there = new Set((state.board?.modules ?? []).filter((m) => m.installed).map((m) => m.id));
  const fresh = (ids: Iterable<string>) => [...new Set(ids)].filter((id) => !there.has(id));
  const all = fresh(chosen.flatMap((m) => [...reach(m.id)]));
  // What a process's chosen modules come to in another one.
  const from = (key: string, other: string) =>
    fresh(chosen.filter((m) => keyOf(m.id) === key).flatMap((m) => [...reach(m.id)])).filter(
      (id) => keyOf(id) === other,
    ).length;
  const rows = groups.map((group): Row => {
    const { key, title } = group;
    const own = can.filter((m) => keyOf(m.id) === key);
    const modules = own
      .filter(covered)
      .map((module) => ({ module, on: all.includes(module.id), waitsOn: waitsOn(module) }));
    const on = ticked(key) && modules.length > 0;
    const others = groups.filter((g) => g.key !== key);
    const brings = others
      .filter((g) => !ticked(g.key) && !shared.has(g.key))
      .map((g) => ({ key: g.key, title: g.title, count: from(key, g.key) }))
      .filter((b) => b.count > 0);
    const some = brings.length > 0 && modules.some((m) => m.on && within(m.module));
    return {
      key,
      title,
      on,
      installed: group.modules.filter((m) => m.installed).length,
      modules,
      unlicensed: own.length - modules.length,
      count: all.filter((id) => keyOf(id) === key).length,
      brings,
      narrow: picks.only.includes(key) ? "is" : some ? "can" : "no",
      neededBy: on ? [] : others.filter((g) => from(g.key, key) > 0).map((g) => g.title),
    };
  });
  return { rows, chosen: chosen.map((m) => m.id), total: all.length };
}

// A module ticked again comes back with whatever was left out that it needs.
export function withModule(state: State, picks: Picks, id: string, on: boolean): Picks {
  const { reach } = readingOf(state);
  const without = on
    ? picks.without.filter((w) => !reach(id).has(w))
    : [...picks.without.filter((w) => w !== id), id];
  return { ...picks, without };
}
