import {
  type EnsureFact,
  ensureEntryId,
  type FactStatus,
  factStatus,
  isFormFieldFact,
  isListFact,
} from "../domain/ensure";
import { formFieldId, formFieldStatus } from "../domain/ensure-form";
import type { LayoutReader } from "../ports";

// How each fact stands on the instance now (ADR-0042): the related lists first, then the fields.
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
  ];
}
