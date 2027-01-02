import { describe, expect, it } from "bun:test";
import {
  type ApprovedDeletion,
  type BuiltUnit,
  computeUnitPlan,
  type LedgerEntry,
  pushUnits,
  unitDigest,
  withEntries,
} from "@snagentic/core";
import { QUERY, SI_UNIT, scriptInclude, unitSetup, VERSION } from "./unit-fixture";

// pdi15, 2026-12-08: the itsm install's step "modules already installed" planned the whole
// workspace. The ai pack's add had put its own Now.dels in the shared global project, and the step
// deleted four ai properties and a job its approved install plan never listed, all changed on the
// instance since they last agreed with source (ADR-0063 then let such a deletion through).

const ITSM_ID = "fb44f61c7063b8ebf489767e236ae1f0";
const AI_ID = "2439fef67885caf4e0ed244eacd6a012";
const AI_UNIT = `sys_properties_${AI_ID}`;
const ITSM_UNIT = `sys_properties_${ITSM_ID}`;
const RELATIONSHIP = "d5b292f0408d4b68bc74c0cb40067493";
const LIST_ID = "3e6233e2220640f6a63e655a2e17e39a";
const LIST_UNIT = `sys_ui_list_incident_${RELATIONSHIP}_null`;
// A test's place in a suite: a row whose id each instance makes, so its Now.del names it by keys.
const PLACE_ID = "2012fdcdd9f5453f9715ad36ce8edc51";
const PLACE = { test_suite: "6697232d5a408a6ef4e4a188fcde805a", test: "6f4ff8a51fd37616e7b3e68f" };

const deletion = (table: string, sysId: string, keys: Record<string, string> = {}): BuiltUnit => ({
  updateName: table === "sys_ui_list" ? LIST_UNIT : `${table}_${sysId}`,
  file: `${table}_${sysId}.xml`,
  head: { table, sysId, action: "DELETE", fields: { sys_id: sysId, ...keys }, referenceNames: {} },
  children: [],
});

const property = (sysId: string, name: string, modCount: string) => ({
  sys_id: sysId,
  sys_package: "global",
  sys_scope: "global",
  sys_mod_count: modCount,
  sys_updated_on: "2026-10-16 06:30:48",
  sys_update_name: `sys_properties_${sysId}`,
  name,
});

const agreed: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };

// The shared project after both packs' adds: the itsm module's Now.del, agreed on the instance,
// and the ai pack's, whose property an admin changed since (sys_mod_count 1 -> 4).
function sharedProject(extra: readonly BuiltUnit[] = []) {
  const context = unitSetup();
  const adopted = scriptInclude("Helpers.");
  context.builds.set(context.project.path, [
    adopted,
    deletion("sys_properties", ITSM_ID),
    deletion("sys_properties", AI_ID),
    ...extra,
  ]);
  context.authoring.ledgers.set(
    context.project.path,
    withEntries(
      new Map(),
      "dev",
      new Map([
        [SI_UNIT, { ...agreed, build: unitDigest(adopted) }],
        [ITSM_UNIT, agreed],
        [AI_UNIT, agreed],
        ...extra.map((unit) => [unit.updateName, agreed] as const),
      ]),
    ),
  );
  context.tables["sys_properties"] = [
    property(ITSM_ID, "nttdata.acc.foundation.old", "1"),
    property(AI_ID, "nttdata.acc.ai_enablement.usage_alert_assists", "4"),
  ];
  context.tables["sys_ui_list"] = [
    {
      sys_id: LIST_ID,
      sys_update_name: LIST_UNIT,
      sys_package: "global",
      sys_domain: "global",
      sys_mod_count: "1",
      sys_updated_on: "2026-10-16 06:30:48",
      name: "problem",
      parent: "incident",
      relationship: RELATIONSHIP,
      view: "",
    },
  ];
  context.tables["sys_ui_list_element"] = [];
  context.tables["sys_atf_test_suite_test"] = [
    {
      sys_id: PLACE_ID,
      sys_update_name: `sys_atf_test_suite_test_${PLACE_ID}`,
      sys_package: "global",
      sys_mod_count: "1",
      sys_updated_on: "2026-10-16 06:30:48",
      ...PLACE,
    },
  ];
  return context;
}

// What the itsm install plan 3fde93c36918e4b4 listed for its modules: the itsm record only.
const ITSM_PLAN = [{ table: "sys_properties", sysId: ITSM_ID }];
const only = (deletions: readonly ApprovedDeletion[]) => ({ deletions, released: [] });

