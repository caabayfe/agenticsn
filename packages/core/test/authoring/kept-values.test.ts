import { describe, expect, it } from "bun:test";
import { keptValues } from "../../src/authoring/domain/kept-values";
import { record, unit } from "./units";

const ID = "c".repeat(32);
const property = (fields: Record<string, string>) =>
  unit(
    "sys_properties_x",
    record("sys_properties", ID, {
      name: "acc.fields",
      type: "string",
      is_private: "false",
      ...fields,
    }),
  );

describe("values a refresh keeps as source holds them (ADR-0063 item 2)", () => {
  it("keeps the source's value of a string property the instance changed", () => {
    const before = property({ value: "impact,urgency" });
    const after = property({ value: "impact" });
    expect(keptValues([before], [after])).toEqual([
      { updateName: "sys_properties_x", property: "acc.fields", value: "impact,urgency" },
    ]);
  });

  it("keeps nothing a pull would keep, nothing empty, and nothing source never held", () => {
    const typed = property({ type: "integer", value: "5" });
    expect(keptValues([property({ type: "integer", value: "4" })], [typed])).toEqual([]);
    expect(keptValues([property({ value: "a" })], [property({ value: "" })])).toEqual([]);
    expect(keptValues([], [property({ value: "new" })])).toEqual([]);
  });
});
