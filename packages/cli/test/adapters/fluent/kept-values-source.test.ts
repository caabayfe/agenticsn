import { describe, expect, it } from "bun:test";
import { keepValuesIn, keepValuesInFiles } from "../../../src/adapters/fluent/kept-values-source";

const kept = [
  { updateName: "sys_properties_x", property: "acc.fields", value: "impact,'urgency'" },
];

describe("a refresh keeps a redacted value as source held it (ADR-0063 item 2)", () => {
  it("sets the value of the object that names the property, and nothing else", () => {
    const text = [
      "Property({ $id: Now.ID['a'], name: 'acc.fields', type: 'string', value: 'impact' })",
      "Property({ $id: Now.ID['b'], name: 'acc.other', type: 'string', value: 'impact' })",
      "",
    ].join("\n");
    const placed = new Set<string>();
    expect(keepValuesIn("p.now.ts", text, kept, placed)).toBe(
      [
        `Property({ $id: Now.ID['a'], name: 'acc.fields', type: 'string', value: "impact,'urgency'" })`,
        "Property({ $id: Now.ID['b'], name: 'acc.other', type: 'string', value: 'impact' })",
        "",
      ].join("\n"),
    );
    expect([...placed]).toEqual(["acc.fields"]);
  });

  it("leaves a file that names none of them alone", () => {
    const placed = new Set<string>();
    expect(
      keepValuesIn("p.now.ts", "Property({ name: 'acc.other', value: 'x' })", kept, placed),
    ).toBeNull();
    expect(placed.size).toBe(0);
  });

  it("reads only the TypeScript files the conversion changed, and refuses a value it cannot place", () => {
    const converted =
      "Record({ table: 'sys_properties', data: { name: 'acc.fields', value: 'x' } })";
    const files = new Map([
      ["src/fluent/p.now.ts", converted],
      ["src/fluent/same.now.ts", "Property({ name: 'acc.fields', value: 'x' })"],
      ["src/server/s.js", "var name = 'acc.fields'"],
    ]);
    const original = new Map([
      ["src/fluent/same.now.ts", "Property({ name: 'acc.fields', value: 'x' })"],
    ]);
    const missing = { updateName: "sys_properties_y", property: "acc.gone", value: "" };
    const out = keepValuesInFiles(files, original, [...kept, missing]);
    expect([...out.changed.keys()]).toEqual(["src/fluent/p.now.ts"]);
    expect(out.changed.get("src/fluent/p.now.ts")).toContain(`value: "impact,'urgency'"`);
    expect(out.unplaced).toEqual([
      "sys_properties_y: its value could not be kept as source holds it",
    ]);
    expect(keepValuesInFiles(files, original, [])).toEqual({ changed: new Map(), unplaced: [] });
  });

  it("matches only a property named by a plain string", () => {
    const placed = new Set<string>();
    expect(
      keepValuesIn("p.now.ts", "Property({ name: NAME, value: 'x' })", kept, placed),
    ).toBeNull();
  });
});
