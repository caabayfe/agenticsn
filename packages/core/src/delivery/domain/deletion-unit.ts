import { escapeXml, escapeXmlAttribute } from "../../kernel/xml-text";
import type { BuiltUnit, Fields } from "../../metadata/domain/unit";

// The deletion of a record whose definition an accelerator's new version no longer has
// (ADR-0095). Nobody writes a Now.del for it, so snagentic writes the update the SDK builds for
// one: the record's sys_id, scope and update name, and its keys where the platform names it by
// them. Pure.

interface DeletedRecord {
  readonly updateName: string;
  readonly table: string;
  readonly scope: string;
  readonly scopeId: string;
  // The fields the platform names the record by, where it does not by its sys_id.
  readonly keys?: readonly string[];
}

// `held`: the record as the instance holds it.
export function deletionOf(
  record: DeletedRecord,
  held: Fields,
): { readonly unit: BuiltUnit; readonly xml: string } {
  const { table, updateName, scope, scopeId } = record;
  const sysId = held["sys_id"] ?? "";
  const keys = (record.keys ?? [])
    .filter((field) => !field.startsWith("sys_"))
    .map((field) => [field, held[field] ?? ""] as const)
    .filter(([, value]) => value !== "");
  const fields = {
    sys_id: sysId,
    sys_scope: scopeId,
    sys_update_name: updateName,
    ...Object.fromEntries(keys),
  };
  const lines = Object.entries(fields).map(([field, value]) => {
    const shown = field === "sys_scope" ? ` display_value="${escapeXmlAttribute(scope)}"` : "";
    return `    <${field}${shown}>${escapeXml(value)}</${field}>`;
  });
  const xml = [
    '<?xml version="1.0"?>',
    `<record_update table="${table}">`,
    `  <${table} action="DELETE" apply_defaults="true">`,
    ...lines,
    `  </${table}>`,
    "</record_update>",
    "",
  ].join("\n");
  const head = { table, sysId, action: "DELETE" as const, fields, referenceNames: {} };
  const file = `${updateName.replaceAll("/", "_")}.xml`;
  return { unit: { updateName, file, head, children: [] }, xml };
}
