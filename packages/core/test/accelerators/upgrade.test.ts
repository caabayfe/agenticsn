import { describe, expect, it } from "bun:test";
import { carried, droppedFiles, withoutDelivery } from "@snagentic/core";

describe("an add by hand never deletes (ADR-0026, M8)", () => {
  it("keeps the files the last add wrote that this version no longer has, and reports them once", () => {
    expect(
      carried({ written: ["a.yaml", "gone.yaml"], kept: ["older.yaml"] }, ["a.yaml", "new.yaml"]),
    ).toEqual({ keep: ["gone.yaml", "older.yaml"], removed: ["gone.yaml"] });
  });

  it("stops keeping a file a later version ships again", () => {
    expect(carried({ written: ["a.yaml"], kept: ["back.yaml"] }, ["a.yaml", "back.yaml"])).toEqual({
      keep: [],
      removed: [],
    });
  });

  it("keeps nothing on a first add", () => {
    expect(carried({ written: [], kept: [] }, ["a.yaml"])).toEqual({ keep: [], removed: [] });
  });
});

describe("an install takes dropped files away (ADR-0095)", () => {
  it("leaves them out of what the pack's branch keeps", () => {
    const previous = { written: ["a.yaml", "gone.yaml"], kept: ["older.yaml"] };
    expect(carried(previous, ["a.yaml"], ["gone.yaml"])).toEqual({
      keep: ["older.yaml"],
      removed: [],
    });
  });

  const plan = {
    owners: new Map([
      ["planned.ts", "incident"],
      ["left-out.ts", "problem"],
      ["retired.ts", "retired"],
    ]),
    planned: ["incident"],
    shipped: ["incident", "problem"],
    elsewhere: [],
  };
  const all = ["retired.ts", "planned.ts", "left-out.ts", "unknown.ts"];

  it("takes those of the modules it brings to the new version, and leaves the others", () => {
    expect(droppedFiles(all, { ...plan, installed: ["incident", "problem"] })).toEqual({
      removed: [{ path: "planned.ts", with: ["incident"] }],
      waiting: ["left-out.ts", "retired.ts", "unknown.ts"],
      modules: [],
    });
  });

  it("takes those of no known module, or of one the pack no longer has, when nothing installed stays behind", () => {
    expect(droppedFiles(all, { ...plan, installed: ["incident", "retired"] })).toEqual({
      removed: [
        { path: "planned.ts", with: ["incident"] },
        { path: "retired.ts", with: ["incident"] },
        { path: "unknown.ts", with: ["incident"] },
      ],
      waiting: ["left-out.ts"],
      modules: [{ id: "retired", with: ["incident"] }],
    });
  });

  it("leaves, when a module is left out on the way, its files and those that went with every installed one", () => {
    const planned = ["incident", "problem"];
    const both = droppedFiles(all, { ...plan, planned, installed: [...planned, "retired"] });
    expect(withoutDelivery(both, new Set(["problem"]))).toEqual({
      removed: [{ path: "planned.ts", with: ["incident"] }],
      waiting: ["left-out.ts", "retired.ts", "unknown.ts"],
      modules: [],
    });
    expect(withoutDelivery(both, new Set(["brand-new"]))).toEqual(both);
  });

  it("never counts a module that moved to another pack installed there as gone", () => {
    const installed = ["incident", "retired"];
    expect(droppedFiles([], { ...plan, installed, elsewhere: ["retired"] }).modules).toEqual([]);
  });
});