describe("a plan scoped to an approved install plan's deletions", () => {
  it("deletes only the records the approved plan lists, leaving another pack's deletion pending", async () => {
    const context = sharedProject();
    const deps = { ...context.deps, approvedRemovals: only(ITSM_PLAN) };
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.ready).toBe(true);
    expect(plan.units.map((u) => [u.operation, u.updateName])).toEqual([["delete", ITSM_UNIT]]);
    expect(plan.withheld).toMatchObject([
      { updateName: AI_UNIT, table: "sys_properties", sysId: AI_ID, changedOnInstance: true },
    ]);

    await pushUnits(deps, { ...QUERY, planId: plan.planId, confirm: true });
    const left = (context.tables["sys_properties"] ?? []).map((row) => row["sys_id"]);
    expect(left).toEqual([AI_ID]);
    // Still pending: the ai pack's own install plans the deletion again.
    const ledger = await context.authoring.workspace.readLedger(context.project);
    expect(ledger.get("dev")?.has(AI_UNIT)).toBe(true);
    expect(ledger.get("dev")?.has(ITSM_UNIT)).toBe(false);
  });

  it("withholds every deletion when the approved plan lists none", async () => {
    const context = sharedProject();
    const deps = { ...context.deps, approvedRemovals: only([]) };
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toEqual([]);
    expect(plan.withheld?.map((u) => u.updateName)).toEqual([ITSM_UNIT, AI_UNIT]);
  });

  it("deletes a record changed on the instance when the approved plan lists it", async () => {
    const context = sharedProject();
    const approved = [...ITSM_PLAN, { table: "sys_properties", sysId: AI_ID }];
    const { plan } = await computeUnitPlan(
      { ...context.deps, approvedRemovals: only(approved) },
      QUERY,
    );
    expect(plan.units).toContainEqual(
      expect.objectContaining({ updateName: AI_UNIT, changedOnInstance: true }),
    );
    expect(plan.withheld).toEqual([]);
  });

  it("matches a deletion by keys on the keys the approved plan lists", async () => {
    const keys = { name: "problem", parent: "incident", relationship: RELATIONSHIP, view: "" };
    const context = sharedProject([deletion("sys_ui_list", LIST_ID, keys)]);
    const listed = {
      table: "sys_ui_list",
      keys: { name: "problem", parent: "incident", relationship: RELATIONSHIP },
    };
    const other = { ...listed, keys: { ...listed.keys, relationship: "0".repeat(32) } };

    const scoped = await computeUnitPlan(
      { ...context.deps, approvedRemovals: only([listed]) },
      QUERY,
    );
    expect(scoped.plan.units.map((u) => u.updateName)).toEqual([LIST_UNIT]);

    const elsewhere = await computeUnitPlan(
      { ...context.deps, approvedRemovals: only([other]) },
      QUERY,
    );
    expect(elsewhere.plan.units).toEqual([]);
    expect(elsewhere.plan.withheld?.map((u) => u.updateName)).toContain(LIST_UNIT);
  });

  // pdi15, 2026-12-24: seven tests moved suite, and the install left their old places, which its
  // plan listed by keys, because snagentic knows no key fields for the table.
  it("matches a deletion by keys on a table whose key fields it does not know", async () => {
    const context = sharedProject([deletion("sys_atf_test_suite_test", PLACE_ID, PLACE)]);
    const names = async (keys: Record<string, string>) => {
      const approvedRemovals = only([{ table: "sys_atf_test_suite_test", keys }]);
      const { plan } = await computeUnitPlan({ ...context.deps, approvedRemovals }, QUERY);
      return plan.units.map((u) => u.updateName);
    };
    expect(await names(PLACE)).toEqual([`sys_atf_test_suite_test_${PLACE_ID}`]);
    // Every key the plan lists must be the record's: another test of the suite stays.
    expect(await names({ ...PLACE, test: "0".repeat(32) })).toEqual([]);
    expect(await names({ ...PLACE, order: "100" })).toEqual([]);
    expect(await names({})).toEqual([]);
  });

  it("plans every deletion of the workspace without an approved install plan (plan-push)", async () => {
    const context = sharedProject();
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.units.map((u) => u.updateName)).toEqual([ITSM_UNIT, AI_UNIT]);
    expect(plan.withheld).toBeUndefined();
  });
});
