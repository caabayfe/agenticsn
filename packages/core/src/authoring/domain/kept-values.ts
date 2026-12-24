import { DEFAULT_REDACTION, propertyValueVerdict } from "../../metadata/domain/redaction";
import type { BuiltUnit } from "../../metadata/domain/unit";

// A redacted property value a refresh leaves as source holds it (ADR-0063 item 2).
export interface KeptValue {
  readonly updateName: string;
  // The property's name, which places it in the Fluent source.
  readonly property: string;
  // The value source held when it last agreed with the instance.
  readonly value: string;
}

// The string (or private, or secret-named) property values a refresh would take from the instance
// but a pull redacts: source keeps its own, so the instance's never reaches the workspace, and the
// next plan loads the source's. Only a property source already held; a new one is still refused.
export function keptValues(before: readonly BuiltUnit[], after: readonly BuiltUnit[]): KeptValue[] {
  const held = new Map(before.map((unit) => [unit.updateName, unit]));
  return after.flatMap((unit) => {
    const earlier = held.get(unit.updateName);
    const fields = unit.head.fields;
    if (unit.head.table !== "sys_properties" || earlier === undefined) return [];
    if ((fields["value"] ?? "") === "") return [];
    if (propertyValueVerdict(fields, DEFAULT_REDACTION) === "kept") return [];
    return [
      {
        updateName: unit.updateName,
        property: fields["name"] ?? "",
        value: earlier.head.fields["value"] ?? "",
      },
    ];
  });
}
