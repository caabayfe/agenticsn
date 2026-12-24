import { describe, expect, it } from "bun:test";
import { fieldOf, fieldsOf, trimmedText } from "@snagentic/core";

describe("a value whose shape is not known", () => {
  it("has fields only when it is an object of its own", () => {
    expect(fieldsOf({ a: 1 })).toEqual({ a: 1 });
    for (const value of [null, undefined, "a", 1, ["a"]]) expect(fieldsOf(value)).toBeNull();
  });

  it("gives its own field, and nothing it inherits", () => {
    expect(fieldOf({ a: 1 }, "a")).toBe(1);
    expect(fieldOf({ a: 1 }, "toString")).toBeUndefined();
    for (const value of [null, undefined, "a"]) expect(fieldOf(value, "length")).toBeUndefined();
  });

  it("reads a text without the space around it", () => {
    expect(trimmedText("  a ")).toBe("a");
    expect(trimmedText(1)).toBe("");
  });
});
