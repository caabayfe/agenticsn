import { describe, expect, it } from "bun:test";
import {
  type InstalledModule,
  type InstallRecord,
  installPack,
  installPlanDocument,
  installReportDocument,
  modulesInstalledBy,
  planInstall,
  RequiredModulesMissingError,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The plan checks each module's requirement on another pack's module against the install reports
// committed for the instance, and never installs another pack (ADR-0068, decisions 2 and 4).

const WHY = "asks ServiceNow for AI Search; this module needs it on";
const head = (id: string) => ({ id, version: "1.0.0", requires: { snagentic: ">=2.30.0" } });
const ITSM: PackFixture = {
  pack: head("itsm"),
  modules: {
    "ai-search": {
      label: "ITSM: AI Search",
      // Its own requirement is not followed: one level only.
      requires: [{ pack: "csdm", module: "base", why: "services" }],
    },
    incident: { label: "ITSM: incident" },
  },
};
const AI: PackFixture = {
  pack: head("ai"),
  modules: {
    "ai-enablement": {
      label: "AI: enablement",
      requires: [
        { pack: "itsm", module: "ai-search", why: WHY },
        { pack: "itsm", module: "incident", why: "summaries of incidents" },
      ],
    },
    other: { label: "AI: other" },
  },
  files: { "modules/ai-enablement/source/global/src/fluent/ai.now.ts": "// ai" },
};
const CSDM: PackFixture = { pack: head("csdm"), modules: { base: { label: "CSDM: base" } } };

const REPORT = "accelerators/installs/pdi15/itsm-0123abcd/report.md";

function deps(installed: Record<string, readonly InstalledModule[]>, asked: string[] = []) {
  const clock = { ms: 0 };
  const steps = fakeSteps();
  return {
    steps,
    deps: {
      packs: memoryPacks({ ai: packFiles(AI), itsm: packFiles(ITSM), csdm: packFiles(CSDM) }),
      inventory: { read: async () => [] },
      workspace: {
        mirrorCommit: async () => "m1",
        ...unedited,
        installReports: async () => [],
        installedModules: async (pack: string, instance: string) => {
          asked.push(`${pack} on ${instance}`);
          return installed[pack] ?? [];
        },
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
      steps: steps.steps,
      journal: memoryJournal().journal,
      now: () => {
        clock.ms += 1000;
        return new Date(clock.ms);
      },
    },
  };
}

const query = (modules: string[] = ["ai-enablement"]) => ({
  pack: "ai",
  modules,
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.30.0",
  signal: new AbortController().signal,
});

const BOTH: Record<string, readonly InstalledModule[]> = {
  itsm: [
    { module: "ai-search", report: REPORT },
    { module: "incident", report: REPORT },
  ],
};

const SECTION = [
  "**Modules of other packs they require** (ADR-0068): installed on the instance by another pack's install, never by this one.",
  "",
  "| Module | Requires | Why | Installed by |",
  "|---|---|---|---|",
  `| ai-enablement | itsm ai-search | ${WHY} | ${REPORT} |`,
  `| ai-enablement | itsm incident | summaries of incidents | ${REPORT} |`,
].join("\n");

describe("requirements on other packs' modules in the install plan (ADR-0068)", () => {
  it("shows each requirement the instance's install reports show installed as met, with the report", async () => {
    const { deps: d } = deps(BOTH);
    const plan = await planInstall(d, query());
    expect(plan.problems).toEqual([]);
    // One level only: not the required module's own requirement on csdm.
    expect(plan.requirements).toEqual([
      { module: "ai-enablement", pack: "itsm", requires: "ai-search", why: WHY, report: REPORT },
      {
        module: "ai-enablement",
        pack: "itsm",
        requires: "incident",
        why: "summaries of incidents",
        report: REPORT,
      },
    ]);
    expect(installPlanDocument(plan)).toContain(SECTION);
  });

  it("refuses the plan when a required module is not installed, naming the exact command", async () => {
    const { deps: d, steps } = deps({ itsm: [{ module: "incident", report: REPORT }] });
    const refused = await planInstall(d, query()).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RequiredModulesMissingError);
    expect(refused).toMatchObject({
      code: "required-module-missing",
      message: `module ai-enablement requires itsm ai-search (${WHY}), which no install report on pdi15 shows installed: the install never installs another pack's modules`,
      hint: "snagentic accelerator install itsm pdi15 --modules ai-search",
    });
    await expect(installPack(d, query())).rejects.toThrow(RequiredModulesMissingError);
    expect(steps.files.size).toBe(0);
  });

  it("names every missing module of a pack in one command", async () => {
    const { deps: d } = deps({});
    await expect(planInstall(d, query())).rejects.toMatchObject({
      hint: "snagentic accelerator install itsm pdi15 --modules ai-search --modules incident",
    });
  });

  it("checks only the requirements of the modules it installs", async () => {
    const plan = await planInstall(deps({}).deps, query(["other"]));
    expect(plan.modules.map((m) => m.id)).toEqual(["other"]);
    expect(plan).not.toHaveProperty("requirements");
    expect(installPlanDocument(plan)).not.toContain("Modules of other packs");
  });

  it("states each requirement and where it was met in the install report", async () => {
    const { deps: d } = deps(BOTH);
    const plan = await planInstall(d, query());
    const record: InstallRecord = { planId: plan.planId, startedAt: "t", steps: [] };
    expect(installReportDocument(plan, record, null)).toContain(SECTION);
  });
});

describe("the modules an install report shows installed (ADR-0068, decision 4)", () => {
  it("reads modules delivered, held as built, or delivered together as already installed", () => {
    const report = [
      "# Install report: itsm 1.0.0 on pdi15",
      "",
      "| Step | Outcome | Detail | Seconds |",
      "|---|---|---|---|",
      "| activate com.snc.x | done | active | 3 |",
      "| modules already installed: foundation, incident | done | 4 unit(s) into x | 9 |",
      "| module ai-search | done | 2 unit(s) into snagentic: ITSM: AI Search 1.0.0 | 5 |",
      "| module problem | skipped | the instance already holds it as built | 1 |",
      "| module change | **stopped** | push failed | 2 |",
      "| skip module major | done | needs a refused component | 0 |",
    ].join("\n");
    expect(modulesInstalledBy(report)).toEqual(["foundation", "incident", "ai-search", "problem"]);
  });

  it("reads back what the install report it writes says", async () => {
    const { deps: d } = deps(BOTH);
    const plan = await planInstall(d, query());
    const record: InstallRecord = {
      planId: plan.planId,
      startedAt: "t",
      steps: [{ step: "module ai-enablement", outcome: "done", detail: "1 unit(s)", seconds: 1 }],
    };
    expect(modulesInstalledBy(installReportDocument(plan, record, null))).toEqual([
      "ai-enablement",
    ]);
  });
});
