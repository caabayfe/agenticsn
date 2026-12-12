import { describe, expect, it } from "bun:test";
import { installPlatform, planPlatform, StoreAppNotOfferedError } from "@snagentic/core";
import { memoryPacks, packFiles } from "../support/memory-packs";
import { devRecord, fakeInstaller, PACK, query, runDeps } from "../support/platform-fakes";

// Running a test or production install (ADR-0038 §5, ADR-0066 d6): components at development's
// versions, the actions development did, then a read-only check; drift is reported, not fixed.
async function planned(kind = "test", mode: "platform" | "components-only" = "platform") {
  const fake = fakeInstaller();
  const run = runDeps(fake.installer);
  const plan = await planPlatform(run.deps, query(kind, mode));
  return { fake, run, plan };
}

describe("running a test or production install", () => {
  it("writes the plan and changes nothing without --confirm", async () => {
    const { fake, run } = await planned();
    const result = await installPlatform(run.deps, query("test"));
    expect(result.reportPath).toBeNull();
    expect(fake.calls).toEqual([]);
    expect([...run.files.keys()]).toEqual([
      `accelerators/installs/uat/itsm-${result.plan.planId}/plan.md`,
    ]);
    expect(run.files.get(result.planPath)).toContain("**It will not:** deliver metadata");
  });

  it("refuses to run without the installer credential", async () => {
    const run = runDeps(null);
    const plan = await planPlatform(run.deps, query("test"));
    await expect(
      installPlatform(run.deps, { ...query("test"), confirm: plan.planId }),
    ).rejects.toMatchObject({ code: "installer-credential-required" });
  });

  it("refuses a plan id that is not the current plan's", async () => {
    const { run } = await planned();
    await expect(
      installPlatform(run.deps, { ...query("test"), confirm: "0000" }),
    ).rejects.toMatchObject({ code: "install-plan-changed" });
  });

  it("refuses to run a plan with a component development did not install", async () => {
    const fake = fakeInstaller();
    const records = [
      devRecord({ components: [{ kind: "app", id: "sn_agents", version: "2.0.0" }] }),
    ];
    const run = runDeps(fake.installer, records);
    const plan = await planPlatform(run.deps, query("test"));
    await expect(
      installPlatform(run.deps, { ...query("test"), confirm: plan.planId }),
    ).rejects.toMatchObject({ code: "install-blocked" });
    expect(fake.calls).toEqual([]);
  });

  it("installs the components at development's versions, performs the actions, and finds no drift", async () => {
    const { fake, run, plan } = await planned();
    const result = await installPlatform(run.deps, { ...query("test"), confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(result.drift).toEqual([]);
    expect(fake.calls).toEqual([
      "activate com.snc.x",
      "install sn_agents 2.0.0",
      "apart",
      "check Incident summarization",
      "apply Incident summarization",
      "check Incident summarization",
      "check ACC action: Now Assist",
      "apply ACC action: Now Assist",
      "check ACC backfill: approvals",
      "apply ACC backfill: approvals",
      "check Incident summarization",
    ]);
    expect(result.steps.at(-1)).toMatchObject({
      step: "check parity with development",
      detail: "at parity with dev",
    });
    expect(run.commits).toEqual([[result.planPath, result.reportPath ?? ""]]);
    expect(run.memory.state.cleared).toBe(true);
  });

  it("leaves out the modules of a licensed component the instance refuses, and their actions", async () => {
    const fake = fakeInstaller();
    fake.installer.installApp = async (scope) => {
      throw new StoreAppNotOfferedError("uat", scope);
    };
    const run = runDeps(fake.installer);
    const agents = PACK.modules["agents"] ?? {};
    const licensed = { kind: "app", id: "sn_agents", minVersion: null, entitlement: "licensed" };
    run.deps.packs = memoryPacks({
      itsm: packFiles({
        ...PACK,
        modules: { ...PACK.modules, agents: { ...agents, components: [licensed] } },
      }),
    });
    const plan = await planPlatform(run.deps, query("test"));
    const result = await installPlatform(run.deps, { ...query("test"), confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(fake.calls.filter((c) => c.startsWith("apply"))).toEqual([
      "apply Incident summarization",
    ]);
    expect(result.steps.find((s) => s.step.startsWith("install sn_agents"))).toMatchObject({
      outcome: "skipped",
      detail: expect.stringContaining("refused by the instance"),
    });
  });

  it("resumes a stopped run without asking again for what it already did", async () => {
    const { fake, run, plan } = await planned("test", "components-only");
    const install = fake.installer.installApp;
    fake.installer.installApp = async () => {
      throw new Error("the connection was reset");
    };
    const approved = { ...query("test", "components-only"), confirm: plan.planId };
    const first = await installPlatform(run.deps, approved);
    expect(first.stopped?.step).toBe("install sn_agents 2.0.0");
    fake.installer.installApp = install;
    const second = await installPlatform(run.deps, approved);
    expect(second.stopped).toBeNull();
    expect(fake.calls).toEqual(["activate com.snc.x", "install sn_agents 2.0.0"]);
  });

  it("installs components only with --components-only", async () => {
    const { fake, run, plan } = await planned("test", "components-only");
    await installPlatform(run.deps, { ...query("test", "components-only"), confirm: plan.planId });
    expect(fake.calls).toEqual(["activate com.snc.x", "install sn_agents 2.0.0"]);
  });

  it("holds a data job on production", async () => {
    const { fake, run, plan } = await planned("production");
    const result = await installPlatform(run.deps, {
      ...query("production"),
      confirm: plan.planId,
    });
    expect(fake.calls).not.toContain("apply ACC backfill: approvals");
    expect(result.steps.find((s) => s.step.includes("ACC backfill"))).toMatchObject({
      outcome: "skipped",
      detail: expect.stringContaining("held"),
    });
  });

  it("stops before running a job whose script is not development's", async () => {
    const fake = fakeInstaller({ script: "aaaaaaaaaaaa" });
    const run = runDeps(fake.installer);
    const plan = await planPlatform(run.deps, query("test"));
    const result = await installPlatform(run.deps, { ...query("test"), confirm: plan.planId });
    expect(result.stopped?.detail).toContain("development ran script 0123456789ab");
    expect(fake.calls).not.toContain("apply ACC action: Now Assist");
  });

  it("waits for promotion when the job is not on the instance yet, and reports it as drift", async () => {
    const fake = fakeInstaller({ missingJob: true });
    const run = runDeps(fake.installer);
    const plan = await planPlatform(run.deps, query("test"));
    const result = await installPlatform(run.deps, { ...query("test"), confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(fake.calls.filter((c) => c.startsWith("apply"))).toEqual([
      "apply Incident summarization",
    ]);
    expect(result.drift).toEqual([
      expect.stringContaining(
        "run-job ACC action: Now Assist: not run here (not possible yet: waiting for promotion",
      ),
      expect.stringContaining("run-job ACC backfill: approvals: not run here"),
    ]);
  });

  it("reports what is not at parity after the run and fixes nothing", async () => {
    const fake = fakeInstaller({ stuck: true });
    const run = runDeps(fake.installer);
    run.deps.refresh = async () => {};
    const plan = await planPlatform(run.deps, query("test", "components-only"));
    const result = await installPlatform(run.deps, {
      ...query("test", "components-only"),
      confirm: plan.planId,
    });
    expect(result.drift).toEqual([
      "plugin com.snc.x: inactive here",
      "app sn_agents: missing here",
    ]);
    expect(run.files.get(result.reportPath ?? "")).toContain(
      "Drift from development (reported, not fixed)",
    );
  });
});
