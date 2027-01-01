import { describe, expect, it } from "bun:test";
import { type BuiltUnit, plannedChanges, unitName } from "@snagentic/core";

// What a version adds and changes, counted from its build (ADR-0095).

let next = 0;
const id = () => (next++).toString(16).padStart(32, "0");

const unit = (table: string, fields: Record<string, string> = {}, sysId = id()): BuiltUnit => ({
  updateName: `${table}_${sysId}`,
  file: `${table}_${sysId}.xml`,
  head: { table, sysId, action: "INSERT_OR_UPDATE", fields, referenceNames: {} },
  children: [],
});

const built = (units: readonly BuiltUnit[], change: "new" | "changed" | "same" = "new") =>
  units.map((u) => ({ unit: u, name: unitName(u), change }));

const changesOf = (
  records: Parameters<typeof plannedChanges>[0]["built"],
  adoptions: Parameters<typeof plannedChanges>[1] = [],
) => plannedChanges({ built: records, deletions: [], returned: [], released: [] }, adoptions);

describe("what a version adds", () => {
  it("counts apart what does the work, what loads the client's lists and the tests", () => {
    const acl = unit("sys_security_acl", { name: "u_imp_group.*" });
    const { added } = changesOf(
      built([
        unit("sys_script", { name: "A rule" }),
        unit("sys_data_source", { import_set_table_name: "u_imp_group" }),
        unit("sys_transform_map", { source_table: "u_imp_group" }),
        unit("sys_transform_entry"),
        unit("sys_db_object", { name: "u_imp_group" }),
        unit("sys_dictionary", { name: "u_imp_group", element: "u_name" }),
        unit("sys_documentation", { name: "u_imp_group", element: "u_name" }),
        acl,
        unit("sys_security_acl_role", { sys_security_acl: acl.head.sysId }),
        unit("sys_atf_test"),
        unit("sys_atf_step"),
      ]),
    );
    expect(added).toEqual({ work: 1, lists: 8, tests: 2 });
  });

  it("counts a field or an access rule of a table nobody loads as work", () => {
    const acl = unit("sys_security_acl", { name: "incident.u_reason" });
    const { added } = changesOf(
      built([
        unit("sys_dictionary", { name: "incident", element: "u_reason" }),
        acl,
        unit("sys_security_acl_role", { sys_security_acl: acl.head.sysId }),
      ]),
    );
    expect(added).toEqual({ work: 3, lists: 0, tests: 0 });
  });

  it("counts what it changes apart, and nothing for what stays as it was", () => {
    const changes = changesOf([
      ...built([unit("sys_script")], "changed"),
      ...built([unit("sys_script"), unit("sys_atf_test")], "same"),
    ]);
    expect(changes.added).toEqual({ work: 0, lists: 0, tests: 0 });
    expect(changes.updated).toEqual({ work: 1, lists: 0, tests: 0 });
  });
});

describe("what a version changes of ServiceNow's", () => {
  it("is never counted as ours, and says what it is, why, and whether it is switched off", () => {
    const sla = unit("contract_sla", { name: "Priority 1 resolution", active: "false" });
    const adoption = {
      capability: "incident-sla",
      table: "contract_sla",
      sysId: sla.head.sysId,
      note: "replaced by the client's targets",
      whenAbsent: "stop" as const,
    };
    const { added, theirs } = changesOf(built([sla]), [adoption]);
    expect(added).toEqual({ work: 0, lists: 0, tests: 0 });
    expect(theirs).toEqual([
      {
        module: "incident-sla",
        table: "contract_sla",
        sysId: sla.head.sysId,
        name: "Priority 1 resolution",
        off: true,
        already: false,
        note: "replaced by the client's targets",
      },
    ]);
  });
});

describe("a record of ServiceNow's an earlier install changed", () => {
  it("is already done while this version leaves it so, and new again when it changes it", () => {
    const rule = unit("sys_script", { name: "Close children" });
    const adoption = {
      capability: "incident-core",
      table: "sys_script",
      sysId: rule.head.sysId,
      note: "why",
      whenAbsent: "stop" as const,
    };
    const already = (change: "new" | "changed" | "same") =>
      changesOf(built([rule], change), [adoption]).theirs.map((r) => r.already);
    expect([already("new"), already("changed"), already("same")]).toEqual([
      [false],
      [false],
      [true],
    ]);
  });
});

describe("the settings of ours a version brings with no value", () => {
  it("are named once, when they come", () => {
    const empty = unit("sys_properties", { name: "x.gateway", value: "" });
    const given = unit("sys_properties", { name: "x.hours", value: "8" });
    expect(changesOf(built([empty, given])).unset).toEqual(["x.gateway"]);
    expect(changesOf(built([empty], "changed")).unset).toEqual([]);
  });
});
