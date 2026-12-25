import { type Fields, fieldsOf, trimmedText } from "../../../kernel/untyped";
import type { Capability, ModuleSetting } from "./manifest-types";

// A module's `settings` (ADR-0064): the ServiceNow settings it needs that name one record, each
// found by a business key, or hold a plain value (ADR-0067), set by the install. Pure: the
// manifest comes parsed.

const PROPERTY = /^[A-Za-z0-9_.-]+$/;
const NAME = /^[a-z0-9_]+$/;
// The sys_ids ServiceNow ships: 32 lowercase hexadecimal characters.
const SYS_ID = /^[0-9a-f]{32}$/;

// A setting with neither table nor by holds a plain value (ADR-0067).
const holdsValue = (entry: Fields) => entry["table"] === undefined && entry["by"] === undefined;

// What a module's own property cannot say (ADR-0085): its source already does.
const SAID_BY_SOURCE = ["table", "by", "default", "shipped"];

function ownProblem(entry: Fields): string | null {
  if (entry["own"] === undefined) return null;
  if (entry["own"] !== true) return "own is true, or left out";
  return SAID_BY_SOURCE.some((key) => entry[key] !== undefined)
    ? "is the module's own: its source holds the value, so it takes no table, by, default or shipped"
    : null;
}

// The first missing or malformed key of an entry, or null when it is whole.
function missing(entry: Fields): string | null {
  if (!PROPERTY.test(trimmedText(entry["property"])))
    return "property, the system property it sets";
  if (!holdsValue(entry)) {
    if (!NAME.test(trimmedText(entry["table"]))) return "table, the table of the record it names";
    if (!NAME.test(trimmedText(entry["by"]))) return "by, the field that finds that record";
  }
  if (trimmedText(entry["note"]) === "") return "note, what the setting does";
  return null;
}

function setting(entry: Fields, say: (problem: string) => void): ModuleSetting | null {
  const lacking = missing(entry);
  if (lacking !== null) {
    say(`needs ${lacking}`);
    return null;
  }
  const wrong = ownProblem(entry);
  if (wrong !== null) {
    say(wrong);
    return null;
  }
  const declared = entry["shipped"] ?? [];
  const shipped = Array.isArray(declared) ? declared.map(trimmedText) : [];
  const value = holdsValue(entry);
  if (!Array.isArray(declared) || (!value && shipped.some((id) => !SYS_ID.test(id)))) {
    say("shipped is a list of sys_ids (32 lowercase hexadecimal characters)");
    return null;
  }
  const fallback = trimmedText(entry["default"]);
  // The record is looked up with an encoded query, which a caret would split.
  if (fallback.includes("^")) {
    say("default cannot hold ^");
    return null;
  }
  return {
    property: trimmedText(entry["property"]),
    ...(value ? {} : { table: trimmedText(entry["table"]), by: trimmedText(entry["by"]) }),
    ...(fallback === "" ? {} : { default: fallback }),
    shipped,
    ...(entry["own"] === true ? { own: true as const } : {}),
    note: trimmedText(entry["note"]),
  };
}

// A module's settings, each well formed; absent when it names none.
export function settingsOf(
  fields: Fields,
  say: (problem: string) => void,
): { settings?: readonly ModuleSetting[] } {
  const declared = fields["settings"];
  if (declared === undefined || declared === null) return {};
  if (!Array.isArray(declared)) {
    say("settings is a list of { property, table, by, default, shipped, own, note }");
    return {};
  }
  const settings: ModuleSetting[] = [];
  declared.forEach((value, i) => {
    const entry = fieldsOf(value) ?? {};
    const parsed = setting(entry, (problem) => say(`setting ${i + 1} ${problem}`));
    if (parsed !== null) settings.push(parsed);
  });
  return settings.length === 0 ? {} : { settings };
}

// A property one pack names twice: two modules would set it to different records.
export function repeatedSettings(capabilities: readonly Capability[]): string[] {
  const first = new Map<string, string>();
  const problems: string[] = [];
  for (const module of capabilities) {
    for (const { property } of module.settings ?? []) {
      const named = first.get(property);
      if (named === undefined) first.set(property, module.id);
      else if (named === module.id)
        problems.push(`module ${module.id}: names setting ${property} twice`);
      else problems.push(`module ${module.id}: setting ${property} is named by ${named} too`);
    }
  }
  return problems;
}
