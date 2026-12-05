import { describe, expect, it } from "bun:test";
import { countAffected, KeysetPager } from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

// A data job's records, counted read-only for the plan and the report (ADR-0066, jobs by risk).

const LIVE = new AbortController().signal;
const problems = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    sys_id: `p${String(i).padStart(3, "0")}`,
    active: i % 2 === 0 ? "true" : "false",
  }));

describe("counting the records a data job changes", () => {
  it("counts the records its query matches", async () => {
    const { reader } = fakeInstance({ problem: problems(7) });
    const pager = new KeysetPager(reader);
    expect(await countAffected(pager, { table: "problem", query: "active=true" }, LIVE)).toEqual({
      count: 4,
      atLeast: false,
    });
  });

  it("stops at the limit and says there may be more", async () => {
    const { reader } = fakeInstance({ problem: problems(30) });
    const pager = new KeysetPager(reader);
    const counted = await countAffected(pager, { table: "problem", query: "" }, LIVE, 10);
    expect(counted).toEqual({ count: 10, atLeast: true });
  });
});
