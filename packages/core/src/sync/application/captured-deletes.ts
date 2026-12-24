import { AccessDeniedError } from "../../index-errors";
import { chunks } from "../../kernel/chunks";
import { TableName } from "../../kernel/table-name";
import { capturedDeleteId } from "../domain/record-changes";
import type { IncrementalDependencies } from "./incremental-dependencies";

const SYS_METADATA = TableName.parse("sys_metadata");
const SYS_UPDATE_XML = TableName.parse("sys_update_xml");
// sys_ids per existence check: keeps the URL short.
const CHECK_BATCH = 100;

interface CapturedDeletes {
  // sys_ids of records a captured deletion names that the instance no longer holds.
  readonly gone: readonly string[];
  // Of those, the ones whose deletion was captured between the two pulls' fingerprints.
  readonly goneBetween: number;
}

const NONE: CapturedDeletes = { gone: [], goneBetween: 0 };

// The records the instance still holds, of those named.
async function stillHeld(
  deps: IncrementalDependencies,
  sysIds: readonly string[],
  signal: AbortSignal,
): Promise<Set<string>> {
  const held = new Set<string>();
  for (const batch of chunks(sysIds, CHECK_BATCH)) {
    const listing = {
      table: SYS_METADATA,
      fields: ["sys_id"],
      kind: "snapshot" as const,
      allDomains: true,
      base: `sys_idIN${batch.join(",")}`,
    };
    for await (const row of deps.pager.rows(listing, signal)) {
      held.add(row["sys_id"] ?? "");
    }
  }
  return held;
}

// Deletions an update set captured since the watermark (the change feed of sys_update_xml,
// ADR-0016). A push's update-set load deletes records without a deletion record
// (sys_metadata_delete), and the records the same load creates can hide the lower count, so
// the captured deletion is what names them. A captured deletion is not proof: a retrieved
// update set not committed yet holds one too, and a record can be created again after it.
// Only records the instance no longer holds count. Without read access to the captured
// updates, the count check alone stays.
export async function readCapturedDeletes(
  deps: IncrementalDependencies,
  window: { readonly since: string; readonly previous: string; readonly current: string },
  known: ReadonlySet<string>,
  signal: AbortSignal,
): Promise<CapturedDeletes> {
  const feed = {
    table: SYS_UPDATE_XML,
    fields: ["sys_id", "sys_updated_on", "name"],
    kind: "change-feed" as const,
    allDomains: true,
    base: "action=DELETE",
    since: window.since,
  };
  const named = new Map<string, boolean>();
  try {
    for await (const row of deps.pager.rows(feed, signal)) {
      const sysId = capturedDeleteId(row["name"] ?? "");
      if (sysId === null || known.has(sysId)) continue;
      const updated = row["sys_updated_on"] ?? "";
      const between = updated >= window.previous && updated < window.current;
      named.set(sysId, (named.get(sysId) ?? false) || between);
    }
  } catch (error) {
    if (error instanceof AccessDeniedError) return NONE;
    throw error;
  }
  if (named.size === 0) return NONE;
  const held = await stillHeld(deps, [...named.keys()], signal);
  const gone = [...named.keys()].filter((sysId) => !held.has(sysId)).sort();
  return { gone, goneBetween: gone.filter((sysId) => named.get(sysId)).length };
}
