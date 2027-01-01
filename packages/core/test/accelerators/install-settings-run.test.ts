import { describe, expect, it } from "bun:test";
import {
  type InstallRecord,
  installApproval,
  installPack,
  installPlanDocument,
  installReportDocument,
  planInstall,
  type Template,
} from "@snagentic/core";
import {
  fakeSteps,
  type MemorySettings,
  memoryJournal,
  memorySettings,
} from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The install sets the ServiceNow settings its modules name, after the data, in each module's
// own update set, keeping a value the instance chose (ADR-0064).
const GROUP_ID = "4ee981b4fb937b5d5f9cce13a3b1fd16";
const KB_ID = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
const SHIPPED_KB = "dfc19531bf2021003f07e2c1ac0739ab";
const GROUP = {
  property: "sn_major_inc_mgmt.major_incident_management_group",
  table: "sys_user_group",
  by: "name",
  default: "ITSM - Major Incident Management",
  note: "the group major incident candidates go to",
};
const TASK_KB = {
  property: "glide.knowman.task_kb",
  table: "kb_knowledge_base",
  by: "title",
  default: "IT Self-Help",
  shipped: [SHIPPED_KB],
  note: "the knowledge base knowledge from incidents goes to",
};
const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.20.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    "major-incident": { label: "ITSM: major incident", components: [], settings: [GROUP] },
    knowledge: { label: "ITSM: knowledge", components: [], settings: [TASK_KB] },
  },
  files: {
    "modules/major-incident/source/global/src/fluent/major.now.ts": "// major",
    "modules/major-incident/source/sn_major_inc_mgmt/src/fluent/mim.now.ts": "// mim",
    "modules/knowledge/source/global/src/fluent/knowledge.now.ts": "// knowledge",
  },
};

const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.29.0",
  signal: new AbortController().signal,
};
const CLIENT = { ...QUERY, source: { kind: "directory", directory: "/data" } as const };

const RECORDS: Record<string, string[]> = {
  "sys_user_group name ITSM - Major Incident Management": [GROUP_ID],
  "kb_knowledge_base title IT Self-Help": [KB_ID],
};
const instanceOf = (values: { group?: string; kb?: string } = {}, records = RECORDS) =>
  memorySettings(
    {
      [GROUP.property]: { value: values.group ?? "", scope: "sn_major_inc_mgmt" },
      [TASK_KB.property]: { value: values.kb ?? SHIPPED_KB },
    },
    records,
  );

function deps(
  options: {
    instance?: MemorySettings | null;
    csv?: Template;
    pack?: PackFixture;
    start?: InstallRecord;
  } = {},
) {
  const instance = options.instance === undefined ? instanceOf() : options.instance;
  const fake = fakeSteps(instance === null ? {} : { instanceSettings: instance });
  const memory = memoryJournal(options.start ?? null);
  const clock = { ms: 0 };
  return {
    fake,
    memory,
    deps: {
      packs: memoryPacks({ itsm: packFiles(options.pack ?? PACK) }),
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
        read: async (_directory: string, file: string) =>
          file === "settings.csv" ? (options.csv ?? null) : null,
        parse: () => ({ columns: [], rows: [] }),
      },
      schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
      ...(instance === null ? {} : { settings: instance.settings }),
      steps: fake.steps,
      journal: memory.journal,
      now: () => {
        clock.ms += 1000;
        return new Date(clock.ms);
      },
    },
  };
}

async function install(d: ReturnType<typeof deps>, query: typeof QUERY | typeof CLIENT = QUERY) {
  const plan = await planInstall(d.deps, query);
  expect(plan.problems).toEqual([]);
  const result = await installPack(d.deps, { ...query, confirm: plan.planId });
  expect(result.stopped).toBeNull();
  return { plan, result };
}

const settingStep = (steps: readonly { step: string; detail?: string }[]) =>
  steps.find((s) => s.step === "set the ServiceNow settings");

