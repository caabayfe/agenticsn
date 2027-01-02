import { describe, expect, it } from "bun:test";
import { installPlanDocument, planInstall } from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The plan lists each module's platform actions, where and when each runs on the planned
// instance, so approving the plan approves them (ADR-0066, decisions 5, 7 and 8, and the split of
// jobs by risk).
const NOW_ASSIST = {
  job: "ACC action: Now Assist and its panel",
  kind: "settings",
  on: ["development", "test", "production"],
  note: "Now Assist and the panel setting on",
};
const SUITE = { job: "ACC action: refresh the problem suite", kind: "settings", note: "ATF" };
const BACKFILL = {
  job: "ACC backfill: problem risk approvals",
  kind: "data",
  after: "promotion",
  on: ["development", "test", "production"],
  affects: { table: "problem", query: "active=true^approval=not requested" },
  note: "marks open problems that need approval",
};
const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.21.0", requires: { snagentic: ">=2.30.0" } },
  modules: {
    foundation: { label: "ITSM: foundation", components: [] },
    ai: {
      label: "ITSM: AI",
      dependsOn: ["foundation"],
      components: [],
      actions: [
        { "run-job": NOW_ASSIST },
        { skills: { names: ["Incident summarization", "Resolution notes generation"] } },
      ],
    },
    problem: {
      label: "ITSM: problem",
      dependsOn: ["foundation"],
      components: [],
      actions: [{ "run-job": SUITE }, { "run-job": BACKFILL }],
      setup: [{ job: "ACC setup: problem", note: "an old setup job" }],
    },
  },
  files: {
    "modules/foundation/source/global/src/fluent/foundation.now.ts": "// foundation",
    "modules/ai/source/global/src/fluent/ai.now.ts": "// ai",
    "modules/problem/source/global/src/fluent/problem.now.ts": "// problem",
  },
};

const query = (kind: string) => ({
  pack: "itsm",
  instance: { root: "/w", name: "pdi15", kind },
  source: { kind: "demo" } as const,
  snagentic: "2.30.0",
  signal: new AbortController().signal,
});

function deps() {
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
    catalog: { available: async () => [], installed: async () => [] },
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

const HEADER = ["| # | Module | Action | Kind | On this instance |", "|---|---|---|---|---|"];

describe("platform actions in the install plan (ADR-0066)", () => {
  it("lists each module's actions, in install order, run after the modules on development", async () => {
    const plan = await planInstall(deps(), query("development"));
    expect(plan.modules.map((m) => [m.id, (m.actions ?? []).length])).toEqual([
      ["foundation", 0],
      ["ai", 2],
      ["problem", 2],
    ]);
    const document = installPlanDocument(plan);
    expect(document).toContain(
      "- **Platform actions:** 4, performed on this instance after the modules, listed at the end of section 2",
    );
    expect(document).toContain(
      [
        ...HEADER,
        "| 1 | ai | run the job **ACC action: Now Assist and its panel** once: Now Assist and the panel setting on | settings | after the modules |",
        "| 2 | ai | activate the skills Incident summarization, Resolution notes generation | – | after the modules |",
        "| 3 | problem | run the job **ACC action: refresh the problem suite** once: ATF | settings | after the modules |",
        "| 4 | problem | run the job **ACC backfill: problem risk approvals** once: marks open problems that need approval (changes problem where active=true^approval=not requested) | data | after the modules |",
      ].join("\n"),
    );
  });

  it("says where each action waits or does not run on a production instance", async () => {
    const document = installPlanDocument(await planInstall(deps(), query("production")));
    expect(document).toContain(
      [
        ...HEADER,
        "| 1 | ai | run the job **ACC action: Now Assist and its panel** once: Now Assist and the panel setting on | settings | with the components |",
        "| 2 | ai | activate the skills Incident summarization, Resolution notes generation | – | with the components |",
        "| 3 | problem | run the job **ACC action: refresh the problem suite** once: ATF | settings | not on production: the module runs it on development and test |",
        "| 4 | problem | run the job **ACC backfill: problem risk approvals** once: marks open problems that need approval (changes problem where active=true^approval=not requested) | data | after promotion, and only with --data-jobs and --change |",
      ].join("\n"),
    );
  });

  it("counts the records a data job would change, read-only, and keeps the count out of the plan id", async () => {
    const asked: string[] = [];
    const counting = (count: number, atLeast: boolean) => ({
      ...deps(),
      affected: {
        count: async (affects: { table: string; query: string }) => {
          asked.push(`${affects.table}: ${affects.query}`);
          return { count, atLeast };
        },
      },
    });
    const twelve = await planInstall(counting(12, false), query("development"));
    expect(asked).toEqual(["problem: active=true^approval=not requested"]);
    expect(twelve.affected).toEqual([
      { module: "problem", job: BACKFILL.job, count: 12, atLeast: false },
    ]);
    expect(installPlanDocument(twelve)).toContain(
      "| 4 | problem | run the job **ACC backfill: problem risk approvals** once: marks open problems that need approval (would change 12 records of problem where active=true^approval=not requested) | data | after the modules |",
    );
    const onTest = await planInstall(counting(3, false), query("test"));
    expect(onTest.affected?.map((a) => a.count)).toEqual([3]);
    const many = await planInstall(counting(500, true), query("development"));
    expect(installPlanDocument(many)).toContain("(would change at least 500 records of problem");
    expect(many.planId).toBe(twelve.planId);
  });

  it("counts nothing when no module it installs has a data job", async () => {
    const asked: string[] = [];
    const counter = {
      count: async (affects: { table: string }) => {
        asked.push(affects.table);
        return { count: 1, atLeast: false };
      },
    };
    const plan = await planInstall(
      { ...deps(), affected: counter },
      { ...query("development"), modules: ["ai"] },
    );
    expect(asked).toEqual([]);
    expect(plan.affected).toBeUndefined();
  });

  it("warns a module that still names setup jobs to move them to actions", async () => {
    const plan = await planInstall(deps(), query("development"));
    expect(plan.warnings).toEqual([
      {
        kind: "author-note",
        text: "module problem: setup jobs are superseded by platform actions (ADR-0066): move each one to actions as a run-job",
      },
    ]);
  });

  it("says nothing of platform actions when no module it installs names one", async () => {
    const plan = await planInstall(deps(), { ...query("development"), modules: ["foundation"] });
    const document = installPlanDocument(plan);
    expect(document).not.toContain("Platform actions");
    expect(plan.warnings.map((w) => w.text).join("\n")).not.toContain("ADR-0066");
  });
});
