import { dependenciesFirst, reach } from "./capability-graph";
import type { Capability, Manifest, PackProcess } from "./manifest-types";

// What a person chooses to install, and the modules it comes to (ADR-0084). The terminal and the
// page both ask it here, so one choice always installs the same modules. Pure.

export interface Selection {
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

// A module of a process picked, left out: it follows and what it needs is neither picked nor
// installed, or its process is not ready.
export interface WaitingModule {
  readonly id: string;
  // Modules of this pack by id, and those of another as pack/module.
  readonly needs: readonly string[];
  // Its process is not ready, and why (ADR-0089): it then waits for that and nothing else.
  readonly notReady?: string;
}

export interface Choice {
  // The modules to install with every module they depend on, dependencies first.
  readonly capabilities: readonly string[];
  // What the pack does not have: a module by its id, a process by "process <id>".
  readonly unknown: readonly string[];
  readonly waiting: readonly WaitingModule[];
}

// Why the process of a module is not ready; undefined where it is (ADR-0089).
export const unreadiness = (manifest: Manifest, module: Capability): string | undefined =>
  manifest.processes.find((p) => p.id === module.process)?.notReady;

const asksEverything = (ask: Selection): boolean =>
  ask.processes === undefined && ask.modules === undefined;

// The modules of the picked processes that are not ready; with everything asked for, what needs
// one of them too, which would bring it.
function unreadyIn(manifest: Manifest, ask: Selection): WaitingModule[] {
  const { capabilities } = manifest;
  const all = asksEverything(ask);
  const unready = new Set(
    capabilities.filter((c) => unreadiness(manifest, c) !== undefined).map((c) => c.id),
  );
  return capabilities.flatMap((c): WaitingModule[] => {
    const notReady = unreadiness(manifest, c);
    if (notReady !== undefined) {
      return all || ask.processes?.includes(c.process ?? "") === true
        ? [{ id: c.id, needs: [], notReady }]
        : [];
    }
    const needs = all ? [...reach(capabilities, c.id)].filter((id) => unready.has(id)) : [];
    return needs.length === 0 ? [] : [{ id: c.id, needs }];
  });
}

// The modules a choice names outright, everything when it names nothing. A module in no process,
// in a pack that has some, or in one that is not ready is installed only by name.
function namedIn(manifest: Manifest, ask: Selection): readonly string[] {
  const { capabilities, processes } = manifest;
  if (asksEverything(ask)) {
    const out = new Set(unreadyIn(manifest, ask).map((w) => w.id));
    return capabilities
      .filter((c) => (processes.length === 0 || c.process !== undefined) && !out.has(c.id))
      .map((c) => c.id);
  }
  const brings = processes.filter(
    (p) => p.follows !== true && p.notReady === undefined && ask.processes?.includes(p.id),
  );
  return [
    ...capabilities.filter((c) => brings.some((p) => p.id === c.process)).map((c) => c.id),
    ...(ask.modules ?? []),
  ];
}

function unknownIn(manifest: Manifest, ask: Selection): string[] {
  const { capabilities, processes } = manifest;
  return [
    ...(ask.processes ?? [])
      .filter((id) => !processes.some((p) => p.id === id))
      .map((id) => `process ${id}`),
    ...(ask.modules ?? []).filter((id) => !capabilities.some((c) => c.id === id)),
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
  const follows = manifest.processes
    .filter((p) => p.follows === true && p.notReady === undefined)
    .map((p) => p.id);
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
    waiting: [
      ...unreadyIn(manifest, ask).filter((c) => !comes.has(c.id)),
      ...checked.filter((c) => c.needs.length > 0),
    ],
  };
}

// A module left out, and why, in words.
export interface LeftOut {
  readonly id: string;
  readonly reason: string;
}

export function waitingReasons(manifest: Manifest, waiting: readonly WaitingModule[]): LeftOut[] {
  const home = (id: string) => {
    const process = manifest.capabilities.find((c) => c.id === id)?.process;
    return manifest.processes.find((p) => p.id === process)?.label;
  };
  const named = (id: string) => (home(id) === undefined ? id : `${id} (${home(id)})`);
  return waiting.map(({ id, needs, notReady }) => ({
    id,
    reason:
      notReady === undefined
        ? `waits for ${needs.map(named).join(", ")}: neither picked nor installed`
        : `${home(id)} is not ready: ${notReady}`,
  }));
}

// What the pack lacks of a choice, in words.
export const unknownProblems = (unknown: readonly string[]): string[] =>
  unknown.map((u) => `the pack has no ${u.includes(" ") ? u : `module ${u}`}`);
