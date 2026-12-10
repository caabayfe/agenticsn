import { describe, expect, it } from "bun:test";
import { renderPlatform } from "../../src/registry/accelerator-install-platform-render";

const PLAN = {
  pack: "itsm",
  version: "1.0.0",
  instance: "uat",
  kind: "test",
  mode: "platform" as const,
  from: { instance: "dev", planId: "d1" },
  planId: "abc",
  planPath: "accelerators/installs/uat/itsm-abc/plan.md",
  reportPath: null,
  components: [
    { id: "plugin com.snc.x", action: "activate", version: "1.0" },
    { id: "app sn_agents", action: "none", version: "2.0.0" },
  ],
  actions: [
    { step: "base: skills", disposition: "perform" },
    { step: "agents: run-job", disposition: "held" },
  ],
  problems: [],
  warnings: ["app sn_agents is 1.9 here and 2.0.0 on dev"],
  steps: [],
  stopped: null,
  drift: [],
};
const RUN = {
  ...PLAN,
  reportPath: "accelerators/installs/uat/itsm-abc/report.md",
  steps: [{ step: "activate com.snc.x", outcome: "done", detail: "active after 2 s" }],
};

// What the admin reads from accelerator install-platform.
describe("accelerator install-platform output", () => {
  it("shows the plan and the command that runs it with the installer account", () => {
    const text = renderPlatform(PLAN);
    expect(text).toContain("at parity with dev (plan d1)");
    expect(text).toContain("components: 1 to change, 1 already as development has them");
    expect(text).toContain("platform actions: 1 to perform, 1 not here");
    expect(text).toContain("  - app sn_agents is 1.9 here");
    expect(text).toContain("--confirm abc --installer <account>");
  });

  it("asks to resolve the problems first, and says when no action runs", () => {
    const text = renderPlatform({ ...PLAN, mode: "components-only", problems: ["no record"] });
    expect(text).toContain("platform actions: none (--components-only)");
    expect(text).toContain("next: resolve the problems, then plan again");
  });

  it("shows each step and says the instance is at parity", () => {
    const text = renderPlatform(RUN);
    expect(text).toContain("  done    activate com.snc.x: active after 2 s");
    expect(text).toContain(
      "at parity with dev; report: accelerators/installs/uat/itsm-abc/report.md",
    );
  });

  it("lists the drift, reported and not fixed", () => {
    const text = renderPlatform({ ...RUN, drift: ["plugin com.snc.x: inactive here"] });
    expect(text).toContain("drift from development (reported, not fixed):");
    expect(text).toContain("finished with 1 difference(s) from dev");
  });

  it("says how to resume a stopped run", () => {
    const text = renderPlatform({ ...RUN, stopped: { step: "activate com.snc.x" } });
    expect(text).toContain("stopped at activate com.snc.x: run the same command again to resume");
  });
});
