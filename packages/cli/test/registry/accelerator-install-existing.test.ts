import { describe, expect, it } from "bun:test";
import { existingLines } from "../../src/registry/accelerator-install-existing";

describe("what a client's rows find, in the plan's text (ADR-0087)", () => {
  it("says for each entity what is kept, loaded before and new, and points to rows by number", () => {
    const none = { several: [], unread: [] };
    expect(
      existingLines([
        { entity: "user", rows: 90, kept: 86, loaded: 0, ...none },
        { entity: "group", rows: 16, kept: 14, loaded: 1, several: [3, 7], unread: [16] },
      ]),
    ).toEqual([
      "  user   86 yours, kept as they are, 4 new",
      "  group  14 yours, kept as they are, 1 loaded before",
      "    rows 3, 7: several records have this name, the load uses the first",
      "    row 16: not looked up",
    ]);
  });
});
