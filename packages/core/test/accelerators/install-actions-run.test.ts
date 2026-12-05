import { describe, expect, it } from "bun:test";
import {
  type ActionCheck,
  type InstallRecord,
  installPack,
  type PlatformAction,
  type PlatformActions,
  planInstall,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// The install performs each module's platform actions on a development instance, after the
// modules, their data and their settings: check, apply, check again, each in snagentic's own
// update set set to ignore, so promotion never repeats them (ADR-0066, decisions 1, 2 and 5).
const NOW_ASSIST = {
  job: "ACC action: Now Assist and its panel",
  kind: "settings",
  note: "Now Assist and the panel setting on",
};
const SKILLS = { names: ["Incident summarization"] };
const OTTO = { deployment: "ServiceNow Otto panel - Platform (default)" };
const PACK: PackFixture = {
  pack: { id: "ai", version: "1.0.0", requires: { snagentic: ">=2.30.0" } },
  modules: {
    core: {
      label: "AI: core",
      components: [],
      actions: [{ "run-job": NOW_ASSIST }, { skills: SKILLS }, { assistant: OTTO }],
    },
  },
  files: { "modules/core/source/global/src/fluent/core.now.ts": "// core" },
};

const QUERY = {
  pack: "ai",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.30.0",
  signal: new AbortController().signal,
};

const keyOf = (a: PlatformAction) =>
  a.type === "skills" ? a.names.join(", ") : a.type === "assistant" ? a.deployment : a.job;

// An instance whose actions start in the given states; an applied action is done afterwards,
// unless `stuck` names it.
function memoryActions(start: Record<string, ActionCheck>, stuck: readonly string[] = []) {
  const states = new Map(Object.entries(start));
  const log: string[] = [];
  let apart = false;
  const actions: PlatformActions = {
    async check(action) {
      log.push(`check ${keyOf(action)}`);
      return states.get(keyOf(action)) ?? { state: "applies" };
    },
    async apply(action) {
      log.push(`apply ${keyOf(action)}${apart ? " (apart)" : ""}`);
      if (!stuck.includes(keyOf(action))) {
        states.set(keyOf(action), { state: "done", detail: "on" });
      }
    },
    async apart(work) {
      log.push("open the ignore set");
      apart = true;
      try {
        return await work();
      } finally {
        apart = false;
        log.push("ignore set closed, preferences back");
      }
    },
  };
  return { actions, log };
}

function deps(actions: PlatformActions | null, start: InstallRecord | null = null) {
  const clock = { ms: 0 };
  const memory = memoryJournal(start);
  return {
    memory,
    deps: {
      packs: memoryPacks({ ai: packFiles(PACK) }),
      inventory: { read: async () => [] },
      workspace: {
        mirrorCommit: async () => "m1",
        installReports: async () => [],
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
      ...(actions === null ? {} : { actions }),
      steps: fakeSteps().steps,
      journal: memory.journal,
      now: () => {
        clock.ms += 1000;
        return new Date(clock.ms);
      },
    },
  };
}

const actionSteps = <T extends { readonly step: string }>(steps: readonly T[]) =>
  steps.filter((s) => s.step.startsWith("platform action"));

describe("performing platform actions on development (ADR-0066)", () => {
  it("checks, applies and checks again each action, in order, inside one ignore set", async () => {
    const fake = memoryActions({});
    const d = deps(fake.actions);
    const plan = await planInstall(d.deps, QUERY);
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(fake.log).toEqual([
      "open the ignore set",
      `check ${NOW_ASSIST.job}`,
      `apply ${NOW_ASSIST.job} (apart)`,
      `check ${NOW_ASSIST.job}`,
      "check Incident summarization",
      "apply Incident summarization (apart)",
      "check Incident summarization",
      `check ${OTTO.deployment}`,
      `apply ${OTTO.deployment} (apart)`,
      `check ${OTTO.deployment}`,
      "ignore set closed, preferences back",
    ]);
    expect(actionSteps(result.steps).map((s) => [s.step, s.outcome])).toEqual([
      [`platform action (core): run-job ${NOW_ASSIST.job}`, "done"],
      ["platform action (core): skills Incident summarization", "done"],
      [`platform action (core): assistant ${OTTO.deployment}`, "done"],
    ]);
  });

  it("leaves what is done, what someone changed and what is not possible yet, saying why", async () => {
    const fake = memoryActions({
      [NOW_ASSIST.job]: { state: "done", detail: "Now Assist is on" },
      "Incident summarization": { state: "kept", detail: "switched off on this instance" },
      [OTTO.deployment]: { state: "not-yet", detail: "AI Search is still provisioning" },
    });
    const d = deps(fake.actions);
    const plan = await planInstall(d.deps, QUERY);
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(fake.log.filter((l) => l.startsWith("apply"))).toEqual([]);
    expect(actionSteps(result.steps).map((s) => [s.outcome, s.detail])).toEqual([
      ["skipped", "already done: Now Assist is on"],
      ["skipped", "kept as the instance has it: switched off on this instance"],
      ["skipped", "not possible yet: AI Search is still provisioning"],
    ]);
  });

  it("stops when the instance does not show an action done, and still closes the ignore set", async () => {
    const fake = memoryActions({}, ["Incident summarization"]);
    const d = deps(fake.actions);
    const plan = await planInstall(d.deps, QUERY);
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.step).toBe("platform action (core): skills Incident summarization");
    expect(result.stopped?.detail).toBe(
      "the instance does not show the action done after it ran (applies)",
    );
    expect(fake.log.at(-1)).toBe("ignore set closed, preferences back");
    expect(fake.log).not.toContain(`apply ${OTTO.deployment} (apart)`);
  });

  it("does not repeat an action an earlier run of the same plan finished", async () => {
    const first = memoryActions({}, ["Incident summarization"]);
    const d = deps(first.actions);
    const plan = await planInstall(d.deps, QUERY);
    await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    const journal = await d.memory.journal.read();
    if (journal === null) throw new Error("the stopped run kept no journal");
    const second = memoryActions({});
    const resumed = deps(second.actions, journal);
    const result = await installPack(resumed.deps, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(second.log.filter((l) => l.startsWith("apply"))).toEqual([
      "apply Incident summarization (apart)",
      `apply ${OTTO.deployment} (apart)`,
    ]);
  });

  it("says the actions were not performed when this snagentic cannot perform them", async () => {
    const d = deps(null);
    const plan = await planInstall(d.deps, QUERY);
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(actionSteps(result.steps).map((s) => [s.step, s.outcome, s.detail])).toEqual([
      [
        "platform actions",
        "skipped",
        "3 listed in the plan, not performed by this version of snagentic: run them as before",
      ],
    ]);
  });
});
