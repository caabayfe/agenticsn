import {
  type EnsureFact,
  ensureEntryId,
  type FactStatus,
  factStatus,
  isFormFieldFact,
  isListColumnFact,
  isListFact,
} from "../domain/ensure";
import { listColumnId, listColumnStatus } from "../domain/ensure-column";
import { formFieldId, formFieldStatus } from "../domain/ensure-form";
import type { LayoutReader } from "../ports";

// How each fact stands on the instance now (ADR-0042): the related lists first, then the
// fields, then the columns.
export async function factStatuses(
  reader: LayoutReader,
  pack: string,
  facts: readonly EnsureFact[],
  signal: AbortSignal,
): Promise<readonly { readonly fact: EnsureFact; readonly status: FactStatus }[]> {
  const lists = facts.filter(isListFact);
  const fields = facts.filter(isFormFieldFact);
  const layouts = lists.length === 0 ? [] : await reader.layouts(lists, signal);
  const sections = fields.length === 0 ? [] : await reader.sections(fields, signal);
  const swaps = facts.filter(isListColumnFact);
  const columnLists = swaps.length === 0 ? [] : await reader.columnLists(swaps, signal);
  return [
    ...lists.map((fact, i) => {
      const state = layouts[i];
      const own = ensureEntryId(pack, fact);
      return { fact, status: state === undefined ? "absent" : factStatus(fact, state, own) };
    }),
    ...fields.map((fact, i) => {
      const state = sections[i];
      const own = formFieldId(pack, fact);
      return { fact, status: state === undefined ? "absent" : formFieldStatus(fact, state, own) };
    }),
    ...swaps.map((fact, i) => {
      const list = columnLists[i];
      const own = listColumnId(pack, fact);
      return { fact, status: list === undefined ? "absent" : listColumnStatus(fact, list, own) };
    }),
  ];
}
