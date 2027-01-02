import type { InstanceReader } from "../../../connection/index";
import { KeysetPager, readRows } from "../../../sync/index";
import { COLUMN_TOTALS, type ColumnList } from "../domain/ensure-column";
import type { ListTarget } from "../ports";
import { viewId } from "./view-id";

// The lists list_column facts name, read live after the components (an application may bring its
// own list for a view): a table's own list for the view in the global domain. A list shown on
// another record's form has a parent or a relationship, and a person's own has a user.

const OWN_LIST = "^sys_domain=global^sys_userISEMPTY^parentISEMPTY^relationshipISEMPTY";

async function listOf(
  reader: InstanceReader,
  { table, view }: ListTarget,
  signal: AbortSignal,
): Promise<ColumnList> {
  const found = await viewId(reader, view, signal);
  const none: ColumnList = {
    sysId: null,
    scope: { name: "global", sysId: "global" },
    table,
    view,
    viewId: found ?? "",
    columns: [],
  };
  if (found === null) return none;
  const pager = new KeysetPager(reader);
  const [list] = await readRows(
    pager,
    {
      table: "sys_ui_list",
      base: `name=${table}^view=${found}${OWN_LIST}`,
      fields: ["sys_id", "sys_scope", "sys_scope.scope"],
    },
    signal,
  );
  if (list === undefined) return none;
  const sysId = list["sys_id"] ?? "";
  const scopeId = list["sys_scope"] || "global";
  const rows = await readRows(
    pager,
    {
      table: "sys_ui_list_element",
      base: `list_id=${sysId}`,
      fields: ["sys_id", "element", "position", ...COLUMN_TOTALS],
    },
    signal,
  );
  return {
    ...none,
    sysId,
    scope: { name: list["sys_scope.scope"] || scopeId, sysId: scopeId },
    columns: rows.map((row) => ({
      sysId: row["sys_id"] ?? "",
      column: row["element"] ?? "",
      position: Number(row["position"] ?? 0),
      totals: COLUMN_TOTALS.filter((total) => row[total] === "true"),
    })),
  };
}

// The lists of these tables and views, one per target in order.
export async function readColumnLists(
  reader: InstanceReader,
  targets: readonly ListTarget[],
  signal: AbortSignal,
): Promise<ColumnList[]> {
  const lists: ColumnList[] = [];
  for (const target of targets) lists.push(await listOf(reader, target, signal));
  return lists;
}
