import { describe, expect, it } from "bun:test";
import { type PushSide, pendingAfterPushes } from "../../src/delivery/domain/joined-pushes";

const side = (differs: readonly string[], changedSince: readonly (readonly string[])[]) =>
  ({
    differs: new Set(differs),
    changedSince: changedSince.map((paths) => new Set(paths)),
  }) satisfies PushSide;

describe("source pending after pushes from joined branches", () => {
  it("is what differs from the last push when there is one line of pushes", () => {
    expect(pendingAfterPushes([side(["b", "a"], [[]])])).toEqual(["a", "b"]);
  });

  it("leaves out what the other branch delivered and this one never changed", () => {
    expect(
      pendingAfterPushes([side(["ai"], [[], ["itsm"]]), side(["itsm"], [["ai"], []])]),
    ).toEqual([]);
  });

  it("keeps what differs from every push: changed again after the join", () => {
    expect(
      pendingAfterPushes([side(["ai"], [[], ["itsm"]]), side(["ai", "itsm"], [["ai"], []])]),
    ).toEqual(["ai"]);
  });

  it("keeps a file joined at an older version than one branch delivered", () => {
    // The first branch delivered its own change of `shared`; the join kept the second's old one.
    expect(pendingAfterPushes([side(["shared"], [[], ["shared"]]), side([], [[], []])])).toEqual([
      "shared",
    ]);
  });
});
