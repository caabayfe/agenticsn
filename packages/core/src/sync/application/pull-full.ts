import { rawTimestamp } from "../../kernel/raw-timestamp";
import { Catalog } from "../../metadata/domain/catalog";
import { type SecretRedaction, sortSecretRedactions } from "../../metadata/domain/secret-scan";
import { classesToPull } from "../domain/pull-scope";
import { FIRST_REDACTION_VERSION } from "../domain/redaction-upgrades";
import type { PullCheckpoint, SyncState } from "../ports";
import { fetchFingerprints } from "./fetch-fingerprints";
import { pullApplications } from "./pull-applications";
import { pullChildren } from "./pull-children";
import type { PullDependencies, PullProgress } from "./pull-dependencies";
import { inventorySignatures, pullOperational } from "./pull-operational";
import { pullRecords } from "./pull-records";
import { migrateExistingSecrets, SECRET_SCAN_VERSION } from "./secret-migration";
import { fetchTrustedCatalog } from "./trusted-catalog";

export interface PullSummary {
  readonly classes: number;
  readonly resumedClasses: number;
  readonly records: number;
  readonly skippedRows: number;
  // Property values redacted because they don't have their type's shape (ADR-0034); counted
  // for the classes listed in this run.
  readonly malformedValues: number;
  readonly childRows: number;
  readonly orphanChildRows: number;
  readonly operationalRows: number;
  // Classes and tables the integration user may not read.
  readonly unreadable: readonly string[];
  readonly secretRedactions: readonly SecretRedaction[];
  readonly watermark: string;
  // The sync state to store once the mirror commit is durable (see recordPull).
  readonly next: SyncState;
  // Wall-clock seconds per phase, to see where time goes.
  readonly phaseSeconds: {
    readonly catalog: number;
    readonly records: number;
    readonly children: number;
    readonly operational: number;
  };
}

// Completed classes are skipped on a resume because the mirror holds their records. A mirror
// that holds no record at all has lost that progress (its progress commit is gone): skipping
// would commit a mirror without those classes, and the next integrate would delete them.
async function progressLost(deps: PullDependencies, checkpoint: PullCheckpoint): Promise<boolean> {
  if (checkpoint.records === 0) {
    return false;
  }
  for await (const _base of deps.records.bases(deps.metadataRoot)) {
    return false;
  }
  return true;
}

// The checkpoint to continue from, or a new one taken before listing anything.
async function startCheckpoint(
  deps: PullDependencies,
  signal: AbortSignal,
): Promise<PullCheckpoint> {
  const interrupted = await deps.state.readCheckpoint();
  if (interrupted !== null && !(await progressLost(deps, interrupted))) {
    return interrupted;
  }
  return {
    startedAt: rawTimestamp(deps.now()),
    completedClasses: [],
    records: 0,
    fingerprints: (await fetchFingerprints(deps.statistics, signal)).fingerprints,
    inventory: await inventorySignatures(deps.statistics, signal),
    redactionVersion: deps.policy.version,
    secretScanVersion: SECRET_SCAN_VERSION,
  };
}

function fullNextState(
  checkpoint: PullCheckpoint,
  policyVersion: number,
  unreadable: readonly string[],
): SyncState {
  return {
    watermark: checkpoint.startedAt,
    lastFullPull: checkpoint.startedAt,
    fingerprints: checkpoint.fingerprints ?? {},
    inventory: checkpoint.inventory ?? {},
    unreadable,
    // Classes done before a resume were redacted under the checkpoint's policy: the oldest
    // version applied stands, so the next pull re-reads what changed since.
    redactionVersion: Math.min(
      checkpoint.redactionVersion ?? FIRST_REDACTION_VERSION,
      policyVersion,
    ),
    secretScanVersion: SECRET_SCAN_VERSION,
  };
}

async function prepareFull(
  deps: PullDependencies,
  signal: AbortSignal,
  progress: (event: PullProgress) => void,
  catalogSeconds: () => number,
) {
  const scanned = await fetchTrustedCatalog(deps, signal, progress);
  const seconds = catalogSeconds();
  await deps.state.writeCatalog(scanned.catalog);
  let checkpoint = await startCheckpoint(deps, signal);
  await deps.state.writeCheckpoint(checkpoint);
  const migration = await migrateExistingSecrets(
    deps.records,
    deps.instanceRoot,
    deps.catalogPath,
    scanned.catalog,
    checkpoint,
    signal,
  );
  if (checkpoint.secretScanVersion !== SECRET_SCAN_VERSION) {
    await deps.records.checkpoint();
    checkpoint = {
      ...checkpoint,
      secretScanVersion: SECRET_SCAN_VERSION,
      secretRedactions: sortSecretRedactions([
        ...(checkpoint.secretRedactions ?? []),
        ...migration.secretRedactions,
      ]),
    };
    await deps.state.writeCheckpoint(checkpoint);
  }
  return {
    catalog: new Catalog(migration.catalog),
    checkpoint,
    patterns: scanned.patterns,
    seconds,
  };
}

// The first, complete pull of an instance (ADR-0016, ADR-0017). Interrupted pulls resume
// from their checkpoint; the watermark is the pull's start, so changes made while it ran
// are picked up by the next incremental pull. The caller records the state into the mirror
// commit (recordPull), commits, then calls completePull.
export async function pullFull(
  deps: PullDependencies,
  signal: AbortSignal,
  progress: (event: PullProgress) => void = () => {},
): Promise<PullSummary> {
  const clock = phaseClock(deps.now);
  const prepared = await prepareFull(deps, signal, progress, clock.lap);
  const { catalog, checkpoint } = prepared;
  const classes = classesToPull(catalog);
  const records = await pullRecords(deps, catalog, classes, checkpoint, signal, progress);
  const applications = await pullApplications(deps, catalog, signal);
  const recordsSeconds = clock.lap();
  progress({ message: "child rows" });
  const children = await pullChildren(deps, catalog, signal);
  const childrenSeconds = clock.lap();
  progress({ message: "operational inventory" });
  const operational = await pullOperational(deps, catalog, signal);
  const operationalSeconds = clock.lap();
  const unreadable = [
    ...records.unreadable,
    ...applications.unreadable,
    ...children.unreadable,
    ...operational.unreadable,
  ];
  const secretRedactions = sortSecretRedactions([
    ...(prepared.patterns.length === 0
      ? []
      : [{ path: deps.catalogPath, patterns: prepared.patterns }]),
    ...records.secretRedactions,
    ...applications.secretRedactions,
    ...children.secretRedactions,
    ...operational.secretRedactions,
  ]);
  return {
    next: fullNextState(checkpoint, deps.policy.version, unreadable),
    classes: classes.length,
    resumedClasses: checkpoint.completedClasses.length,
    records: records.records,
    skippedRows: records.skippedRows,
    malformedValues: records.malformedValues,
    childRows: children.childRows,
    orphanChildRows: children.orphanChildRows,
    operationalRows: operational.operationalRows,
    unreadable,
    secretRedactions,
    watermark: checkpoint.startedAt,
    phaseSeconds: {
      catalog: prepared.seconds,
      records: recordsSeconds,
      children: childrenSeconds,
      operational: operationalSeconds,
    },
  };
}

// Seconds since the previous lap, to one decimal.
function phaseClock(now: () => Date): { lap(): number } {
  let last = now().getTime();
  return {
    lap() {
      const current = now().getTime();
      const seconds = Math.round((current - last) / 100) / 10;
      last = current;
      return seconds;
    },
  };
}
