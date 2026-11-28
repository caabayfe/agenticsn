import { describe, expect, it } from "bun:test";
import { computeUnitPlan, pushUnits, type UnitPushDependencies } from "@snagentic/core";
import { QUERY, SI_UNIT, saveOnInstance, scriptInclude, unitSetup } from "./unit-fixture";

// pdi15, 2026-11-27: a data load saved the business-hours schedule with the values it already
// held. Its version moved, so the next plan refused every source change to it as drift and asked
// for adopt --refresh. The ledger now keeps the content the instance held when it agreed (fix 6).

async function push(deps: UnitPushDependencies) {
  const { plan } = await computeUnitPlan(deps, QUERY);
  return pushUnits(deps, { ...QUERY, planId: plan.planId, confirm: true });
}

async function delivered() {
  const context = unitSetup({ source: "Delivered." });
  await push(context.deps);
  context.builds.set(context.project.path, [scriptInclude("Changed again.")]);
  return context;
}

describe("a save that changes no content is not drift", () => {
  it("records, on push, the content the instance holds", async () => {
    const context = await delivered();
    const entry = context.authoring.ledgers.get(context.project.path)?.get("dev")?.get(SI_UNIT);
    expect(entry?.content).toMatch(/^[0-9a-f]{6}( [0-9a-f]{6})* \/ ([0-9a-f]{6} )*x\d+$/);
  });

  it("loads a source change after the record was saved with the same values", async () => {
    const context = await delivered();
    saveOnInstance(context.tables, { sys_mod_count: "7", sys_updated_on: "2026-11-27 20:32:16" });
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "load" }]);
  });

  it("still refuses as drift when someone changed the record's content", async () => {
    const context = await delivered();
    saveOnInstance(context.tables, { description: "Edited on the instance.", sys_mod_count: "7" });
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems.map((p) => [p.updateName, p.kind])).toEqual([[SI_UNIT, "drift"]]);
  });
});
