import { fieldsOf, trimmedText } from "../../../kernel/untyped";
import { entries, known, needed, optional, type Say, texts } from "./parse-parts";
import { type CellSource, CONVERSIONS, type Conversion, type Write } from "./workshop";

const isConversion = (text: string): text is Conversion => CONVERSIONS.some((c) => c === text);

function cellOf(column: string, value: unknown, say: Say): string | CellSource {
  if (typeof value === "string") return value.trim();
  const fields = fieldsOf(value) ?? {};
  known(fields, ["from", "as", "by"], say);
  const as = trimmedText(fields["as"]);
  if (as !== "" && !isConversion(as)) say(`${column}: as is ${CONVERSIONS.join(", ")}`);
  return {
    from: needed(fields, "from", (problem) => say(`${column} ${problem}`)),
    as: isConversion(as) ? as : null,
    by: optional(fields, "by"),
  };
}

// The rows of the data files an answer or a list gives.
export const parseWrites = (value: unknown, say: Say): readonly Write[] =>
  entries(value).map((fields) => {
    known(fields, ["file", "when", "notExisting", "columns"], say);
    const columns = Object.entries(fieldsOf(fields["columns"]) ?? {});
    return {
      file: needed(fields, "file", say),
      when: optional(fields, "when"),
      notExisting: texts(fields["notExisting"]),
      columns: Object.fromEntries(columns.map(([name, cell]) => [name, cellOf(name, cell, say)])),
    };
  });
