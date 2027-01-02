import { factStatuses } from "../../layouts/application/fact-statuses";
import {
  type EnsureFact,
  ensureEntryId,
  isFormFieldFact,
  isListColumnFact,
  isListFact,
} from "../../layouts/domain/ensure";
import { listColumnId } from "../../layouts/domain/ensure-column";
import { formFieldId } from "../../layouts/domain/ensure-form";
import type { LayoutReader } from "../../layouts/ports";
import type { BuiltRecord, OnForms } from "../domain/planned-changes";

function ownId(pack: string, fact: EnsureFact): string {
  if (isListFact(fact)) return ensureEntryId(pack, fact);
  return isFormFieldFact(fact) ? formFieldId(pack, fact) : listColumnId(pack, fact);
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
  return {
    fields: missing.filter(isFormFieldFact).length,
    lists: missing.filter(isListFact).length,
    columns: facts.filter(isListColumnFact).map((fact) => ({ fact, status: statusOf(fact) })),
  };
}
