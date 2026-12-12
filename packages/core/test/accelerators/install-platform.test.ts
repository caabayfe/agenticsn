import { describe, expect, it } from "bun:test";
import { actionKey, planPlatform, platformPlanDocument } from "@snagentic/core";
import { devRecord, planDeps, query, skills } from "../support/platform-fakes";

// The install of a test or production instance (ADR-0038 section 5, ADR-0066 decision 6): only
// the components and actions a completed development install recorded.
describe("planning a test or production install (ADR-0038 §5, ADR-0066 d6)", () => {
  it("refuses a development instance: the normal install runs there", async () => {
    await expect(planPlatform(planDeps().deps, query("development"))).rejects.toMatchObject({
      code: "platform-install-on-development",
    });
  });

  it("refuses to repeat an install of an instance that is not development", async () => {
    await expect(
      planPlatform(planDeps().deps, { ...query("production"), fromKind: "test" }),
    ).rejects.toMatchObject({ code: "parity-source-not-development" });
  });

  it("refuses without a completed development install of this pack version and selection", async () => {
    const older = devRecord({ version: "0.9.0" });
    const other = devRecord({ selection: { profile: "lite", modules: [] } });
    await expect(planPlatform(planDeps([older, other]).deps, query("test"))).rejects.toMatchObject({
      code: "parity-record-missing",
    });
  });

  it("takes the latest completed development install", async () => {
    const later = devRecord({
      planId: "e2e2e2e2e2e2e2e2",
      completedAt: "2026-12-02T10:00:00.000Z",
    });
    const plan = await planPlatform(planDeps([devRecord(), later]).deps, query("test"));
    expect(plan.from.planId).toBe("e2e2e2e2e2e2e2e2");
  });

  it("plans the components at development's versions and the actions development did", async () => {
    const plan = await planPlatform(planDeps().deps, query("test"));
    expect(plan.problems).toEqual([]);
    expect(plan.components.map((c) => [c.id, c.action, c.development])).toEqual([
      ["com.snc.x", "activate", "1.0"],
      ["sn_agents", "install", "2.0.0"],
    ]);
    expect(plan.actions.map((a) => [a.module, a.disposition])).toEqual([
      ["base", "perform"],
      ["agents", "perform"],
      ["agents", "perform"],
    ]);
  });

  it("refuses a component development's install did not record", async () => {
    const record = devRecord({ components: [{ kind: "app", id: "sn_agents", version: "2.0.0" }] });
    const plan = await planPlatform(planDeps([record]).deps, query("test"));
    expect(plan.problems).toEqual([
      expect.stringContaining(
        "plugin com.snc.x is not in development's install (dev, plan d1d1d1d1d1d1d1d1)",
      ),
    ]);
  });

  it("refuses an action development's install did not record with the same parameters", async () => {
    const changed = { ...skills, names: ["Another skill"] };
    const record = devRecord({
      actions: [
        { module: "base", key: actionKey(changed), done: true, script: null },
        ...devRecord().actions.slice(1),
      ],
    });
    const plan = await planPlatform(planDeps([record]).deps, query("test"));
    expect(plan.problems).toEqual([expect.stringContaining("module base: the action")]);
  });

  it("does not repeat an action development did not do", async () => {
    const record = devRecord({
      actions: devRecord().actions.map((a, i) => (i === 0 ? { ...a, done: false } : a)),
    });
    const plan = await planPlatform(planDeps([record]).deps, query("test"));
    expect(plan.actions[0]?.disposition).toBe("not-done");
  });

  it("names development's script hash of each job in the plan and its id", async () => {
    const plan = await planPlatform(planDeps().deps, query("test"));
    const record = devRecord({
      actions: devRecord().actions.map((a) =>
        a.script === null ? a : { ...a, script: "ffffffffffff" },
      ),
    });
    const other = await planPlatform(planDeps([record]).deps, query("test"));
    expect(other.planId).not.toBe(plan.planId);
    expect(platformPlanDocument(plan)).toContain("script 0123456789ab");
  });

  it("holds a data job on production and runs a settings job there", async () => {
    const plan = await planPlatform(planDeps().deps, query("production"));
    expect(plan.actions.map((a) => a.disposition)).toEqual(["perform", "perform", "held"]);
  });

  it("plans no action with --components-only", async () => {
    const plan = await planPlatform(planDeps().deps, query("test", "components-only"));
    expect(plan.actions).toEqual([]);
    expect(plan.components).toHaveLength(2);
  });

  it("plans no metadata, data, settings or update set work, whatever the modules hold", async () => {
    const plan = await planPlatform(planDeps().deps, query("test"));
    expect(Object.keys(plan).sort()).toEqual([
      "actions",
      "basis",
      "components",
      "dependsOn",
      "from",
      "instance",
      "mode",
      "modules",
      "pack",
      "planId",
      "problems",
      "skipped",
      "version",
      "warnings",
    ]);
  });
});
