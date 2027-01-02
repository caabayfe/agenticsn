import { factStatuses } from "../../layouts/application/fact-statuses";
import {
  type EnsureFact,
  ensureEntryId,
  isFormFieldFact,
  isListColumnFact,
  isListFact,
} from "../../layouts/domain/ensure";
import {
  droppedSwaps,
  type ListColumnFact,
  type ListColumnRecord,
  listColumnId,
  listColumnStatus,
} from "../../layouts/domain/ensure-column";
import { formFieldId } from "../../layouts/domain/ensure-form";
import type { LayoutReader } from "../../layouts/ports";
import type { BuiltRecord, OnForms } from "../domain/planned-changes";

function ownId(pack: string, fact: EnsureFact): string {
  if (isListFact(fact)) return ensureEntryId(pack, fact);
  return isFormFieldFact(fact) ? formFieldId(pack, fact) : listColumnId(pack, fact);
}

// The recorded swaps this version drops, where the list still shows ours.
async function putBack(
  reader: LayoutReader | undefined,
  pack: string,
  swaps: readonly ListColumnRecord[],
  signal: AbortSignal,
): Promise<OnForms["columns"]> {
  const facts = swaps.map(
    ({ module: capability, sysId: _, ...swap }): ListColumnFact => ({
      ...swap,
      capability,
      kind: "list_column",
      note: "this version no longer changes it",
    }),
  );
  if (reader === undefined) return [];
  const columns = await reader.columnLists(facts, signal);
  return facts.flatMap((fact, i) => {
    const own = listColumnId(pack, fact);
    const list = columns[i];
    const ours = list !== undefined && listColumnStatus(fact, list, own) === "ours";
    return ours ? [{ fact, status: "put-back" as const }] : [];
  });
}

// What the version puts on ServiceNow's forms and lists (ADR-0095). What an earlier install put
// there is in the build. The forms are read only for the rest of a module that is already
// installed: somebody else has that field there, or this version brings it. Reading all of them
// takes a second each. The lists are read for a new module too, as there are few of them: the plan
// says where a column has no place.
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
  const unread = (fact: EnsureFact) =>
    held(fact) || (!isListColumnFact(fact) && !there.installed.includes(fact.capability));
  const unsure = facts.filter((fact) => !unread(fact));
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
    columns: [
      ...swaps.map((fact) => ({ fact, status: statusOf(fact) })),
      ...(dropped.length === 0 ? [] : await putBack(reader, there.pack, dropped, signal)),
    ],
  };
}
