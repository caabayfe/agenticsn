import { describe, expect, it } from "bun:test";
import {
  type DataTemplates,
  ensureEntryId,
  formFieldId,
  InstallBlockedError,
  type InstallJournal,
  InstallPlanChangedError,
  type InstallProgress,
  type InstallSteps,
  type InventoryReader,
  installApproval,
  installPack,
  installPlanDocument,
  type ListColumnFact,
  type ListState,
  listColumnId,
  type OpenSet,
  type PackWorkspace,
  planInstall,
  plannedComponents,
  type SectionState,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The ITSM shape, small: a foundation with data and a component, and a module that needs it.
const PACK: PackFixture = {
  pack: {
    id: "itsm",
    version: "0.1.0",
    requires: { snagentic: ">=2.1.0" },
  },
  modules: {
    foundation: {
      label: "ITSM: foundation",
      components: [{ kind: "plugin", id: "com.snc.cmdb.csdm" }],
      data: [
        {
          entity: "group",
          table: "u_acc_imp_group",
          target: "sys_user_group",
          key: ["name"],
          anchors: true,
          columns: { name: { required: true } },
        },
      ],
    },
    incident: {
      label: "ITSM: incident",
      dependsOn: ["foundation"],
      components: [{ kind: "plugin", id: "com.snc.incident.mim" }],
    },
  },
  files: {
    "modules/foundation/source/global/src/fluent/imports.now.ts": "// imports",
    "modules/foundation/data/demo/group.csv": "name\nService Desk\n",
    "modules/incident/source/global/src/fluent/incident.now.ts": "// incident",
  },
};

const INSTANCE = { root: "/w", name: "pdi2", kind: "development" };

function inventory(states: Record<string, "active" | "inactive">): InventoryReader {
  return {
    read: async (_root, _instance, file) =>
      file === "plugins"
        ? Object.entries(states).map(([id, active]) => ({ id, active, version: "1.0.0" }))
        : [],
  };
}

const templates: DataTemplates = {
  tracked: async () => false,
  read: async () => null,
  parse: (text) => {
    const [head = "", ...rows] = text.trim().split("\n");
    return { columns: head.split(","), rows: rows.map((r) => r.split(",")) };
  },
};

const workspace = (
  mirror = "m1",
  held: readonly string[] = [],
  reports: readonly string[] = [],
): PackWorkspace => ({
  pendingSource: async () => [],
  mirrorCommit: async () => mirror,
  ...unedited,
  installReports: async () => reports,
  installedModules: async () => [],
  includes: async () => true,
  present: async (paths) => paths.filter((p) => held.includes(p)),
  parse: (text) => JSON.parse(text),
  previous: async () => ({ written: [], kept: [] }),
  commit: async () => "c",
  merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
});

const deps = (
  states: Record<string, "active" | "inactive">,
  extra: {
    steps?: InstallSteps;
    journal?: InstallJournal;
    mirror?: string;
    open?: readonly OpenSet[];
    reports?: readonly string[];
    progress?: (event: InstallProgress) => void;
  } = {},
) => {
  const clock = { ms: 0 };
  return {
    packs: memoryPacks({ itsm: packFiles(PACK) }),
    inventory: inventory(states),
    workspace: workspace(extra.mirror, [], extra.reports),
    rehearsal: memoryRehearsal().rehearsal,
    updateSets: { open: async () => extra.open ?? [] },
    catalog: { available: async () => [], installed: async () => [] },
    templates,
    // The fixture declares no platform fields: the mirror's schema is never asked.
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
    steps: extra.steps ?? fakeSteps().steps,
    journal: extra.journal ?? memoryJournal().journal,
    ...(extra.progress === undefined ? {} : { progress: extra.progress }),
    now: () => {
      clock.ms += 1000;
      return new Date(clock.ms);
    },
  };
};

// A rule of ours the new version no longer has, as the plan finds it on the instance.
const LOCATION_RULE = {
  table: "sys_script",
  name: "Copy the location to the ticket",
  approved: { table: "sys_script", sysId: "fb44f61c7063b8ebf489767e236ae1f0", version: "v1" },
};

const WITH_ADOPT: PackFixture = {
  ...PACK,
  files: {
    ...PACK.files,
    "modules/foundation/adopt.yaml": JSON.stringify([
      { table: "sys_properties", sys_id: "a".repeat(32), note: "set the value to true" },
    ]),
  },
};

const ACTIVE = { "com.snc.cmdb.csdm": "active", "com.snc.incident.mim": "active" } as const;

const QUERY = {
  pack: "itsm",
  instance: INSTANCE,
  source: { kind: "demo" } as const,
  snagentic: "2.2.0",
  signal: new AbortController().signal,
};

describe("planning an install (ADR-0038, items 2 and 3)", () => {
  it("lists each component's action, each module's update set and files, and the data to load", async () => {
    const plan = await planInstall(
      deps({ "com.snc.cmdb.csdm": "inactive", "com.snc.incident.mim": "active" }),
      QUERY,
    );
    expect(plan.components.map((c) => [c.id, c.action, c.modules])).toEqual([
      ["com.snc.cmdb.csdm", "activate", ["foundation"]],
      ["com.snc.incident.mim", "none", ["incident"]],
    ]);
    expect(plan.modules.map((m) => [m.id, m.label, m.files])).toEqual([
      ["foundation", "ITSM: foundation 0.1.0", ["source/global/src/fluent/imports.now.ts"]],
      ["incident", "ITSM: incident 0.1.0", ["source/global/src/fluent/incident.now.ts"]],
    ]);
    expect(plan.data).toEqual({
      source: "demo",
      entities: [
        { entity: "group", module: "foundation", target: "sys_user_group", rows: 1, anchors: true },
      ],
      domain: { separated: false },
      domainColumns: [],
    });
    expect(plan.problems).toEqual([]);
  });

  it("names the records the new version no longer has, and says it deletes only those", async () => {
    const plain = await planInstall(deps(ACTIVE), QUERY);
    expect(installPlanDocument(plain)).toContain("- **We delete** nothing");
    expect(installPlanDocument(plain)).toContain(
      "**It will not:** delete a record other than the form element of a field a module no longer adds,",
    );
    const rehearsal = memoryRehearsal({ deletions: [LOCATION_RULE] }).rehearsal;
    const plan = await planInstall({ ...deps(ACTIVE), rehearsal }, QUERY);
    expect(plan.problems).toEqual([]);
    // Another plan: the one somebody approved deleted nothing.
    expect(plan.planId).not.toBe(plain.planId);
    const document = installPlanDocument(plan);
    expect(document).toContain(
      '- **We delete** 1 of ours, which version 0.1.0 no longer has\n  - the rule "Copy the location to the ticket"',
    );
    expect(document).toContain("| rule | Copy the location to the ticket | sys_script |");
    expect(document).toContain(
      '**It will not:** delete a record other than those under "Our records it deletes"',
    );
  });

  it("stops when a record the version no longer has was changed on the instance", async () => {
    const reason = '"Copy the location to the ticket" was changed on the instance';
    const rehearsal = memoryRehearsal({ problems: [{ kind: "record", reason }] }).rehearsal;
    const plan = await planInstall({ ...deps(ACTIVE), rehearsal }, QUERY);
    expect(plan.problems).toEqual([reason]);
    expect(installPlanDocument(plan)).toContain(`**It cannot start yet:**\n\n- ${reason}`);
  });

  it("counts nothing when the version does not build, and says what stops it", async () => {
    const reason = "source/global does not build with this version: no such table";
    const rehearsal = memoryRehearsal({ problems: [{ kind: "build", reason }] }).rehearsal;
    const plan = await planInstall({ ...deps(ACTIVE), rehearsal }, QUERY);
    expect(plan.changes).toBeNull();
    expect(plan.problems).toEqual([reason]);
    expect(installPlanDocument(plan)).toContain("- **We delete** not known");
  });

  it("builds the version as the install will leave it, and looks for what moved in the other installed modules", async () => {
    const { rehearsal, asked } = memoryRehearsal();
    const base = deps(ACTIVE);
    const workspace: PackWorkspace = {
      ...base.workspace,
      installedModules: async () => [
        { module: "foundation", report: "r.md" },
        { module: "incident", report: "r.md" },
      ],
    };
    await planInstall({ ...base, rehearsal, workspace }, { ...QUERY, modules: ["foundation"] });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.version.files.map((f) => f.path)).toEqual([
      "source/global/src/fluent/imports.now.ts",
    ]);
    expect(asked[0]?.installed.map((v) => [v.pack, v.files.map((f) => f.path)])).toEqual([
      ["itsm", ["source/global/src/fluent/incident.now.ts"]],
    ]);
  });

  it("names an unknown process and every template problem as blocking", async () => {
    const broken: PackFixture = {
      ...PACK,
      files: {
        ...PACK.files,
        "modules/foundation/data/demo/group.csv": "name\nService Desk\nService Desk\n",
      },
    };
    const plan = await planInstall(
      {
        ...deps({ "com.snc.cmdb.csdm": "active", "com.snc.incident.mim": "active" }),
        packs: memoryPacks({ itsm: packFiles(broken) }),
      },
      { ...QUERY, processes: ["nope"] },
    );
    expect(plan.problems).toEqual(["the pack has no process nope"]);
    const all = await planInstall(
      {
        ...deps({ "com.snc.cmdb.csdm": "active", "com.snc.incident.mim": "active" }),
        packs: memoryPacks({ itsm: packFiles(broken) }),
      },
      QUERY,
    );
    expect(all.problems).toEqual(["data group: row 2 (Service Desk): the key repeats row 1"]);
  });

  it("selects the modules named only", async () => {
    const plan = await planInstall(deps({ "com.snc.cmdb.csdm": "active" }), {
      ...QUERY,
      modules: ["foundation"],
    });
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation"]);
  });

  it("skips a module whose component it cannot install, and installs the rest (owner, 2026-10-24)", async () => {
    const plan = await planInstall(deps({ "com.snc.cmdb.csdm": "active" }), QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation"]);
    expect(plan.skipped).toEqual([
      {
        id: "incident",
        reason:
          "needs plugin com.snc.incident.mim: not on the instance: the platform's installer cannot reach it",
      },
    ]);
  });

  it("skips the modules depending on a skipped one, and leaves out their data", async () => {
    const chain: PackFixture = {
      ...PACK,
      modules: {
        ...PACK.modules,
        reporting: {
          label: "ITSM: reporting",
          dependsOn: ["incident"],
          data: [
            {
              entity: "target",
              table: "u_acc_imp_target",
              target: "pa_targets",
              key: ["name"],
              columns: { name: { required: true } },
            },
          ],
        },
      },
      files: { ...PACK.files, "modules/reporting/data/demo/target.csv": "name\nMTTR\n" },
    };
    const plan = await planInstall(
      {
        ...deps({ "com.snc.cmdb.csdm": "active" }),
        packs: memoryPacks({ itsm: packFiles(chain) }),
      },
      QUERY,
    );
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation"]);
    expect(plan.skipped.map((s) => [s.id, s.reason])).toEqual([
      [
        "incident",
        "needs plugin com.snc.incident.mim: not on the instance: the platform's installer cannot reach it",
      ],
      ["reporting", "depends on incident, which is skipped"],
    ]);
    expect(plan.data.entities.map((e) => e.entity)).toEqual(["group"]);
    expect(plan.problems).toEqual([]);
  });

  it("blocks when every selected module would be skipped", async () => {
    const plan = await planInstall(deps({}), QUERY);
    expect(plan.modules).toEqual([]);
    expect(plan.problems).toEqual([
      "nothing to install: every selected module needs a component the install cannot install (see the skipped modules)",
    ]);
  });

  it("names the skipped modules and why in the document the admin approves", async () => {
    const plan = await planInstall(deps({ "com.snc.cmdb.csdm": "active" }), QUERY);
    const document = installPlanDocument(plan);
    expect(document).toContain("**Skipped modules**");
    expect(document).toContain(
      "| incident | needs plugin com.snc.incident.mim: not on the instance: the platform's installer cannot reach it |",
    );
  });

  it("installs only the modules it does not skip", async () => {
    const { steps, calls } = fakeSteps();
    const states = { "com.snc.cmdb.csdm": "active" } as const;
    const plan = await planInstall(deps(states), QUERY);
    await installPack(deps(states, { steps }), { ...QUERY, confirm: plan.planId });
    expect(calls.filter((c) => c.startsWith("add"))).toEqual(["add foundation"]);
  });

  it("keeps its id for the same pack and instance, and changes it when either changes", async () => {
    const states = { "com.snc.cmdb.csdm": "active", "com.snc.incident.mim": "active" } as const;
    const a = await planInstall(deps(states), QUERY);
    expect((await planInstall(deps(states), QUERY)).planId).toBe(a.planId);
    expect((await planInstall(deps(states, { mirror: "m2" }), QUERY)).planId).not.toBe(a.planId);
    expect(
      (await planInstall(deps({ ...states, "com.snc.cmdb.csdm": "inactive" }), QUERY)).planId,
    ).not.toBe(a.planId);
  });

  it("writes a document an admin can approve: the plan id, each change and the command", async () => {
    const plan = await planInstall(
      deps({ "com.snc.cmdb.csdm": "inactive", "com.snc.incident.mim": "active" }),
      QUERY,
    );
    const text = installPlanDocument(plan);
    expect(text).toContain(`**Plan id:** \`${plan.planId}\``);
    expect(text).toContain(
      "| `com.snc.cmdb.csdm` | plugin | foundation | inactive 1.0.0 | **activate**",
    );
    expect(text).toContain("snagentic: ITSM: foundation 0.1.0");
    expect(text).toContain(
      "| group | sys_user_group | foundation | 1 | anchor sys_id, else business key |",
    );
    expect(text).toContain(`--demo --confirm ${plan.planId}`);
  });
});

describe("deciding what the install does with each component", () => {
  const report = (component: Record<string, unknown>) => ({
    problems: [],
    warnings: [],
    capabilities: [
      {
        id: "m",
        state: "needs-components" as const,
        next: [],
        components: [
          {
            kind: "plugin" as const,
            id: "x",
            state: "active" as const,
            version: "1",
            minVersion: null,
            entitlement: "free" as const,
            ...component,
          },
        ],
        waitsOn: [],
        installable: true,
      },
    ],
  });
  const decided = (component: Record<string, unknown>) => {
    const [only] = plannedComponents(report(component));
    return [only?.action, only?.reason];
  };

  it("blocks a component it cannot install, saying what to do on the instance", () => {
    expect(decided({ state: "too-old", version: "1.0", minVersion: "2.0" })).toEqual([
      "blocked",
      "1.0 is older than 2.0: upgrade it on the instance",
    ]);
    expect(decided({ state: "missing", version: null, entitlement: "licensed" })).toEqual([
      "blocked",
      "not on the instance: it needs an entitlement this instance lacks",
    ]);
    expect(decided({ kind: "app", state: "inactive" })).toEqual([
      "blocked",
      "inactive, and the store does not offer it to this instance: repair it in Application Manager",
    ]);
    expect(decided({ state: "inactive" })[0]).toBe("activate");
  });

  it("updates an older store application to the store's version, saying from and to (ADR-0088)", () => {
    expect(
      decided({
        kind: "app",
        state: "upgradable",
        version: "7.0.9",
        minVersion: "9.9.3",
        upgradeTo: "9.9.3",
      }),
    ).toEqual(["upgrade", "7.0.9 is older than 9.9.3: updated first, to 9.9.3"]);
  });

  it("blocks an older store application the store cannot update, saying why (ADR-0088)", () => {
    const app = { kind: "app", state: "too-old", version: "7.0.9", minVersion: "9.9.3" };
    expect(decided({ ...app, offered: "8.0.0" })).toEqual([
      "blocked",
      "7.0.9 is older than 9.9.3, and the store offers only 8.0.0: upgrade it on the instance once the store offers 9.9.3",
    ]);
    expect(decided(app)).toEqual([
      "blocked",
      "7.0.9 is older than 9.9.3, and the store offers no version this instance may install: upgrade it on the instance",
    ]);
    expect(decided({ ...app, offered: "9.9.3" })).toEqual([
      "blocked",
      "7.0.9 is older than 9.9.3: the store offers 9.9.3, but the install upgrades only on a development instance; upgrade it on the instance",
    ]);
  });

  it("installs a store application the store offers, at the version the plan names (spec 011, I3)", () => {
    expect(decided({ kind: "app", state: "available", version: "3.3.3" })).toEqual([
      "install",
      "in the store, not installed: installed by the install at 3.3.3",
    ]);
  });

  it("takes over a module's out-of-box records before planning its push", async () => {
    const { steps, calls } = fakeSteps();
    const packs = memoryPacks({ itsm: packFiles(WITH_ADOPT) });
    const ready = { ...deps(ACTIVE, { steps }), packs };
    const plan = await planInstall(ready, QUERY);
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    const at = (call: string) => calls.indexOf(call);
    expect(at("take-over 1")).toBeGreaterThan(at("keys 1"));
    expect(at("take-over 1")).toBeLessThan(at("plan ITSM: foundation 0.1.0"));
  });

  it("stops at a module whose out-of-box record the client customized, naming it", async () => {
    const { steps, calls } = fakeSteps({ customized: ["a".repeat(32)] });
    const packs = memoryPacks({ itsm: packFiles(WITH_ADOPT) });
    const ready = { ...deps(ACTIVE, { steps }), packs };
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.step).toBe("module foundation");
    expect(result.stopped?.code).toBe("changed-there");
    expect(result.stopped?.detail).toContain(
      `customized on the instance: sys_properties ${"a".repeat(32)}`,
    );
    expect(calls).not.toContain("plan ITSM: foundation 0.1.0");
  });

  it("stops at a module whose out-of-box record the instance lacks, naming it", async () => {
    const { steps } = fakeSteps({ absent: ["a".repeat(32)] });
    const packs = memoryPacks({ itsm: packFiles(WITH_ADOPT) });
    const ready = { ...deps(ACTIVE, { steps }), packs };
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.detail).toContain(
      `not on the instance: sys_properties ${"a".repeat(32)}`,
    );
  });

  it("creates a lacking out-of-box record the module restates whole and may create", async () => {
    const { steps, calls } = fakeSteps({ absent: ["a".repeat(32)] });
    const creates: PackFixture = {
      ...PACK,
      files: {
        ...PACK.files,
        "modules/foundation/adopt.yaml": JSON.stringify([
          {
            table: "contract_sla",
            sys_id: "a".repeat(32),
            note: "a demo SLA, restated inactive",
            when_absent: "create",
          },
        ]),
      },
    };
    const ready = { ...deps(ACTIVE, { steps }), packs: memoryPacks({ itsm: packFiles(creates) }) };
    const plan = await planInstall(ready, QUERY);
    expect(installPlanDocument(plan)).toContain(
      `| foundation | contract_sla | ${"a".repeat(32)} | a demo SLA, restated inactive (created where the instance lacks it) |`,
    );
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls).toContain("plan ITSM: foundation 0.1.0");
  });

  it("names an adopt entry whose when_absent is not create", async () => {
    const wrong: PackFixture = {
      ...PACK,
      files: {
        ...PACK.files,
        "modules/foundation/adopt.yaml": JSON.stringify([
          { table: "contract_sla", sys_id: "a".repeat(32), note: "n", when_absent: "skip" },
        ]),
      },
    };
    const plan = await planInstall(
      { ...deps(ACTIVE), packs: memoryPacks({ itsm: packFiles(wrong) }) },
      QUERY,
    );
    expect(plan.problems.join("\n")).toContain(
      "modules/foundation/adopt.yaml: entry 1 when_absent can only be create",
    );
  });

  it("lists the out-of-box records a module customizes in the plan", async () => {
    const withAdopt: PackFixture = {
      ...PACK,
      files: {
        ...PACK.files,
        "modules/foundation/adopt.yaml": JSON.stringify([
          { table: "sys_properties", sys_id: "a".repeat(32), note: "set the value to true" },
        ]),
      },
    };
    const plan = await planInstall(
      {
        ...deps({ "com.snc.cmdb.csdm": "active", "com.snc.incident.mim": "active" }),
        packs: memoryPacks({ itsm: packFiles(withAdopt) }),
      },
      QUERY,
    );
    expect(plan.modules[0]?.adoptions).toEqual([
      {
        capability: "foundation",
        table: "sys_properties",
        sysId: "a".repeat(32),
        note: "set the value to true",
        whenAbsent: "stop",
      },
    ]);
    expect(installPlanDocument(plan)).toContain(
      `| foundation | sys_properties | ${"a".repeat(32)} | set the value to true |`,
    );
  });
});

