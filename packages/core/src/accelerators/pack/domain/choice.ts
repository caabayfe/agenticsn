import { dependenciesFirst, reach } from "./capability-graph";
import type { Capability, Manifest, PackProcess } from "./manifest-types";

// What a person chooses to install, and the modules it comes to (ADR-0084). The terminal and the
// page both ask it here, so one choice always installs the same modules. Pure.

export interface Selection {
  // A profile's modules.
  readonly profile?: string;
  // The modules of these processes.
  readonly processes?: readonly string[];
  // Modules named one by one.
  readonly modules?: readonly string[];
}

// What a choice is made knowing.
export interface ChoiceFacts {
  // The modules the instance has, each as pack/module.
  readonly installed?: ReadonlySet<string>;
  // With --demo, the demo modules of what is picked come too (ADR-0048).
  readonly demo?: boolean;
}

// A module of a process that follows, left out: what it needs is neither picked nor installed.
export interface WaitingModule {
  readonly id: string;
  // Modules of this pack by id, and those of another as pack/module.
  readonly needs: readonly string[];
}

export interface Choice {
  // The modules to install with every module they depend on, dependencies first.
  readonly capabilities: readonly string[];
  // What the pack does not have: a module by its id, a process or a profile by "process <id>".
  readonly unknown: readonly string[];
  readonly waiting: readonly WaitingModule[];
}

// The modules a choice names outright, everything when it names nothing. A module in no process,
// in a pack that has some, is installed only by name: the pack's test harness is one.
function namedIn(manifest: Manifest, ask: Selection): readonly string[] {
  const { capabilities, processes } = manifest;
  if (ask.profile === undefined && ask.processes === undefined && ask.modules === undefined) {
    return capabilities
      .filter((c) => processes.length === 0 || c.process !== undefined)
      .map((c) => c.id);
  }
  const brings = processes.filter((p) => p.follows !== true && ask.processes?.includes(p.id));
  return [
    ...(ask.profile === undefined ? [] : (manifest.profiles[ask.profile] ?? [])),
    ...capabilities.filter((c) => brings.some((p) => p.id === c.process)).map((c) => c.id),
    ...(ask.modules ?? []),
  ];
}

function unknownIn(manifest: Manifest, ask: Selection): string[] {
  const { capabilities, processes, profiles } = manifest;
  const named = [
    ...(ask.profile === undefined ? [] : (profiles[ask.profile] ?? [])),
    ...(ask.modules ?? []),
  ];
  return [
    ...(ask.profile === undefined || profiles[ask.profile] ? [] : [`profile ${ask.profile}`]),
    ...(ask.processes ?? [])
      .filter((id) => !processes.some((p) => p.id === id))
      .map((id) => `process ${id}`),
    ...named.filter((id) => !capabilities.some((c) => c.id === id)),
  ];
}

// The processes that need no other and that several others need: the pack's shared foundations,
// which come with whatever is picked. A demo module kept in one needs what it shows, and counts
// for nothing here.
export function sharedProcesses(manifest: Manifest): ReadonlySet<string> {
  const real = manifest.capabilities.filter((c) => c.demo !== true);
  const home = new Map(real.map((c) => [c.id, c.process]));
  const needs = (process: PackProcess) =>
    new Set(
      real
        .filter((c) => c.process === process.id)
        .flatMap((c) => [...reach(manifest.capabilities, c.id)].map((id) => home.get(id)))
        .filter((id) => id !== undefined && id !== process.id),
    );
  const all = new Map(manifest.processes.map((p) => [p.id, needs(p)]));
  const users = (id: string) => [...all.values()].filter((n) => n.has(id)).length;
  return new Set([...all].filter(([id, n]) => n.size === 0 && users(id) > 1).map(([id]) => id));
}

// The modules of the picked processes that follow, and with --demo the demo ones of every process
// that follows.
function followersIn(manifest: Manifest, ask: Selection, demo: boolean): Capability[] {
  const picked = ask.processes;
  if (picked === undefined) return [];
  const follows = manifest.processes.filter((p) => p.follows === true).map((p) => p.id);
  return manifest.capabilities.filter(
    ({ process = "", demo: isDemo }) =>
      follows.includes(process) && (picked.includes(process) || (demo && isDemo === true)),
  );
}

// What keeps a follower out: every module it reaches must come with the choice, be installed or be
// shared, and so must the modules of other packs it and the followers it needs name. What the
// choice brings counts as installed, so a stopped install continues with the same modules.
function waitsFor(
  manifest: Manifest,
  followers: readonly Capability[],
  comes: ReadonlySet<string>,
  installed: ReadonlySet<string>,
): (follower: Capability) => string[] {
  const shared = sharedProcesses(manifest);
  const there = (c: Capability) =>
    comes.has(c.id) || installed.has(`${manifest.id}/${c.id}`) || shared.has(c.process ?? "");
  return (follower) => {
    const reached = reach(manifest.capabilities, follower.id);
    return manifest.capabilities
      .filter((c) => reached.has(c.id) && !there(c))
      .flatMap((c) =>
        followers.includes(c)
          ? (c.requires ?? [])
              .map((r) => `${r.pack}/${r.module}`)
              .filter((module) => !installed.has(module))
          : [c.id],
      );
  };
}

export function selectCapabilities(
  manifest: Manifest,
  ask: Selection,
  facts: ChoiceFacts = {},
): Choice {
  const byId = new Map(manifest.capabilities.map((c) => [c.id, c]));
  const withNeeds = (ids: readonly string[]) =>
    dependenciesFirst(
      ids.filter((id) => byId.has(id)),
      (id) => byId.get(id)?.dependsOn ?? [],
    );
  const named = namedIn(manifest, ask);
  const comes = new Set(withNeeds(named));
  const followers = followersIn(manifest, ask, facts.demo === true);
  const needs = waitsFor(manifest, followers, comes, facts.installed ?? new Set());
  const checked = followers
    .filter((c) => !comes.has(c.id))
    .map((c) => ({ id: c.id, needs: needs(c) }));
  return {
    capabilities: withNeeds([
      ...named,
      ...checked.filter((c) => c.needs.length === 0).map((c) => c.id),
    ]),
    unknown: unknownIn(manifest, ask),
    waiting: checked.filter((c) => c.needs.length > 0),
  };
}

// A module left out, and why, in words.
export interface LeftOut {
  readonly id: string;
  readonly reason: string;
}

export function waitingReasons(manifest: Manifest, waiting: readonly WaitingModule[]): LeftOut[] {
  const named = (id: string) => {
    const process = manifest.capabilities.find((c) => c.id === id)?.process;
    const label = manifest.processes.find((p) => p.id === process)?.label;
    return label === undefined ? id : `${id} (${label})`;
  };
  return waiting.map(({ id, needs }) => ({
    id,
    reason: `waits for ${needs.map(named).join(", ")}: neither picked nor installed`,
  }));
}

// What the pack lacks of a choice, in words.
export const unknownProblems = (unknown: readonly string[]): string[] =>
  unknown.map((u) => `the pack has no ${u.includes(" ") ? u : `module ${u}`}`);
