import { escapeXml, escapeXmlAttribute } from "../../kernel/xml-text";
import type { BuiltUnit, Fields } from "../../metadata/domain/unit";

// The deletion of a record whose definition an accelerator's new version no longer has
// (ADR-0095). Nobody writes a Now.del for it, so snagentic writes the update the SDK builds for
// one: the record's sys_id, scope and update name, and its keys where the platform names it by
// them. It adds the record's name. Pure.

interface DeletedRecord {
  readonly updateName: string;
  readonly table: string;
  readonly scope: string;
  readonly scopeId: string;
  // The fields the platform names the record by, where it does not by its sys_id.
  readonly keys?: readonly string[];
}

// What an update's file has around the record's fields: the attributes of the record's element and
// of the update's, and the element between the two for a record the platform stores by what it lays
// out or lists.
interface Shape {
  readonly update?: string;
  readonly around?: string;
  readonly record: string;
}

const attribute = (name: string, value: string) => ` ${name}="${escapeXmlAttribute(value)}"`;
const attributes = (values: Readonly<Record<string, string>>) =>
  Object.entries(values)
    .map(([name, value]) => attribute(name, value))
    .join("");

const DELETE = { action: "DELETE" };
const APPLIED = { ...DELETE, apply_defaults: "true" };

// The platform reads the name of these from the attributes, not from the fields: without them a
// column goes and its update set says sys_dictionary_null_null, which deletes nothing where it is
// promoted to (pdi15, 2027-01-01). Each as the SDK writes its Now.del.
// A list's is the default view: no install deletes one in another (delete-removed.ts).
const SHAPES: Readonly<Record<string, (held: (field: string) => string) => Shape>> = {
  sys_dictionary: (held) => ({
    update: attribute("table", "sys_dictionary"),
    record: attributes({
      ...DELETE,
      element: held("element"),
      table: held("name"),
      apply_defaults: "true",
    }),
  }),
  sys_choice_set: (held) => ({
    around: `sys_choice_set${attributes({
      action: "INSERT_OR_UPDATE",
      field: held("element"),
      table: held("name"),
      version: "3",
      apply_defaults: "true",
    })}`,
    record: attributes(APPLIED),
  }),
  sys_ui_list: (held) => ({
    around: `sys_ui_list${attributes({
      table: held("name"),
      parent: held("parent"),
      relationship: held("relationship"),
      sys_domain: held("sys_domain"),
      view: "",
    })}`,
    record: attributes(APPLIED),
  }),
  sys_ui_related_list: (held) => ({
    around: `sys_ui_related${attributes({
      table: held("name"),
      view: "",
      sys_domain: held("sys_domain"),
      version: "2",
    })}`,
    record: attributes(APPLIED),
  }),
  sys_ui_section: (held) => ({
    update: attribute("table", "sys_ui_section"),
    around: `sys_ui_section${attributes({
      ...DELETE,
      section_id: held("sys_id"),
      table: held("name"),
    })}`,
    record: attributes(DELETE),
  }),
};

function shapeOf(table: string, row: Fields): Shape {
  const held = (field: string) => (row[field] === "NULL" ? "" : (row[field] ?? ""));
  return (
    SHAPES[table]?.(held) ?? { update: attribute("table", table), record: attributes(APPLIED) }
  );
}

// `held`: the record as the instance holds it.
export function deletionOf(
  record: DeletedRecord,
  held: Fields,
): { readonly unit: BuiltUnit; readonly xml: string } {
  const { table, updateName, scope, scopeId } = record;
  const sysId = held["sys_id"] ?? "";
  // An empty key says something too: a table's own label is the one with no field.
  const keys = (record.keys ?? []).map((field) => [field, held[field] ?? ""] as const);
  const fields = {
    sys_id: sysId,
    sys_scope: scopeId,
    sys_update_name: updateName,
    ...Object.fromEntries(keys),
  };
  const shape = shapeOf(table, held);
  // Its name too, as in the platform's own deletion: without a table's the instance fails the whole
  // load ("name" is null, pdi15, 2027-01-01). It does not find the record, so the unit has none.
  const name = held["name"] ?? "";
  const told = name === "" ? fields : { ...fields, name };
  const said = Object.entries(told).filter(([, value]) => value !== "");
  const lines = said.map(([field, value]) => {
    const shown = field === "sys_scope" ? attribute("display_value", scope) : "";
    return `    <${field}${shown}>${escapeXml(value)}</${field}>`;
  });
  const element = [`  <${table}${shape.record}>`, ...lines, `  </${table}>`];
  const closing = shape.around?.split(" ")[0];
  const body =
    shape.around === undefined ? element : [`  <${shape.around}>`, ...element, `  </${closing}>`];
  const xml = [
    '<?xml version="1.0"?>',
    `<record_update${shape.update ?? ""}>`,
    ...body,
    "</record_update>",
    "",
  ].join("\n");
  const head = { table, sysId, action: "DELETE" as const, fields, referenceNames: {} };
  const file = `${updateName.replaceAll("/", "_")}.xml`;
  return { unit: { updateName, file, head, children: [] }, xml };
}
