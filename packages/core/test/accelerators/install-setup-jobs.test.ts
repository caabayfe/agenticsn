import { describe, expect, it } from "bun:test";
import {
  type AvailableApp,
  installPack,
  installPlanDocument,
  installReportDocument,
  planInstall,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// Modules whose configuration a platform admin applies once, by running an on-demand job, since
// no job or rule may apply it by itself (owner, 2026-12-01): the plan and the report name the jobs
// (ADR-0062).
const MAJOR = { job: "ACC setup: major incident", note: "sets the major incident group" };
const AI = { job: "ACC setup: AI enablement", note: "turns on the assist skills" };
const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.20.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    foundation: { label: "ITSM: foundation", components: [] },
    "major-incident": {
      label: "ITSM: major incident",
      dependsOn: ["foundation"],
      components: [],
      setup: [MAJOR],
    },
    ai: {
      label: "ITSM: AI",
      dependsOn: ["major-incident"],
      components: [{ kind: "app", id: "sn_aia", entitlement: "licensed" }],
      // Named again by a later module: listed once, at its first module.
      setup: [AI, MAJOR],
    },
  },
  files: {
    "modules/foundation/source/global/src/fluent/foundation.now.ts": "// foundation",
    "modules/major-incident/source/global/src/fluent/major.now.ts": "// major",
    "modules/ai/source/global/src/fluent/ai.now.ts": "// ai",
  },
};

const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.27.0",
  signal: new AbortController().signal,
};

const OFFER: readonly AvailableApp[] = [{ scope: "sn_aia", version: "8.3.6", blocked: false }];

function deps(extra: { offer?: readonly AvailableApp[] } = {}) {
  const clock = { ms: 0 };
  return {
    packs: memoryPacks({ itsm: packFiles(PACK) }),
    inventory: { read: async () => [] },
    workspace: {
      mirrorCommit: async () => "m1",
      ...unedited,
      installReports: async () => [],
      installedModules: async () => [],
      includes: async () => true,
      present: async () => [],
      parse: (text: string) => JSON.parse(text),
      previous: async () => ({ written: [], kept: [] }),
      pendingSource: async () => [],
      commit: async () => "c",
      merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
    },
    rehearsal: memoryRehearsal().rehearsal,
    updateSets: { open: async () => [] },
    catalog: { available: async () => extra.offer ?? OFFER, installed: async () => [] },
    templates: {
      tracked: async () => false,
      read: async () => null,
      parse: () => ({ columns: [], rows: [] }),
    },
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
    steps: fakeSteps().steps,
    journal: memoryJournal().journal,
    now: () => {
      clock.ms += 1000;
      return new Date(clock.ms);
    },
  };
}

const RUN_ONCE =
  "**After the install, run once** (System Definition > Scheduled Jobs: open each job and click *Execute Now*, in this order)";

describe("setup jobs to run once after the install (ADR-0062)", () => {
  it("plans each installed module's setup jobs, in install order, each job once", async () => {
    const plan = await planInstall(deps(), QUERY);
    expect(plan.modules.map((m) => [m.id, m.setup ?? []])).toEqual([
      ["foundation", []],
      ["major-incident", [MAJOR]],
      ["ai", [AI, MAJOR]],
    ]);
    const document = installPlanDocument(plan);
    expect(document).toContain(
      "- **After the install:** 2 setup job(s) to run once, listed at the end of section 2",
    );
    expect(document).toContain(
      `${RUN_ONCE}. The modules ship these on-demand jobs instead of jobs or rules that apply their configuration by themselves: the install does not run them, and until each has run, its module is not fully set up.`,
    );
    expect(document).toContain(
      [
        "| # | Job | Module | What it sets up |",
        "|---|---|---|---|",
        "| 1 | ACC setup: major incident | major-incident, ai | sets the major incident group |",
        "| 2 | ACC setup: AI enablement | ai | turns on the assist skills |",
      ].join("\n"),
    );
  });

  it("leaves out the setup jobs of a module it skips", async () => {
    const plan = await planInstall(deps({ offer: [] }), QUERY);
    expect(plan.skipped.map((m) => m.id)).toEqual(["ai"]);
    const document = installPlanDocument(plan);
    expect(document).toContain("| 1 | ACC setup: major incident | major-incident |");
    expect(document).not.toContain("ACC setup: AI enablement");
  });

  it("says nothing of setup jobs when no module it installs names one", async () => {
    const document = installPlanDocument(
      await planInstall(deps(), { ...QUERY, modules: ["foundation"] }),
    );
    expect(document).not.toContain("run once");
    expect(document).not.toContain("**After the install:**");
  });

  it("names the setup jobs to run next in the report of a finished install", async () => {
    const plan = await planInstall(deps(), QUERY);
    const result = await installPack(deps(), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    const record = { planId: plan.planId, startedAt: "t", steps: result.steps };
    const report = installReportDocument(plan, record, null);
    expect(report).toContain(
      [
        "**Next: run once** (System Definition > Scheduled Jobs: open each job and click *Execute Now*, in this order). Until each has run, its module is not fully set up.",
        "",
        "| # | Job | Module | What it sets up |",
        "|---|---|---|---|",
        "| 1 | ACC setup: major incident | major-incident, ai | sets the major incident group |",
        "| 2 | ACC setup: AI enablement | ai | turns on the assist skills |",
      ].join("\n"),
    );
  });

  it("names no setup job in the report of a stopped install, nor those of a module the run left out", async () => {
    const plan = await planInstall(deps(), QUERY);
    const step = (name: string, outcome: "done" | "skipped" | "stopped") => ({
      step: name,
      outcome,
      detail: "d",
      seconds: 1,
    });
    const stopped = step("module major-incident", "stopped");
    const record = { planId: plan.planId, startedAt: "t" };
    expect(installReportDocument(plan, { ...record, steps: [stopped] }, stopped)).not.toContain(
      "run once",
    );
    const leftOut = installReportDocument(
      plan,
      {
        ...record,
        steps: [
          step("skip module ai", "skipped"),
          step("module foundation", "done"),
          step("module major-incident", "done"),
        ],
      },
      null,
    );
    expect(leftOut).toContain("| 1 | ACC setup: major incident | major-incident |");
    expect(leftOut).not.toContain("ACC setup: AI enablement");
  });
});
