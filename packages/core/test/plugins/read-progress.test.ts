import { describe, expect, it } from "bun:test";
import { type ActivationProgress, KeysetPager, readProgress } from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

const LIVE = new AbortController().signal;
const NOW = new Date("2026-12-30T10:00:00Z");

const read = (status: ActivationProgress["status"], movedAt: string[]) => {
  const rows = movedAt.map((at, i) => ({ sys_id: `t${i}`, state: "1", sys_updated_on: at }));
  const pager = new KeysetPager(fakeInstance({ sys_execution_tracker: rows }).reader);
  const answer = { progressId: "p1", status, percent: 20, message: "", error: "" };
  const deps = { pager, now: () => NOW, progress: async () => answer };
  return readProgress(deps, "p1", LIVE).then((p) => p.status);
};

// A server that stops leaves its installs "running" for ever (pdi15, 2026-12-29).
describe("reading the progress of a change an earlier run lost", () => {
  it("says it was cut when nothing on the instance has moved for an hour", async () => {
    expect(await read("running", ["2026-12-30 08:59:59", "2026-12-29 18:05:53"])).toBe("cut");
    expect(await read("pending", [])).toBe("cut");
  });

  it("believes it is running while anything there still moves", async () => {
    expect(await read("running", ["2026-12-29 18:05:53", "2026-12-30 09:00:01"])).toBe("running");
  });

  it("takes any other answer as it is", async () => {
    expect(await read("successful", [])).toBe("successful");
    expect(await read("failed", [])).toBe("failed");
    expect(await read("canceled", [])).toBe("canceled");
  });
});
