import { describe, expect, it } from "bun:test";
import {
  decideSetting,
  installPack,
  installPlanDocument,
  type ModuleSetting,
  parseManifest,
  planInstall,
  plannedState,
  settingLine,
} from "@snagentic/core";
import { fakeSteps, memoryJournal, memorySettings } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// A setting that holds a plain value, not a record's sys_id: the instance's default time zone
// (ADR-0067, amending ADR-0064). The same keep rule: written while empty or shipped.
const TZ = {
  property: "glide.sys.default.tz",
  default: "Europe/Madrid",
  note: "the time zone of users with none of their own",
};
const PACK = { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.30.0" } };

describe("a setting that holds a plain value (ADR-0067)", () => {
  it("is read from module.yaml without table and by", () => {
    const outcome = parseManifest({ ...PACK, modules: { sla: { settings: [TZ] } } });
    if (!outcome.ok) throw new Error(outcome.problems.join("; "));
    expect(outcome.manifest.capabilities[0]?.settings).toEqual([{ ...TZ, shipped: [] }]);
  });

  it("refuses a table without by, or by without table", () => {
    const outcome = parseManifest({
      ...PACK,
      modules: {
        a: { settings: [{ ...TZ, table: "sys_user_group" }] },
        b: { settings: [{ ...TZ, by: "name" }] },
      },
    });
    expect(outcome.ok ? [] : outcome.problems).toEqual([
      "module a: setting 1 needs by, the field that finds that record",
      "module b: setting 1 needs table, the table of the record it names",
    ]);
  });

  it("takes any shipped text: ServiceNow ships the time zone empty, but another plain setting may ship a value", () => {
    const outcome = parseManifest({
      ...PACK,
      modules: { sla: { settings: [{ ...TZ, shipped: ["US/Pacific"] }] } },
    });
    expect(outcome.ok && outcome.manifest.capabilities[0]?.settings?.[0]?.shipped).toEqual([
      "US/Pacific",
    ]);
  });

  const planned = (
    source: "default" | "client" = "default",
  ): ModuleSetting & { module: string; record: string; source: "default" | "client" } => ({
    ...TZ,
    shipped: [],
    module: "sla",
    record: source === "client" ? "America/Sao_Paulo" : TZ.default,
    source,
  });

  it("is set while empty, kept when the instance chose another, and replaced by the client's row", () => {
    const value = planned();
    expect(decideSetting(value, "", [value.record])).toEqual({
      kind: "set",
      sysId: "Europe/Madrid",
    });
    expect(decideSetting(value, "Europe/Madrid", [value.record])).toEqual({ kind: "already" });
    expect(decideSetting(value, "America/New_York", [value.record])).toEqual({ kind: "kept" });
    const client = planned("client");
    expect(decideSetting(client, "America/New_York", [client.record])).toEqual({
      kind: "set",
      sysId: "America/Sao_Paulo",
    });
    expect(plannedState(value, "Europe/Madrid", [value.record])).toBe("named");
  });

  it("reports the value itself", () => {
    expect(settingLine(planned(), { kind: "set", sysId: "Europe/Madrid" })).toBe(
      'glide.sys.default.tz: set to "Europe/Madrid"',
    );
    expect(settingLine(planned(), { kind: "already" })).toBe(
      'glide.sys.default.tz: already holds "Europe/Madrid"',
    );
  });

  it("says when the install found another value than the plan read (#361)", () => {
    expect(settingLine({ ...planned(), current: "empty" }, { kind: "already" })).toBe(
      'glide.sys.default.tz: already holds "Europe/Madrid" (the plan read it empty: the value changed after the plan)',
    );
    expect(settingLine({ ...planned(), current: "named" }, { kind: "already" })).toBe(
      'glide.sys.default.tz: already holds "Europe/Madrid"',
    );
  });
});

const FIXTURE: PackFixture = {
  pack: { id: "itsm", version: "0.20.0", requires: { snagentic: ">=2.1.0" } },
  modules: { "sla-common": { label: "ITSM: SLA", components: [], settings: [TZ] } },
  files: { "modules/sla-common/source/global/src/fluent/sla.now.ts": "// sla" },
};
const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.30.0",
  signal: new AbortController().signal,
};

function deps(tz: string) {
  const instance = memorySettings({ [TZ.property]: { value: tz } });
  const fake = fakeSteps({ instanceSettings: instance });
  let ms = 0;
  return {
    instance,
    fake,
    deps: {
      packs: memoryPacks({ itsm: packFiles(FIXTURE) }),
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
      settings: instance.settings,
      steps: fake.steps,
      journal: memoryJournal(null).journal,
      now: () => {
        ms += 1000;
        return new Date(ms);
      },
    },
  };
}

describe("installing a plain-value setting (ADR-0067)", () => {
  it("plans and sets the default on an instance that holds none, looking up no record", async () => {
    const d = deps("");
    const plan = await planInstall(d.deps, QUERY);
    expect(plan.problems).toEqual([]);
    expect(installPlanDocument(plan)).toContain(
      '| `glide.sys.default.tz` | sla-common | the value "Europe/Madrid" | the module\'s default | empty: set |',
    );
    const result = await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(d.instance.value(TZ.property)).toBe("Europe/Madrid");
  });

  it("plans a value the instance already holds as held, not named (#361)", async () => {
    const d = deps("Europe/Madrid");
    const plan = await planInstall(d.deps, QUERY);
    expect(installPlanDocument(plan)).toContain("already holds it: nothing to set");
    expect(installPlanDocument(plan)).not.toContain("already names it");
  });

  it("says so when it writes a value the plan read as already held (#361)", async () => {
    // A module's step puts ServiceNow's shipped version back (ADR-0061) after the plan read it.
    const d = deps("Europe/Madrid");
    const plan = await planInstall(d.deps, QUERY);
    const push = d.deps.steps.push;
    const steps = {
      ...d.deps.steps,
      push: async (...args: Parameters<typeof push>) => {
        d.instance.write("prop0", "");
        return push(...args);
      },
    };
    const result = await installPack({ ...d.deps, steps }, { ...QUERY, confirm: plan.planId });
    expect(d.instance.value(TZ.property)).toBe("Europe/Madrid");
    const step = result.steps.find((s) => s.step === "set the ServiceNow settings");
    expect(step?.detail).toBe(
      'glide.sys.default.tz: set to "Europe/Madrid" (the plan read it as already holding it: the value changed after the plan, as when a module puts ServiceNow\'s version back)',
    );
  });

  it("keeps a time zone the instance chose", async () => {
    const d = deps("America/New_York");
    const plan = await planInstall(d.deps, QUERY);
    expect(installPlanDocument(plan)).toContain("the instance's own value: kept");
    await installPack(d.deps, { ...QUERY, confirm: plan.planId });
    expect(d.instance.value(TZ.property)).toBe("America/New_York");
  });
});
