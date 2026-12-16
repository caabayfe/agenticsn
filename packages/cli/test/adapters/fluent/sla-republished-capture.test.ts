import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type BuiltUnit,
  capturedContentAgrees,
  capturedContentDifferences,
  publishedCapture,
} from "@snagentic/core";
import { builtUnitOf } from "../../../src/adapters/fluent/built-units";

// A flow with a native SLA Task trigger, loaded again over its published version (pdi15,
// 2026-12-14). The platform then keeps the native trigger's schema for the new snapshot's input
// instead of copying it, and the capture names that one native record once for each input that
// uses it: twice.
const root = join(
  import.meta.dir,
  "../../../../../tests/fixtures/p1-delivery/pdi15-sla-republished-2026-12-14",
);
const name = "sys_hub_flow_3ad20e12b1523d5738e3e890f3a625ff.xml";
const built = builtUnitOf(name, readFileSync(join(root, "built.xml"), "utf8"));
const actual = builtUnitOf(name, readFileSync(join(root, "capture.xml"), "utf8"));
const contract = JSON.parse(readFileSync(join(root, "native-contract.json"), "utf8"));
const agrees = (unit: BuiltUnit = actual, contracts = [contract]) =>
  capturedContentAgrees(built, unit, new Map(), contracts);
const schemas = actual.children.filter((row) => row.table === "sys_complex_object");

// The capture with the nth captured schema row changed.
const withSchema = (index: number, fields: Record<string, string>): BuiltUnit => ({
  ...actual,
  children: actual.children.map((row) =>
    row === schemas[index] ? { ...row, fields: { ...row.fields, ...fields } } : row,
  ),
});

describe("republished native SLA Task capture", () => {
  it("holds the native schema once for each input that uses it, and no copy of it", () => {
    expect(schemas.map((row) => row.sysId)).toEqual([
      contract.schemas[0].sys_id,
      contract.schemas[0].sys_id,
    ]);
  });

  it("verifies a flow loaded again over its published version", () => {
    expect(publishedCapture(actual)).toBe(true);
    expect(capturedContentDifferences(built, actual, new Map(), [contract])).toEqual([]);
    expect(agrees()).toBe(true);
  });

  it("refuses it without the instance's native definition", () => {
    expect(agrees(actual, [])).toBe(false);
    expect(agrees(actual, [{ ...contract, schemas: [] }])).toBe(false);
    expect(agrees(actual, [{ ...contract, definitionId: "other" }])).toBe(false);
  });

  it("refuses a native schema that differs from the instance's definition, in either capture of it", () => {
    for (const index of [0, 1])
      for (const patch of [
        { serialized_content: "{}" },
        { namespace: "Other" },
        { scope_name: "x_other" },
      ])
        expect(agrees(withSchema(index, patch))).toBe(false);
  });

  it("refuses two different records under the native schema's name", () => {
    expect(
      agrees({
        ...actual,
        children: actual.children.map((row) =>
          row === schemas[1] ? { ...row, sysId: "f".repeat(32) } : row,
        ),
      }),
    ).toBe(false);
  });

  it("refuses the native schema captured as a deletion, and a schema nothing uses", () => {
    expect(
      agrees({
        ...actual,
        children: actual.children.map((row) =>
          row === schemas[1] ? { ...row, action: "DELETE" as const } : row,
        ),
      }),
    ).toBe(false);
    expect(agrees(withSchema(1, { name: `FD${"e".repeat(32)}` }))).toBe(false);
  });
});
