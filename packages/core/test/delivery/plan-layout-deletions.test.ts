import { describe, expect, it } from "bun:test";
import { type BuiltUnit, computeUnitPlan, type LedgerEntry, withEntries } from "@snagentic/core";
import { keyedTableOf } from "../../src/authoring/domain/unit-specs";
import { QUERY, unitSetup, VERSION } from "./unit-fixture";

// pdi15, 2026-12-08: problem-predictive retired the related list 'ACC Similar known errors' of
// the incident form (a sys_ui_list named problem, parent incident). The platform names its
// update by parent and relationship; SDK 4.14.3 names a Now.del of it by sys_id sys_ui_list__,
// and keeps only the last of two such Now.dels in a project.
const LIST_ID = "3e6233e2220640f6a63e655a2e17e39a";
const RELATIONSHIP = "d5b292f0408d4b68bc74c0cb40067493";
const KEYED = `sys_ui_list_incident_${RELATIONSHIP}_null`;

const deletion = (updateName: string, keys: Record<string, string>): BuiltUnit => ({
  updateName,
  file: `${updateName}.xml`,
  head: {
    table: "sys_ui_list",
    sysId: LIST_ID,
    action: "DELETE",
    fields: { sys_id: LIST_ID, sys_scope: "global", ...keys },
    referenceNames: {},
  },
  children: [],
});

function layoutSetup(built: BuiltUnit) {
  const context = unitSetup();
  const entry: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };
  context.authoring.ledgers.set(
    context.project.path,
    withEntries(new Map(), "dev", new Map([[KEYED, entry]])),
  );
  context.builds.set(context.project.path, [built]);
  context.tables["sys_script_include"] = [];
  context.tables["sys_ui_list"] = [
    {
      sys_id: LIST_ID,
      sys_update_name: KEYED,
      sys_package: "global",
      sys_domain: "global",
      name: "problem",
      parent: "incident",
      relationship: RELATIONSHIP,
      view: "",
    },
  ];
  context.tables["sys_ui_list_element"] = [];
  return context;
}

describe("deleting a related list's layout", () => {
  it("finds a layout's keyed update name on its table", () => {
    expect(keyedTableOf(KEYED)).toBe("sys_ui_list");
  });

  it("refuses a Now.del by sys_id the SDK cannot name, giving the Now.del by keys", async () => {
    const { deps } = layoutSetup(deletion("sys_ui_list__", {}));
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.ready).toBe(false);
    expect(plan.problems).toHaveLength(1);
    expect(plan.problems[0]).toMatchObject({ updateName: "sys_ui_list__", kind: "build" });
    expect(plan.problems[0]?.reason).toContain(
      `Now.del('sys_ui_list', { name: 'problem', parent: 'incident', relationship: '${RELATIONSHIP}', view: Now.ref('sys_ui_view', 'Default view', { name: 'NULL' }), sys_domain: 'global', element: 'NULL' })`,
    );
  });

  it("asks for a Now.del by keys for a removed layout the build no longer deletes", async () => {
    const context = layoutSetup(deletion("sys_ui_list__", {}));
    context.builds.set(context.project.path, []);
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems).toMatchObject([{ updateName: KEYED, kind: "removed" }]);
    expect(plan.problems[0]?.reason).toContain("add a Now.del by its keys");
  });

  it("plans nothing for a Now.del by sys_id whose layout is already gone", async () => {
    const context = layoutSetup(deletion("sys_ui_list__", {}));
    context.tables["sys_ui_list"] = [];
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units).toMatchObject([{ updateName: KEYED, operation: "forget" }]);
  });

  it("deletes the layout a Now.del by keys names, under the platform's update name", async () => {
    const keys = { name: "problem", parent: "incident", relationship: RELATIONSHIP, view: "" };
    const { deps } = layoutSetup(deletion(KEYED, keys));
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units).toMatchObject([{ updateName: KEYED, operation: "delete", removes: KEYED }]);
  });
});
