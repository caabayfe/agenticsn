import { describe, expect, it } from "bun:test";
import { type InstallRecord, installPack, packStatus, planInstall } from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// A stopped install continues without the person retyping what it was asked (ADR-0071).
const PACK: PackFixture = {
  pack: {
    id: "itsm",
    version: "0.1.0",
    requires: { snagentic: ">=2.1.0" },
    licences: { "itsm-pro": "ITSM Professional" },
    profiles: { core: ["incident"] },
  },
  modules: {
    incident: {
      label: "ITSM: incident",
      components: [{ kind: "plugin", id: "com.snc.incident.mim" }],
    },
  },
  files: { "modules/incident/source/global/src/fluent/incident.now.ts": "// incident" },
};

const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi2", kind: "development" },
  source: { kind: "none" } as const,
  snagentic: "2.36.0",
  signal: new AbortController().signal,
};

function world(steps = fakeSteps(), journal = memoryJournal()) {
  const clock = { ms: 0 };
  const deps = {
    packs: memoryPacks({ itsm: packFiles(PACK) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) =>
        file === "plugins"
          ? [{ id: "com.snc.incident.mim", active: "active", version: "1.0.0" }]
          : [],
    },
    workspace: {
      pendingSource: async () => [],
      mirrorCommit: async () => "m1",
      installReports: async () => [],
      installedModules: async () => [],
      includes: async () => true,
      present: async () => [],
      parse: (text: string) => JSON.parse(text),
      previous: async () => ({ written: [], kept: [] }),
      commit: async () => "c",
      merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
    },
    updateSets: { open: async () => [] },
    catalog: { available: async () => [] },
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
    const asked = { ...QUERY, profile: "core", licences: ["itsm-pro"] };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    const result = await installPack(deps, { ...asked, confirm: plan.planId });
    expect(result.stopped?.step).toBe("module incident");
    expect(journal.state.record?.request).toEqual({
      profile: "core",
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
    const asked = { ...QUERY, profile: "core" };
    const { deps, journal } = world(fakeSteps({ notApplied: { incident: 1 } }));
    const plan = await planInstall(deps, asked);
    await installPack(deps, { ...asked, confirm: plan.planId });
    const again = world(fakeSteps({ notApplied: { incident: 1 } }), journal);
    await installPack(again.deps, { ...asked, confirm: plan.planId });
    expect(journal.state.record?.request).toEqual({ profile: "core", source: { kind: "none" } });
  });

  it("says nothing of the request for a journal written before installs kept it", async () => {
    const before: InstallRecord = { planId: "p", startedAt: "s", steps: [] };
    const { deps } = world(fakeSteps(), memoryJournal(before));
    expect((await packStatus(deps, STATUS)).unfinished?.request).toBeNull();
  });
});
