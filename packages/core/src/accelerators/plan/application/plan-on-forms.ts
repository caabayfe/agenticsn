import { factStatuses } from "../../layouts/application/fact-statuses";
import {
  type EnsureFact,
  ensureEntryId,
  isFormFieldFact,
  isListColumnFact,
  isListFact,
} from "../../layouts/domain/ensure";
import {
  type ColumnList,
  droppedSwaps,
  type ListColumnFact,
  type ListColumnRecord,
  listColumnId,
  listColumnStatus,
  placedColumns,
  recordedColumnId,
} from "../../layouts/domain/ensure-column";
import { formFieldId } from "../../layouts/domain/ensure-form";
import type { LayoutReader, ListTarget } from "../../layouts/ports";
import type { BuiltRecord, OnForms } from "../domain/planned-changes";

function ownId(pack: string, fact: EnsureFact): string {
  if (isListFact(fact)) return ensureEntryId(pack, fact);
  return isFormFieldFact(fact) ? formFieldId(pack, fact) : listColumnId(pack, fact);
}

const targetKey = ({ table, view }: ListTarget) => `${table}\u0000${view}`;

const shows = (list: ColumnList | undefined, column: string, sysId?: string) =>
  list?.columns.some((c) => c.column === column && (sysId === undefined || c.sysId === sysId)) ??
  false;

// How each swap leaves its list (ADR-0042), worked out as the install does it: first the swaps
// this version drops are undone, then the others are made. Every list is read, also for a swap an
// earlier install made: the client may have put the other column back since, or taken both off.
// Where nobody can look, `held` says which swaps an earlier install made.
async function plannedColumns(
  reader: LayoutReader | undefined,
  pack: string,
  swaps: {
    readonly facts: readonly ListColumnFact[];
    readonly dropped: readonly ListColumnRecord[];
  },
  held: (fact: ListColumnFact) => boolean,
  signal: AbortSignal,
): Promise<OnForms["columns"]> {
  const targets = [...swaps.facts, ...swaps.dropped];
  const wanted = [...new Map(targets.map((target) => [targetKey(target), target])).values()];
  const read = wanted.length === 0 ? [] : await reader?.columnLists(wanted, signal);
  const lists = new Map((read ?? []).map((list) => [targetKey(list), list]));
  const leaving = swaps.dropped.filter((record) =>
    shows(lists.get(targetKey(record)), record.column, recordedColumnId(pack, record)),
  );
  // Where a new swap takes the place of a dropped one, the column that goes is the dropped one's.
  const replaced = new Set<ListColumnRecord>();
  const made = swaps.facts.map((fact): OnForms["columns"][number] => {
    if (reader === undefined) return { fact, status: held(fact) ? "ours" : "missing" };
    const list = lists.get(targetKey(fact));
    if (list === undefined) return { fact, status: "absent" };
    const here = leaving.filter((record) => targetKey(record) === targetKey(fact));
    const columns = placedColumns(pack, list, [], here);
    const own = listColumnId(pack, fact);
    const status = listColumnStatus(fact, { sysId: list.sysId, columns }, own);
    const goes = here.find((record) => record.inPlaceOf === fact.inPlaceOf);
    if (status !== "missing" || goes === undefined || shows(list, fact.inPlaceOf))
      return { fact, status };
    replaced.add(goes);
    return { fact: { ...fact, inPlaceOf: goes.column }, status };
  });
  const back = leaving.filter((record) => !replaced.has(record));
  return [
    ...made,
    ...back.map(({ module: capability, sysId: _, ...swap }) => ({
      fact: {
        ...swap,
        capability,
        kind: "list_column" as const,
        note: "this version no longer changes it",
      },
      status: "put-back" as const,
    })),
  ];
}

// What the version puts on ServiceNow's forms and lists (ADR-0095). What an earlier install put
// there is in the build. The forms are read only for the rest of a module that is already
// installed: somebody else has that field there, or this version brings it. Reading all of them
// takes a second each. The lists whose columns it changes are always read, as there are few of them.
export async function plannedOnForms(
  reader: LayoutReader | undefined,
  facts: readonly EnsureFact[],
  there: {
    readonly pack: string;
    readonly installed: readonly string[];
    readonly built: readonly BuiltRecord[];
    // The swaps its earlier installs made for these modules.
    readonly swaps: readonly ListColumnRecord[];
  },
  signal: AbortSignal,
): Promise<OnForms> {
  const built = new Set(
    there.built
      .filter(({ change }) => change !== "new")
      .flatMap(({ unit }) => [unit.head, ...unit.children])
      .map((record) => record.sysId),
  );
  const held = (fact: EnsureFact) => built.has(ownId(there.pack, fact));
  const unread = (fact: EnsureFact) => held(fact) || !there.installed.includes(fact.capability);
  const unsure = facts.filter((fact) => !isListColumnFact(fact) && !unread(fact));
  const read = reader === undefined ? [] : await factStatuses(reader, there.pack, unsure, signal);
  const found = new Map(read.map(({ fact, status }) => [fact, status]));
  const statusOf = (fact: EnsureFact) =>
    held(fact) ? ("ours" as const) : (found.get(fact) ?? ("missing" as const));
  const missing = facts.filter((fact) => statusOf(fact) === "missing");
  const swaps = facts.filter(isListColumnFact);
  const dropped = droppedSwaps(there.pack, there.swaps, swaps);
  return {
    fields: missing.filter(isFormFieldFact).length,
    lists: missing.filter(isListFact).length,
    columns: await plannedColumns(reader, there.pack, { facts: swaps, dropped }, held, signal),
  };
}
