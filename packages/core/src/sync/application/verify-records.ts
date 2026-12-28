import { InstanceError } from "../../index-errors";
import { forEachConcurrently } from "../../kernel/concurrently";
import { TableName } from "../../kernel/table-name";
import type { Catalog } from "../../metadata/domain/catalog";
import type { RecordChanges } from "../domain/record-changes";
import {
  childPrefixes,
  compareListing,
  type HiddenCounts,
  hasPrefix,
  hiddenKey,
  hiddenUnder,
  isHexPrefixed,
  MAX_PREFIX,
  mergeHidden,
  SPREAD_LIMIT,
  type VerifyStep,
  verifyStep,
} from "../domain/verify-buckets";
import { type AppliedChanges, applyWithCatalog } from "./apply-with-catalog";
import type { IncrementalDependencies } from "./incremental-dependencies";
import type { PullProgress } from "./pull-dependencies";
import { exclusion, instanceByScope, mirroredByScope } from "./verify-inventory";

const SYS_METADATA = TableName.parse("sys_metadata");

export interface RecordVerification {
  readonly scopes: number;
  readonly scopesDiffering: number;
  readonly countRequests: number;
  readonly listedRows: number;
  // Counted by the instance but not listable by this user (ACLs hide rows from listings).
  readonly hiddenRows: number;
  // Records whose legacy sys_id no prefix covers, in parts whose counts disagree.
  readonly unverifiable: number;
  // Listed on the instance but not storable in the mirror (unreadable class, invalid sys_id).
  readonly unmirrorable: number;
  // Parts the instance fails to list (a row whose read ACL throws fails every page it is in),
  // narrowed to the deepest prefix verification goes to and left unverified.
  readonly unlisted: readonly UnlistedPart[];
}

interface UnlistedPart {
  readonly scope: string;
  readonly prefix: string;
  readonly records: number;
}

// One mirrored scope folder can hold records of several scope sys_ids ("" and global).
interface Part {
  readonly scope: string;
  readonly scopeIds: readonly string[];
  readonly prefix: string;
  readonly instanceCount: number;
  readonly mirrored: readonly string[];
}

interface Walk {
  readonly deps: IncrementalDependencies;
  readonly excluded: string;
  readonly signal: AbortSignal;
  readonly missing: Map<string, string>;
  readonly missingScopes: Set<string>;
  readonly extra: string[];
  // Hidden rows remembered from the last verification, and found by this one's listings.
  readonly hidden: HiddenCounts;
  readonly listedHidden: Record<string, number>;
  // Records missing from the mirror -> the part whose listing found them.
  readonly missingParts: Map<string, string>;
  readonly unlisted: UnlistedPart[];
  readonly report: {
    countRequests: number;
    listedRows: number;
    hiddenRows: number;
    unverifiable: number;
  };
}

function partQuery(walk: Walk, scopeId: string, prefix: string): string {
  const scope = scopeId === "" ? "sys_scopeISEMPTY" : `sys_scope=${scopeId}`;
  const ids = prefix === "" ? "" : `sys_idSTARTSWITH${prefix}`;
  return [scope, ids, walk.excluded].filter(Boolean).join("^");
}

// The instance answers some listings with a server error whatever the page size: a row whose
// read ACL throws (pdi3 and pdi4, scope sn_kmf: HTTP 500 ClassCastException).
const isListingFault = (error: unknown) =>
  error instanceof InstanceError && /HTTP 5\d\d/.test(error.message);

async function listRows(walk: Walk, part: Part) {
  const instance = new Map<string, string>();
  const scopes = new Map<string, string>();
  for (const scopeId of part.scopeIds) {
    const listing = {
      table: SYS_METADATA,
      fields: ["sys_id", "sys_class_name"],
      kind: "snapshot" as const,
      allDomains: true,
      base: partQuery(walk, scopeId, part.prefix),
    };
    for await (const row of walk.deps.pager.rows(listing, walk.signal)) {
      instance.set(row["sys_id"] ?? "", row["sys_class_name"] ?? "");
      scopes.set(row["sys_id"] ?? "", scopeId);
    }
  }
  return { instance, scopes };
}

// A part the instance fails to list is narrowed by prefix, so the rest of it is still verified;
// at the deepest prefix it is left unverified and remembered as hidden, so it is not listed again.
function leaveUnlisted(walk: Walk, part: Part): void {
  walk.unlisted.push({ scope: part.scope, prefix: part.prefix, records: part.instanceCount });
  walk.listedHidden[hiddenKey(part.scope, part.prefix)] = Math.max(
    0,
    part.instanceCount - part.mirrored.length,
  );
}

async function listPart(walk: Walk, part: Part): Promise<void> {
  let listed: Awaited<ReturnType<typeof listRows>>;
  try {
    listed = await listRows(walk, part);
  } catch (error) {
    if (!isListingFault(error)) throw error;
    if (part.prefix.length < MAX_PREFIX) return splitPart(walk, part);
    return leaveUnlisted(walk, part);
  }
  const { instance, scopes } = listed;
  walk.report.listedRows += instance.size;
  const hiddenRows = Math.max(0, part.instanceCount - instance.size);
  walk.report.hiddenRows += hiddenRows;
  walk.listedHidden[hiddenKey(part.scope, part.prefix)] = hiddenRows;
  const difference = compareListing(instance, part.mirrored);
  for (const [sysId, table] of difference.missing) {
    walk.missing.set(sysId, table);
    walk.missingParts.set(sysId, hiddenKey(part.scope, part.prefix));
    walk.missingScopes.add(scopes.get(sysId) ?? "");
  }
  walk.extra.push(...difference.extra);
}

