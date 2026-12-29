import type { InventoryReader } from "../../../plugins/index";
import { dataOrder } from "../domain/capability-graph";
import { type LeftOut, type Selection, waitingReasons } from "../domain/choice";
import { InvalidPackError, PackNotFoundError } from "../domain/errors";
import { type ManifestOutcome, parseManifest } from "../domain/manifest";
import { crossPackProblems, linksOtherPacks } from "../domain/manifest-requires";
import type { Manifest } from "../domain/manifest-types";
import { packDocument, WORKSHOP_FILE } from "../domain/pack-layout";
import { type AvailableApp, type PreflightReport, preflight } from "../domain/preflight";
import { sheetPath, summaryOf } from "../domain/sheet-summary";
import type { InstalledModules, PackSource } from "../ports";
import { chooseModules } from "./choose";

export interface PackSummary {
  readonly id: string;
  readonly version: string;
  // What it provides: the opening of its own sheet (ADR-0073); null where it has none.
  readonly summary: string | null;
  readonly modules: readonly { readonly id: string; readonly label: string }[];
  // Each process the pack groups its modules in, with those modules (ADR-0084).
  readonly processes: readonly {
    readonly id: string;
    readonly label: string;
    readonly modules: readonly string[];
  }[];
  // Whether it has a client workshop (ADR-0091).
  readonly workshop: boolean;
}

// A pack that is not valid, with what its own check refuses it for.
export interface InvalidPack {
  readonly id: string;
  readonly problems: readonly string[];
}

// The packs, for someone choosing one: a pack that is not valid is named and hides no other.
export interface PackSurvey {
  readonly packs: readonly PackSummary[];
  readonly invalid: readonly InvalidPack[];
}

// A pack's files as a manifest, or what is wrong with them.
function read(packs: PackSource, files: ReadonlyMap<string, string>): ManifestOutcome {
  const { document, problems } = packDocument(files, (text) => packs.parse(text));
  return problems.length > 0 ? { ok: false, problems } : parseManifest(document);
}

// A pack's manifest, from its files (format 2: accelerator.yaml and each module.yaml).
export async function manifestOf(packs: PackSource, id: string): Promise<Manifest> {
  const files = await packs.files(id);
  if (files.size === 0) throw new PackNotFoundError(id, await packs.ids());
  const outcome = read(packs, files);
  if (!outcome.ok) throw new InvalidPackError(id, outcome.problems);
  return outcome.manifest;
}

// A pack's manifest as parsed, or null when it is not valid (its own check names why).
async function parsedOrNull(packs: PackSource, id: string): Promise<Manifest | null> {
  const outcome = read(packs, await packs.files(id));
  return outcome.ok ? outcome.manifest : null;
}

// The pack's links to other packs (ADR-0068): its modules' requires and the jobs they run,
// checked against every other pack the workspace knows, read only when it links to any.
async function checkLinks(packs: PackSource, manifest: Manifest): Promise<void> {
  if (!linksOtherPacks(manifest)) return;
  const known = new Map<string, Manifest | null>();
  for (const id of await packs.ids()) {
    if (id !== manifest.id) known.set(id, await parsedOrNull(packs, id));
  }
  const problems = crossPackProblems(manifest, known);
  if (problems.length > 0) throw new InvalidPackError(manifest.id, problems);
}

const summary = (m: Manifest, files: ReadonlyMap<string, string>): PackSummary => ({
  id: m.id,
  version: m.version,
  summary: summaryOf(files.get(sheetPath())),
  modules: m.capabilities.map(({ id, label }) => ({ id, label })),
  processes: m.processes.map(({ id, label }) => ({
    id,
    label,
    modules: m.capabilities.filter((c) => c.process === id).map((c) => c.id),
  })),
  workshop: files.has(WORKSHOP_FILE),
});

