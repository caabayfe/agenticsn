import { describe, expect, it } from "bun:test";
import { repeatedProperties } from "../../../src/adapters/fluent/repeated-properties";

describe("properties set twice in one object (ts1117)", () => {
  it("names each repeated property with its lines, in nested objects too", () => {
    const text = [
      "Job({",
      "    month: 1,",
      "    roles: { read: ['a'], 'read': ['b'] },",
      "    month: 1,",
      "})",
    ].join("\n");
    expect(repeatedProperties("a.now.ts", text)).toEqual([
      { property: "month", lines: [2, 4] },
      { property: "read", lines: [3, 3] },
    ]);
  });

  it("allows what TypeScript allows: a getter with its setter, spreads, and computed names", () => {
    const text = [
      "const base = { a: 1 }",
      "const x = { ...base, a: 2, get v() { return 1 }, set v(n) {}, [k]: 1, [k]: 2 }",
      "Job({ a: 1, b: 2 })",
    ].join("\n");
    expect(repeatedProperties("a.now.ts", text)).toEqual([]);
  });
});
