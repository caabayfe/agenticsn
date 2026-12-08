import { cycleIn } from "./capability-graph";
import type { Capability, Manifest, ModuleRequirement } from "./manifest-types";

// A module's `requires` (ADR-0068): modules of other packs it needs installed first. Pure: the
// manifests come parsed. The module's own entries are read with the manifest; the links to other
// packs are checked against the packs the workspace knows.

type Fields = Readonly<Record<string, unknown>>;

const fieldsOf = (value: unknown): Fields | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

function entryProblem(entry: ModuleRequirement, pack: string, place: string): string | null {
  if (entry.pack === "") return `${place} needs pack, the pack whose install brings the module`;
  if (entry.module === "") return `${place} needs module, the module of that pack`;
  if (entry.why === "") return `${place} needs why, what this module needs it for`;
  return entry.pack === pack
    ? `requires ${entry.pack} ${entry.module}, a module of its own pack: use dependsOn`
    : null;
}

// A module's requirements, each well formed, in the order it names them; absent when none.
export function requiresOf(
  fields: Fields,
  pack: string,
  say: (problem: string) => void,
): { requires?: readonly ModuleRequirement[] } {
  const declared = fields["requires"];
  if (declared === undefined || declared === null) return {};
  if (!Array.isArray(declared)) {
    say("requires is a list of { pack, module, why } (ADR-0068)");
    return {};
  }
  const requires: ModuleRequirement[] = [];
  declared.forEach((value, i) => {
    const entry = fieldsOf(value);
    const read = {
      pack: text(entry?.["pack"]),
      module: text(entry?.["module"]),
      why: text(entry?.["why"]),
    };
    const problem = entryProblem(read, pack, `requires ${i + 1}`);
    if (problem !== null) say(problem);
    else if (requires.some((r) => r.pack === read.pack && r.module === read.module)) {
      say(`requires ${i + 1} names ${read.pack} ${read.module} again`);
    } else requires.push(read);
  });
  return requires.length === 0 ? {} : { requires };
}

// The packs the workspace knows, by id: null for one whose manifest is not valid.
export type KnownPacks = ReadonlyMap<string, Manifest | null>;

function linkProblems(module: Capability, known: KnownPacks): string[] {
  return (module.requires ?? []).flatMap((r) => {
    const named = `module ${module.id} requires ${r.pack} ${r.module}`;
    const other = known.get(r.pack);
    if (other === undefined) {
      return [`${named}: no pack ${r.pack} in this snagentic or the workspace's pack paths`];
    }
    if (other === null)
      return [`${named}: pack ${r.pack} is not valid (accelerator check ${r.pack})`];
    return other.capabilities.some((c) => c.id === r.module)
      ? []
      : [`${named}, which pack ${r.pack} does not have`];
  });
}

const requiredPacks = (manifest: Manifest) => [
  ...new Set(manifest.capabilities.flatMap((c) => (c.requires ?? []).map((r) => r.pack))),
];

// A cycle of packs through `requires` that holds this pack; one elsewhere is those packs' own.
function cycleProblem(manifest: Manifest, known: KnownPacks): string[] {
  const edges = new Map<string, readonly string[]>();
  for (const [id, other] of known) if (other !== null) edges.set(id, requiredPacks(other));
  edges.set(manifest.id, requiredPacks(manifest));
  const cycle = cycleIn([manifest.id], edges);
  return cycle === null || cycle[0] !== manifest.id
    ? []
    : [`packs require each other in a cycle: ${cycle.join(" → ")}`];
}

interface JobNamer {
  readonly pack: string;
  readonly module: Capability;
}

const runs = (module: Capability, job: string) =>
  (module.actions ?? []).some((a) => a.type === "run-job" && a.job === job);
const requiresOne = (module: Capability, namers: readonly JobNamer[]) =>
  namers.some((n) =>
    (module.requires ?? []).some((r) => r.pack === n.pack && r.module === n.module.id),
  );

// A run-job may name a job of its own pack, one of a module it requires, or one no other pack's
// module runs (ServiceNow's): never another pack's job without requiring its module (decision 3).
function jobProblems(manifest: Manifest, known: KnownPacks): string[] {
  const modules = (m: Manifest) => m.capabilities.map((module) => ({ pack: m.id, module }));
  const everyModule = [
    ...modules(manifest),
    ...[...known.values()].flatMap((m) => (m === null || m.id === manifest.id ? [] : modules(m))),
  ];
  return manifest.capabilities.flatMap((module) =>
    (module.actions ?? []).flatMap((action) => {
      if (action.type !== "run-job") return [];
      const namers = everyModule.filter((n) => runs(n.module, action.job));
      const others = namers.filter((n) => n.pack !== manifest.id);
      // The module that ships the job is the one that requires no other module running it.
      const owners = others.filter((n) => !requiresOne(n.module, namers));
      if (requiresOne(module, others)) return [];
      return owners.map(
        (o) =>
          `module ${module.id}: run-job ${action.job} is the job of module ${o.module.id} of pack ${o.pack}: require that module (requires: { pack: ${o.pack}, module: ${o.module.id}, why })`,
      );
    }),
  );
}

// What is wrong with the pack's links to other packs: requirements and the jobs its modules run.
export function crossPackProblems(manifest: Manifest, known: KnownPacks): string[] {
  const links = manifest.capabilities.flatMap((c) => linkProblems(c, known));
  return [...links, ...cycleProblem(manifest, known), ...jobProblems(manifest, known)];
}

// Whether the pack names anything another pack's manifest must be read for.
export const linksOtherPacks = (manifest: Manifest): boolean =>
  manifest.capabilities.some(
    (c) => (c.requires ?? []).length > 0 || (c.actions ?? []).some((a) => a.type === "run-job"),
  );
