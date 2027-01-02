import {
  type ColumnList,
  columnListSource,
  type ListColumnFact,
  type ListColumnRecord,
  listColumnId,
  listColumnStatus,
  placedColumns,
  recordedColumnId,
} from "../../layouts/domain/ensure-column";
import {
  columnsFilePath,
  formRecordOf,
  formRecordText,
  listRecordOf,
} from "../../layouts/domain/ensure-form-record";
import type { ListTarget } from "../../layouts/ports";
import type { InstallSteps } from "../ports";
import type { FormDelivery } from "./ensure-forms";
import { type Restated, type RestateSteps, restateLayouts } from "./restate-layout";

// list_column facts at install time (ADR-0042): each list read live when its module is delivered
// and restated whole with the modules' columns swapped in. A list that shows the new column
// already, or no longer shows the old one, is left as it is. A swap the module dropped is undone:
// the record names each one, and what it replaced.

type ColumnSteps = RestateSteps & Pick<InstallSteps, "columnLists">;

type HeldList = ColumnList & { readonly sysId: string };

const targetKey = ({ table, view }: ListTarget) => `${table}\u0000${view}`;

// One list with the modules' swaps made and the dropped ones undone; null where nothing of theirs
// is on it or goes off it. A list is restated while it shows a column of ours, so its source never
// stays behind what the client changed since.
function restatedList(
  pack: string,
  list: HeldList,
  facts: readonly ListColumnFact[],
  recorded: readonly ListColumnRecord[],
) {
  const named = new Set(facts.map((fact) => listColumnId(pack, fact)));
  const dropped = recorded.filter((record) => {
    const id = recordedColumnId(pack, record);
    return !named.has(id) && list.columns.some((c) => c.sysId === id && c.column === record.column);
  });
  const columns = placedColumns(pack, list, facts, dropped);
  const ours = facts.filter(
    (fact) =>
      listColumnStatus(fact, { sysId: list.sysId, columns }, listColumnId(pack, fact)) === "ours",
  );
  if (ours.length + dropped.length === 0) return null;
  return {
    list,
    text: columnListSource(list, columns),
    records: ours.map(({ capability: module, table, view, column, inPlaceOf }) => ({
      module,
      sysId: list.sysId,
      table,
      view,
      column,
      inPlaceOf,
    })),
  };
}

export async function ensureColumns(
  deps: { readonly steps: ColumnSteps },
  pack: string,
  facts: readonly ListColumnFact[],
  delivery: FormDelivery,
  signal: AbortSignal,
): Promise<Restated> {
  const before = await deps.steps.readFile(delivery.record);
  const recorded = listRecordOf(before);
  const ours = recorded.filter((r) => delivery.modules.includes(r.module));
  if (facts.length + ours.length === 0) return { adoptions: [], written: [] };
  const targets = [...new Map([...facts, ...ours].map((t) => [targetKey(t), t])).values()];
  const lists = await deps.steps.columnLists(targets, signal);
  const restated = lists.flatMap((list) => {
    if (list.sysId === null) return [];
    const here = (t: ListTarget) => targetKey(t) === targetKey(list);
    const held = { ...list, sysId: list.sysId };
    const change = restatedList(pack, held, facts.filter(here), ours.filter(here));
    return change === null ? [] : [change];
  });
  const sections = formRecordOf(before);
  const others = recorded.filter((r) => !ours.includes(r));
  return restateLayouts(
    deps.steps,
    restated.map(({ list, text }) => ({
      table: "sys_ui_list",
      sysId: list.sysId,
      scope: list.scope,
      path: (project) => columnsFilePath(project, list.sysId),
      text,
      note: `list of ${list.table}, ${list.view}`,
    })),
    {
      path: delivery.record,
      before: before ?? formRecordText([], []),
      after: formRecordText(sections, [...others, ...restated.flatMap((r) => r.records)]),
    },
    "chore(snagentic): the lists the accelerator changes a column of",
  );
}
