import { describe, expect, it } from "bun:test";
import { type InstallProgress, InstallSyncConfirmedError, installPack } from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// --sync (ADR-0071): the plan is made from the instance as it is now, without a pull by hand.
const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.1.0", requires: { snagentic: ">=2.1.0" } },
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

// A mirror that holds the instance's components only once it has been pulled.
function world() {
  const steps = fakeSteps();
  const events: InstallProgress[] = [];
  const schema = { refreshed: 0 };
  const pulled = () => steps.calls.includes("refresh");
  const clock = { ms: 0 };
  const deps = {
    packs: memoryPacks({ itsm: packFiles(PACK) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) => {
        if (!pulled()) return null;
        return file === "plugins"
          ? [{ id: "com.snc.incident.mim", active: "active", version: "1.0.0" }]
          : [];
      },
    },
    workspace: {
      pendingSource: async () => [],
      mirrorCommit: async () => (pulled() ? "m2" : null),
      ...unedited,
      installReports: async () => [],
      installedModules: async () => [],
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
    schema: {
      ready: async () => pulled(),
      fieldsOf: async () => [],
      refresh: () => {
        schema.refreshed += 1;
      },
    },
    steps: steps.steps,
    journal: memoryJournal().journal,
    progress: (event: InstallProgress) => events.push(event),
    now: () => {
      clock.ms += 1000;
      return new Date(clock.ms);
    },
  };
  return { deps, steps, events, schema };
}

describe("accelerator install --sync (ADR-0071)", () => {
  it("cannot plan from a mirror that was never pulled", async () => {
    const { deps, steps } = world();
    const result = await installPack(deps, QUERY);
    expect(result.plan.problems).toContain(
      "pull pdi2 first: the mirror has no component inventory",
    );
    expect(steps.calls).toEqual([]);
  });

  it("pulls and integrates before it plans, when asked", async () => {
    const { deps, steps, schema } = world();
    const result = await installPack(deps, { ...QUERY, sync: true });
    expect(steps.calls[0]).toBe("refresh");
    expect(schema.refreshed).toBe(1);
    expect(result.plan.problems).toEqual([]);
    expect(result.plan.modules.map((m) => m.id)).toEqual(["incident"]);
    expect(result.plan.basis.mirrorCommit).toBe("m2");
  });

  it("says that it syncs, and when it is done", async () => {
    const { deps, events } = world();
    await installPack(deps, { ...QUERY, sync: true });
    expect(events).toEqual([
      { kind: "start", step: "pull and integrate before planning", place: null },
      {
        kind: "end",
        place: null,
        step: "pull and integrate before planning",
        outcome: "done",
        detail: "the plan reads the instance as it is now",
        seconds: 1,
      },
    ]);
  });

  it("plans only: a sync writes no journal and runs no install step", async () => {
    const { deps, steps } = world();
    const result = await installPack(deps, { ...QUERY, sync: true });
    expect(result.steps).toEqual([]);
    expect(result.reportPath).toBeNull();
    expect(await deps.journal.read()).toBeNull();
    expect(steps.calls.filter((c) => c !== "refresh" && !c.startsWith("write "))).toEqual([]);
  });

  it("refuses --sync with --confirm: the approved plan holds the mirror it was made from", async () => {
    const { deps, steps } = world();
    const run = installPack(deps, { ...QUERY, sync: true, confirm: "abc123" });
    await expect(run).rejects.toBeInstanceOf(InstallSyncConfirmedError);
    await expect(run).rejects.toMatchObject({ code: "install-sync-confirmed", category: "usage" });
    expect(steps.calls).toEqual([]);
  });
});
