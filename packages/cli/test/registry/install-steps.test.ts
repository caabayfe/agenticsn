import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { InstanceName, updatesPlanId } from "@snagentic/core";
import { type CallUseCase, installSteps } from "../../src/registry/install-steps";
import type { UseCaseContext } from "../../src/registry/use-case";
import { FAKE_CONTEXT } from "../support/fakes";

// What each use case answers, by name: only the fields the install reads.
const ANSWERS: Readonly<Record<string, unknown>> = {
  activate: { seconds: 42 },
  install: { seconds: 77 },
  update: { done: { updated: 1, refused: [], progressId: "p", seconds: 90 } },
  pull: {},
  integrate: {},
  add: {
    copied: ["source/global/src/fluent/imports.now.ts"],
    conflicts: ["source/global/src/fluent/a.now.ts"],
    repeated: [{ path: "source/global/src/fluent/b.now.ts", property: "month", lines: [4, 9] }],
  },
  "fluent-keys": { written: [{ path: "source/global", added: ["a"] }] },
  "plan-push": {
    planId: "p1",
    ready: false,
    units: [{}, { table: "sys_properties", name: "acc.old", changedOnInstance: true }],
    problems: [{ updateName: "sys_x_1", project: "source/global", kind: "drift", reason: "drift" }],
    gate: { blocking: [{ ruleId: "SN-MNT-010", path: "keys.ts", message: "new IDs" }] },
    collisions: [{ record: "sys_y_2", heldBy: [{ updateSetName: "someone's work" }] }],
    withheld: [
      { table: "sys_properties", name: "sys_properties_2439fef67885caf4e0ed244eacd6a012" },
    ],
  },
  push: {
    units: [
      { updateName: "sys_x_1", captured: true, applied: true, refused: null, mismatches: [] },
      {
        updateName: "pa_indicators_m1",
        captured: false,
        applied: false,
        refused: "permission denied",
        mismatches: [],
      },
      {
        updateName: "sc_cat_item_p1",
        table: "sc_cat_item",
        name: "Peripherals",
        captured: false,
        applied: false,
        refused: null,
        mismatches: ['sc_cat_item.version: built "1", instance "3"', "x"],
      },
      {
        updateName: "sys_hub_flow_f1",
        table: "sys_hub_flow",
        name: "Daily",
        captured: false,
        applied: false,
        refused: null,
        mismatches: ["the captured definition does not match the reviewed build: y"],
      },
    ],
    notApplied: 0,
    notCaptured: 2,
    updateSets: [{ name: "snagentic: L" }],
    refused: [
      { table: "pa_indicators", reason: "permission denied", records: ["ACC MTTR"], action: "a" },
    ],
  },
  load: { entities: [], complete: true },
  "take-over": {
    taken: [
      {
        table: "sys_ui_section",
        sysId: "s1",
        updateName: "sys_ui_section_b1",
        project: "source/global",
      },
    ],
    owned: [],
    customized: [{ table: "sys_ui_form", sysId: "f1", updateName: "sys_ui_form_f1", project: "" }],
    absent: [{ table: "sys_ui_section", sysId: "s2" }],
  },
};

function fakes() {
  const calls: [string, unknown][] = [];
  const observations: unknown[] = [];
  const commits: [readonly string[], string][] = [];
  const written: [string, string][] = [];
  // The fake answers any use case by name; the install only reads the fields listed above.
  const call = (async (useCase: { name: string }, input: unknown, observed: unknown) => {
    calls.push([useCase.name, input]);
    observations.push(observed);
    return ANSWERS[useCase.name];
  }) as CallUseCase;
  const context: UseCaseContext = {
    ...FAKE_CONTEXT,
    delivery: () =>
      ({
        commitFiles: async (paths: readonly string[], message: string) => {
          commits.push([paths, message]);
          return "c1";
        },
      }) as unknown as ReturnType<UseCaseContext["delivery"]>,
    workspaceFiles: {
      read: async (path) => written.find(([p]) => p === path)?.[1] ?? null,
      write: async (path, text) => {
        written.push([path, text]);
      },
      remove: async () => {},
      list: async () => [],
    },
  };
  const steps = installSteps(
    context,
    { root: "/w", instance: InstanceName.parse("pdi"), pack: "itsm" },
    call,
  );
  return { steps, call, calls, commits, written, observations };
}

