import { describe, expect, it } from "bun:test";
import { readColumnLists } from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

// ADR-0042 list_column: the list a view shows is read live, by table and view: the table's own one
// in the global domain, never one a form shows or a person made.

const signal = new AbortController().signal;
const SOW = "f5c0a49877413010dc2c885d9f5a999e";

const list = (sysId: string, extra: Record<string, string> = {}) => ({
  sys_id: sysId,
  name: "incident",
  view: SOW,
  parent: "",
  relationship: "",
  sys_user: "",
  sys_domain: "global",
  sys_scope: "220c1cc4c3f36110fc97070e9140ddc7",
  "sys_scope.scope": "sn_itsm_gen_ai",
  ...extra,
});

const column = (
  sysId: string,
  listId: string,
  element: string,
  position: string,
  sum = "false",
) => ({
  sys_id: sysId,
  list_id: listId,
  element,
  position,
  min_value: "false",
  max_value: "false",
  average_value: "false",
  sum,
});

const instance = () =>
  fakeInstance({
    sys_ui_view: [{ sys_id: SOW, name: "sow" }],
    sys_ui_list: [
      // The child tickets a ticket's form shows, and a relationship's, in the same view.
      list("l0", { parent: "incident" }),
      list("l1", { relationship: "r".repeat(32) }),
      list("l2", { sys_user: "u1" }),
      list("l3", { sys_domain: "acme" }),
      list("l4"),
      list("l5", { view: "Default view", "sys_scope.scope": "global", sys_scope: "global" }),
    ],
    sys_ui_list_element: [
      column("c0", "l0", "state", "0"),
      column("c2", "l4", "business_service", "1"),
      column("c1", "l4", "number", "0"),
      column("c3", "l4", "u_cost", "2", "true"),
      column("c4", "l5", "number", "0"),
    ],
  });

describe("reading the lists the list_column facts name (ADR-0042)", () => {
  it("finds the table's own list, its columns with their totals, and the application it is of", async () => {
    const target = { table: "incident", view: "sow" };
    const [found] = await readColumnLists(instance().reader, [target], signal);
    expect(found).toMatchObject({
      sysId: "l4",
      scope: { name: "sn_itsm_gen_ai", sysId: "220c1cc4c3f36110fc97070e9140ddc7" },
      table: "incident",
      view: "sow",
      viewId: SOW,
    });
    expect([...(found?.columns ?? [])].sort((a, b) => a.position - b.position)).toEqual([
      { sysId: "c1", column: "number", position: 0, totals: [] },
      { sysId: "c2", column: "business_service", position: 1, totals: [] },
      { sysId: "c3", column: "u_cost", position: 2, totals: ["sum"] },
    ]);
  });

  it("reads the default view's, and says when there is no such view or list", async () => {
    const views = ["Default view", "missing"];
    const targets = [
      ...views.map((view) => ({ table: "incident", view })),
      { table: "problem", view: "sow" },
    ];
    const found = await readColumnLists(instance().reader, targets, signal);
    expect(found.map((l) => [l.sysId, l.view, l.viewId])).toEqual([
      ["l5", "Default view", "Default view"],
      [null, "missing", ""],
      [null, "sow", SOW],
    ]);
  });
});
