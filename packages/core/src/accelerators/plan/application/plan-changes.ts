import { type Materialized, materialize } from "../../add/domain/materialize";
import {
  changedFileProblem,
  type DroppedFiles,
  droppedFiles,
  noLongerShipped,
} from "../../add/domain/upgrade";
import type { SourceVersion } from "../../add/ports";
import {
  ensureEntryId,
  ensureFilePath,
  isListFact,
  withoutDropped,
} from "../../layouts/domain/ensure";
import { listRecordOf } from "../../layouts/domain/ensure-form-record";
import type { Manifest } from "../../pack/domain/manifest-types";
import type { PlannedModule } from "../domain/install-plan";
import { type PlannedChanges, plannedChanges } from "../domain/planned-changes";
import { foreignSource, writtenFiles } from "./foreign-source";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";
import { plannedOnForms } from "./plan-on-forms";
import { takenBefore } from "./taken-before";

// What the version the plan installs changes on the instance, and the files it takes away from
// the workspace (ADR-0095). It reads; nothing is written.

interface PlannedVersion {
  // Null where the version could not be built: a problem says why.
  readonly changes: PlannedChanges | null;
  readonly dropped: DroppedFiles;
  readonly problems: readonly string[];
}

// What these modules of a pack write, as the pack has them now.
async function shippedBy(
  deps: InstallPlanDependencies,
  pack: string,
  modules: readonly string[],
): Promise<Materialized["files"]> {
  if (modules.length === 0) return [];
  const files = await deps.packs.files(pack);
  return materialize({ selected: modules, files, parse: (t) => deps.packs.parse(t) }).files;
}

// Each pack, and its modules the install reports show on the instance.
type Installed = ReadonlyMap<string, readonly string[]>;

async function installedIn(deps: InstallPlanDependencies, instance: string): Promise<Installed> {
  const installed = new Map<string, readonly string[]>();
  for (const pack of await deps.packs.ids()) {
    const modules = await deps.workspace.installedModules(pack, instance);
    installed.set(
      pack,
      modules.map((m) => m.module),
    );
  }
  return installed;
}

// What another pack holds in the workspace: what its adds wrote and kept, and what the modules
// its install reports show installed on the instance ship. Its last add may have covered fewer
// modules than are installed (pdi15, 2026-12-08: itsm's add of change-core and incident-task
// wrote no sn_std_tkt config, which its installed incident-quality ships).
async function heldBy(deps: InstallPlanDependencies, pack: string, installed: readonly string[]) {
  const { written, kept } = await deps.workspace.previous(pack);
  // A pack never added to this workspace holds none of its files.
  if (written.length + kept.length === 0) return [];
  const shipped = await shippedBy(deps, pack, installed);
  return [...written, ...kept, ...shipped.map((f) => f.path)];
}

// Files the pack's last add wrote that no module of this version ships, still in the workspace. A
// file another pack holds is that pack's (packs share a scope's project files, as itsm and ai
// share sn_std_tkt's): removing it would break that pack.
async function dropped(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  planned: readonly string[],
  installed: Installed,
): Promise<DroppedFiles> {
  const all = manifest.capabilities.map((c) => c.id);
  const previous = await deps.workspace.previous(manifest.id);
  const others = [...installed].filter(([id]) => id !== manifest.id);
  const theirs = await Promise.all(others.map(([id, modules]) => heldBy(deps, id, modules)));
  const shipped = (await shippedBy(deps, manifest.id, all)).map((f) => f.path);
  const gone = noLongerShipped(previous, [...shipped, ...theirs.flat()]);
  const present = gone.length === 0 ? [] : await deps.workspace.present(gone);
  return droppedFiles(present, {
    owners: previous.owners ?? new Map(),
    planned,
    shipped: all,
    installed: installed.get(manifest.id) ?? [],
    elsewhere: others.flatMap(([, modules]) => modules),
  });
}

// The generated file of each module's related lists, without those its facts no longer name; gone
// for a module this version no longer has.
function rewritten(
  pack: string,
  modules: readonly PlannedModule[],
  gone: readonly string[],
): SourceVersion["rewritten"] {
  const files = new Map<string, (text: string) => string | null>();
  for (const { id, ensures } of modules) {
    const ids = new Set(ensures.filter(isListFact).map((fact) => ensureEntryId(pack, fact)));
    files.set(ensureFilePath(id), (text) => withoutDropped(text, ids));
  }
  for (const id of gone) files.set(ensureFilePath(id), () => null);
  return files;
}

// The modules installed on the instance that the plan leaves out, of every pack.
async function leftAside(
  deps: InstallPlanDependencies,
  pack: string,
  planned: readonly string[],
  installed: Installed,
): Promise<SourceVersion[]> {
  const versions: SourceVersion[] = [];
  for (const [id, modules] of installed) {
    const aside = id === pack ? modules.filter((m) => !planned.includes(m)) : modules;
    const files = await shippedBy(deps, id, aside);
    if (files.length > 0) versions.push({ pack: id, files, removed: [], rewritten: new Map() });
  }
  return versions;
}

// The columns earlier installs swapped in lists for the modules this install delivers. A module
// the version no longer has is one of them: it leaves the lists too.
async function earlierSwaps(
  deps: Pick<InstallPlanDependencies, "workspace">,
  pack: string,
  instance: string,
  modules: readonly string[],
) {
  const recorded = listRecordOf(await deps.workspace.formRecord(pack, instance));
  return recorded.filter((swap) => modules.includes(swap.module));
}

export async function plannedVersion(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  manifest: Manifest,
  modules: readonly PlannedModule[],
): Promise<PlannedVersion> {
  const installed = await installedIn(deps, query.instance.name);
  const planned = modules.map((m) => m.id);
  const files = await dropped(deps, manifest, planned, installed);
  const removed = files.removed.map((file) => file.path);
  const gone = files.modules.map((m) => m.id);
  const edited = new Set(
    removed.length === 0 ? [] : await deps.workspace.edited(manifest.id, removed),
  );
  const branch = deps.workspace.branch(manifest.id);
  const shipped = await shippedBy(deps, manifest.id, planned);
  const before = await takenBefore(
    deps,
    manifest.id,
    shipped.map((f) => f.path),
  );
  const version: SourceVersion = {
    pack: manifest.id,
    files: shipped,
    removed: [...removed.filter((path) => !edited.has(path)), ...before],
    rewritten: rewritten(manifest.id, modules, gone),
  };
  const aside = await leftAside(deps, manifest.id, planned, installed);
  const found = await deps.rehearsal.compare(version, aside, query.signal);
  const unbuilt = found.problems.some((p) => p.kind === "build");
  const adoptions = modules.flatMap((m) => m.adoptions);
  const foreign = await foreignSource(deps, {
    pack: manifest.id,
    instance: query.instance.name,
    files: writtenFiles(modules, files),
  });
  const onForms = await plannedOnForms(
    deps.layouts,
    unbuilt ? [] : modules.flatMap((m) => m.ensures),
    {
      pack: manifest.id,
      installed: installed.get(manifest.id) ?? [],
      built: found.built,
      swaps: await earlierSwaps(deps, manifest.id, query.instance.name, [...planned, ...gone]),
    },
    query.signal,
  );
  return {
    changes: unbuilt ? null : plannedChanges(found, adoptions, onForms),
    dropped: files,
    problems: [
      ...[...edited].sort().map((path) => changedFileProblem(path, branch)),
      ...found.problems.map((p) => p.reason),
      ...(foreign === null ? [] : [foreign]),
    ],
  };
}
