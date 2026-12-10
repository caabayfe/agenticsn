import type { InventoryReader } from "../../plugins/index";
import type { Selection } from "../domain/capability-graph";
import { plannedComponents, skippedModules } from "../domain/install-plan";
import type { Manifest } from "../domain/manifest-types";
import { type ParityRecord, parityFor } from "../domain/parity-record";
import {
  ParityRecordMissingError,
  ParitySourceNotDevelopmentError,
  PlatformInstallOnDevelopmentError,
} from "../domain/platform-errors";
import {
  type PlatformMode,
  type PlatformPlan,
  platformActions,
  platformComponents,
  platformPlanId,
} from "../domain/platform-plan";
import type { PreflightReport } from "../domain/preflight";
import type { ParityRecords } from "../platform-ports";
import type { PackSource, PackWorkspace, StoreCatalog } from "../ports";
import { checkPack, manifestOf } from "./check-pack";

// The plan of a test or production install (ADR-0038 section 5, ADR-0066 decision 6): read-only,
// from the pack, the instance's mirrored inventory, the store's offer and the completed
// development install it repeats.

export interface PlatformQuery extends Selection {
  readonly pack: string;
  readonly instance: { readonly root: string; readonly name: string; readonly kind: string };
  // The development instance whose completed install this one repeats, and its kind as the
  // workspace's profile says.
  readonly from: string;
  readonly fromKind: string;
  readonly mode: PlatformMode;
  readonly snagentic: string;
  readonly signal: AbortSignal;
}

export interface PlatformPlanDependencies {
  readonly packs: PackSource;
  readonly inventory: InventoryReader;
  readonly workspace: Pick<PackWorkspace, "mirrorCommit">;
  readonly catalog: StoreCatalog;
  readonly parity: ParityRecords;
}

async function recordFor(
  deps: PlatformPlanDependencies,
  query: PlatformQuery,
  manifest: Manifest,
): Promise<ParityRecord> {
  const wanted = {
    pack: manifest.id,
    version: manifest.version,
    ...(query.profile === undefined ? {} : { profile: query.profile }),
    ...(query.modules === undefined ? {} : { modules: query.modules }),
  };
  const record = parityFor(await deps.parity.read(manifest.id, query.from), wanted);
  if (record === null)
    throw new ParityRecordMissingError(manifest.id, manifest.version, query.from);
  return record;
}

// The development install's modules as this instance's mirror sees them.
async function preflightOf(
  deps: PlatformPlanDependencies,
  query: PlatformQuery,
  manifest: Manifest,
  record: ParityRecord,
): Promise<PreflightReport | null> {
  const scopes = manifest.capabilities
    .filter((c) => record.modules.includes(c.id))
    .flatMap((c) => c.components.filter((r) => r.kind === "app").map((r) => r.id));
  const unique = [...new Set(scopes)];
  const offers = unique.length === 0 ? [] : await deps.catalog.available(unique, query.signal);
  const check = await checkPack(
    deps,
    {
      pack: query.pack,
      modules: record.modules,
      instance: query.instance,
      snagentic: query.snagentic,
    },
    offers,
  );
  if (check.report === null) return null;
  return {
    ...check.report,
    capabilities: check.report.capabilities.filter((c) => record.modules.includes(c.id)),
  };
}

export async function planPlatform(
  deps: PlatformPlanDependencies,
  query: PlatformQuery,
): Promise<PlatformPlan> {
  if (query.instance.kind === "development") {
    throw new PlatformInstallOnDevelopmentError(query.instance.name);
  }
  if (query.fromKind !== "development") throw new ParitySourceNotDevelopmentError(query.from);
  const manifest = await manifestOf(deps.packs, query.pack);
  const record = await recordFor(deps, query, manifest);
  const report = await preflightOf(deps, query, manifest, record);
  const pulled =
    report === null
      ? [`pull ${query.instance.name} first: the mirror has no component inventory`]
      : [];
  const checked = report ?? { problems: [], warnings: [], capabilities: [] };
  const planned = plannedComponents(checked);
  const skipped = skippedModules(planned, checked);
  const modules = record.modules.filter((id) => !skipped.some((s) => s.id === id));
  const kept = planned.filter(
    (c) => c.action !== "blocked" && c.modules.some((m) => modules.includes(m)),
  );
  const components = platformComponents(kept, record);
  // In development's install order, dependencies first.
  const ordered = modules.flatMap((id) => manifest.capabilities.filter((c) => c.id === id));
  const actions =
    query.mode === "platform"
      ? platformActions(ordered, record, query.instance.kind)
      : { actions: [], problems: [] };
  const plan = {
    pack: manifest.id,
    version: manifest.version,
    instance: { name: query.instance.name, kind: query.instance.kind },
    mode: query.mode,
    from: { instance: record.instance, planId: record.planId, completedAt: record.completedAt },
    modules,
    dependsOn: Object.fromEntries(ordered.map((c) => [c.id, c.dependsOn])),
    skipped,
    components: components.components,
    actions: actions.actions,
    problems: [...pulled, ...checked.problems, ...components.problems, ...actions.problems],
    warnings: [...checked.warnings, ...components.warnings],
    basis: { mirrorCommit: (await deps.workspace.mirrorCommit()) ?? "" },
  };
  return { ...plan, planId: platformPlanId(plan) };
}
