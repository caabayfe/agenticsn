import { describe, expect, it } from "bun:test";
import { computeUnitPlan, type JobKind, type ScriptContext } from "@snagentic/core";
import { fakeChecker, governanceOf, unitOf } from "../support/fake-governance";
import { QUERY, unitSetup } from "./unit-fixture";

// The gate checks the jobs the workspace's packs run against the kind each module declares
// (ADR-0066, jobs by risk), so an install or a push refuses a settings job that writes data.
const JOB = "ACC action: switch on";

describe("the gate and the packs' jobs", () => {
  it("passes validate the kind the packs declare for each job", async () => {
    const { deps, project } = unitSetup({ source: "Edited in source." });
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    const job = unitOf("sysauto_script", { description: "Runs once", name: JOB, script: "x" });
    let asked = 0;
    const gated = {
      ...deps,
      governance: governanceOf(
        { [project.path]: { now: [job], base: [] } },
        { checker: fakeChecker(seen) },
      ),
      jobs: async () => {
        asked += 1;
        return new Map<string, JobKind>([[JOB, { kind: "settings" }]]);
      },
    };
    await computeUnitPlan(gated, QUERY);
    // The job's own script, then the job under the job rules.
    expect(seen.map((s) => s.context.job)).toEqual([{ kind: "settings" }, { kind: "settings" }]);
    expect(asked).toBe(1);
  });

  it("checks jobs with no kind when nothing names the packs' jobs", async () => {
    const { deps, project } = unitSetup({ source: "Edited in source." });
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    const job = unitOf("sysauto_script", { description: "Runs once", name: JOB, script: "x" });
    const gated = {
      ...deps,
      governance: governanceOf(
        { [project.path]: { now: [job], base: [] } },
        { checker: fakeChecker(seen) },
      ),
    };
    await computeUnitPlan(gated, QUERY);
    expect(seen.map((s) => s.context.job)).toEqual([null]);
  });
});
