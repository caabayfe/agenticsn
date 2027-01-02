import { describe, expect, it } from "bun:test";
import {
  type InstallRecord,
  installPack,
  installPlanDocument,
  packStatus,
  planInstall,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// A stopped install continues without the person retyping what it was asked (ADR-0071).
const PACK: PackFixture = {
  pack: {
    id: "itsm",
    version: "0.1.0",
    requires: { snagentic: ">=2.1.0" },
    licences: { "itsm-pro": "ITSM Professional" },
    processes: {
      incident: "Incident",
      change: "Change",
      analytics: { label: "Analytics", when: "Managers want trends", follows: true },
    },
  },
  modules: {
    change: { label: "ITSM: change", process: "change" },
    calls: {
      label: "ITSM: calls",
      process: "analytics",
      requires: [{ pack: "ai", module: "usage", why: "counts its calls" }],
    },
    "change-trends": {
      label: "ITSM: change trends",
      process: "analytics",
      dependsOn: ["change"],
    },
    trends: { label: "ITSM: trends", process: "analytics", dependsOn: ["incident"] },
    incident: {
      label: "ITSM: incident",
      process: "incident",
      components: [{ kind: "plugin", id: "com.snc.incident.mim" }],
    },
  },
  files: { "modules/incident/source/global/src/fluent/incident.now.ts": "// incident" },
};

const AI: PackFixture = {
  pack: { id: "ai", version: "0.1.0", requires: { snagentic: ">=2.1.0" } },
  modules: { usage: { label: "AI: usage" } },
};

const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi2", kind: "development" },
  source: { kind: "none" } as const,
  snagentic: "2.36.0",
  signal: new AbortController().signal,
};

function world(
  steps = fakeSteps(),
  journal = memoryJournal(),
  installed: Readonly<Record<string, readonly string[]>> = {},
) {
  const clock = { ms: 0 };
  const deps = {
    packs: memoryPacks({ itsm: packFiles(PACK), ai: packFiles(AI) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) =>
        file === "plugins"
          ? [{ id: "com.snc.incident.mim", active: "active", version: "1.0.0" }]
          : [],
    },
    workspace: {
      pendingSource: async () => [],
      mirrorCommit: async () => "m1",
      ...unedited,
      installReports: async () => [],
      installedModules: async (pack: string) =>
        (installed[pack] ?? []).map((module) => ({ module, report: "r.md" })),
      includes: async () => true,
      present: async () => [],
      parse: (text: string) => JSON.parse(text),
      previous: async () => ({ written: [], kept: [] }),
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
    journal: journal.journal,
    now: () => {
      clock.ms += 1000;
      return new Date(clock.ms);
    },
  };
  return { deps, journal };
}

const STATUS = { pack: "itsm", instance: QUERY.instance, snagentic: "2.36.0", signedIn: true };

describe("what an install was asked (ADR-0071)", () => {
  it("keeps what the install was asked, so a stopped one continues without retyping", async () => {
    const asked = { ...QUERY, modules: ["incident"], licences: ["itsm-pro"] };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    const result = await installPack(deps, { ...asked, confirm: plan.planId });
    expect(result.stopped?.step).toBe("module incident");
    expect(journal.state.record?.request).toEqual({
      modules: ["incident"],
      source: { kind: "none" },
      licences: ["itsm-pro"],
    });
    const status = await packStatus(deps, STATUS);
    expect(status.unfinished?.request).toEqual(journal.state.record?.request ?? null);
  });

  it("keeps the modules named and the folder the data comes from", async () => {
    const asked = {
      ...QUERY,
      modules: ["incident"],
      source: { kind: "directory", directory: "/clients/acme/data" } as const,
    };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    await installPack(deps, { ...asked, confirm: plan.planId });
    expect(journal.state.record?.request).toEqual({
      modules: ["incident"],
      source: { kind: "directory", directory: "/clients/acme/data" },
    });
  });

  it("keeps the first run's request when a run resumes", async () => {
    const asked = { ...QUERY, modules: ["incident"] };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    await installPack(deps, { ...asked, confirm: plan.planId });
    const again = world(fakeSteps({ notApplied: { incident: 1 } }), journal);
    await installPack(again.deps, { ...asked, confirm: plan.planId });
    expect(journal.state.record?.request).toEqual({
      modules: ["incident"],
      source: { kind: "none" },
    });
  });

  it("says nothing of the request for a journal written before installs kept it", async () => {
    const before: InstallRecord = { planId: "p", startedAt: "s", steps: [] };
    const { deps } = world(fakeSteps(), memoryJournal(before));
    expect((await packStatus(deps, STATUS)).unfinished?.request).toBeNull();
  });

  // ADR-0084: the choice is by process, and the plan says what it left out.
  it("plans several processes, and names what a following one leaves out", async () => {
    const { deps } = world();
    const plan = await planInstall(deps, { ...QUERY, processes: ["incident", "analytics"] });
    expect(plan.problems).toEqual([]);
    expect(plan.modules.map((m) => m.id)).toEqual(["incident", "trends"]);
    expect(plan.skipped).toEqual([
      { id: "calls", reason: "waits for ai/usage: neither picked nor installed" },
      { id: "change-trends", reason: "waits for change (Change): neither picked nor installed" },
    ]);
    const text = installPlanDocument(plan);
    expect(text).toContain("processes `incident`, `analytics`");
    expect(text).toContain("--processes incident analytics ");
  });

  it("follows what the install reports show on the instance, another pack's modules too", async () => {
    const installed = { itsm: ["change"], ai: ["usage"] };
    const { deps } = world(fakeSteps(), memoryJournal(), installed);
    const plan = await planInstall(deps, { ...QUERY, processes: ["analytics"] });
    expect(plan.modules.map((m) => m.id)).toEqual(["calls", "change", "change-trends"]);
    expect(plan.skipped.map((m) => m.id)).toEqual(["trends"]);
  });

  it("refuses a plan whose every module waits for another", async () => {
    const { deps } = world();
    const plan = await planInstall(deps, { ...QUERY, processes: ["analytics"] });
    expect(plan.modules).toEqual([]);
    expect(plan.problems).toEqual([
      "nothing to install: every module picked is left out (see why with the modules left out)",
    ]);
  });

  it("names a process the pack does not have", async () => {
    const { deps } = world();
    const plan = await planInstall(deps, { ...QUERY, processes: ["incident", "cmdb"] });
    expect(plan.problems).toEqual(["the pack has no process cmdb"]);
  });

  it("keeps the processes asked for, and plans another choice under another id", async () => {
    const asked = { ...QUERY, processes: ["incident"] };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    expect(plan.planId).not.toBe(
      (await planInstall(deps, { ...QUERY, modules: ["incident"] })).planId,
    );
    await installPack(deps, { ...asked, confirm: plan.planId });
    expect(journal.state.record?.request).toEqual({
      processes: ["incident"],
      source: { kind: "none" },
    });
  });
});
