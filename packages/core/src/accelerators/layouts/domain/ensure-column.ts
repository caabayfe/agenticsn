import { sha256Hex } from "../../../kernel/sha256";
import { trimmedText } from "../../../kernel/untyped";
import { FLUENT_HEADER, fluentRecord, quote } from "./fluent-source";

// Ensure rules, third kind (ADR-0042 list_column): a list the module does not own shows one column
// in the place of another. ServiceNow records a list only as a whole (ADR-0029), so the module's
// build restates it as the instance holds it now, another application's columns and the client's
// included, with that one column swapped where it stands. Pure: the lists come in as ColumnList.

export interface ListColumnFact {
  readonly capability: string;
  readonly kind: "list_column";
  readonly table: string;
  // The view by name: "Default view" or a view such as a workspace's "sow".
  readonly view: string;
  readonly column: string;
  readonly inPlaceOf: string;
  readonly note: string;
}

// The totals a list can show under a column.
export const COLUMN_TOTALS = ["min_value", "max_value", "average_value", "sum"] as const;

export interface ListColumn {
  readonly sysId: string;
  readonly column: string;
  readonly position: number;
  // Those of COLUMN_TOTALS it shows.
  readonly totals: readonly string[];
}

// A table's own list for one view in the global domain, as the instance holds it now: not a list
// shown on another record's form, nor one a person made for themselves.
export interface ColumnList {
  // null when the instance has no such view or list.
  readonly sysId: string | null;
  // The application that owns the list: its build goes into that scope's project.
  readonly scope: { readonly name: string; readonly sysId: string };
  readonly table: string;
  readonly view: string;
  // The view as the list references it: its sys_id, or "Default view".
  readonly viewId: string;
  readonly columns: readonly ListColumn[];
}

// A swap an install made, as the pack's record of layouts keeps it: what its id is derived from,
// and what it replaced, which gets its place back when a later version drops the fact.
export interface ListColumnRecord {
  readonly module: string;
  readonly sysId: string;
  readonly table: string;
  readonly view: string;
  readonly column: string;
  readonly inPlaceOf: string;
}

// missing: the module swaps it; present: the list shows the new column already (someone else's);
// ours: the module's column is there; no-place: the list shows neither, so there is nothing to
// put it in the place of; absent: no such view or list on the instance.
export type ListColumnStatus = "missing" | "present" | "ours" | "no-place" | "absent";

// A list_column entry of a module's ensure.yaml, or null with its problem named.
export function listColumnFactOf(
  capability: string,
  where: string,
  entry: Readonly<Record<string, unknown>>,
  problems: string[],
): ListColumnFact | null {
  const fact: ListColumnFact = {
    capability,
    kind: "list_column",
    table: trimmedText(entry["table"]),
    view: trimmedText(entry["view"]) || "Default view",
    column: trimmedText(entry["column"]),
    inPlaceOf: trimmedText(entry["in_place_of"]),
    note: trimmedText(entry["note"]),
  };
  if (!fact.table || !fact.column || !fact.inPlaceOf || !fact.note) {
    problems.push(`${where} needs table, column, in_place_of and note (view is optional)`);
    return null;
  }
  if (fact.column === fact.inPlaceOf) {
    problems.push(`${where} puts ${fact.column} in its own place`);
    return null;
  }
  return fact;
}

type Swap = Omit<ListColumnRecord, "module" | "sysId">;

const swapId = (pack: string, module: string, swap: Swap): string =>
  sha256Hex(
    [
      "ensure",
      pack,
      module,
      "list_column",
      swap.table,
      swap.view,
      swap.column,
      swap.inPlaceOf,
    ].join("/"),
  ).slice(0, 32);

// The module's column for a fact: the same sys_id wherever the pack is installed.
export const listColumnId = (pack: string, fact: ListColumnFact): string =>
  swapId(pack, fact.capability, fact);

export const recordedColumnId = (pack: string, record: ListColumnRecord): string =>
  swapId(pack, record.module, record);

// The recorded swaps no fact makes any more: the next install undoes them.
export function droppedSwaps(
  pack: string,
  recorded: readonly ListColumnRecord[],
  facts: readonly ListColumnFact[],
): readonly ListColumnRecord[] {
  const named = new Set(facts.map((fact) => listColumnId(pack, fact)));
  return recorded.filter((record) => !named.has(recordedColumnId(pack, record)));
}

export function listColumnStatus(
  fact: ListColumnFact,
  list: Pick<ColumnList, "sysId" | "columns">,
  ownId: string,
): ListColumnStatus {
  if (list.sysId === null) return "absent";
  const shown = list.columns.find((c) => c.column === fact.column);
  if (shown !== undefined) return shown.sysId === ownId ? "ours" : "present";
  return list.columns.some((c) => c.column === fact.inPlaceOf) ? "missing" : "no-place";
}

// A swap undone: the old column has its place back, unless the client already put it back. A
// column that is not the module's stays.
function undone(
  columns: readonly ListColumn[],
  record: ListColumnRecord,
  ownId: string,
): readonly ListColumn[] {
  const own = (c: ListColumn) => c.sysId === ownId && c.column === record.column;
  if (columns.some((c) => c.column === record.inPlaceOf)) return columns.filter((c) => !own(c));
  return columns.map((c) => (own(c) ? { ...c, column: record.inPlaceOf } : c));
}

// The list's columns as the build restates them: every one it has, in order, with the swaps their
// facts dropped undone, and each missing one made.
export function placedColumns(
  pack: string,
  list: ColumnList,
  facts: readonly ListColumnFact[],
  dropped: readonly ListColumnRecord[],
): readonly ListColumn[] {
  let columns: readonly ListColumn[] = [...list.columns].sort((a, b) => a.position - b.position);
  for (const record of dropped) columns = undone(columns, record, recordedColumnId(pack, record));
  for (const fact of facts) {
    const sysId = listColumnId(pack, fact);
    if (listColumnStatus(fact, { sysId: list.sysId, columns }, sysId) !== "missing") continue;
    columns = columns.map((c) =>
      c.column === fact.inPlaceOf ? { ...c, sysId, column: fact.column, totals: [] } : c,
    );
  }
  return columns;
}

const viewOf = ({ view, viewId }: ColumnList) =>
  viewId === view
    ? quote(view)
    : `Now.ref('sys_ui_view', ${quote(viewId)}, { name: ${quote(view)} })`;

// The generated Fluent for one list: the list by its keys and every column it will have. The
// columns name the list by reference: once its keys are generated, the SDK builds it by the id it
// had then, and the instance has another each time a person saves the list's layout.
export function columnListSource(
  list: ColumnList & { readonly sysId: string },
  columns: readonly ListColumn[],
): string {
  const rows = columns.flatMap((column, position) => {
    const totals = column.totals.map((total) => `, ${total}: true`).join("");
    const data = `{ list_id: list, element: ${quote(column.column)}, position: ${position}${totals} }`;
    return fluentRecord(column.sysId, "sys_ui_list_element", data);
  });
  const [head, ...record] = fluentRecord(
    list.sysId,
    "sys_ui_list",
    `{ name: ${quote(list.table)}, view: ${viewOf(list)}, sys_domain: 'global' }`,
  );
  return [
    `// Generated by snagentic accelerator install: the list of ${list.table}, ${list.view}, as the instance holds it, with the columns the modules swap (ADR-0042 list_column): do not edit.`,
    FLUENT_HEADER,
    "",
    `const list = ${head}`,
    ...record,
    ...rows,
  ].join("\n");
}
