import { describe, expect, it } from "bun:test";
import {
  computeUnitPlan,
  FluentLoadRefusedError,
  pushUnits,
  type UnitPushDependencies,
} from "@snagentic/core";
import { QUERY, SI_UNIT, scriptInclude, unitSetup } from "./unit-fixture";

// pdi15, 2026-11-27: fluent/load wrote the schedule, then answered HTTP 400 "invalid scope" for
// the span and wrote nothing after it. The push kept a receipt of unknown outcome for every
// unit, so changing any of them in source was refused. A refusal is an answer, not a timeout:
// the push reads every unit back, keeps the receipts of what the load wrote, and releases the
// rest (ADR-0050, amendment A3).

const NEW_ID = "b".repeat(32);
const NEW_UNIT = `sys_script_include_${NEW_ID}`;
const REFUSAL = "Found sys_script_include_bbbb.xml with invalid scope.";

async function push(deps: UnitPushDependencies) {
  const { plan } = await computeUnitPlan(deps, QUERY);
  return pushUnits(deps, { ...QUERY, planId: plan.planId, confirm: true });
}

// Source changes the adopted script include and adds a new one; the load writes only the files
// it is told to keep, then refuses.
function refusing(written: readonly string[]) {
  const context = unitSetup({ source: "Changed in source." });
  context.builds.set(context.project.path, [
    scriptInclude("Changed in source."),
    scriptInclude("New.", NEW_ID),
  ]);
  const load = context.deps.installer.load;
  const deps: UnitPushDependencies = {
    ...context.deps,
    installer: {
      ...context.deps.installer,
      load: async (scopeId, files, updateSet, signal) => {
        const kept = files.filter((f) => written.some((name) => f.name === `${name}.xml`));
        await load(scopeId, kept, updateSet, signal);
        throw new FluentLoadRefusedError(REFUSAL);
      },
    },
  };
  return { context, deps };
}

describe("a load the instance refused part way (ADR-0050, A3)", () => {
  it("keeps the receipt of what the load wrote, and releases the rest", async () => {
    const { context, deps } = refusing([SI_UNIT]);
    await expect(push(deps)).rejects.toBeInstanceOf(FluentLoadRefusedError);
    const pending = (await context.journal.read())?.pending ?? [];
    expect(pending.map((p) => p.updateName)).toEqual([SI_UNIT]);
    expect(pending[0]).toMatchObject({ observed: "2|2026-10-16 12:00:00", verified: true });
  });

  it("records the written unit on the next plan, and creates the released one again", async () => {
    const { context, deps } = refusing([SI_UNIT]);
    await expect(push(deps)).rejects.toThrow(REFUSAL);
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.units.map((u) => [u.updateName, u.operation])).toEqual([
      [SI_UNIT, "record"],
      [NEW_UNIT, "create"],
    ]);
  });

  it("lets source change a unit the load never wrote", async () => {
    const { context, deps } = refusing([]);
    await expect(push(deps)).rejects.toThrow(REFUSAL);
    expect((await context.journal.read())?.pending ?? []).toEqual([]);
    context.builds.set(context.project.path, [
      scriptInclude("Changed again."),
      scriptInclude("Renamed.", NEW_ID),
    ]);
    const { plan } = await computeUnitPlan(context.deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.ready).toBe(true);
  });

  it("keeps every receipt of unknown outcome when the read-back fails too", async () => {
    const { context, deps } = refusing([SI_UNIT]);
    let refused = false;
    const failing: UnitPushDependencies = {
      ...deps,
      reader: {
        ...deps.reader,
        query: async (...args: Parameters<typeof deps.reader.query>) => {
          if (refused) throw new Error("connection reset");
          return deps.reader.query(...args);
        },
      },
      installer: {
        ...deps.installer,
        load: async (...args: Parameters<typeof deps.installer.load>) => {
          refused = true;
          return deps.installer.load(...args);
        },
      },
    };
    await expect(push(failing)).rejects.toThrow(REFUSAL);
    const pending = (await context.journal.read())?.pending ?? [];
    expect(pending.map((p) => [p.updateName, p.observed])).toEqual([
      [SI_UNIT, undefined],
      [NEW_UNIT, undefined],
    ]);
  });

  it("keeps every receipt when the load's outcome is unknown", async () => {
    const context = unitSetup({ source: "Changed in source." });
    const deps: UnitPushDependencies = {
      ...context.deps,
      installer: {
        ...context.deps.installer,
        load: async () => {
          throw new Error("timeout");
        },
      },
    };
    await expect(push(deps)).rejects.toThrow("timeout");
    const pending = (await context.journal.read())?.pending ?? [];
    expect(pending.map((p) => [p.updateName, p.observed])).toEqual([[SI_UNIT, undefined]]);
  });
});