describe("planning the ServiceNow settings (ADR-0064)", () => {
  it("lists each setting with the record it names, where that comes from, and what it finds", async () => {
    const plan = await planInstall(deps({ instance: instanceOf({ kb: KB_ID }) }).deps, QUERY);
    expect(
      plan.settings?.map((s) => [s.module, s.property, s.record, s.source, s.current]),
    ).toEqual([
      ["knowledge", TASK_KB.property, "IT Self-Help", "default", "named"],
      ["major-incident", GROUP.property, "ITSM - Major Incident Management", "default", "empty"],
    ]);
    const document = installPlanDocument(plan);
    expect(document).toContain(
      "- **ServiceNow settings:** 2 set after the data, in the modules' own update sets, listed at the end of section 2",
    );
    expect(document).toContain(
      [
        "| Setting | Module | Names | From | On the instance |",
        "|---|---|---|---|---|",
        `| \`${TASK_KB.property}\` | knowledge | kb_knowledge_base title "IT Self-Help" | the module's default | already names it: nothing to set |`,
        `| \`${GROUP.property}\` | major-incident | sys_user_group name "ITSM - Major Incident Management" | the module's default | empty: set |`,
      ].join("\n"),
    );
  });

  it("says it keeps a value the instance chose only when that value names another record", async () => {
    const other = "0f0e0d0c0b0a09080706050403020100";
    const plan = await planInstall(deps({ instance: instanceOf({ kb: other }) }).deps, QUERY);
    expect(plan.settings?.[0]?.current).toBe("own");
    expect(installPlanDocument(plan)).toContain(
      `| the module's default | the instance's own value: kept |`,
    );
  });

  it("takes the client's settings.csv, and makes it part of the plan id", async () => {
    const csv = { columns: ["property", "value"], rows: [[TASK_KB.property, "Support KB"]] };
    const plain = await planInstall(deps().deps, CLIENT);
    const named = await planInstall(deps({ csv }).deps, CLIENT);
    expect(named.settings?.[0]).toMatchObject({ record: "Support KB", source: "client" });
    expect(named.planId).not.toBe(plain.planId);
    expect(installPlanDocument(named)).toContain("| the client's settings.csv |");
  });

  it("stops at a row no installed module names", async () => {
    const csv = { columns: ["property", "value"], rows: [["glide.ui.autoclose.time", "7"]] };
    const plan = await planInstall(deps({ csv }).deps, CLIENT);
    expect(plan.problems).toContain(
      "settings.csv row 1 (glide.ui.autoclose.time): no installed module names this setting",
    );
  });

  it("stops when the property's scope is one where the module has no source", async () => {
    const pack = {
      ...PACK,
      files: Object.fromEntries(
        Object.entries(PACK.files ?? {}).filter(([path]) => !path.includes("sn_major_inc_mgmt")),
      ),
    };
    const plan = await planInstall(deps({ pack }).deps, QUERY);
    expect(plan.problems).toContain(
      `module major-incident: setting ${GROUP.property} is in scope sn_major_inc_mgmt, where the module has no source, so its update set cannot hold it`,
    );
  });

  it("stops when it cannot read the instance's settings", async () => {
    const plan = await planInstall(deps({ instance: null }).deps, QUERY);
    expect(plan.problems).toContain("the install cannot read the instance's settings");
  });

  it("plans and shows no settings when no module names one", async () => {
    const pack = { ...PACK, modules: { "major-incident": { label: "ITSM: major incident" } } };
    const plan = await planInstall(deps({ pack }).deps, QUERY);
    expect(plan).not.toHaveProperty("settings");
    expect(installPlanDocument(plan)).not.toContain("ServiceNow settings");
  });
});

