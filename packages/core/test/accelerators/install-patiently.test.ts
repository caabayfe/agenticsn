import { describe, expect, it } from "bun:test";
import {
  type HowFar,
  type InstallProgress,
  type InstallSteps,
  InstanceUnreachableError,
  installPatiently,
  type Pace,
  planInstall,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.1.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    first: { label: "ITSM: first", components: [{ kind: "plugin", id: "com.snc.pa" }] },
    second: { label: "ITSM: second", dependsOn: ["first"], components: [] },
    third: { label: "ITSM: third", dependsOn: ["second"], components: [] },
  },
  files: {
    "modules/first/source/global/src/fluent/first.now.ts": "// 1",
    "modules/second/source/global/src/fluent/second.now.ts": "// 2",
    "modules/third/source/global/src/fluent/third.now.ts": "// 3",
  },
};

// An install on an instance that is away for the requests `away` says, on a clock that only
// sleeping moves.
async function installing(
  options: {
    pace?: Pace;
    // How often a push finds the instance gone, and how many probes find it still gone.
    failures?: number;
    silent?: number;
    failure?: Error;
    cancelOnSleep?: number;
  } = {},
) {
  const control = new AbortController();
  const { steps, calls } = fakeSteps();
  const counts = { failures: options.failures ?? 0, silent: options.silent ?? 0, probes: 0 };
  const slept: number[] = [];
  const said: { event: InstallProgress; far: HowFar }[] = [];
  const failing: InstallSteps = {
    ...steps,
    push: async (planId, label, signal) => {
      if (label.includes("second") && counts.failures > 0) {
        counts.failures -= 1;
        throw options.failure ?? new InstanceUnreachableError("https://dev1", "ENOTFOUND");
      }
      return steps.push(planId, label, signal);
    },
  };
  const deps = {
    packs: memoryPacks({ itsm: packFiles(PACK) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) =>
        file === "plugins" ? [{ id: "com.snc.pa", active: "inactive", version: "1.0.0" }] : [],
    },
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
    steps: failing,
    journal: memoryJournal().journal,
    now: () => new Date(0),
    progress: (event: InstallProgress, far: HowFar) => said.push({ event, far }),
  };
  const query = {
    pack: "itsm",
    instance: { root: "/w", name: "pdi", kind: "development" },
    modules: ["third"],
    source: { kind: "none" } as const,
    snagentic: "2.17.0",
    signal: control.signal,
  };
  const { planId } = await planInstall(deps, query);
  const result = await installPatiently(
    deps,
    { ...query, confirm: planId },
    {
      pace: options.pace ?? "gentle",
      sleep: async (ms) => {
        slept.push(ms / 1000);
        if (slept.length === options.cancelOnSleep) {
          control.abort();
          throw new DOMException("aborted", "AbortError");
        }
      },
      answers: async () => {
        counts.probes += 1;
        counts.silent -= 1;
        return counts.silent < 0;
      },
    },
  );
  const pushes = calls.filter((c) => c.startsWith("push "));
  return { result, slept, said, calls, pushes, probes: counts.probes };
}

describe("an install that is left alone (ADR-0079)", () => {
  it("rests after a plugin and between modules at a gentle pace, and says so", async () => {
    const { result, slept, said } = await installing();
    expect(result.stopped).toBeNull();
    expect(slept).toEqual([300, 60, 60]);
    expect(said.filter((s) => s.event.kind === "rest")).toHaveLength(3);
    expect(said.at(-1)?.far).toMatchObject({ done: 3, total: 3 });
  });

  it("goes straight on at a steady pace, and stops where the instance stops answering", async () => {
    const fine = await installing({ pace: "steady" });
    expect(fine.slept).toEqual([]);
    const gone = await installing({ pace: "steady", failures: 1 });
    expect(gone.result.stopped).toMatchObject({
      step: "module second",
      code: "instance-unreachable",
    });
    expect(gone.probes).toBe(0);
  });

  it("waits for an instance that stops answering, then goes on from where it was", async () => {
    const { result, pushes, calls, probes, said } = await installing({ failures: 1, silent: 2 });
    expect(result.stopped).toBeNull();
    expect(probes).toBe(3);
    expect(said.filter((s) => s.event.kind === "waiting")).toHaveLength(3);
    expect(pushes).toHaveLength(3);
    expect(calls.filter((c) => c === "activate com.snc.pa")).toHaveLength(1);
  });

  it("gives up after half an hour, with the step it stopped at", async () => {
    const { result, probes } = await installing({ failures: 1, silent: 1000 });
    expect(result.stopped?.step).toBe("module second");
    expect(probes).toBe(30);
  });

  it("leaves alone an instance that goes away again and again", async () => {
    const { result } = await installing({ failures: 1000 });
    expect(result.stopped?.step).toBe("module second");
  });

  it("never goes on by itself after anything else", async () => {
    const { result, probes } = await installing({ failures: 1, failure: new Error("refused") });
    expect(result.stopped?.detail).toBe("refused");
    expect(probes).toBe(0);
  });

  it("stops waiting when the person stops it, with the step it stopped at", async () => {
    const { result } = await installing({ failures: 1, cancelOnSleep: 3 });
    expect(result.stopped?.step).toBe("module second");
  });
});
