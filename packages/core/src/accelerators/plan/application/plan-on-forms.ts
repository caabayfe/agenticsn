import { factStatuses } from "../../layouts/application/fact-statuses";
import { type EnsureFact, ensureEntryId, isListFact } from "../../layouts/domain/ensure";
import { formFieldId } from "../../layouts/domain/ensure-form";
import type { LayoutReader } from "../../layouts/ports";
import type { BuiltRecord, FormCounts } from "../domain/planned-changes";

const ownId = (pack: string, fact: EnsureFact) =>
  isListFact(fact) ? ensureEntryId(pack, fact) : formFieldId(pack, fact);

// What the version puts on ServiceNow's forms that is not there yet (ADR-0095). What an earlier
// install put there is in the build. The forms are read only for the rest of a module that is
// already installed: somebody else has that field there, or this version brings it. Reading all of
// them takes a second each.
export async function plannedOnForms(
  reader: LayoutReader | undefined,
  facts: readonly EnsureFact[],
  there: {
    readonly pack: string;
    readonly installed: readonly string[];
    readonly built: readonly BuiltRecord[];
  },
  signal: AbortSignal,
): Promise<FormCounts> {
  const held = new Set(
    there.built
      .filter(({ change }) => change !== "new")
      .flatMap(({ unit }) => [unit.head, ...unit.children])
      .map((record) => record.sysId),
  );
  const rest = facts.filter((fact) => !held.has(ownId(there.pack, fact)));
  const unsure = rest.filter((fact) => there.installed.includes(fact.capability));
  const found =
    reader === undefined
      ? unsure.map((fact) => ({ fact, status: "missing" }))
      : await factStatuses(reader, there.pack, unsure, signal);
  const missing = [
    ...rest.filter((fact) => !there.installed.includes(fact.capability)),
    ...found.filter(({ status }) => status === "missing").map(({ fact }) => fact),
  ];
  const lists = missing.filter(isListFact).length;
  return { fields: missing.length - lists, lists };
}