describe("setting them on the instance (ADR-0064)", () => {
  it("sets an empty or shipped setting after the data, in its module's own update set", async () => {
    const d = deps();
    const { plan, result } = await install(d);
    const calls = d.fake.calls;
    const writes = calls.filter((c) => c.startsWith("setting "));
    expect(writes).toEqual([
      "setting prop1 in ITSM: knowledge 0.20.0",
      "setting prop0 in ITSM: major incident 0.20.0",
    ]);
    expect(calls.findIndex((c) => c.startsWith("setting "))).toBeGreaterThan(
      calls.findIndex((c) => c.startsWith("load ")),
    );
    expect(settingStep(result.steps)?.detail).toBe(
      [
        `${TASK_KB.property}: set to the kb_knowledge_base title "IT Self-Help"`,
        `${GROUP.property}: set to the sys_user_group name "ITSM - Major Incident Management"`,
      ].join("; "),
    );
    const record = { planId: plan.planId, startedAt: "t", steps: result.steps };
    expect(installReportDocument(plan, record, null)).toContain(
      `${GROUP.property}: set to the sys_user_group name "ITSM - Major Incident Management"`,
    );
  });

  it("keeps a value the instance chose, and replaces it when the client's data names a record", async () => {
    const own = "0000000000000000000000000000beef";
    const kept = deps({ instance: instanceOf({ group: own, kb: KB_ID }) });
    const { result } = await install(kept);
    expect(kept.fake.calls.filter((c) => c.startsWith("setting "))).toEqual([]);
    expect(settingStep(result.steps)?.detail).toBe(
      [
        `${TASK_KB.property}: already names the kb_knowledge_base title "IT Self-Help"`,
        `${GROUP.property}: kept the instance's own value (name a record in settings.csv to replace it)`,
      ].join("; "),
    );
    const instance = instanceOf({ group: own, kb: KB_ID });
    const csv = {
      columns: ["property", "value"],
      rows: [[GROUP.property, "ITSM - Major Incident Management"]],
    };
    const replaced = deps({ instance, csv });
    await install(replaced, CLIENT);
    expect(instance.value(GROUP.property)).toBe(GROUP_ID);
  });

  it("writes nothing for a name that finds no record, or several, and says so", async () => {
    const records = { "sys_user_group name ITSM - Major Incident Management": [GROUP_ID, "x"] };
    const d = deps({ instance: instanceOf({}, records) });
    const { result } = await install(d);
    expect(d.fake.calls.filter((c) => c.startsWith("setting "))).toEqual([]);
    expect(settingStep(result.steps)?.detail).toBe(
      [
        `warning: ${TASK_KB.property}: no record is the kb_knowledge_base title "IT Self-Help", so it was not set`,
        `warning: ${GROUP.property}: 2 records are the sys_user_group name "ITSM - Major Incident Management", so it was not set`,
      ].join("; "),
    );
  });

  it("stops when the instance does not hold the value written", async () => {
    const instance = instanceOf();
    const d = deps({ instance: { ...instance, write: () => {} } });
    const plan = await planInstall(d.deps, QUERY);
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(result.stopped?.step).toBe("set the ServiceNow settings");
    expect(result.stopped?.detail).toContain("the instance does not hold the value written");
  });

  it("sets nothing on a test instance", async () => {
    const d = deps();
    const query = { ...CLIENT, instance: { ...QUERY.instance, kind: "test" } };
    const plan = await planInstall(d.deps, query);
    const result = await installPack(d.deps, { ...query, confirm: plan.planId });
    expect(settingStep(result.steps)).toBeUndefined();
    expect(d.fake.calls.filter((c) => c.startsWith("setting "))).toEqual([]);
  });

  // pdi18, 2026-12-23: a stopped upgrade step named a module that was not installed before.
  it("keeps a module's settings in its own update set, whatever a later stopped step named", async () => {
    const plan = await planInstall(deps().deps, QUERY);
    const stopped = (step: string) =>
      ({ step, outcome: "stopped", detail: "plan not ready", seconds: 1 }) as const;
    const start: InstallRecord = {
      planId: plan.planId,
      startedAt: "t",
      approved: installApproval(plan),
      steps: [
        stopped("module knowledge"),
        stopped("modules already installed: knowledge, major-incident"),
      ],
    };
    const d = deps({ start });
    await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(d.fake.calls.filter((c) => c.startsWith("setting "))).toEqual([
      "setting prop1 in ITSM: knowledge 0.20.0",
      "setting prop0 in ITSM: major incident 0.20.0",
    ]);
  });

  it("does not set them again when a resumed install already did", async () => {
    const first = deps();
    // The journal as the run left it just after the settings, as if it stopped at a later step.
    const written: InstallRecord[] = [];
    const write = first.deps.journal.write;
    first.deps.journal.write = async (record) => {
      written.push(record);
      await write(record);
    };
    const { plan } = await install(first);
    const start = written.find((r) => settingStep(r.steps) !== undefined);
    if (start === undefined) throw new Error("the run journaled no settings step");
    const again = deps({ instance: instanceOf(), start });
    await installPack(again.deps, { ...QUERY, confirm: plan.planId });
    expect(again.fake.calls.filter((c) => c.startsWith("setting "))).toEqual([]);
  });
});
