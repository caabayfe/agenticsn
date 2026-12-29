import { reach } from "../../pack/domain/capability-graph";
import {
  selectCapabilities,
  sharedProcesses,
  unreadiness,
  waitingReasons,
} from "../../pack/domain/choice";
import { licencesNeeded, withIncluded } from "../../pack/domain/licences";
import type { Capability, Manifest, PackProcess } from "../../pack/domain/manifest-types";

// A choice by process as a person reads it while they make it (ADR-0080, ADR-0084): each process
// of the pack with what it comes to, brings along and leaves out. Pure.

interface ChosenModule {
  readonly id: string;
  // It would be installed, picked or needed.
  readonly on: boolean;
  // The modules left out by name that keep it out.
  readonly waitsOn: readonly string[];
  // Why a process that follows leaves it out; null where it does not.
  readonly waits: string | null;
}

interface ChosenProcess {
  readonly id: string;
  readonly installed: number;
  // Its modules the instance can take under the client's licences, and how many need another.
  readonly modules: readonly ChosenModule[];
  readonly unlicensed: number;
  // How many of its modules would be installed.
  readonly count: number;
  // What it brings from processes that are not picked; the shared one goes without saying.
  readonly brings: readonly { readonly id: string; readonly count: number }[];
  // The picked processes that need its modules, where it is not picked itself.
  readonly neededBy: readonly string[];
}

export interface ChoiceRows {
  readonly processes: readonly ChosenProcess[];
  // The modules to ask an install for, in the pack's order; what they need comes with them.
  readonly modules: readonly string[];
  // How many that comes to with what they need, without those already there.
  readonly total: number;
}

interface Picked {
  readonly processes: readonly string[];
  // Modules left out by name; what needs one of them stays out with it.
  readonly without: readonly string[];
  // The client's licences; none stated covers no licensed module.
  readonly licences: readonly string[];
}

// What the instance has and can take. `installed` names modules as pack/module.
interface InstanceModules {
  readonly installed: ReadonlySet<string>;
  readonly installable: ReadonlySet<string>;
}

// Which modules the instance can take now, which of those the licences cover, and what keeps each
// one out. Demo modules are never picked by process here: they come with the demo data.
function takenOf(manifest: Manifest, picked: Picked, instance: InstanceModules) {
  const { capabilities } = manifest;
  const reached = new Map(capabilities.map((c) => [c.id, reach(capabilities, c.id)]));
  const reachOf = (id: string) => reached.get(id) ?? new Set<string>();
  const there = (id: string) => instance.installed.has(`${manifest.id}/${id}`);
  const held = withIncluded(manifest, picked.licences);
  const covered = (id: string) => licencesNeeded(manifest, id).every((l) => held.has(l));
  const { installed } = instance;
  const choice = selectCapabilities(manifest, { processes: picked.processes }, { installed });
  const waits = new Map(waitingReasons(manifest, choice.waiting).map((w) => [w.id, w.reason]));
  const waitsOn = (id: string) => picked.without.filter((w) => w !== id && reachOf(id).has(w));
  const can = capabilities.filter(
    (c) =>
      !there(c.id) &&
      instance.installable.has(c.id) &&
      c.demo !== true &&
      unreadiness(manifest, c) === undefined,
  );
  const chosen = can.filter(
    ({ id, process = "" }) =>
      picked.processes.includes(process) &&
      !waits.has(id) &&
      covered(id) &&
      !picked.without.includes(id) &&
      waitsOn(id).length === 0,
  );
  // Those modules with what they need, without the ones already there.
  const fresh = (from: readonly Capability[]): ReadonlySet<string> =>
    new Set(from.flatMap((c) => [...reachOf(c.id)]).filter((id) => !there(id)));
  return { can, chosen, covered, there, fresh, waits, waitsOn };
}

export function choiceRows(
  manifest: Manifest,
  picked: Picked,
  instance: InstanceModules,
): ChoiceRows {
  const { capabilities, processes } = manifest;
  const { can, chosen, covered, there, fresh, waits, waitsOn } = takenOf(
    manifest,
    picked,
    instance,
  );
  const processOf = new Map(capabilities.map((c) => [c.id, c.process]));
  const countIn = (ids: ReadonlySet<string>, process: string) =>
    [...ids].filter((id) => processOf.get(id) === process).length;
  const all = fresh(chosen);
  const from = (id: string) => fresh(chosen.filter((c) => c.process === id));
  const shared = sharedProcesses(manifest);
  const ticked = (id: string) => picked.processes.includes(id);
  const row = ({ id }: PackProcess): ChosenProcess => {
    const own = can.filter((c) => c.process === id);
    const licensed = own.filter((c) => covered(c.id));
    const others = processes.filter((p) => p.id !== id);
    return {
      id,
      installed: capabilities.filter((c) => c.process === id && there(c.id)).length,
      modules: licensed.map((c) => ({
        id: c.id,
        on: all.has(c.id),
        waitsOn: waitsOn(c.id),
        waits: waits.get(c.id) ?? null,
      })),
      unlicensed: own.length - licensed.length,
      count: countIn(all, id),
      brings: others
        .filter((p) => !ticked(p.id) && !shared.has(p.id))
        .map((p) => ({ id: p.id, count: countIn(from(id), p.id) }))
        .filter((b) => b.count > 0),
      neededBy: ticked(id)
        ? []
        : others.filter((p) => countIn(from(p.id), id) > 0).map((p) => p.id),
    };
  };
  // A process of demo modules only has nothing to pick here.
  const real = processes.filter((p) =>
    capabilities.some((c) => c.process === p.id && c.demo !== true),
  );
  return { processes: real.map(row), modules: chosen.map((c) => c.id), total: all.size };
}
