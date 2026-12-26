import { describe, expect, it } from "bun:test";
import { findExisting, type InstanceReader, KeysetPager } from "@snagentic/core";

const LIVE = new AbortController().signal;

// Answers one page of the groups named, then the empty page that ends a listing.
function reader(records: readonly { name: string; sys_id: string }[] = []) {
  const queries: string[] = [];
  const instance = {
    query: async (request: { query: string; fields: readonly string[] | "all" }) => {
      queries.push(request.query);
      return request.query.includes("sys_id>") ? [] : records;
    },
  } as unknown as InstanceReader;
  return { pager: new KeysetPager(instance), queries };
}

describe("finding the records a client's rows name", () => {
  it("asks for exact names only, on the key field, a comma in a name kept whole", async () => {
    const { pager, queries } = reader([{ name: "Desk", sys_id: "a1" }]);
    const read = await findExisting(
      pager,
      "sys_user_group",
      "name",
      ["Desk", "Lyon, France"],
      LIVE,
    );
    expect(read).toEqual({ found: [{ value: "Desk", sysId: "a1" }], unread: [] });
    expect(queries[0]).toBe("nameINDesk^ORname=Lyon, France^ORDERBYsys_id");
  });

  it("never sends a name that would change the query", async () => {
    const { pager, queries } = reader();
    const names = ["A^ORactive=true", "javascript:gs.getUserID()"];
    expect(await findExisting(pager, "sys_user_group", "name", names, LIVE)).toEqual({
      found: [],
      unread: names,
    });
    expect(queries).toEqual([]);
  });

  it("asks for each name once, and reads 5,000 users in at most 100 requests", async () => {
    const { pager, queries } = reader([{ name: "x", sys_id: "a1" }]);
    const users = Array.from({ length: 5000 }, (_, i) => `firstname.lastname${i}`);
    await findExisting(pager, "sys_user", "user_name", [...users, ...users], LIVE);
    expect(queries.length).toBeLessThanOrEqual(100);
    expect(Math.max(...queries.map((q) => encodeURIComponent(q).length))).toBeLessThan(4000);
  });
});
