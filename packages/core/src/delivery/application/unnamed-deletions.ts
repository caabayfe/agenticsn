import { unitSpec } from "../../authoring/index";
import { type BuiltUnit, type Fields, isDeletion } from "../../metadata/domain/unit";
import { recordOf, type UnitProblem } from "../domain/unit-plan";

// A Now.del by sys_id of a record the platform names by its keys (a list layout, a dictionary
// entry). SDK 4.14.3 names such a deletion from keys a sys_id does not carry (sys_ui_list__), so
// a second one in the project writes the same file and only the last is built, and the instance
// captures the one that loads under yet another name (sys_ui_list_null_null, pdi15 2026-12-08).
export function isUnnamedDeletion(unit: BuiltUnit): boolean {
  return (
    isDeletion(unit) &&
    unitSpec(unit.head.table).coalesce !== undefined &&
    recordOf(unit.updateName) === null &&
    Object.keys(unit.head.fields).every((field) => field.startsWith("sys_"))
  );
}

const quoted = (value: string) => `'${value.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;

// The Now.del by keys of a related list's layout in the default view, as the instance holds it:
// built from these keys, the deletion keeps the record's sys_id (generated/keys.ts maps them)
// and takes the platform's update name (SDK 4.14.3, checked 2026-12-08).
function keyedLine(table: string, copy: Fields): string | null {
  const { name = "", parent = "", relationship = "", view = "" } = copy;
  if (table !== "sys_ui_list" || name === "" || parent === "" || relationship === "") return null;
  if (view !== "") return null;
  const domain = copy["sys_domain"] || "global";
  return `Now.del('sys_ui_list', { name: ${quoted(name)}, parent: ${quoted(parent)}, relationship: ${quoted(relationship)}, view: Now.ref('sys_ui_view', 'Default view', { name: 'NULL' }), sys_domain: ${quoted(domain)}, element: 'NULL' })`;
}

export function unnamedDeletionProblem(
  unit: BuiltUnit,
  copy: Fields,
  project: string,
): UnitProblem {
  const { table, sysId } = unit.head;
  const line = keyedLine(table, copy);
  const instead =
    line === null ? "Delete it by its keys, as generated/keys.ts records them" : `Use ${line}`;
  return {
    project,
    updateName: unit.updateName,
    kind: "build",
    reason: `Now.del('${table}', '${sysId}') deletes by sys_id a record the SDK names by its keys: it builds it as ${unit.updateName}, where another such Now.del overwrites it, and the update set records it under another name. ${instead}`,
  };
}