describe("running an install (ADR-0038, item 2)", () => {
  const READY = { "com.snc.cmdb.csdm": "inactive", "com.snc.incident.mim": "active" } as const;

  it("only plans and writes the plan without a confirmation", async () => {
    const { steps, calls, files } = fakeSteps();
    const result = await installPack(deps(READY, { steps }), QUERY);
    expect(calls).toEqual([]);
    expect([...files.keys()]).toEqual([
      `accelerators/installs/pdi2/itsm-${result.plan.planId}/plan.md`,
    ]);
  });

  it("refuses an id that is not the current plan's, and a plan with problems, changing nothing", async () => {
    const { steps, calls } = fakeSteps();
    await expect(
      installPack(deps(READY, { steps }), { ...QUERY, confirm: "0000" }),
    ).rejects.toBeInstanceOf(InstallPlanChangedError);
    const blocked = await planInstall(deps({}), QUERY);
    await expect(
      installPack(deps({}, { steps }), {
        ...QUERY,
        confirm: blocked.planId,
      }),
    ).rejects.toBeInstanceOf(InstallBlockedError);
    expect(calls).toEqual([]);
  });

  it("runs components, then each module into its update set, then data, then commits the report", async () => {
    const { steps, calls, files } = fakeSteps();
    const { journal, state } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    expect(calls).toEqual([
      "activate com.snc.cmdb.csdm",
      "refresh",
      "add foundation",
      "keys 1",
      "plan ITSM: foundation 0.1.0",
      "push p-ITSM: foundation 0.1.0",
      "add foundation+incident",
      "keys 1",
      "plan ITSM: incident 0.1.0",
      "push p-ITSM: incident 0.1.0",
      "load foundation+incident",
      "refresh",
      "commit 2",
    ]);
    expect(result.stopped).toBeNull();
    expect(result.steps.map((s) => [s.step, s.outcome])).toEqual([
      ["activate com.snc.cmdb.csdm", "done"],
      ["pull and integrate", "done"],
      ["turn on ATF test execution", "done"],
      ["module foundation", "done"],
      ["module incident", "done"],
      ["data", "done"],
      ["pull and integrate", "done"],
    ]);
    expect(files.get(`accelerators/installs/pdi2/itsm-${plan.planId}/report.md`)).toContain(
      "**Result:** installed",
    );
    expect(state.cleared).toBe(true);
  });

  it("says each step as it starts and ends, and where a module stands among the plan's", async () => {
    const events: InstallProgress[] = [];
    const plan = await planInstall(deps(READY), QUERY);
    const progress = (event: InstallProgress) => events.push(event);
    await installPack(deps(READY, { progress }), { ...QUERY, confirm: plan.planId });
    expect(events[0]).toEqual({
      kind: "begin",
      planId: plan.planId,
      title: "itsm 0.1.0 on pdi2",
      modules: 2,
      finished: 0,
      components: 1,
    });
    expect(events.filter((e) => e.kind === "start").map((e) => [e.step, e.place])).toEqual([
      ["activate com.snc.cmdb.csdm", null],
      ["pull and integrate", null],
      ["turn on ATF test execution", null],
      ["module foundation", { first: 1, last: 1, total: 2 }],
      ["module incident", { first: 2, last: 2, total: 2 }],
      ["data", null],
      ["pull and integrate", null],
    ]);
    expect(events.at(-1)).toMatchObject({
      kind: "end",
      step: "pull and integrate",
      outcome: "done",
    });
  });

  it("turns on ATF test execution after the components, and not again when a stopped run resumes (ADR-0047)", async () => {
    const { journal } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    const first = fakeSteps({ notApplied: { incident: 1 } });
    const stopped = await installPack(deps(READY, { steps: first.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    expect(first.settings).toEqual(["sn_atf.runner.enabled", "sn_atf.schedule.enabled"]);
    expect(stopped.steps.find((s) => s.step === "turn on ATF test execution")?.detail).toBe(
      "turned on sn_atf.runner.enabled, sn_atf.schedule.enabled, in an update set set to ignore",
    );
    const second = fakeSteps();
    await installPack(deps(READY, { steps: second.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    expect(second.settings).toEqual([]);
  });

  it("counts the modules an earlier run finished when it resumes", async () => {
    const { journal } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    const first = fakeSteps({ notApplied: { incident: 1 } });
    await installPack(deps(READY, { steps: first.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    const events: InstallProgress[] = [];
    const progress = (event: InstallProgress) => events.push(event);
    await installPack(deps(READY, { journal, progress }), { ...QUERY, confirm: plan.planId });
    expect(events[0]).toMatchObject({ kind: "begin", modules: 2, finished: 1 });
  });

  it("skips a module the instance already holds as built", async () => {
    const { steps, calls } = fakeSteps({ nothingFor: ["foundation"] });
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect(calls).not.toContain("push p-ITSM: foundation 0.1.0");
    expect(result.steps.find((s) => s.step === "module foundation")?.outcome).toBe("skipped");
  });

  // pdi18, 2026-12-25: another workspace had changed foundation, and the install said the instance
  // held it as built.
  it("names the records changed on the instance, instead of saying it holds what is built", async () => {
    const changed = [{ table: "sys_script_include", name: "accimportguard" }];
    const { steps } = fakeSteps({ nothingFor: ["foundation"], savedSince: changed });
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    const skipped = result.steps.find((s) => s.step === "module foundation")?.detail;
    expect(skipped).toBe("nothing to deliver: its source is as this workspace last delivered it");
    expect(result.steps.findLast((s) => s.step === "pull and integrate")?.detail).toContain(
      "sys_script_include: accimportguard",
    );
  });

  // pdi3, 2026-11-02: two related lists were applied but recorded under other names, and the
  // install said only "2 not captured".
  it("names the records a module's update set did not capture", async () => {
    const names = ["sys_ui_list_problem_a_null", "sys_ui_list_incident_b_null"];
    const { steps } = fakeSteps({ notCaptured: { incident: names } });
    const plan = await planInstall(deps(READY), QUERY);
    const stopped = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect(stopped.stopped?.step).toBe("module incident");
    expect(stopped.stopped?.detail).toBe(
      "2 not captured, 0 not applied as built; not in the update set under these names: sys_ui_list_problem_a_null, sys_ui_list_incident_b_null",
    );
  });

  it("stops at a module not applied as built, keeps the journal, and resumes with the approved id", async () => {
    const first = fakeSteps({ notApplied: { incident: 1 } });
    const { journal, state } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    const stopped = await installPack(deps(READY, { steps: first.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    expect(stopped.stopped).toMatchObject({
      step: "module incident",
      detail:
        '0 not captured, 1 not applied as built; sys_script_include U0: description: built "a", instance "b"',
    });
    expect(first.calls).not.toContain("load foundation+incident");
    expect(state.record?.planId).toBe(plan.planId);
    // The instance changed (the plugin is active now): the approved id still resumes the run.
    const second = fakeSteps();
    const after = { ...READY, "com.snc.cmdb.csdm": "active" } as const;
    const resumed = await installPack(deps(after, { steps: second.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    expect(resumed.stopped).toBeNull();
    // The module the journal records as done is not planned again: its update set is closed
    // to this run, and the workspace already holds the later modules' files.
    expect(second.calls[0]).toBe("add foundation+incident");
    expect(second.calls).not.toContain("plan ITSM: foundation 0.1.0");
    expect(
      second.files.has(
        `accelerators/installs/pdi2/itsm-${plan.planId}/resume-${resumed.plan.planId}.md`,
      ),
    ).toBe(true);
  });

  // Found on pdi18, 2026-12-23: a merge conflict left the merge open, git refused the report's
  // commit, and the page heard of that instead of the stop.
  it("says where it stopped even when git cannot commit the report", async () => {
    const { steps, files } = fakeSteps();
    const merging: InstallSteps = {
      ...steps,
      add: async () => ({ copied: [], conflicts: ["source/x/package.json"] }),
      commit: async () => {
        throw new Error("fatal: cannot do a partial commit during a merge.");
      },
    };
    const plan = await planInstall(deps(READY), QUERY);
    const confirmed = { ...QUERY, confirm: plan.planId };
    const result = await installPack(deps(READY, { steps: merging }), confirmed);
    expect(result.stopped).toMatchObject({
      code: "merge-conflict",
      detail: "merge conflicts: source/x/package.json",
    });
    expect(result.commit).toBeNull();
    expect(files.has(result.reportPath ?? "")).toBe(true);
    // A finished install that cannot be recorded is not said to be installed.
    const unrecorded = { ...steps, commit: merging.commit };
    await expect(installPack(deps(READY, { steps: unrecorded }), confirmed)).rejects.toThrow(
      "partial commit",
    );
  });

  it("times its steps by the time the computer was awake, where it is told it (ADR-0079)", async () => {
    let awake = 0;
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(
      { ...deps(READY), elapsed: () => (awake += 1500) },
      { ...QUERY, confirm: plan.planId },
    );
    expect(result.steps.length).toBeGreaterThan(1);
    for (const step of result.steps) expect(step.seconds).toBe(1.5);
  });

  it("counts the modules that were there before when it resumes (ADR-0079)", async () => {
    const { journal } = memoryJournal();
    const begun: InstallProgress[] = [];
    const plan = await planInstall(deps(READY), QUERY);
    const approved = { ...QUERY, confirm: plan.planId };
    const failing = fakeSteps({ notApplied: { incident: 1 } });
    await installPack(deps(READY, { steps: failing.steps, journal }), approved);
    const record = await journal.read();
    if (record === null) throw new Error("the stopped install left no journal");
    // As a journal whose first delivery refreshed a module of an earlier install.
    await journal.write({
      ...record,
      steps: record.steps.map((s) =>
        s.step === "module foundation"
          ? { ...s, step: "modules already installed: foundation" }
          : s,
      ),
    });
    const progress = (event: InstallProgress) => begun.push(event);
    await installPack({ ...deps(READY, { journal }), progress }, approved);
    expect(begun[0]).toMatchObject({ kind: "begin", modules: 2, finished: 1 });
  });

  it("knows a full disk by the system's code, not its words", async () => {
    const { steps } = fakeSteps();
    const keys = async () => {
      throw Object.assign(new Error("no hay espacio"), { code: "ENOSPC" });
    };
    const plan = await planInstall(deps(READY), QUERY);
    const full = deps(READY, { steps: { ...steps, keys } });
    const result = await installPack(full, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toMatchObject({ code: "disk-full", detail: "no hay espacio" });
  });

  it("stops at data rows not taken, with the platform's reason and what to do", async () => {
    const notTaken = {
      reason: "column schedule names a record service_offering.schedule does not find",
      action: "change schedule to name a record the instance has",
      rows: ["VPN", "ERP"],
    };
    const { steps } = fakeSteps({ notTaken });
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toMatchObject({ step: "data", code: "rows" });
    expect(result.stopped?.detail).toBe(
      `group: 2 row(s) not taken (VPN, ERP): ${notTaken.reason}; ${notTaken.action}`,
    );
  });

  it("goes on past rows left to a person, and counts them in the report without naming them", async () => {
    const leftRows = { reason: "the group is not one the pack created", rows: ["Network / ana"] };
    const { steps } = fakeSteps({ leftRows });
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    const detail = result.steps.find((s) => s.step === "data")?.detail;
    expect(detail).toContain(`left to a person: group: 1 row(s), ${leftRows.reason}`);
    expect(detail).not.toContain("ana");
  });

  it("stops at records the platform refused, naming the reason and what unblocks them", async () => {
    const action = "activate com.snc.pa.premium, then run the same command again";
    const { steps } = fakeSteps({
      refused: {
        incident: {
          table: "pa_indicators",
          reason: "permission denied",
          records: ["ACC MTTR", "ACC Backlog"],
          action,
        },
      },
    });
    const plan = await planInstall(deps(READY), QUERY);
    const result = await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.step).toBe("module incident");
    expect(result.stopped?.detail).toBe(
      `the instance refused 2 pa_indicators record(s) (permission denied): ${action}`,
    );
  });

  it("resumes a stopped module in its own update set, though the workspace holds its files", async () => {
    const first = fakeSteps({ notApplied: { incident: 1 } });
    const { journal } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    await installPack(deps(READY, { steps: first.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    // The stopped run added both modules to the workspace: neither was installed before it.
    const second = fakeSteps();
    const resumed = await installPack(
      {
        ...deps(READY, { steps: second.steps, journal }),
        workspace: workspace("m1", [
          "source/global/src/fluent/imports.now.ts",
          "source/global/src/fluent/incident.now.ts",
        ]),
      },
      { ...QUERY, confirm: plan.planId },
    );
    expect(second.calls.filter((c) => c.startsWith("plan"))).toEqual(["plan ITSM: incident 0.1.0"]);
    expect(resumed.steps.map((s) => s.step)).not.toContain(
      "modules already installed: foundation, incident",
    );
  });

  // pdi18, 2026-12-23: change-analytics stopped and left the files it shares with
  // incident-analytics, so the resume took incident-analytics for installed before the install.
  it("takes no module for installed from the files a stopped module left (ADR-0079)", async () => {
    const first = fakeSteps({ notApplied: { foundation: 1 } });
    const { journal } = memoryJournal();
    const plan = await planInstall(deps(READY), QUERY);
    await installPack(deps(READY, { steps: first.steps, journal }), {
      ...QUERY,
      confirm: plan.planId,
    });
    const second = fakeSteps();
    const resumed = await installPack(
      {
        ...deps(READY, { steps: second.steps, journal }),
        // Only foundation ran, and the workspace holds a file incident ships too.
        workspace: workspace("m1", ["source/global/src/fluent/incident.now.ts"]),
      },
      { ...QUERY, confirm: plan.planId },
    );
    expect(second.calls.filter((c) => c.startsWith("plan"))).toEqual([
      "plan ITSM: foundation 0.1.0",
      "plan ITSM: incident 0.1.0",
    ]);
    expect(resumed.steps.map((s) => s.step).filter((s) => s.includes("already"))).toEqual([]);
  });

  it("keeps to the modules the first run found installed when it resumes", async () => {
    const holds = ["source/global/src/fluent/imports.now.ts"];
    const first = fakeSteps({ notApplied: { incident: 1 } });
    const { journal } = memoryJournal();
    const before = {
      ...deps(READY, { steps: first.steps, journal }),
      workspace: workspace("m1", holds),
    };
    const plan = await planInstall(before, QUERY);
    await installPack(before, { ...QUERY, confirm: plan.planId });
    const second = fakeSteps();
    const resumed = await installPack(
      {
        ...deps(READY, { steps: second.steps, journal }),
        workspace: workspace("m1", [...holds, "source/global/src/fluent/incident.now.ts"]),
      },
      { ...QUERY, confirm: plan.planId },
    );
    expect(second.calls.filter((c) => c.startsWith("plan"))).toEqual(["plan ITSM: incident 0.1.0"]);
    expect(resumed.stopped).toBeNull();
  });

  it("re-installs the modules already in the workspace together, under one upgrade update set", async () => {
    const { steps, calls } = fakeSteps();
    const ready = {
      ...deps(READY, { steps }),
      workspace: workspace("m1", ["source/global/src/fluent/imports.now.ts"]),
    };
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(calls.filter((c) => c.startsWith("add") || c.startsWith("plan"))).toEqual([
      "add foundation",
      "plan itsm 0.1.0 upgrade",
      "add foundation+incident",
      "plan ITSM: incident 0.1.0",
    ]);
    expect(result.steps.map((s) => s.step)).toContain("modules already installed: foundation");
  });

  it("tells each plan which update sets are the install's own", async () => {
    const { steps, owned } = fakeSteps();
    const plan = await planInstall(deps(READY, { steps }), QUERY);
    await installPack(deps(READY, { steps }), { ...QUERY, confirm: plan.planId });
    expect([...new Set(owned)]).toEqual([
      "ITSM: foundation 0.1.0",
      "ITSM: incident 0.1.0",
      "itsm 0.1.0 upgrade",
    ]);
  });

  it("counts a module as installed when it gained files since its last add", async () => {
    const { steps, calls } = fakeSteps();
    const grown: PackFixture = {
      ...PACK,
      files: { ...PACK.files, "modules/incident/source/global/src/fluent/form.now.ts": "// new" },
    };
    const ready = {
      ...deps(READY, { steps }),
      packs: memoryPacks({ itsm: packFiles(grown) }),
      workspace: workspace("m1", [
        "source/global/src/fluent/imports.now.ts",
        "source/global/src/fluent/incident.now.ts",
      ]),
    };
    const plan = await planInstall(ready, QUERY);
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(calls.filter((c) => c.startsWith("plan"))).toEqual(["plan itsm 0.1.0 upgrade"]);
  });
});

// pdi15, 2026-12-08: the itsm install's step "modules already installed" planned the whole
// workspace and deleted five records of the ai pack, whose add had put its Now.dels in the shared
// project. The approved install plan listed none of them.
describe("a step's push deletes only what the approved install plan lists", () => {
  const upgrading = (steps: InstallSteps) => ({
    ...deps(ACTIVE, { steps }),
    rehearsal: memoryRehearsal({ deletions: [LOCATION_RULE] }).rehearsal,
    workspace: workspace("m1", ["source/global/src/fluent/imports.now.ts"]),
  });

  it("allows every step the approved deletions: each goes with the first build that lacks it", async () => {
    const { steps, approved } = fakeSteps();
    const plan = await planInstall(upgrading(steps), QUERY);
    await installPack(upgrading(steps), { ...QUERY, confirm: plan.planId });
    expect(Object.fromEntries(approved)).toEqual({
      "itsm 0.1.0 upgrade": { deletions: [LOCATION_RULE.approved], released: [] },
      "ITSM: incident 0.1.0": { deletions: [LOCATION_RULE.approved], released: [] },
    });
  });

  it("reports another pack's deletions it left pending, before its update sets", async () => {
    const ai = "sys_properties sys_properties_2439fef67885caf4e0ed244eacd6a012";
    const { steps } = fakeSteps({ withheld: { upgrade: [ai] } });
    const plan = await planInstall(upgrading(steps), QUERY);
    const done = await installPack(upgrading(steps), { ...QUERY, confirm: plan.planId });
    const upgrade = done.steps.find((s) => s.step === "modules already installed: foundation");
    expect(upgrade?.detail).toMatch(
      /^left as they are, as the approved plan does not list them \(the install that does handles them\): sys_properties sys_properties_2439fef67885caf4e0ed244eacd6a012; 5 unit\(s\) into snagentic: /,
    );
  });

  // The ai pack's add had merged its modules' new source; its install stopped before pushing.
  const AI_FILE = "source/global/src/fluent/ai-enablement.now.ts";
  const withPending = (steps: InstallSteps, pending: readonly string[]) => {
    const base = upgrading(steps);
    return {
      ...base,
      packs: memoryPacks({
        itsm: packFiles(PACK),
        ai: packFiles({ ...PACK, pack: { ...PACK.pack, id: "ai" } }),
      }),
      workspace: {
        ...base.workspace,
        pendingSource: async () => pending,
        previous: async (pack: string) =>
          pack === "ai" ? { written: [AI_FILE], kept: [] } : { written: [], kept: [] },
      },
    };
  };

  it("says in the plan when another pack's source is not delivered yet, and whose it is", async () => {
    const pending = [AI_FILE, "source/global/src/fluent/imports.now.ts"];
    const plan = await planInstall(withPending(fakeSteps().steps, pending), QUERY);
    expect(plan.problems.join()).toContain(`(ai: ${AI_FILE})`);
  });

  // The client's team took a rule of their own out of its file, and has not pushed it: the version
  // does not build it, and it is not ours to delete.
  it("stops planning on source no pack wrote that no push delivered yet, naming the file", async () => {
    const own = "source/global/src/fluent/my-rule.now.ts";
    const plan = await planInstall(withPending(fakeSteps().steps, [own]), QUERY);
    expect(plan.problems.join()).toContain(`(not from a pack: ${own})`);
  });

  it("stops before adding or pushing when such source arrives after the plan", async () => {
    const { steps, calls } = fakeSteps();
    const own = "source/global/src/fluent/my-rule.now.ts";
    const plan = await planInstall(withPending(steps, []), QUERY);
    // Nothing is pending while the install reads its plan again; it is when the step starts.
    let reads = 0;
    const base = withPending(steps, []);
    const pendingSource = async () => (reads++ === 0 ? [] : [own]);
    const late = { ...base, workspace: { ...base.workspace, pendingSource } };
    const result = await installPack(late, { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.step).toBe("modules already installed: foundation");
    expect(result.stopped?.detail).toContain(`not from a pack: ${own}`);
    expect(calls.filter((c) => /^(add|plan|push)/.test(c))).toEqual([]);
  });

  // The add took them out of the workspace and the step stopped before its push.
  it("goes on past the files its own earlier add took away", async () => {
    const { steps } = fakeSteps();
    const old = "source/global/src/fluent/incident-lists.now.ts";
    const base = withPending(steps, [old]);
    const previous = async (pack: string) =>
      pack === "itsm" ? { written: [], kept: [], dropped: [old] } : { written: [], kept: [] };
    const ready = { ...base, workspace: { ...base.workspace, previous } };
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
  });

  // The step wrote them, or took them out, and stopped before its push.
  it("goes on past the related lists an earlier run generated for its modules", async () => {
    const { steps } = fakeSteps();
    const ready = withPending(steps, ["source/global/src/fluent/ensure-incident.now.ts"]);
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
  });

  it("delivers the pack's own source not delivered yet", async () => {
    const { steps, calls } = fakeSteps();
    const ready = withPending(steps, ["source/global/src/fluent/incident.now.ts"]);
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls).toContain("push p-itsm 0.1.0 upgrade");
  });

  // On pdi15 (2026-12-09) an itsm install committed the form sections its form_field facts add
  // to, then stopped before pushing; the next itsm install took them for someone else's source.
  const SECTION_ID = "21ab9ff5875823000e3dd61e36cb0b20";
  const ensured = `source/global/src/fluent/ensure-section-${SECTION_ID}.now.ts`;
  const sectionRecord = (module: string) =>
    JSON.stringify({
      sections: [
        { module, sysId: SECTION_ID, table: "problem", view: "Default view", caption: "" },
      ],
    });

  const withSections = <T extends { readonly workspace: PackWorkspace }>(
    base: T,
    records: Readonly<Record<string, string>>,
  ) => ({
    ...base,
    workspace: { ...base.workspace, formRecord: async (pack: string) => records[pack] ?? null },
  });

  it("delivers the form sections a stopped install of this pack restated", async () => {
    const { steps, calls } = fakeSteps();
    const ready = withSections(withPending(steps, [ensured]), { itsm: sectionRecord("incident") });
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls).toContain("push p-itsm 0.1.0 upgrade");
  });

  it("stops on a form section another pack's install restated, naming that pack", async () => {
    const ready = withPending(fakeSteps().steps, [ensured]);
    const plan = await planInstall(withSections(ready, { ai: sectionRecord("assist") }), QUERY);
    expect(plan.problems.join()).toContain(`(ai: ${ensured})`);
  });

  it("names the deletions it left pending when nothing else of the step needs pushing", async () => {
    const ai = "sysauto_script sysauto_script_12fde038edad51d83aaf10db1f312689";
    const { steps } = fakeSteps({ withheld: { upgrade: [ai] }, nothingFor: ["upgrade"] });
    const plan = await planInstall(upgrading(steps), QUERY);
    const done = await installPack(upgrading(steps), { ...QUERY, confirm: plan.planId });
    const upgrade = done.steps.find((s) => s.step === "modules already installed: foundation");
    expect(upgrade).toMatchObject({ outcome: "skipped" });
    expect(upgrade?.detail).toContain(ai);
  });
});

// ADR-0038, section 6 (proposed amendment, 2026-10-22).
describe("an upgrade over the pack's earlier update sets still in progress", () => {
  const set = (name: string, parent = "") => ({
    sysId: `id ${name}`,
    name,
    parent,
    createdOn: "2026-10-18 10:00:00",
  });
  const UPGRADE: PackFixture = { ...PACK, pack: { ...PACK.pack, version: "0.3.1" } };
  const OPEN = [
    set("snagentic: itsm 0.3.0 upgrade"),
    set("snagentic: itsm 0.1.0 upgrade"),
    set("snagentic: itsm 0.1.0 upgrade [sn_sow_inc]", "id snagentic: itsm 0.1.0 upgrade"),
    set("snagentic: ITSM: foundation 0.3.1"),
    set("snagentic: someone's fix"),
  ];
  const upgradeDeps = (extra: Parameters<typeof deps>[1] = {}) => ({
    ...deps(ACTIVE, { open: OPEN, ...extra }),
    packs: memoryPacks({ itsm: packFiles(UPGRADE) }),
  });

  it("plans to complete the pack's older sets, oldest first, and leaves the others open", async () => {
    const plan = await planInstall(upgradeDeps(), QUERY);
    expect(plan.earlierSets.map((s) => s.name)).toEqual([
      "snagentic: itsm 0.1.0 upgrade",
      "snagentic: itsm 0.3.0 upgrade",
    ]);
    expect(plan.problems).toEqual([]);
  });

  it("finds a renamed module's set through the install reports in the workspace", async () => {
    const renamed = set("snagentic: ITSM: basics 0.1.0");
    const report = "| module basics | done | 2 unit(s) into snagentic: ITSM: basics 0.1.0 | 3 |";
    const plan = await planInstall(upgradeDeps({ open: [renamed], reports: [report] }), QUERY);
    expect(plan.earlierSets).toEqual([renamed]);
  });

  it("tells the admin which sets it completes and the order to promote them in", async () => {
    const text = installPlanDocument(await planInstall(upgradeDeps(), QUERY));
    expect(text).toContain("## 2. Customizations, by module");
    expect(text).toContain(
      "| 1 | snagentic: itsm 0.1.0 upgrade | completed by the install, before the first push |",
    );
    expect(text).toContain(
      "| 3 | snagentic: itsm 0.3.1 upgrade (modules already installed), then each new module's update set | this install |",
    );
    expect(text).not.toContain("| 4 |");
    expect(text).toContain("or complete an update set the plan does not list");
  });

  it("makes a new plan id when an earlier set is completed or opened since", async () => {
    const before = await planInstall(upgradeDeps(), QUERY);
    const after = await planInstall(upgradeDeps({ open: OPEN.slice(1) }), QUERY);
    expect(after.planId).not.toBe(before.planId);
  });

  it("completes them after the components and before the first push, once", async () => {
    const { steps, calls } = fakeSteps();
    const { journal, state } = memoryJournal();
    const ready = upgradeDeps({ steps, journal });
    const plan = await planInstall(ready, QUERY);
    const result = await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    const complete = "complete snagentic: itsm 0.1.0 upgrade, snagentic: itsm 0.3.0 upgrade";
    expect(calls.filter((c) => c.startsWith("complete"))).toEqual([complete]);
    expect(calls.indexOf(complete)).toBeLessThan(calls.findIndex((c) => c.startsWith("plan ")));
    expect(result.steps[1]).toMatchObject({
      step: "complete earlier update sets",
      outcome: "done",
      detail:
        "snagentic: itsm 0.1.0 upgrade, snagentic: itsm 0.3.0 upgrade: promote them before this install's update sets",
    });
    expect(state.cleared).toBe(true);
  });

  it("does not complete them again when a stopped run resumes", async () => {
    const { steps, calls } = fakeSteps();
    const ready = upgradeDeps({ steps });
    const plan = await planInstall(ready, QUERY);
    const done = {
      step: "complete earlier update sets",
      outcome: "done" as const,
      detail: "",
      seconds: 1,
    };
    const { journal } = memoryJournal({
      planId: plan.planId,
      startedAt: "t",
      steps: [done],
      approved: installApproval(plan),
    });
    await installPack({ ...ready, journal }, { ...QUERY, confirm: plan.planId });
    expect(calls.some((c) => c.startsWith("complete"))).toBe(false);
  });

  it("adds no step when no earlier set is open", async () => {
    const { steps, calls } = fakeSteps();
    const ready = upgradeDeps({ steps, open: [] });
    const plan = await planInstall(ready, QUERY);
    expect(installPlanDocument(plan)).not.toContain("Update sets, in promotion order");
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(calls.some((c) => c.startsWith("complete"))).toBe(false);
  });
});

describe("layouts a module adds to (ADR-0042)", () => {
  const CONTAINER = "454c3bdf53853010ae50ddeeff7b1263";
  const WITH_ENSURE: PackFixture = {
    ...PACK,
    files: {
      ...PACK.files,
      "modules/incident/ensure.yaml": JSON.stringify([
        {
          kind: "related_list",
          table: "incident",
          view: "Default view",
          list: "incident_task.incident",
          note: "Incident Tasks on the incident form",
        },
      ]),
    },
  };
  const ensureDeps = (steps: InstallSteps) => ({
    ...deps(ACTIVE, { steps }),
    packs: memoryPacks({ itsm: packFiles(WITH_ENSURE) }),
  });

  it("lists each fact in the plan, by table and view, without a sys_id", async () => {
    const plan = await planInstall(ensureDeps(fakeSteps().steps), QUERY);
    expect(plan.problems).toEqual([]);
    expect(plan.modules.find((m) => m.id === "incident")?.ensures).toMatchObject([
      { table: "incident", view: "Default view", list: "incident_task.incident" },
    ]);
    expect(installPlanDocument(plan)).toContain(
      "| incident | incident, Default view | related list incident_task.incident | Incident Tasks on the incident form |",
    );
  });

  // The plan then sees which related lists the install takes off a form (ADR-0095).
  it("builds the version with the generated lists as the install leaves them", async () => {
    const { rehearsal, asked } = memoryRehearsal();
    const ready = ensureDeps(fakeSteps().steps);
    const installed = ["foundation", "incident", "retired"].map((module) => ({
      module,
      report: "r.md",
    }));
    const report = { ...ready.workspace, installedModules: async () => installed };
    const plan = await planInstall({ ...ready, rehearsal, workspace: report }, QUERY);
    expect(plan.dropped.modules).toMatchObject([{ id: "retired" }]);
    const rewritten = asked[0]?.version.rewritten;
    const own = rewritten?.get("source/global/src/fluent/ensure-incident.now.ts");
    const entry = (id: string) => `Record({\n    $id: '${id}',\n})\n`;
    const lists = plan.modules.flatMap((m) => m.ensures).filter((fact) => "list" in fact);
    const kept = lists.map((fact) => entry(ensureEntryId("itsm", fact))).join("");
    expect(own?.(`// lists\n${kept}${entry("0".repeat(32))}`)).toBe(`// lists\n${kept}`);
    const gone = rewritten?.get("source/global/src/fluent/ensure-retired.now.ts");
    expect(gone?.(kept)).toBeNull();
  });

  it("reads the layout when the module is delivered, then writes and commits its entries alone", async () => {
    const layout: ListState = {
      container: CONTAINER,
      view: "Default view",
      entries: [{ sysId: "e1", relatedList: "task_sla.task", position: 7 }],
    };
    const { steps, calls, files } = fakeSteps({ layout });
    const plan = await planInstall(ensureDeps(steps), QUERY);
    await installPack(ensureDeps(steps), { ...QUERY, confirm: plan.planId });
    const generated = files.get("source/global/src/fluent/ensure-incident.now.ts") ?? "";
    expect(generated).toContain(
      `data: { list_id: '${CONTAINER}', related_list: 'incident_task.incident', position: 8 }`,
    );
    // A container in the build would load whole and remove the layout's other lists (ADR-0046).
    expect([...files.keys()].some((p) => p.includes("ensure-list-"))).toBe(false);
    // The generated files' records get their keys too (SN-MNT-010), so keys come after them.
    const at = calls.indexOf("layouts 1");
    expect(calls.slice(at, at + 4)).toEqual([
      "layouts 1",
      "commit 1",
      "keys 2",
      "plan ITSM: incident 0.1.0",
    ]);
  });

  // An install by snagentic 2.15 or earlier restated the container in its own file.
  it("removes a container file an earlier install generated, before the first module is planned", async () => {
    const layout: ListState = { container: CONTAINER, view: "Default view", entries: [] };
    const stale = `source/global/src/fluent/ensure-list-${CONTAINER}.now.ts`;
    const { steps, calls, files } = fakeSteps({ layout, workspace: { [stale]: "Record({})" } });
    const plan = await planInstall(ensureDeps(steps), QUERY);
    await installPack(ensureDeps(steps), { ...QUERY, confirm: plan.planId });
    expect(files.has(stale)).toBe(false);
    // Removed when the first module (foundation) is delivered, in a commit of its own.
    const first = calls.findIndex((c) => c.startsWith("plan "));
    expect(calls.slice(0, first)).toContain("commit 1");
    const at = calls.indexOf("layouts 1");
    expect(calls.slice(at, at + 3)).toEqual(["layouts 1", "commit 1", "keys 2"]);
  });

  // pdi2, 2026-11-07: the workspace held container files of modules this install did not deliver,
  // and SDK 4.14 built each as a whole layout with only the pack's entries, which the plan refused.
  it("removes every container file an earlier install generated, for modules it does not deliver too", async () => {
    const other = "7af0c6718304db50292aca75eeaad3de";
    const stale = `source/global/src/fluent/ensure-list-${other}.now.ts`;
    const own = "source/global/src/fluent/ensure-list-notes.now.ts";
    const { steps, files } = fakeSteps({
      workspace: { [stale]: "Record({})", [own]: "// the developer's own file" },
    });
    const plain = deps(ACTIVE, { steps });
    const plan = await planInstall(plain, QUERY);
    await installPack(plain, { ...QUERY, confirm: plan.planId });
    expect(files.has(stale)).toBe(false);
    expect(files.has(own)).toBe(true);
  });

  it("adds nothing when the list is already there", async () => {
    const already: ListState = {
      container: CONTAINER,
      view: "Default view",
      entries: [{ sysId: "e1", relatedList: "incident_task.incident", position: 2 }],
    };
    const quiet = fakeSteps({ layout: already });
    const plan = await planInstall(ensureDeps(quiet.steps), QUERY);
    await installPack(ensureDeps(quiet.steps), { ...QUERY, confirm: plan.planId });
    expect([...quiet.files.keys()].some((p) => p.includes("ensure-"))).toBe(false);
  });

  it("checks each list again after the install, after the pull", async () => {
    const already: ListState = {
      container: CONTAINER,
      view: "Default view",
      entries: [{ sysId: "e1", relatedList: "incident_task.incident", position: 2 }],
    };
    const { steps, calls } = fakeSteps({ layout: already });
    const plan = await planInstall(ensureDeps(steps), QUERY);
    const result = await installPack(ensureDeps(steps), { ...QUERY, confirm: plan.planId });
    expect(calls.slice(-3)).toEqual(["refresh", "layouts 1", "commit 2"]);
    expect(result.steps.at(-1)).toMatchObject({
      step: "check the layouts and forms",
      outcome: "done",
      detail: "1 of 1 hold",
    });
    const lost = fakeSteps({ layout: { ...already, entries: [] } });
    const again = await installPack(ensureDeps(lost.steps), { ...QUERY, confirm: plan.planId });
    expect(again.steps.at(-1)?.detail).toBe(
      "0 of 1 hold; no longer on the instance: incident Default view: related list incident_task.incident (incident) (install again to add them back)",
    );
  });
});

describe("fields a module adds to shipped forms (ADR-0042 form_field)", () => {
  const SECTION = "2da34abfc74230105a06a1e603c260ec";
  const RECORD = "accelerators/installs/pdi2/itsm-form-sections.json";
  const WITH_FIELD: PackFixture = {
    ...PACK,
    files: {
      ...PACK.files,
      "modules/incident/ensure.yaml": JSON.stringify([
        {
          kind: "form_field",
          table: "sc_task",
          view: "sow",
          section: "Catalog task",
          field: "comments",
          after: "work_notes",
          note: "workspace compose can post to the requester",
        },
      ]),
    },
  };
  const fieldDeps = (steps: InstallSteps) => ({
    ...deps(ACTIVE, { steps }),
    packs: memoryPacks({ itsm: packFiles(WITH_FIELD) }),
  });
  const section = (elements: readonly string[]): SectionState => ({
    sysId: SECTION,
    scope: { name: "sn_sow_req", sysId: "ff5e8e53c3a53010965e070e9140ddb2" },
    table: "sc_task",
    view: "sow",
    caption: "Catalog task",
    title: "false",
    header: "false",
    elements: elements.map((element, position) => ({
      sysId: `e${position}`,
      element,
      type: "",
      formatter: "",
      position,
    })),
    onView: elements,
  });

  it("lists each field in the plan by form and section, with the promotion note", async () => {
    const plan = await planInstall(fieldDeps(fakeSteps().steps), QUERY);
    expect(plan.problems).toEqual([]);
    const document = installPlanDocument(plan);
    expect(document).toContain(
      "| incident | sc_task, sow | Catalog task | comments after work_notes | workspace compose can post to the requester |",
    );
    expect(document).toContain("install the accelerator on each instance");
  });

  it("restates the section in its scope's project, made when missing, and takes it over though customized", async () => {
    const { steps, calls, files } = fakeSteps({
      section: section(["number", "work_notes", "state"]),
      noProject: ["sn_sow_req"],
      customized: [SECTION],
    });
    const plan = await planInstall(fieldDeps(steps), QUERY);
    const result = await installPack(fieldDeps(steps), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    const generated = files.get(`source/sn_sow_req/src/fluent/ensure-section-${SECTION}.now.ts`);
    expect(generated).toContain("element: 'work_notes', position: 1 }");
    expect(generated).toContain("element: 'comments', position: 2 }");
    expect(generated).toContain("element: 'state', position: 3 }");
    expect(JSON.parse(files.get(RECORD) ?? "{}")).toEqual({
      sections: [
        {
          module: "incident",
          sysId: SECTION,
          table: "sc_task",
          view: "sow",
          caption: "Catalog task",
        },
      ],
    });
    const at = calls.indexOf("sections 1");
    expect(calls.slice(at, at + 6)).toEqual([
      "sections 1",
      "project sn_sow_req",
      // The project's two files, the section and the record of sections; keys for the first three.
      "commit 4",
      "keys 4",
      "take-over 1",
      "plan ITSM: incident 0.1.0",
    ]);
  });

  it("changes nothing when the field is already on the form, or the instance lacks the section", async () => {
    for (const state of [section(["number", "comments"]), { ...section([]), sysId: null }]) {
      const { steps, calls, files } = fakeSteps({ section: state });
      const plan = await planInstall(fieldDeps(steps), QUERY);
      await installPack(fieldDeps(steps), { ...QUERY, confirm: plan.planId });
      expect([...files.keys()].some((p) => p.includes("ensure-section-"))).toBe(false);
      expect(calls).not.toContain("project sn_sow_req");
    }
  });

  // The record a first install with the field left, naming the module's section.
  const recorded = (sections: { sysId: string; caption: string }[]) =>
    JSON.stringify({
      sections: sections.map((s) => ({ module: "incident", table: "sc_task", view: "sow", ...s })),
    });
  const ownId = (capability: string, section: string, field: string) =>
    formFieldId("itsm", {
      capability,
      kind: "form_field",
      table: "sc_task",
      view: "sow",
      section,
      field,
      after: "",
      note: "",
    });

  it("takes a dropped field's own element off the section, and no one else's", async () => {
    const own = ownId("incident", "Catalog task", "u_old");
    const others = ownId("problem", "Catalog task", "u_theirs");
    const state = {
      ...section(["number", "u_old", "u_theirs", "u_client"]),
      elements: [
        { sysId: "e0", element: "number", type: "", formatter: "", position: 0 },
        { sysId: own, element: "u_old", type: "", formatter: "", position: 1 },
        { sysId: others, element: "u_theirs", type: "", formatter: "", position: 2 },
        // The client's own element of the same field name keeps its place.
        { sysId: "e3", element: "u_old", type: "", formatter: "", position: 3 },
      ],
    };
    const { steps, files } = fakeSteps({
      section: state,
      workspace: { [RECORD]: recorded([{ sysId: SECTION, caption: "Catalog task" }]) },
    });
    // The module's ensure.yaml no longer names the field.
    const plan = await planInstall(deps(ACTIVE, { steps }), QUERY);
    const result = await installPack(deps(ACTIVE, { steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    const generated = files.get(`source/sn_sow_req/src/fluent/ensure-section-${SECTION}.now.ts`);
    expect(generated).not.toContain(`$id: '${own}'`);
    expect(generated).toContain(`$id: '${others}'`);
    expect(generated).toContain("$id: 'e3'");
    expect(JSON.parse(files.get(RECORD) ?? "{}")).toEqual({ sections: [] });
  });

  it("moves a field to the section its fact now names, off the one it was in", async () => {
    const NOTES = "0123456789abcdef0123456789abcdef";
    const old = ownId("incident", "Notes", "comments");
    const notes: SectionState = {
      ...section(["comments"]),
      sysId: NOTES,
      caption: "Notes",
      elements: [{ sysId: old, element: "comments", type: "", formatter: "", position: 0 }],
      onView: ["number", "work_notes", "comments"],
    };
    const task = { ...section(["number", "work_notes"]), onView: notes.onView };
    const { steps, files } = fakeSteps({
      sectionOf: (fact) => (fact.section === "Notes" ? notes : task),
      workspace: { [RECORD]: recorded([{ sysId: NOTES, caption: "Notes" }]) },
    });
    const plan = await planInstall(fieldDeps(steps), QUERY);
    await installPack(fieldDeps(steps), { ...QUERY, confirm: plan.planId });
    const path = (id: string) => `source/sn_sow_req/src/fluent/ensure-section-${id}.now.ts`;
    expect(files.get(path(SECTION))).toContain("element: 'comments', position: 2 }");
    expect(files.get(path(NOTES))).not.toContain("element: 'comments'");
    expect(JSON.parse(files.get(RECORD) ?? "{}").sections).toEqual([
      {
        module: "incident",
        sysId: SECTION,
        table: "sc_task",
        view: "sow",
        caption: "Catalog task",
      },
    ]);
  });

  it("checks every field again after the install, naming one no longer on its form", async () => {
    const run = async (state: SectionState) => {
      const { steps } = fakeSteps({ section: state });
      const plan = await planInstall(fieldDeps(steps), QUERY);
      const result = await installPack(fieldDeps(steps), { ...QUERY, confirm: plan.planId });
      return result.steps.find((s) => s.step === "check the layouts and forms");
    };
    expect(await run(section(["number", "comments"]))).toMatchObject({
      outcome: "done",
      detail: "1 of 1 hold",
    });
    // The instance still lacks the field: a plugin replaced the section after the push.
    expect((await run(section(["number", "work_notes"])))?.detail).toBe(
      '0 of 1 hold; no longer on the instance: sc_task sow "Catalog task": field comments (incident) (install again to add them back)',
    );
    expect((await run({ ...section([]), sysId: null }))?.detail).toBe(
      '0 of 1 hold; skipped, not on this instance: sc_task sow "Catalog task": field comments (incident)',
    );
  });
});

describe("a module that changes a column of a list (ADR-0042 list_column)", () => {
  const LIST = "31be35ff43985610271d1febb7b8f2ed";
  const RECORD = "accelerators/installs/pdi2/itsm-form-sections.json";
  const PATH = "source/sn_sow_inc/src/fluent/ensure-columns-incident-sow.now.ts";
  const FACT = {
    kind: "list_column",
    table: "incident",
    view: "sow",
    column: "service_offering",
    in_place_of: "business_service",
    note: "agents see the application",
  };
  const SWAP = {
    module: "incident",
    sysId: LIST,
    table: "incident",
    view: "sow",
    column: "service_offering",
    inPlaceOf: "business_service",
  };
  const OWN_FACT: ListColumnFact = {
    capability: "incident",
    kind: "list_column",
    table: "incident",
    view: "sow",
    column: "service_offering",
    inPlaceOf: "business_service",
    note: "",
  };
  const OWN = listColumnId("itsm", OWN_FACT);
  const listDeps = (steps: InstallSteps, facts: readonly object[] = [FACT]) => {
    const files = { ...PACK.files, "modules/incident/ensure.yaml": JSON.stringify(facts) };
    return {
      ...deps(ACTIVE, { steps }),
      packs: memoryPacks({ itsm: packFiles({ ...PACK, files }) }),
    };
  };
  const columnList = (columns: readonly string[]) => (view: string) => ({
    sysId: LIST,
    scope: { name: "sn_sow_inc", sysId: "49aff4bb733320103e366238edf6a70f" },
    table: "incident",
    view,
    viewId: "f5c0a49877413010dc2c885d9f5a999e",
    columns: columns.map((column, position) => ({
      sysId: column === "service_offering" ? OWN : `c${position}`,
      column,
      position,
      totals: [],
    })),
  });
  const run = async (options: Parameters<typeof fakeSteps>[0], facts?: readonly object[]) => {
    const fake = fakeSteps(options);
    const plan = await planInstall(listDeps(fake.steps, facts), QUERY);
    const result = await installPack(listDeps(fake.steps, facts), {
      ...QUERY,
      confirm: plan.planId,
    });
    return { ...fake, plan, result };
  };

  it("lists each column in the plan, by list, with what it takes the place of", async () => {
    const plan = await planInstall(listDeps(fakeSteps().steps), QUERY);
    expect(plan.problems).toEqual([]);
    expect(installPlanDocument(plan)).toContain(
      "| incident | incident, sow | service_offering | business_service | changed by this install | agents see the application |",
    );
    expect(installPlanDocument(plan)).toContain("An update set holding a list replaces that list");
  });

  it("restates the list in its scope's project, and takes it over though the client changed it", async () => {
    const { files, calls, result } = await run({
      columnList: columnList(["number", "u_region", "business_service", "state"]),
      customized: [LIST],
    });
    expect(result.stopped).toBeNull();
    const generated = files.get(PATH);
    expect(generated).toContain("element: 'u_region', position: 1 }");
    expect(generated).toContain("element: 'service_offering', position: 2 }");
    expect(generated).toContain("element: 'state', position: 3 }");
    expect(generated).not.toContain("business_service");
    expect(JSON.parse(files.get(RECORD) ?? "{}")).toEqual({ sections: [], lists: [SWAP] });
    const at = calls.indexOf("lists 1");
    expect(calls.slice(at, at + 5)).toEqual([
      "lists 1",
      "project sn_sow_inc",
      // The list and the record of what changed; keys for the list and the module's own file.
      "commit 2",
      "keys 2",
      "take-over 1",
    ]);
  });

  it("changes nothing when the list shows the new column already, or neither, or there is none", async () => {
    const theirs = columnList(["number", "u_region"]);
    const shown = [
      (view: string) => {
        const list = theirs(view);
        const column = { sysId: "x", column: "service_offering", position: 2, totals: [] };
        return { ...list, columns: [...list.columns, column] };
      },
      theirs,
      (view: string) => ({ ...theirs(view), sysId: null }),
    ];
    for (const list of shown) {
      const { files, calls } = await run({ columnList: list });
      expect([...files.keys()].some((p) => p.includes("ensure-columns-"))).toBe(false);
      expect(calls).not.toContain("project sn_sow_inc");
    }
  });

  it("gives the old column its place back once the module no longer names the new one", async () => {
    const { files, result } = await run(
      {
        columnList: columnList(["number", "service_offering", "u_region"]),
        workspace: { [RECORD]: JSON.stringify({ sections: [], lists: [SWAP] }) },
      },
      [],
    );
    expect(result.stopped).toBeNull();
    expect(files.get(PATH)).toContain("element: 'business_service', position: 1 }");
    expect(files.get(PATH)).not.toContain("service_offering");
    expect(JSON.parse(files.get(RECORD) ?? "{}")).toEqual({ sections: [] });
  });

  describe("a swap an earlier version made and this one drops", () => {
    // The plan over a list that shows `columns`, ours with the id `module` gave it.
    const planned = async (
      columns: readonly string[],
      { facts = [], module = "incident" }: { facts?: readonly object[]; module?: string } = {},
    ) => {
      const own = listColumnId("itsm", { ...OWN_FACT, capability: module });
      const shown = (view: string) => {
        const list = columnList(columns)(view);
        const named = list.columns.map((c) => (c.sysId === OWN ? { ...c, sysId: own } : c));
        return { ...list, columns: named };
      };
      const { steps } = fakeSteps({ columnList: shown });
      const base = listDeps(steps, facts);
      const formRecord = async () => JSON.stringify({ sections: [], lists: [{ ...SWAP, module }] });
      const installedModules = async () =>
        ["foundation", "incident", module].map((id) => ({ module: id, report: "r.md" }));
      const workspace = { ...base.workspace, formRecord, installedModules };
      return installPlanDocument(await planInstall({ ...base, layouts: steps, workspace }, QUERY));
    };
    const BACK =
      "incident, sow | business_service | service_offering | put back by this install | this version no longer changes it |";

    it("is put back, and the plan says so, only while the list shows ours", async () => {
      const plan = await planned(["number", "service_offering"]);
      expect(plan).toContain(`| incident | ${BACK}`);
      expect(plan).toContain("we put 1 column of its lists back");
      const left = await planned(["number", "business_service"]);
      expect(left).not.toContain("put back by this install");
      expect(left).not.toContain("of its lists back");
    });

    it("is put back with a module the version no longer has, and the plan says so", async () => {
      const plan = await planned(["number", "service_offering"], { module: "retired" });
      expect(plan).toContain(`| retired | ${BACK}`);
      expect(plan).toContain("we put 1 column of its lists back");
    });

    it("makes room for the column another fact puts there: the plan names what goes", async () => {
      const facts = [{ ...FACT, column: "cmdb_ci" }];
      const plan = await planned(["number", "service_offering"], { facts });
      expect(plan).toContain(
        "incident, sow | cmdb_ci | service_offering | changed by this install |",
      );
      expect(plan).toContain("we change 1 column in its lists");
      expect(plan).not.toContain("put back by this install");
      expect(plan).not.toContain("the list shows neither");
    });
  });

  // Saving a list's layout on pdi15 (2027-01-02) deleted the list and made another, every id new:
  // a second source for it would stop the build.
  it("writes a list the client saved again over its earlier source, whatever its id is now", async () => {
    const saved = "9c5b40a1932d9f1004d5b70b6aba10a5";
    const { files, result } = await run({
      columnList: (view: string) => ({
        ...columnList(["number", "active", "business_service"])(view),
        sysId: saved,
      }),
      workspace: {
        [RECORD]: JSON.stringify({ sections: [], lists: [SWAP] }),
        [PATH]: "the list as the last install left it",
      },
    });
    expect(result.stopped).toBeNull();
    expect([...files.keys()].filter((p) => p.includes("ensure-columns-"))).toEqual([PATH]);
    expect(files.get(PATH)).toContain("element: 'active', position: 1 }");
    expect(files.get(PATH)).toContain("element: 'service_offering', position: 2 }");
    expect(JSON.parse(files.get(RECORD) ?? "{}").lists).toEqual([{ ...SWAP, sysId: saved }]);
  });

  it("keeps what another module of the pack changed in the record", async () => {
    const other = { ...SWAP, module: "change-core", table: "change_request" };
    const sections = [{ ...SWAP, module: "change-core", caption: "Notes" }].map(
      ({ column: _, inPlaceOf: __, ...section }) => section,
    );
    const { files } = await run({
      columnList: columnList(["business_service"]),
      workspace: { [RECORD]: JSON.stringify({ sections, lists: [other] }) },
    });
    expect(JSON.parse(files.get(RECORD) ?? "{}")).toEqual({ sections, lists: [other, SWAP] });
  });

  it("checks each column after the install, and names one that is gone or has no place", async () => {
    const check = async (columns: readonly string[]) => {
      const { result } = await run({ columnList: columnList(columns) });
      return result.steps.find((s) => s.step === "check the layouts and forms")?.detail;
    };
    expect(await check(["number", "service_offering"])).toBe("1 of 1 hold");
    const column =
      "incident sow: column service_offering in the place of business_service (incident)";
    expect(await check(["number", "business_service"])).toBe(
      `0 of 1 hold; no longer on the instance: ${column} (install again to add them back)`,
    );
    expect(await check(["number"])).toBe(
      `0 of 1 hold; left as it is, the list shows neither column: ${column}`,
    );
  });

  it("goes on with a list a stopped install of this pack restated, and not with another pack's", async () => {
    const workspaceOf = (owner: string) => {
      const base = listDeps(fakeSteps().steps, []);
      return {
        ...base,
        workspace: {
          ...base.workspace,
          pendingSource: async () => [PATH],
          formRecord: async (pack: string) =>
            pack === owner ? JSON.stringify({ sections: [], lists: [SWAP] }) : null,
        },
      };
    };
    expect((await planInstall(workspaceOf("itsm"), QUERY)).problems).toEqual([]);
    expect((await planInstall(workspaceOf("ai"), QUERY)).problems.join()).toContain(PATH);
  });
});

describe("files an earlier version wrote that this one no longer has (ADR-0095)", () => {
  const FLUENT = "source/global/src/fluent/incident-lists.now.ts";
  const SCRIPT = "source/global/src/server/incident/old-rule.js";
  const INCIDENT = "source/global/src/fluent/incident.now.ts";
  const droppedDeps = (
    held: readonly string[],
    more: Partial<PackWorkspace> = {},
    steps = fakeSteps().steps,
  ) => ({
    ...deps(ACTIVE, { steps }),
    workspace: {
      ...workspace("m1", held),
      previous: async () => ({
        written: [INCIDENT, FLUENT, SCRIPT],
        kept: [],
        owners: new Map([
          [INCIDENT, "incident"],
          [FLUENT, "incident"],
          [SCRIPT, "incident"],
        ]),
      }),
      ...more,
    },
  });

  it("takes them out of the workspace by itself, once the plan is approved", async () => {
    const { steps, calls } = fakeSteps();
    const ready = droppedDeps([INCIDENT, FLUENT, SCRIPT], {}, steps);
    const plan = await planInstall(ready, QUERY);
    expect(plan.dropped.removed.map((f) => f.path)).toEqual([FLUENT, SCRIPT]);
    expect(plan.problems).toEqual([]);
    const document = installPlanDocument(plan);
    expect(document).toContain("**Files this version no longer has**");
    expect(document).toContain(`| \`${FLUENT}\` |`);
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(calls).toContain(`add incident dropping ${FLUENT}, ${SCRIPT}`);
  });

  // The build marks the IDs of a source that is gone as deleted. A project that only loses a file
  // gets nothing copied, so the file it lost is what names it.
  it("refreshes the keys of a project they were the last source of", async () => {
    const LAST = "source/sn_admin_center/src/fluent/hubs.now.ts";
    const keyed: string[] = [];
    const steps: InstallSteps = {
      ...fakeSteps().steps,
      keys: async (paths) => {
        keyed.push(...paths);
      },
    };
    const previous = async () => ({
      written: [INCIDENT, LAST],
      kept: [],
      owners: new Map([
        [INCIDENT, "incident"],
        [LAST, "incident"],
      ]),
    });
    const ready = droppedDeps([INCIDENT, LAST], { previous }, steps);
    const plan = await planInstall(ready, QUERY);
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(keyed).toContain(LAST);
  });

  // A run cut between taking it away and writing the keys: the next one finds no file to take away,
  // and the push refuses keys that still name what the file declared (SN-MNT-010).
  it("refreshes those keys too when an earlier run already took the file away", async () => {
    const LAST = "source/sn_admin_center/src/fluent/hubs.now.ts";
    const DELIVERED = "source/sn_std_tkt/src/fluent/old.now.ts";
    const project = (path: string) => `${path.split("/src/")[0]}/now.config.json`;
    const keyed: string[] = [];
    const steps: InstallSteps = {
      ...fakeSteps().steps,
      keys: async (paths) => {
        keyed.push(...paths);
      },
    };
    const ready = droppedDeps(
      [INCIDENT, project(LAST), project(DELIVERED)],
      {
        previous: async () => ({ written: [INCIDENT], kept: [], dropped: [DELIVERED, LAST] }),
        pendingSource: async () => [LAST],
      },
      steps,
    );
    const plan = await planInstall(ready, QUERY);
    await installPack(ready, { ...QUERY, confirm: plan.planId });
    expect(keyed).toContain(LAST);
    // What a push delivered already has its keys: building that project again is time for nothing.
    expect(keyed).not.toContain(DELIVERED);
  });

  // pdi15, 2027-01-01: the step took the last file of sn_admin_center away and stopped before its
  // push. The next plan no longer looked at that project, so ServiceNow's rule stayed changed.
  it("still looks at the project of one a stopped install took away, and at no other's", async () => {
    const LAST = "source/sn_admin_center/src/fluent/hubs.now.ts";
    const UNUSED = "source/sn_gone/src/fluent/old.now.ts";
    const planned = async (held: readonly string[], dropped: readonly string[]) => {
      const previous = async () => ({ written: [INCIDENT], kept: [], dropped });
      const { rehearsal, asked } = memoryRehearsal();
      await planInstall({ ...droppedDeps(held, { previous }), rehearsal }, QUERY);
      return asked[0]?.version.removed;
    };
    const project = "source/sn_admin_center/now.config.json";
    // A project whose folder is gone too has nothing to build, and a file this version ships again,
    // or somebody wrote again, is not one it lost.
    expect(await planned([project], [LAST, UNUSED, INCIDENT])).toEqual([LAST]);
    expect(await planned([project, LAST], [LAST])).toEqual([]);
  });

  it("stops and names one somebody changed in the workspace", async () => {
    const edited = async () => [FLUENT];
    const plan = await planInstall(droppedDeps([FLUENT, SCRIPT], { edited }), QUERY);
    expect(plan.problems).toEqual([
      `${FLUENT} was changed in this workspace, and this version no longer has it: keep what was changed if somebody needs it, then remove the file (git rm ${FLUENT}) or put it back as it was (git checkout accelerator/itsm/dev -- ${FLUENT}), commit, and plan again`,
    ]);
  });

  it("leaves one whose module the plan does not hold: the workspace still uses it", async () => {
    const plan = await planInstall(droppedDeps([FLUENT]), { ...QUERY, modules: ["foundation"] });
    expect(plan.dropped).toEqual({ removed: [], waiting: [FLUENT], modules: [] });
    expect(plan.problems).toEqual([]);
    expect(installPlanDocument(plan)).toContain("**Files that stay for now**");
  });

  it("never counts a file another pack's last add wrote: both packs ship it", async () => {
    const base = droppedDeps([FLUENT]);
    const shared = {
      ...base,
      packs: memoryPacks({ itsm: packFiles(PACK), ai: packFiles(PACK) }),
      workspace: {
        ...base.workspace,
        previous: async (pack: string) =>
          pack === "itsm"
            ? { written: [INCIDENT, FLUENT], kept: [] }
            : { written: [FLUENT], kept: [] },
      },
    };
    const plan = await planInstall(shared, QUERY);
    expect(plan.dropped).toEqual({ removed: [], waiting: [], modules: [] });
  });

  // pdi15, 2026-12-08: the ai plan 1aa93b91375c9651 named a file of source/sn_std_tkt for removal,
  // while itsm's installed incident-quality still ships it. itsm's last add (change-core,
  // incident-task) had not written it, so only its modules know.
  it("never counts a file a module of another installed pack still ships, whatever that pack's last add wrote", async () => {
    const QUALITY = "source/sn_std_tkt/src/fluent/quality.now.ts";
    const ai: PackFixture = {
      ...PACK,
      pack: { ...PACK.pack, id: "ai" },
      modules: { quality: { label: "AI: quality", components: [] } },
      files: { [`modules/quality/${QUALITY}`]: "// quality" },
    };
    const base = droppedDeps([QUALITY]);
    const shared = {
      ...base,
      packs: memoryPacks({ itsm: packFiles(PACK), ai: packFiles(ai) }),
      workspace: {
        ...base.workspace,
        previous: async (pack: string) =>
          pack === "itsm"
            ? { written: [INCIDENT, QUALITY], kept: [] }
            : { written: ["source/global/src/fluent/other.now.ts"], kept: [] },
        installedModules: async (pack: string) =>
          pack === "ai" ? [{ module: "quality", report: "r.md" }] : [],
      },
    };
    expect((await planInstall(shared, QUERY)).dropped.removed).toEqual([]);

    // Once no installed module of it ships the file, it is the installing pack's to take away.
    const gone = {
      ...shared,
      workspace: { ...shared.workspace, installedModules: async () => [] },
    };
    expect((await planInstall(gone, QUERY)).dropped.removed).toEqual([{ path: QUALITY, with: [] }]);
  });

  it("is clear once the file is gone", async () => {
    const plan = await planInstall(droppedDeps([]), QUERY);
    expect(plan.dropped).toEqual({ removed: [], waiting: [], modules: [] });
    expect(installPlanDocument(plan)).not.toContain("no longer has");
  });
});
