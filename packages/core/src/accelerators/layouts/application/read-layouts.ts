import type { InstanceReader } from "../../../connection/index";
import { TableName } from "../../../kernel/table-name";
import { KeysetPager } from "../../../sync/index";
import type { ListFact, ListState } from "../domain/ensure";
import { viewId } from "./view-id";

// One fact's layout: the table's related-list container for the view, in the global domain, and
// its entries (read through the keyset pager, ADR-0016).
async function layoutOf(
  reader: InstanceReader,
  fact: ListFact,
  signal: AbortSignal,
): Promise<ListState> {
  const view = await viewId(reader, fact.view, signal);
  const none = { container: null, view: view ?? fact.view, entries: [] };
  if (view === null) return none;
  const lists = await reader.query(
    {
      table: TableName.parse("sys_ui_related_list"),
      query: `name=${fact.table}^view=${view}^sys_domain=global`,
      fields: ["sys_id"],
      limit: 1,
    },
    signal,
  );
  const container = lists[0]?.["sys_id"];
  if (container === undefined) return none;
  const entries: { sysId: string; relatedList: string; position: number }[] = [];
  const listing = {
    kind: "snapshot" as const,
    table: TableName.parse("sys_ui_related_list_entry"),
    base: `list_id=${container}`,
    fields: ["sys_id", "related_list", "position"],
  };
  for await (const row of new KeysetPager(reader).rows(listing, signal)) {
    entries.push({
      sysId: row["sys_id"] ?? "",
      relatedList: row["related_list"] ?? "",
      position: Number(row["position"] ?? 0),
    });
  }
  return { container, view, entries };
}

// The layouts the facts name, one per fact in order.
export async function readLayouts(
  reader: InstanceReader,
  facts: readonly ListFact[],
  signal: AbortSignal,
): Promise<ListState[]> {
  const states: ListState[] = [];
  for (const fact of facts) states.push(await layoutOf(reader, fact, signal));
  return states;
}
