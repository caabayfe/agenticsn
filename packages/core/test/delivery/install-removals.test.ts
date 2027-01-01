import { describe, expect, it } from "bun:test";
import {
  computeUnitPlan,
  deletionOf,
  type LedgerEntry,
  pushUnits,
  unitDigest,
  withEntries,
} from "@snagentic/core";
import { QUERY, SI_UNIT, scriptInclude, unitSetup, VERSION } from "./unit-fixture";

// What an accelerator's new version no longer has (ADR-0095): the installer deletes it by itself,
// once the install plan that names it is approved. Any other push still asks for a Now.del.

const RULE_ID = "fb44f61c7063b8ebf489767e236ae1f0";
const OTHER_ID = "2439fef67885caf4e0ed244eacd6a012";
const RULE = `sys_script_${RULE_ID}`;
const OTHER = `sys_script_${OTHER_ID}`;
const agreed: LedgerEntry = { build: "b".repeat(32), instance: VERSION, losses: [] };

const rule = (sysId: string, name: string, modCount = "1") => ({
  sys_id: sysId,
  sys_package: "global",
  sys_scope: "global",
  sys_mod_count: modCount,
  sys_updated_on: "2026-10-16 06:30:48",
  sys_update_name: `sys_script_${sysId}`,
  name,
});

// A project whose ledger holds two rules its source no longer declares.
function withRemoved(modCount = "1") {
  const context = unitSetup();
  const kept = scriptInclude("Helpers.");
  context.builds.set(context.project.path, [kept]);
  context.authoring.ledgers.set(
    context.project.path,
    withEntries(
      new Map(),
      "dev",
      new Map([
        [SI_UNIT, { ...agreed, build: unitDigest(kept) }],
        [RULE, agreed],
        [OTHER, agreed],
      ]),
    ),
  );
  context.tables["sys_script"] = [
    rule(RULE_ID, "Copy the location to the ticket", modCount),
    rule(OTHER_ID, "Another pack's rule"),
  ];
  return context;
}

const approving = (context: ReturnType<typeof withRemoved>, version: string) => ({
  ...context.deps,
  approvedDeletions: [{ table: "sys_script", sysId: RULE_ID, version }],
});

describe("a record an accelerator's new version no longer has", () => {
  it("is still refused without an approved install plan (plan-push)", async () => {
    const { plan } = await computeUnitPlan(withRemoved().deps, QUERY);
    expect(plan.ready).toBe(false);
    expect(plan.problems.map((p) => [p.updateName, p.kind])).toEqual([
      [RULE, "removed"],
      [OTHER, "removed"],
    ]);
  });

  it("is deleted by name when the approved install plan lists it, and only then", async () => {
    const context = withRemoved();
    const deps = approving(context, VERSION);
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units).toMatchObject([
      {
        operation: "delete",
        updateName: RULE,
        name: "Copy the location to the ticket",
        removes: RULE,
      },
    ]);
    expect(plan.withheld?.map((u) => u.updateName)).toEqual([OTHER]);

    await pushUnits(deps, { ...QUERY, planId: plan.planId, confirm: true });
    expect((context.tables["sys_script"] ?? []).map((row) => row["sys_id"])).toEqual([OTHER_ID]);
    const ledger = await context.authoring.workspace.readLedger(context.project);
    expect(ledger.get("dev")?.has(RULE)).toBe(false);
    expect(ledger.get("dev")?.has(OTHER)).toBe(true);
  });

  it("stops, naming it, when somebody changed it after the plan was approved", async () => {
    const { plan } = await computeUnitPlan(approving(withRemoved("2"), VERSION), QUERY);
    expect(plan.ready).toBe(false);
    expect(plan.problems).toMatchObject([{ updateName: RULE, kind: "drift" }]);
    expect(plan.problems[0]?.reason).toContain("Copy the location to the ticket");
  });
});

describe("a record of ServiceNow's the new version no longer changes", () => {
  it("is never deleted, even where the global package holds it", async () => {
    const context = withRemoved();
    context.tables["sys_update_version"] = [
      { sys_id: "v1", name: RULE, source_table: "sys_upgrade_history", payload: "" },
    ];
    const { plan } = await computeUnitPlan(approving(context, VERSION), QUERY);
    expect(plan.units).toMatchObject([{ operation: "forget", updateName: RULE }]);
    expect(plan.units[0]?.reason).toContain("left as it is");
  });

  it("is refused when its history cannot be read: nothing says whose it is", async () => {
    const context = withRemoved();
    const inner = context.deps.reader;
    const reader: typeof inner = {
      ...inner,
      query: async (request, signal) => {
        if (String(request.table) === "sys_update_version") throw new Error("no access");
        return inner.query(request, signal);
      },
    };
    const { plan } = await computeUnitPlan({ ...approving(context, VERSION), reader }, QUERY);
    expect(plan.units).toEqual([]);
    expect(plan.problems.map((p) => p.kind)).toEqual(["removed", "removed"]);
  });
});

describe("the deletion written for it", () => {
  it("is the one the SDK builds for a Now.del by sys_id", () => {
    const { unit, xml } = deletionOf(
      { updateName: RULE, table: "sys_script", scope: "global", scopeId: "global" },
      { sys_id: RULE_ID, name: "Copy <it> & more" },
    );
    expect(unit).toMatchObject({
      updateName: RULE,
      file: `${RULE}.xml`,
      head: { table: "sys_script", sysId: RULE_ID, action: "DELETE" },
    });
    expect(xml).toBe(`<?xml version="1.0"?>
<record_update table="sys_script">
  <sys_script action="DELETE" apply_defaults="true">
    <sys_id>${RULE_ID}</sys_id>
    <sys_scope display_value="global">global</sys_scope>
    <sys_update_name>${RULE}</sys_update_name>
  </sys_script>
</record_update>
`);
  });

  it("gives the keys of a record the platform names by them, escaped", () => {
    const { unit, xml } = deletionOf(
      {
        updateName: "sys_dictionary_u_list_u_a&b",
        table: "sys_dictionary",
        scope: "global",
        scopeId: "global",
        keys: ["name", "element"],
      },
      { sys_id: RULE_ID, name: "u_list", element: "u_a&b" },
    );
    expect(unit.head.fields).toMatchObject({ name: "u_list", element: "u_a&b" });
    expect(xml).toContain("<name>u_list</name>\n    <element>u_a&amp;b</element>");
  });
});
