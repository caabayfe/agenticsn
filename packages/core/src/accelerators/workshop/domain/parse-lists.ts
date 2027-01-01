import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import { choices, entries, known, needed, numbers, optional, type Say, texts } from "./parse-parts";
import { parseWrites } from "./parse-writes";
import type { ListColumn, WorkshopList } from "./workshop";

const isShape = (text: string): text is "date" | "email" | "hours" =>
  ["date", "email", "hours"].includes(text);

function columnOf(fields: Fields, say: Say): ListColumn {
  known(fields, ["label", "example", "required", "answers", "in", "is", "days"], say);
  const shape = trimmedText(fields["is"]);
  if (shape !== "" && !isShape(shape)) say("is is date, email or hours");
  return {
    label: needed(fields, "label", say),
    example: optional(fields, "example"),
    required: fields["required"] === true,
    answers: choices(fields, "answers", say),
    in: optional(fields, "in"),
    is: isShape(shape) ? shape : null,
    days: numbers(fields, "days", say),
  };
}

function replacesOf(value: unknown, say: Say): WorkshopList["replaces"] {
  if (value === undefined) return null;
  const fields = fieldsOf(value) ?? {};
  known(fields, ["file", "where"], say);
  return { file: needed(fields, "file", say), where: choices(fields, "where", say) ?? {} };
}

export const parseLists = (value: unknown, all: Say): readonly WorkshopList[] =>
  entries(value).map((fields) => {
    const name = needed(fields, "name", all);
    const say: Say = (problem) => all(`list ${name}: ${problem}`);
    // existing: read from an older pack and not used; what is there is looked up (ADR-0092).
    known(fields, ["name", "say", "existing", "key", "replaces", "columns", "writes"], say);
    const columns = entries(fields["columns"]).map((column) => columnOf(column, say));
    if (columns.length === 0) say("needs columns");
    const key = texts(fields["key"]);
    return {
      name,
      say: needed(fields, "say", say),
      key: key.length > 0 ? key : columns.slice(0, 1).map((c) => c.label),
      replaces: replacesOf(fields["replaces"], say),
      columns,
      writes: parseWrites(fields["writes"], say),
    };
  });