const signal = new AbortController().signal;
const NONE = { deletions: [], released: [] };

describe("an install's steps are the existing use cases (ADR-0038, item 2)", () => {
  it("carries observed missing entries into both planning and push without exposing a command override", async () => {
    const { steps, observations, calls } = fakes();
    const names = [`sys_ui_related_list_entry_${"e".repeat(32)}`];
    await steps.planPush("L", signal, ["L"], { removals: NONE, recheckUnits: names });
    await steps.push("p1", "L", signal);
    expect(observations).toEqual([
      { recheckUnits: names, approvedRemovals: NONE },
      { recheckUnits: names, approvedRemovals: NONE },
    ]);
    expect(calls[0]?.[1]).toEqual({ instance: "pdi", label: "L" });
  });

  it("plans and pushes removing only the records the approved install plan lists, never as a command override", async () => {
    const { steps, observations, calls } = fakes();
    const removals = {
      deletions: [{ table: "sys_properties", sysId: "f".repeat(32) }],
      released: [`sys_script_${"e".repeat(32)}`],
    };
    await steps.planPush("L", signal, ["L"], { removals });
    await steps.push("p1", "L", signal);
    expect(observations).toEqual([
      { recheckUnits: [], approvedRemovals: removals },
      { recheckUnits: [], approvedRemovals: removals },
    ]);
    expect(calls.map(([, input]) => input)).toEqual([
      { instance: "pdi", label: "L" },
      { instance: "pdi", plan: "p1", confirm: true, label: "L", allowCollisions: false },
    ]);
  });
  it("finds the delivered records whose stamp on the instance moved", async () => {
    const at = "2026-12-21 20:52:01";
    const entry = { build: "b", content: "c", instance: `0|${at}` };
    const ledger = new Map([
      [
        "pdi",
        new Map([
          ["sys_script_a", entry],
          ["sys_script_b", entry],
        ]),
      ],
    ]);
    const record = (key: string, modCount: string) => ({
      updateName: `sys_script_${key}`,
      modCount,
      updatedOn: at,
      table: "sys_script",
      name: `rule-${key}`,
    });
    const context: UseCaseContext = {
      ...FAKE_CONTEXT,
      authoring: () =>
        ({
          workspace: {
            projects: async () => [{ path: "source/global" }],
            readLedger: async () => ledger,
          },
        }) as unknown as ReturnType<UseCaseContext["authoring"]>,
      integrator: {
        ...FAKE_CONTEXT.integrator,
        delivered: async (_root, _instance, names) => {
          expect([...names]).toEqual(["sys_script_a", "sys_script_b"]);
          return [record("a", "0"), record("b", "1")];
        },
      },
    };
    const where = { root: "/w", instance: InstanceName.parse("pdi"), pack: "itsm" };
    const steps = installSteps(context, where, fakes().call);
    expect(await steps.savedSince(signal)).toEqual([{ table: "sys_script", name: "rule-b" }]);
  });

  it("activates a plugin with the install's confirmation, and refreshes with pull then integrate", async () => {
    const { steps, calls } = fakes();
    expect(await steps.activatePlugin("com.snc.cmdb.csdm", signal)).toEqual({ seconds: 42 });
    await steps.refresh(signal);
    expect(calls).toEqual([
      ["activate", { instance: "pdi", id: "com.snc.cmdb.csdm", confirm: true }],
      ["pull", { instance: "pdi" }],
      ["integrate", { instance: "pdi" }],
    ]);
  });

  it("installs a store application at the plan's version, with the install's confirmation (spec 011, I3)", async () => {
    const { steps, calls } = fakes();
    expect(await steps.installApp("sn_ztsd", "3.3.3", false, signal)).toEqual({ seconds: 77 });
    await steps.installApp("sn_dex", "5.3.2", true, signal);
    expect(calls).toEqual([
      [
        "install",
        { instance: "pdi", scope: "sn_ztsd", version: "3.3.3", demoData: false, confirm: true },
      ],
      [
        "install",
        { instance: "pdi", scope: "sn_dex", version: "5.3.2", demoData: true, confirm: true },
      ],
    ]);
  });

  it("updates the store applications the plan lists through apps update, by their plan id (ADR-0088)", async () => {
    const { steps, calls } = fakes();
    const updates = [
      { sysId: "a", scope: "sn_coaching", name: "Coaching", from: "7.0.9", to: "9.9.3" },
    ];
    await steps.updateApps(updates, signal);
    expect(calls).toEqual([
      [
        "update",
        { instance: "pdi", only: ["sn_coaching"], confirm: updatesPlanId("pdi", updates) },
      ],
    ]);
  });

  it("adds modules, then writes and commits the keys of the projects they changed", async () => {
    const { steps, calls, commits } = fakes();
    const added = await steps.add(["foundation"], ["source/global/src/fluent/old.now.ts"], signal);
    // A property the merge set twice stops the install as a conflict does.
    expect(added.conflicts).toEqual([
      "source/global/src/fluent/a.now.ts",
      "source/global/src/fluent/b.now.ts: the merge sets month twice (lines 4, 9); keep one",
    ]);
    await steps.keys(added.copied, signal);
    await steps.keys([], signal);
    // The plan chose the modules, demo ones only with --demo: the add is told to keep them all.
    expect(calls).toEqual([
      ["add", { pack: "itsm", instance: "pdi", modules: ["foundation"], demo: true }],
      ["fluent-keys", { paths: ["source/global/src/fluent/imports.now.ts"] }],
    ]);
    expect(commits).toEqual([
      [
        ["source/global/src/fluent/generated/keys.ts"],
        "chore(snagentic): keys for the accelerator's new records",
      ],
    ]);
  });

  it("plans and pushes a module under its label, naming every reason it is not ready", async () => {
    const { steps, calls } = fakes();
    expect(await steps.planPush("L", signal, ["L"], { removals: NONE })).toEqual({
      planId: "p1",
      ready: false,
      units: 2,
      problems: [
        "sys_x_1: drift",
        "SN-MNT-010 keys.ts: new IDs",
        "sys_y_2 is held in another update set",
      ],
      stop: "changed-there",
      withheld: ["sys_properties sys_properties_2439fef67885caf4e0ed244eacd6a012"],
    });
    expect(await steps.push("p1", "L", signal)).toEqual({
      units: 4,
      notApplied: 0,
      notCaptured: 2,
      // The refused record is explained by its refusal, the flow by its mismatch line.
      uncaptured: ["sc_cat_item_p1"],
      updateSets: ["snagentic: L"],
      mismatched: [
        'sc_cat_item Peripherals: sc_cat_item.version: built "1", instance "3"; x',
        "sys_hub_flow Daily: the captured definition does not match the reviewed build: y",
      ],
      refused: [
        { table: "pa_indicators", reason: "permission denied", records: ["ACC MTTR"], action: "a" },
      ],
    });
    expect(calls.map(([name, input]) => [name, input])).toEqual([
      ["plan-push", { instance: "pdi", label: "L" }],
      ["push", { instance: "pdi", plan: "p1", confirm: true, label: "L", allowCollisions: false }],
    ]);
  });

  it("loads the demo data or a customer directory, and writes and commits workspace files", async () => {
    const { steps, calls, commits, written } = fakes();
    await steps.load(["foundation"], { kind: "demo" }, null, signal);
    await steps.load(["foundation"], { kind: "directory", directory: "/data" }, "ACME", signal);
    await steps.writeFile("accelerators/installs/pdi/x/plan.md", "# plan");
    await steps.commit(["accelerators/installs/pdi/x/plan.md"], "install");
    expect(calls).toEqual([
      [
        "load",
        { pack: "itsm", instance: "pdi", modules: ["foundation"], confirm: true, demo: true },
      ],
      [
        "load",
        {
          pack: "itsm",
          instance: "pdi",
          modules: ["foundation"],
          confirm: true,
          data: "/data",
          domain: "ACME",
        },
      ],
    ]);
    expect(written).toEqual([[join("/w", "accelerators/installs/pdi/x/plan.md"), "# plan"]]);
    expect(await steps.readFile("accelerators/installs/pdi/x/plan.md")).toBe("# plan");
    expect(await steps.readFile("accelerators/installs/pdi/x/none.md")).toBeNull();
    expect(commits).toEqual([[["accelerators/installs/pdi/x/plan.md"], "install"]]);
  });

  it("takes over out-of-box records and commits the ledgers that now hold them", async () => {
    const { steps, calls, commits } = fakes();
    const result = await steps.takeOver(
      [
        { table: "sys_ui_section", sysId: "s1" },
        { table: "sys_ui_form", sysId: "f1" },
        { table: "sys_ui_section", sysId: "s2" },
      ],
      signal,
    );
    expect(result).toEqual({
      taken: 1,
      customized: ["sys_ui_form f1"],
      absent: ["sys_ui_section s2"],
    });
    expect(calls).toEqual([
      [
        "take-over",
        {
          instance: "pdi",
          records: ["sys_ui_section:s1", "sys_ui_form:f1", "sys_ui_section:s2"],
          restated: [],
        },
      ],
    ]);
    expect(commits).toEqual([
      [["source/global/snagentic.ledger.yaml"], "chore(snagentic): take over out-of-box layouts"],
    ]);
  });

  it("plans again with collisions allowed when only the install's own update sets hold them", async () => {
    const calls = await planAgainHeldBy("snagentic: L [global]", ["L", "U"]);
    expect(calls).toEqual([
      ["plan-push", { instance: "pdi", label: "U" }],
      ["plan-push", { instance: "pdi", label: "U", allowCollisions: true }],
      ["push", { instance: "pdi", plan: "p2", confirm: true, label: "U", allowCollisions: true }],
    ]);
  });

  it("counts its own update set as its own when the platform cut the set's name at 80 characters", async () => {
    const label = "ITSM accelerator: incident swarming: knowledge in the discussion 0.19.0";
    const stored = `snagentic: ${label}`.slice(0, 80);
    const calls = await planAgainHeldBy(stored, [label, "U"]);
    expect(
      calls.map(([name, input]) => [
        name,
        (input as { allowCollisions?: boolean }).allowCollisions,
      ]),
    ).toEqual([
      ["plan-push", undefined],
      ["plan-push", true],
      ["push", true],
    ]);
  });
});

// An install that plans U, with one record held in the update set named `heldBy`, then pushes.
async function planAgainHeldBy(heldBy: string, own: readonly string[]) {
  const calls: [string, unknown][] = [];
  const answers: Record<string, unknown> = {
    "plan-push": {
      planId: "p2",
      ready: true,
      units: [{}],
      problems: [],
      gate: { blocking: [] },
      collisions: [{ record: "sys_z_3", heldBy: [{ updateSetName: heldBy }] }],
    },
    push: {
      units: [{}],
      notApplied: 0,
      notCaptured: 0,
      updateSets: [{ name: "snagentic: U" }],
      refused: [],
    },
  };
  const call = (async (useCase: { name: string }, input: unknown) => {
    calls.push([useCase.name, input]);
    return answers[useCase.name];
  }) as CallUseCase;
  const steps = installSteps(
    FAKE_CONTEXT,
    { root: "/w", instance: InstanceName.parse("pdi"), pack: "itsm" },
    call,
  );
  expect((await steps.planPush("U", signal, own, { removals: NONE })).problems).toEqual([]);
  await steps.push("p2", "U", signal);
  return calls;
}
