import { AccessDeniedError, InvalidIdentifierError } from "../../index-errors";
import { chunks } from "../../kernel/chunks";
import { forEachConcurrently } from "../../kernel/concurrently";
import type { Row } from "../../kernel/row";
import { TableName } from "../../kernel/table-name";
import type { Catalog } from "../../metadata/domain/catalog";
import { propertyValueVerdict } from "../../metadata/domain/redaction";
import { type SecretRedaction, sortSecretRedactions } from "../../metadata/domain/secret-scan";
import { classesToPull } from "../domain/pull-scope";
import type { RecordChanges } from "../domain/record-changes";
import { type UnreturnedRecord, unreturnedRecords } from "../domain/unstored-records";
import { readCapturedDeletes } from "./captured-deletes";
import type { IncrementalDependencies } from "./incremental-dependencies";
import { replaceRecord } from "./replace-record";
import { removeReplaced } from "./replaced-records";

// sys_ids per download request: keeps the URL short and the page within the size target.
const DOWNLOAD_BATCH = 100;

export interface RecordOutcome {
  readonly written: number;
  readonly renamed: number;
  readonly deleted: number;
  readonly skippedRows: number;
  // Property values redacted because they don't have their type's shape (ADR-0034).
  readonly malformedValues: number;
  readonly unreadable: readonly string[];
  // Changed records that could not be written: unreadable or unknown class, invalid sys_id,
  // or not returned by their class table.
  readonly unwritten: readonly string[];
  // Of those, the records a readable class table did not return (see unreturnedRecords).
  readonly unreturned: readonly UnreturnedRecord[];
  // sys_ids of the rows the class tables returned, stored or skipped.
  readonly returned: readonly string[];
  // Records new to the mirror (base and class): their child rows may predate them (B4).
  readonly created: readonly { readonly base: string; readonly className: string }[];
  readonly secretRedactions: readonly SecretRedaction[];
}

const SYS_METADATA = TableName.parse("sys_metadata");
const SYS_METADATA_DELETE = TableName.parse("sys_metadata_delete");

export interface ChangeWindow {
  // Start of the change feeds: the previous watermark minus the overlap.
  readonly since: string;
  // When the previous and this pull took their fingerprints (raw UTC).
  readonly previous: string;
  readonly current: string;
}

const between = (window: ChangeWindow, created: string | undefined) =>
  created !== undefined && created >= window.previous && created < window.current;

interface Collected {
  readonly changed: Map<string, string[]>;
  readonly scopes: Set<string>;
  // A record can be in both the change feed and the install feed.
  readonly seen: Set<string>;
  createdBetween: number;
}

function collect(into: Collected, row: Row, created: boolean): void {
  const sysId = row["sys_id"] ?? "";
  if (into.seen.has(sysId)) {
    return;
  }
  into.seen.add(sysId);
  const table = row["sys_class_name"] ?? "";
  const ids = into.changed.get(table) ?? [];
  ids.push(sysId);
  into.changed.set(table, ids);
  into.scopes.add(row["sys_scope"] ?? "");
  into.createdBetween += created ? 1 : 0;
}

// Plugin activations and app installs or upgrades write records that keep the timestamps
// they were packaged with, so no change feed sees them. Their package does change: records
// whose package was created or updated since the watermark are read too (measured on the PDI:
// one plugin activation, 9 records, found in 0.7 s). A record counts as created when its
// package was created between the two pulls' fingerprints: an upgraded package's new records
// are not counted, which can only hide a loss, never report one that did not happen.
async function readInstalled(
  deps: IncrementalDependencies,
  window: ChangeWindow,
  into: Collected,
  signal: AbortSignal,
): Promise<void> {
  const installed = {
    table: SYS_METADATA,
    fields: ["sys_id", "sys_class_name", "sys_scope", "sys_package.sys_created_on"],
    kind: "snapshot" as const,
    allDomains: true,
    base: `sys_package.sys_updated_on>=${window.since}`,
  };
  for await (const row of deps.pager.rows(installed, signal)) {
    collect(into, row, between(window, row["sys_package.sys_created_on"]));
  }
}

// The change feed, the install feed and the delete feeds (ADR-0016): identities only.
export async function readRecordChanges(
  deps: IncrementalDependencies,
  window: ChangeWindow,
  signal: AbortSignal,
): Promise<RecordChanges> {
  const into: Collected = {
    changed: new Map(),
    scopes: new Set(),
    seen: new Set(),
    createdBetween: 0,
  };
  const feed = {
    table: SYS_METADATA,
    fields: ["sys_id", "sys_updated_on", "sys_created_on", "sys_class_name", "sys_scope"],
    kind: "change-feed" as const,
    allDomains: true,
    base: "",
    since: window.since,
  };
  for await (const row of deps.pager.rows(feed, signal)) {
    collect(into, row, between(window, row["sys_created_on"]));
  }
  await readInstalled(deps, window, into, signal);
  const deletions = {
    ...feed,
    table: SYS_METADATA_DELETE,
    fields: ["sys_id", "sys_updated_on", "sys_created_on", "sys_metadata"],
  };
  const deleted: string[] = [];
  let deletedBetween = 0;
  for await (const row of deps.pager.rows(deletions, signal)) {
    deleted.push(row["sys_metadata"] ?? "");
    deletedBetween += between(window, row["sys_created_on"]) ? 1 : 0;
  }
  // A changed record is still there: the change feed returned it.
  const known = new Set([...deleted, ...into.seen]);
  const captured = await readCapturedDeletes(deps, window, known, signal);
  const { changed, scopes, createdBetween } = into;
  return {
    changed,
    scopes,
    deleted: [...deleted, ...captured.gone],
    createdBetween,
    deletedBetween: deletedBetween + captured.goneBetween,
  };
}

