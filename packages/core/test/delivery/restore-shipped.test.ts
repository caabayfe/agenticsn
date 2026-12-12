import { describe, expect, it } from "bun:test";
import { type BuiltUnit, computeUnitPlan, pushUnits } from "@snagentic/core";
import { QUERY, SI_UNIT, saveOnInstance, scriptInclude, unitSetup, VERSION } from "./unit-fixture";

// ADR-0061: a shipped record the source stops restating gets its newest shipped version back,
// when the instance still holds what the pack wrote (pdi15 IncidentUtils, incident guide Q74).

const PLUGIN = "b".repeat(32);

// The shipped version's payload decodes with the version's own stamps, which a restore drops.
function shippedUnit(description: string): BuiltUnit {
  const unit = scriptInclude(description);
  return {
    ...unit,
    head: {
      ...unit.head,
      fields: {
        ...unit.head.fields,
        sys_mod_count: "0",
        sys_updated_on: "2017-04-25 19:02:40",
        sys_updated_by: "maint",
      },
    },
  };
}

function released(options: { shipped?: string; payload?: string | null; instance?: string } = {}) {
  const setup = unitSetup({ instance: options.instance ?? "Helpers." });
  const { builds, project, tables, payloads } = setup;
  builds.set(project.path, []);
  const [row] = tables["sys_script_include"] ?? [];
  tables["sys_script_include"] = [{ ...row, sys_package: PLUGIN }];
  const payload = options.payload === undefined ? "shipped-v1" : options.payload;
  tables["sys_update_version"] = [
    {
      sys_id: "v1",
      name: SI_UNIT,
      source_table: "sys_upgrade_history",
      sys_recorded_at: "1a1e3eb50600000000",
      ...(payload === null ? {} : { payload }),
    },
    {
      sys_id: "v2",
      name: SI_UNIT,
      source_table: "sys_update_set",
      sys_recorded_at: "1a1f2b1883e0000001",
      payload: "pack",
    },
  ];
  payloads.set("shipped-v1", {
    unit: shippedUnit(options.shipped ?? "Platform text."),
    published: true,
  });
  return setup;
}

describe("a released shipped record gets the platform's version back (ADR-0061)", () => {
  it("plans a restore of the newest shipped version, naming what it changes", async () => {
    const { deps } = released();
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units).toMatchObject([
      {
        updateName: SI_UNIT,
        operation: "restore",
        changes: ["sys_script_include.description"],
        ledger: VERSION,
        version: VERSION,
      },
    ]);
    expect(plan.ready).toBe(true);
  });

  it("restores the record on push and lets the ledger go", async () => {
    const { deps, tables, authoring, project, calls } = released();
    const { plan } = await computeUnitPlan(deps, QUERY);
    const result = await pushUnits(deps, { ...QUERY, planId: plan.planId, confirm: true });
    expect(result.units).toMatchObject([
      { updateName: SI_UNIT, operation: "restore", applied: true, captured: true },
    ]);
    expect(tables["sys_script_include"]?.[0]?.["description"]).toBe("Platform text.");
    expect(calls.some((call) => call.includes(`${SI_UNIT}.xml`))).toBe(true);
    expect(authoring.ledgers.get(project.path)?.get("dev")?.has(SI_UNIT) ?? false).toBe(false);
  });

  it("only releases a record someone saved since the pack wrote it: their change wins", async () => {
    const { deps, tables } = released();
    saveOnInstance(tables, { description: "Client's override.", sys_mod_count: "2" });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
    expect(plan.units[0]?.reason).toContain("changed on the instance");
  });

  it("only releases a record that already holds the shipped version", async () => {
    const { deps } = released({ shipped: "Helpers." });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
  });

  it("only releases a record whose shipped version cannot be read", async () => {
    const { deps } = released({ payload: null });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
    expect(plan.units[0]?.reason).toContain("no shipped version");
  });
  it("only releases a record whose shipped versions it may not read", async () => {
    const { deps } = released();
    const reader = {
      ...deps.reader,
      query: async (...args: Parameters<typeof deps.reader.query>) => {
        if (String(args[0].table) === "sys_update_version" && args[0].query.includes("ORDERBY"))
          throw new Error("no read access");
        return deps.reader.query(...args);
      },
    };
    const { plan } = await computeUnitPlan({ ...deps, reader }, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
    expect(plan.units[0]?.reason).toContain("no shipped version");
  });

  it("only releases a record whose shipped version does not decode", async () => {
    const { deps } = released({ payload: "not an update" });
    const { plan } = await computeUnitPlan(deps, QUERY);
    expect(plan.units).toMatchObject([{ updateName: SI_UNIT, operation: "forget" }]);
    expect(plan.units[0]?.reason).toContain("could not be read");
  });
});
