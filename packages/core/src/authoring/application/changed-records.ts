import type { InstanceReader } from "../../connection/index";
import { chunks } from "../../kernel/chunks";
import { TableName } from "../../kernel/table-name";
import { KeysetPager } from "../../sync/index";
import type { AuthoringWorkspace, TransformTarget } from "../ports";

// Which shipped records someone changed on the instance: those with a customer update under their
// update name. Reads only.

// Names or sys_ids in one request.
const GROUP = 100;

// Update names that have at least one customer update recorded on the instance.
export async function customized(
  reader: InstanceReader,
  names: readonly string[],
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  const found = new Set<string>();
  for (const group of chunks(names, GROUP)) {
    const listing = {
      kind: "snapshot" as const,
      table: TableName.parse("sys_update_xml"),
      base: `nameIN${group.join(",")}`,
      fields: ["sys_id", "name"],
    };
    for await (const row of new KeysetPager(reader).rows(listing, signal)) {
      found.add(row["name"] ?? "");
    }
  }
  return found;
}

interface ChangedRecordsDependencies {
  readonly reader: InstanceReader;
  readonly workspace: Pick<AuthoringWorkspace, "projects" | "readLedger">;
  readonly signal: AbortSignal;
}

// The update names this branch already owns: an update of theirs is its own delivery.
async function ownNames(
  { workspace }: ChangedRecordsDependencies,
  instance: string,
): Promise<ReadonlySet<string>> {
  const own = new Set<string>();
  for (const project of await workspace.projects()) {
    const entries = (await workspace.readLedger(project)).get(instance);
    for (const name of entries?.keys() ?? []) own.add(name);
  }
  return own;
}

// Those of `records` that take-over would refuse, found without the source that restates them: a
// set-up asks before it copies anything into the workspace (ADR-0082). One the instance lacks is
// not changed.
export async function changedRecords(
  deps: ChangedRecordsDependencies,
  instance: string,
  records: readonly TransformTarget[],
): Promise<readonly TransformTarget[]> {
  const named = new Map<string, TransformTarget>();
  for (const [table, group] of Map.groupBy(records, (r) => r.table)) {
    for (const ids of chunks(
      group.map((r) => r.sysId),
      GROUP,
    )) {
      const listing = {
        kind: "snapshot" as const,
        table: TableName.parse(table),
        base: `sys_idIN${ids.join(",")}`,
        fields: ["sys_id", "sys_update_name"],
      };
      for await (const row of new KeysetPager(deps.reader).rows(listing, deps.signal)) {
        const name = row["sys_update_name"] ?? "";
        if (name !== "") named.set(name, { table, sysId: row["sys_id"] ?? "" });
      }
    }
  }
  const own = await ownNames(deps, instance);
  const names = [...named.keys()].filter((name) => !own.has(name));
  const changed = await customized(deps.reader, names, deps.signal);
  return names.flatMap((name) => {
    const target = named.get(name);
    return target !== undefined && changed.has(name) ? [target] : [];
  });
}