type DownloadOutcome = {
  written: number;
  renamed: number;
  skipped: number;
  malformed: number;
  received: string[];
  stored: string[];
  created: { base: string; className: string }[];
  secretRedactions: SecretRedaction[];
};

// Writes one downloaded row; a row whose sys_id cannot be a path is skipped.
async function storeRow(
  deps: IncrementalDependencies,
  catalog: Catalog,
  table: string,
  row: Row,
  outcome: DownloadOutcome,
) {
  outcome.received.push(row["sys_id"] ?? "");
  if (table === "sys_properties" && propertyValueVerdict(row, deps.policy) === "malformed") {
    outcome.malformed += 1;
  }
  try {
    const replaced = await replaceRecord(deps, catalog, row);
    outcome[replaced.kind] += 1;
    outcome.stored.push(row["sys_id"] ?? "");
    if (replaced.created) {
      outcome.created.push({ base: replaced.base, className: table });
    }
    if (replaced.secretPatterns.length > 0) {
      outcome.secretRedactions.push({
        path: `${deps.metadataRoot}/${replaced.base}.yaml`,
        patterns: replaced.secretPatterns,
      });
    }
  } catch (error) {
    if (!(error instanceof InvalidIdentifierError)) {
      throw error;
    }
    outcome.skipped += 1;
  }
}

async function downloadClass(
  deps: IncrementalDependencies,
  catalog: Catalog,
  table: string,
  ids: readonly string[],
  signal: AbortSignal,
) {
  const outcome: DownloadOutcome = {
    written: 0,
    renamed: 0,
    skipped: 0,
    malformed: 0,
    received: [],
    stored: [],
    created: [],
    secretRedactions: [],
  };
  for (const batch of chunks(ids, DOWNLOAD_BATCH)) {
    const listing = {
      table: TableName.parse(table),
      fields: "all" as const,
      kind: "snapshot" as const,
      allDomains: true,
      // By sys_id alone: any other condition makes the instance hide records of other domains
      // on tables with domain overrides, such as form sections (pdi2, ADR-0030). One batch is
      // one page, so the pager's cursor never applies; the class is checked here instead.
      base: `sys_idIN${batch.join(",")}`,
    };
    for await (const row of deps.pager.rows(listing, signal)) {
      if ((row["sys_class_name"] ?? table) === table) {
        await storeRow(deps, catalog, table, row, outcome);
      }
    }
  }
  return outcome;
}

async function removeRecord(deps: IncrementalDependencies, sysId: string): Promise<boolean> {
  const base = deps.records.baseOf(deps.metadataRoot, sysId);
  for (const path of base === undefined ? [] : deps.records.filesOf(deps.metadataRoot, base)) {
    await deps.records.remove(deps.metadataRoot, path);
  }
  return base !== undefined;
}

// Downloads the changed records of every class a pull mirrors, then removes deleted ones.
// A record deleted and created again with the same sys_id is kept.
export async function applyRecordChanges(
  deps: IncrementalDependencies,
  catalog: Catalog,
  changes: RecordChanges,
  signal: AbortSignal,
): Promise<RecordOutcome> {
  const mirrored = new Set(classesToPull(catalog));
  const received = new Set<string>();
  const stored = new Set<string>();
  const unreadable: string[] = [];
  const totals = { written: 0, renamed: 0, deleted: 0, skippedRows: 0, malformedValues: 0 };
  const created: { base: string; className: string }[] = [];
  const secretRedactions: SecretRedaction[] = [];
  const classes = [...changes.changed.keys()].filter((table) => mirrored.has(table)).sort();
  await forEachConcurrently(classes, deps.classConcurrency ?? 4, async (table) => {
    try {
      const ids = changes.changed.get(table) ?? [];
      const outcome = await downloadClass(deps, catalog, table, ids, signal);
      totals.written += outcome.written;
      totals.renamed += outcome.renamed;
      totals.skippedRows += outcome.skipped;
      totals.malformedValues += outcome.malformed;
      created.push(...outcome.created);
      secretRedactions.push(...outcome.secretRedactions);
      for (const id of outcome.received) {
        received.add(id);
      }
      for (const id of outcome.stored) {
        stored.add(id);
      }
    } catch (error) {
      if (!(error instanceof AccessDeniedError)) {
        throw error;
      }
      unreadable.push(table);
    }
  });
  for (const sysId of changes.deleted) {
    if (!received.has(sysId) && (await removeRecord(deps, sysId))) {
      totals.deleted += 1;
    }
  }
  totals.deleted += await removeReplaced(deps, created, signal);
  const requested = [...changes.changed.values()].flat();
  const unwritten = requested.filter((sysId) => !stored.has(sysId)).sort();
  return {
    ...totals,
    unreadable: unreadable.sort(),
    unwritten,
    unreturned: unreturnedRecords(changes, { classes, unreadable, received }),
    returned: [...received],
    created,
    secretRedactions: sortSecretRedactions(secretRedactions),
  };
}
