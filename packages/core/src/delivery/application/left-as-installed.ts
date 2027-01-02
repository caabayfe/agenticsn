import {
  contentAgrees,
  type LedgerEntry,
  readUnits,
  sameVersion,
  versionOf,
} from "../../authoring/index";
import type { InstanceReader } from "../../connection/index";
import type { Row } from "../../kernel/row";
import { TableName } from "../../kernel/table-name";
import type { BuiltUnit } from "../../metadata/domain/unit";
import type { CaptureDecoder } from "../ports";
import { changedReason, type RemovalRule } from "./delete-removed";

// Whether a record an accelerator's new version no longer has is as its install left it
// (ADR-0095). The same version says so. So does one that only the account that installed it saved
// again, with everything we wrote still there: the installer itself saves a job it runs once. A
// save by anybody else may have set a field our definition does not name, which no comparison with
// that definition shows.

interface InstalledDependencies {
  readonly reader: InstanceReader;
  readonly decodeCapture?: CaptureDecoder;
  readonly signal: AbortSignal;
}

// A record saved more often than this since it was installed counts as changed.
const VERSIONS = 30;

// The record's versions as the platform keeps them, the newest first; none when this user cannot
// read them.
async function historyOf(
  { reader, signal }: InstalledDependencies,
  updateName: string,
): Promise<readonly Row[]> {
  const rows = await reader
    .query(
      {
        table: TableName.parse("sys_update_version"),
        query: `name=${updateName}^ORDERBYDESCsys_recorded_at`,
        fields: ["sys_id", "payload", "sys_created_by"],
        limit: VERSIONS,
      },
      signal,
    )
    .catch(() => []);
  signal.throwIfAborted();
  return rows;
}

// The version the ledger agreed with, as it was loaded, and who saved the record since.
function installedVersion(
  deps: InstalledDependencies,
  history: readonly Row[],
  updateName: string,
  entry: LedgerEntry,
): { readonly unit: BuiltUnit; readonly by: string; readonly since: readonly string[] } | null {
  for (const [index, row] of history.entries()) {
    const unit = deps.decodeCapture?.(updateName, row["payload"] ?? "")?.unit;
    if (unit === undefined) return null;
    if (!sameVersion(versionOf(unit.head.fields, []), entry.instance)) continue;
    const since = history.slice(0, index).map((later) => later["sys_created_by"] ?? "");
    return { unit, by: row["sys_created_by"] ?? "", since };
  }
  return null;
}

async function onlySavedAgain(
  deps: InstalledDependencies,
  updateName: string,
  entry: LedgerEntry,
): Promise<boolean> {
  if (entry.content === undefined) return false;
  const installed = installedVersion(deps, await historyOf(deps, updateName), updateName, entry);
  if (installed === null) return false;
  const { unit, by, since } = installed;
  const fields = { ...unit.head.fields, sys_updated_by: "" };
  const asked = { ...unit, head: { ...unit.head, fields } };
  const copy = (await readUnits(deps.reader, [asked], deps.signal)).get(updateName) ?? null;
  const savers = [...since, copy?.head["sys_updated_by"] ?? ""];
  return copy !== null && savers.every((who) => who === by) && contentAgrees(entry.content, copy);
}

// A record goes when it is as its install left it; otherwise the plan stops and names it.
export const asInstalled =
  (deps: InstalledDependencies): RemovalRule =>
  async ({ name, updateName, entry, version }) => {
    if (entry === undefined || sameVersion(entry.instance, version)) return null;
    return (await onlySavedAgain(deps, updateName, entry))
      ? null
      : changedReason(name, "we installed it");
  };
