import { describe, expect, it } from "bun:test";
import { capturedContentAgrees } from "@snagentic/core";
import { flowUnit } from "./flow-fixture";

// A Look Up Records step's sort input, as SDK 4.14.3 builds it and as pdi15 captured the
// published subflow 'ACC problem: did the fix hold' (2026-12-08): publication replaces the
// duplicated value with the label of the parameter's choice for that value.
const CHOICES = [
  { label: "a to z", value: "sort_asc", order: 0 },
  { label: "z to a", value: "sort_desc", order: 1 },
];
const built = {
  name: "sort_type",
  value: "sort_asc",
  displayValue: "sort_asc",
  scriptActive: false,
  parameter: { type: "choice" },
};
const captured = {
  ...built,
  displayValue: "a to z",
  parameter: { type: "choice", name: "sort_type", choices: CHOICES, defaultValue: "sort_asc" },
};

function agrees(wanted: Record<string, unknown>, held: Record<string, unknown>) {
  const flow = flowUnit("unused");
  const row = {
    table: "sys_hub_action_instance_v2",
    sysId: "action",
    action: "INSERT_OR_UPDATE" as const,
    fields: { sys_id: "action", flow: flow.head.sysId, values: JSON.stringify([wanted]) },
    referenceNames: {},
  };
  const unit = { ...flow, children: [row] };
  return capturedContentAgrees(unit, {
    ...unit,
    children: [{ ...row, fields: { ...row.fields, values: JSON.stringify([held]) } }],
  });
}

describe("choice inputs captured with their choice's label", () => {
  it("accepts the label of the chosen value's choice in place of the duplicated value", () => {
    expect(agrees(built, captured)).toBe(true);
  });
  it("refuses another value, another choice's label, an unlisted label or another type", () => {
    expect(agrees(built, { ...captured, value: "sort_desc" })).toBe(false);
    expect(agrees(built, { ...captured, displayValue: "z to a" })).toBe(false);
    expect(agrees(built, { ...captured, displayValue: "newest first" })).toBe(false);
    expect(agrees(built, { ...captured, scriptActive: true })).toBe(false);
    expect(
      agrees(built, { ...captured, parameter: { ...captured.parameter, type: "string" } }),
    ).toBe(false);
    expect(
      agrees(built, { ...captured, parameter: { ...captured.parameter, choices: "a to z" } }),
    ).toBe(false);
  });
  it("keeps an authored label that differs from the value as evidence", () => {
    expect(agrees({ ...built, displayValue: "Ascending" }, captured)).toBe(false);
  });
});
