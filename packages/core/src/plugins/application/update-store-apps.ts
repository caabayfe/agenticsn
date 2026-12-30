import type { AppUpdate, InstalledStoreApp } from "../../kernel/app-updates";
import { TableName } from "../../kernel/table-name";
import type { KeysetPager } from "../../sync/index";
import {
  StoreAppUpdateFailedError,
  StoreAppUpdateStateUnknownError,
  StoreVersionsUnreadableError,
} from "../domain/errors";
import type { ActivationProgress, BatchItem, BatchPackage, StoreAppBatches } from "../ports";
import {
  type ActivationLimits,
  type FollowDependencies,
  follow,
  readOutcome,
  startOnce,
  type UnknownOutcome,
} from "./follow-progress";

// The integration user may not read sys_store_app itself; its fields are read through its parent.
const LATEST = "ref_sys_store_app.latest_version";
const LISTING = {
  table: TableName.parse("sys_scope"),
  fields: ["sys_id", "scope", "name", "version", LATEST],
  kind: "snapshot" as const,
  base: "sys_class_name=sys_store_app^active=true",
};

// The active store applications as the instance holds them now, each with the store's version
// (ADR-0088). An update waits where that one is newer.
export async function installedStoreApps(
  pager: KeysetPager,
  signal: AbortSignal,
): Promise<InstalledStoreApp[]> {
  const apps: InstalledStoreApp[] = [];
  for await (const row of pager.rows(LISTING, signal)) {
    const latest = row[LATEST];
    if (latest === undefined) throw new StoreVersionsUnreadableError();
    const scope = row["scope"] ?? "";
    const version = row["version"] ?? "";
    apps.push({ sysId: row["sys_id"] ?? "", scope, name: row["name"] ?? scope, version, latest });
  }
  return apps;
}

export interface StoreUpdateDependencies extends FollowDependencies {
  readonly batches: StoreAppBatches;
}

export interface StoreUpdateOutcome {
  readonly updated: number;
  // Those the instance did not update, with its reason; the others are updated.
  readonly refused: readonly { readonly scope: string; readonly reason: string }[];
  readonly progressId: string;
  readonly seconds: number;
}

// Hundreds of applications in one request: longer, and asked about less often, than one install.
const BATCH_LIMITS: ActivationLimits = { pollMs: 15_000, maxWaitMs: 8 * 60 * 60_000 };

function refusalsOf(packages: readonly BatchPackage[], items: readonly BatchItem[]) {
  const byId = new Map(items.map((i) => [i.id, i]));
  return packages.flatMap(({ sysId, scope }) => {
    const item = byId.get(sysId);
    if (item?.state === "Installed") return [];
    const reason = item === undefined ? "the batch did not report it" : item.message || item.state;
    return [{ scope, reason }];
  });
}

// Updates the applications to the store's version in one batch, never with demo data (ADR-0088).
export function updateStoreApps(
  deps: StoreUpdateDependencies,
  updates: readonly AppUpdate[],
  name: string,
  signal: AbortSignal,
  report?: (progress: ActivationProgress) => void,
): Promise<StoreUpdateOutcome> {
  const packages = updates.map(({ sysId, scope, to }) => ({ sysId, scope, version: to }));
  return runBatch(deps, packages, name, signal, report);
}

// Brings the applications to the versions named in one ServiceNow batch, which orders their
// dependencies and keeps one rollback for all of them, and follows it to the end. Never retried.
export async function runBatch(
  deps: StoreUpdateDependencies,
  packages: readonly BatchPackage[],
  name: string,
  signal: AbortSignal,
  report: (progress: ActivationProgress) => void = () => {},
): Promise<StoreUpdateOutcome> {
  const started = deps.now().getTime();
  const unknown: UnknownOutcome = (reason, progressId) =>
    new StoreAppUpdateStateUnknownError(packages.length, reason, progressId);
  const first = await startOnce(() => deps.batches.start(name, packages, signal), unknown);
  const { progressId } = first.progress;
  const final = await follow(deps, first.progress, (id) => deps.batches.progress(id, signal), {
    limits: BATCH_LIMITS,
    signal,
    report,
    unknown,
  });
  const { pollMs } = BATCH_LIMITS;
  const about = { what: "its result", progressId, pollMs, signal, unknown };
  const results = () => deps.batches.results(first.resultsId, signal);
  const items = await readOutcome(deps, results, about);
  // A batch that names no application did nothing. One that refuses them all, each with its reason,
  // did its work: the application a client may not update must not stop every later install.
  if (items.length === 0) {
    const reason = final.error || final.message || final.status;
    throw new StoreAppUpdateFailedError(packages.length, progressId, reason);
  }
  const refused = refusalsOf(packages, items);
  const seconds = Math.round((deps.now().getTime() - started) / 1000);
  return { updated: packages.length - refused.length, refused, progressId, seconds };
}