async function splitPart(walk: Walk, part: Part): Promise<void> {
  const children = childPrefixes(part.prefix);
  const counts = new Map<string, number>();
  await forEachConcurrently(children, 4, async (prefix) => {
    let total = 0;
    for (const scopeId of part.scopeIds) {
      walk.report.countRequests += 1;
      total += await walk.deps.statistics.count(
        SYS_METADATA,
        partQuery(walk, scopeId, prefix),
        walk.signal,
      );
    }
    counts.set(prefix, total);
  });
  const covered = [...counts.values()].reduce((sum, count) => sum + count, 0);
  const legacy = part.mirrored.filter((sysId) => !isHexPrefixed(sysId, part.prefix.length + 1));
  walk.report.unverifiable += Math.abs(part.instanceCount - covered - legacy.length);
  const differing = children
    .map((prefix) => ({
      ...part,
      prefix,
      instanceCount: counts.get(prefix) ?? 0,
      mirrored: part.mirrored.filter((sysId) => hasPrefix(sysId, prefix)),
    }))
    .filter((child) => stepOf(walk, child) !== "agree");
  // A difference spread over many parts is listed outright; a concentrated one is narrowed.
  const spread = differing.length > SPREAD_LIMIT;
  await forEachConcurrently(differing, spread ? 4 : 1, (child) =>
    spread ? listPart(walk, child) : walkPart(walk, child),
  );
}

function stepOf(walk: Walk, part: Part): VerifyStep {
  const hidden = hiddenUnder(walk.hidden, part.scope, part.prefix);
  return verifyStep(part.instanceCount, hidden, part.mirrored.length, part.prefix);
}

// Counts agree: nothing to do. Small part: list it. Large part: count its 16 sub-prefixes.
async function walkPart(walk: Walk, part: Part): Promise<void> {
  const step = stepOf(walk, part);
  if (step === "list") {
    await listPart(walk, part);
  } else if (step === "split") {
    await splitPart(walk, part);
  }
}

// pull --verify, records: one grouped count per scope, then sys_id-prefix counts and listings
// only where the instance and the mirror disagree (ADR-0016, verification appendix).
export async function verifyRecords(
  deps: IncrementalDependencies,
  catalog: Catalog,
  previous: { readonly unreadable: readonly string[]; readonly hidden: HiddenCounts },
  signal: AbortSignal,
): Promise<{
  changes: RecordChanges;
  verification: Omit<RecordVerification, "unmirrorable">;
  listedHidden: HiddenCounts;
  missingParts: ReadonlyMap<string, string>;
}> {
  const unreadable = previous.unreadable;
  const excluded = exclusion(catalog, unreadable);
  const instance = await instanceByScope(deps, catalog, excluded, signal);
  const mirrored = await mirroredByScope(deps);
  const walk: Walk = {
    deps,
    excluded,
    signal,
    missing: new Map(),
    missingScopes: new Set(),
    extra: [],
    hidden: previous.hidden,
    listedHidden: {},
    missingParts: new Map(),
    unlisted: [],
    report: { countRequests: 1, listedRows: 0, hiddenRows: 0, unverifiable: 0 },
  };
  const scopes = [...new Set([...instance.keys(), ...mirrored.keys()])].sort();
  const parts = scopes.map((scope) => ({
    scope,
    scopeIds: instance.get(scope)?.scopeIds ?? [],
    prefix: "",
    instanceCount: instance.get(scope)?.count ?? 0,
    mirrored: mirrored.get(scope) ?? [],
  }));
  const differing = parts.filter((part) => stepOf(walk, part) !== "agree");
  await forEachConcurrently(differing, 4, (part) => walkPart(walk, part));
  const changed = new Map<string, string[]>();
  for (const [sysId, table] of walk.missing) {
    changed.set(table, [...(changed.get(table) ?? []), sysId]);
  }
  return {
    changes: {
      changed,
      scopes: walk.missingScopes,
      deleted: walk.extra,
      createdBetween: 0,
      deletedBetween: 0,
    },
    verification: {
      scopes: parts.length,
      scopesDiffering: differing.length,
      unlisted: walk.unlisted,
      ...walk.report,
    },
    listedHidden: walk.listedHidden,
    missingParts: walk.missingParts,
  };
}

export interface VerifiedRecords extends AppliedChanges {
  readonly verification: RecordVerification;
  readonly hidden: HiddenCounts;
}

// Finds what the mirror lacks or holds in excess, and repairs it.
export async function verifyAndRepairRecords(
  deps: IncrementalDependencies,
  catalog: Catalog,
  previous: { readonly unreadable: readonly string[]; readonly hidden: HiddenCounts },
  signal: AbortSignal,
  progress: (event: PullProgress) => void,
): Promise<VerifiedRecords> {
  progress({ message: "verifying records" });
  const found = await verifyRecords(deps, catalog, previous, signal);
  // Records this user's count does not list are not deletions (ADR-0052 item 4).
  const changes = deps.absence === "keep" ? { ...found.changes, deleted: [] } : found.changes;
  const applied = await applyWithCatalog(deps, catalog, changes, signal, progress);
  // What the mirror cannot hold is remembered with the hidden rows, so the next verification
  // does not list the same parts again for it.
  const gaps: Record<string, number> = { ...found.listedHidden };
  for (const sysId of applied.records.unwritten) {
    const key = found.missingParts.get(sysId);
    if (key !== undefined) {
      gaps[key] = (gaps[key] ?? 0) + 1;
    }
  }
  const verification = { ...found.verification, unmirrorable: applied.records.unwritten.length };
  return { ...applied, verification, hidden: mergeHidden(previous.hidden, gaps) };
}
