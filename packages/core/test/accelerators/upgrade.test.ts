import { describe, expect, it } from "bun:test";
import { carried, leftoverProblem } from "@snagentic/core";

describe("a pack upgrade never deletes (ADR-0026, M8)", () => {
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

describe("which leftover files stop the install plan", () => {
  it("stops on a dropped Fluent file, which may restate records the new version declares elsewhere", () => {
    expect(
      leftoverProblem(["source/global/src/fluent/old.now.ts", "source/global/src/server/m/old.js"]),
    ).toBe(
      "the workspace still holds 1 file this version no longer ships: remove it (git rm source/global/src/fluent/old.now.ts), commit, then plan again",
    );
  });

  it("never stops on a dropped script alone: it declares no record, and the old Fluent source still includes it until the install replaces that source", () => {
    expect(
      leftoverProblem(["source/global/src/server/m/old.js", "source/global/src/client/m/old.js"]),
    ).toBeNull();
  });
});