// The packs this snagentic and the workspace's pack paths hold. It refuses a pack that is not
// valid: the gate reads every pack through it, and must not pass over one it cannot read.
export async function listPacks(packs: PackSource): Promise<PackSummary[]> {
  const found: PackSummary[] = [];
  for (const id of await packs.ids()) {
    found.push(summary(await manifestOf(packs, id), await packs.files(id)));
  }
  return found;
}

// The same packs for a listing a person reads: one pack that is not valid would otherwise
// hide every other, from someone who cannot fix it.
export async function surveyPacks(packs: PackSource): Promise<PackSurvey> {
  const found: PackSummary[] = [];
  const invalid: InvalidPack[] = [];
  for (const id of await packs.ids()) {
    const files = await packs.files(id);
    const outcome = read(packs, files);
    if (outcome.ok) found.push(summary(outcome.manifest, files));
    else invalid.push({ id, problems: outcome.problems });
  }
  return { packs: found, invalid };
}

export interface PackQuery extends Selection {
  readonly pack: string;
  // Checked against this instance's mirrored component inventory when given.
  readonly instance?: { readonly root: string; readonly name: string };
  // This snagentic's version.
  readonly snagentic: string;
  // Whether the demo modules of the processes picked are wanted (ADR-0048).
  readonly demo?: boolean;
}

export interface PackCheck {
  readonly pack: PackSummary;
  // Module ids to install, dependencies first.
  readonly selected: readonly string[];
  readonly unknown: readonly string[];
  // Modules of a process that follows, left out until what they need is there (ADR-0084).
  readonly waiting: readonly LeftOut[];
  // Data entities to load, in order.
  readonly data: readonly string[];
  // Null without an instance, or before its first pull.
  readonly report: PreflightReport | null;
}

// What an install's plan read of the store, and whether it may upgrade an application older than a
// module needs (ADR-0070): check itself reads no instance and upgrades nothing.
export interface StoreFacts {
  readonly available: readonly AvailableApp[];
  readonly upgrades: boolean;
  // The instance's platform release ("brazil"); absent or null when it was not read.
  readonly family?: string | null;
}

export const selectionOf = (query: Selection): Selection => ({
  ...(query.processes === undefined ? {} : { processes: query.processes }),
  ...(query.modules === undefined ? {} : { modules: query.modules }),
});

// What installing a pack's modules needs on an instance (ADR-0026: no call to it).
export async function checkPack(
  deps: {
    readonly packs: PackSource;
    readonly inventory: InventoryReader;
    // What tells a process that follows which modules are installed already.
    readonly workspace?: InstalledModules;
  },
  query: PackQuery,
  store: StoreFacts = { available: [], upgrades: false },
): Promise<PackCheck> {
  const manifest = await manifestOf(deps.packs, query.pack);
  await checkLinks(deps.packs, manifest);
  const {
    capabilities: selected,
    unknown,
    waiting,
  } = await chooseModules(deps.workspace, manifest, { ...query, instance: query.instance?.name });
  const data = dataOrder(manifest, selected).map((e) => e.entity);
  const base = {
    pack: summary(manifest, await deps.packs.files(query.pack)),
    selected,
    unknown,
    waiting: waitingReasons(manifest, waiting),
    data,
  };
  if (query.instance === undefined) return { ...base, report: null };
  const { root, name } = query.instance;
  const plugins = await deps.inventory.read(root, name, "plugins");
  if (plugins === null) return { ...base, report: null };
  const apps = (await deps.inventory.read(root, name, "store_apps")) ?? [];
  // The two inventories say "active" differently (ADR-0013): plugins "active", apps "true".
  const components = [
    ...plugins.map((row) => ({
      kind: "plugin" as const,
      id: row["id"] ?? "",
      active: row["active"] === "active",
      version: row["version"] ?? "",
    })),
    ...apps.map((row) => ({
      kind: "app" as const,
      id: row["scope"] ?? "",
      active: row["active"] === "true",
      version: row["version"] ?? "",
    })),
  ];
  const report = preflight({
    manifest,
    selected,
    components,
    ...store,
    snagentic: query.snagentic,
    instance: name,
  });
  return { ...base, report };
}
