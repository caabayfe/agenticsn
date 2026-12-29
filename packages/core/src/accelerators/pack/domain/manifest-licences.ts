import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import type { Manifest } from "./manifest-types";

// accelerator.yaml's `licences`: id to label (ADR-0059), or to its long form, { label, includes },
// for a subscription that holds others (ADR-0089). Pure.

const KEYS: readonly string[] = ["label", "includes"];

interface Licence {
  readonly label: string;
  readonly includes: readonly string[];
}

function described(
  fields: Fields,
  known: ReadonlySet<string>,
  say: (problem: string) => void,
): Licence {
  for (const key of Object.keys(fields)) {
    if (!KEYS.includes(key)) say(`${key} is not one of ${KEYS.join(", ")}`);
  }
  const label = trimmedText(fields["label"]);
  if (label === "") say("needs a label, the subscription a person reads");
  const { includes = [] } = fields;
  if (!Array.isArray(includes)) {
    say("includes is a list of the pack's licences");
    return { label, includes: [] };
  }
  const ids = includes.map(trimmedText);
  for (const id of ids.filter((i) => !known.has(i))) {
    say(`includes ${id}, which is not one of the pack's licences`);
  }
  return { label, includes: ids };
}

export function licencesFrom(
  value: unknown,
  say: (problem: string) => void,
): Pick<Manifest, "licences" | "licenceIncludes"> {
  const listed = Object.entries(fieldsOf(value) ?? {});
  const known = new Set(listed.map(([id]) => id));
  const read = listed.map(([id, named]): readonly [string, Licence] => {
    const fields = fieldsOf(named);
    return [
      id,
      fields === null
        ? { label: trimmedText(named), includes: [] }
        : described(fields, known, (problem) => say(`licence ${id}: ${problem}`)),
    ];
  });
  return {
    licences: Object.fromEntries(read.map(([id, { label }]) => [id, label])),
    licenceIncludes: Object.fromEntries(
      read.filter(([, l]) => l.includes.length > 0).map(([id, l]) => [id, l.includes]),
    ),
  };
}
