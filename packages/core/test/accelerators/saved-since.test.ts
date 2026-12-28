import { describe, expect, it } from "bun:test";
import { savedSinceLine } from "../../src/accelerators/run/domain/saved-since";

// A record someone changed on the instance, by hand or from another workspace, is not in what a
// push plans while its source stays as it was: the install says so instead of "as built" (pdi18,
// 2026-12-25).

const map = (slug: string) => ({ table: "sys_transform_map", name: slug });

describe("the records changed on the instance since the workspace delivered them", () => {
  it("says nothing when there are none", () => {
    expect(savedSinceLine([])).toBe("");
  });

  it("names them by table, and counts those it does not name", () => {
    const maps = ["a", "b", "c", "d", "e"].map(map);
    const line = savedSinceLine([...maps, { table: "sys_script_include", name: "guard" }]);
    expect(line).toContain("6 record(s)");
    expect(line).toContain("sys_transform_map: a, b, c and 2 more");
    expect(line).toContain("sys_script_include: guard");
    expect(line).toContain("kept as they are");
  });
});
