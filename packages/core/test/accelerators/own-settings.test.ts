import { describe, expect, it } from "bun:test";
import {
  chooseSettings,
  installPack,
  installPlanDocument,
  type ModuleSetting,
  parseManifest,
  planInstall,
  type Template,
} from "@snagentic/core";
import { fakeSteps, memoryJournal, memorySettings } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// A property the module ships itself, whose value a client may choose at install (ADR-0085).
const VIP = {
  property: "nttdata.acc.incident_core.vip_minimum_priority",
  own: true as const,
  note: "the lowest priority of a VIP caller's incident",
};
const PACK = { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.40.0" } };
const parsed = (setting: unknown) =>
  parseManifest({ ...PACK, modules: { core: { settings: [setting] } } });
const row = (value: string, property = VIP.property): Template => ({
  columns: ["property", "value"],
  rows: [[property, value]],
});

describe("a setting of the module's own (ADR-0085)", () => {
  it("is read from module.yaml with its property and its note alone", () => {
    const outcome = parsed(VIP);
    if (!outcome.ok) throw new Error(outcome.problems.join("; "));
    expect(outcome.manifest.capabilities[0]?.settings).toEqual([{ ...VIP, shipped: [] }]);
  });

  it("refuses what the module's source already says, and an own that is not true", () => {
    const why =
      "module core: setting 1 is the module's own: its source holds the value, so it takes no table, by, default or shipped";
    for (const extra of [{ default: "3" }, { shipped: ["3"] }, { table: "x", by: "name" }]) {
      const outcome = parsed({ ...VIP, ...extra });
      expect(outcome.ok ? [] : outcome.problems).toEqual([why]);
    }
    const outcome = parsed({ ...VIP, own: "yes" });
    expect(outcome.ok ? [] : outcome.problems).toEqual([
      "module core: setting 1 own is true, or left out",
    ]);
  });

  it("is in the plan only when the client's data names it, and a mistyped name is a problem", () => {
    const own: ModuleSetting = { ...VIP, own: true, shipped: [] };
    const modules = [{ id: "core", settings: [own] }];
    expect(chooseSettings(modules, null)).toEqual({ settings: [], problems: [] });
    expect(chooseSettings(modules, row("4")).settings).toEqual([
      { ...own, module: "core", record: "4", source: "client" },
    ]);
    expect(chooseSettings(modules, row("4", "nttdata.acc.typo")).problems).toEqual([
      "settings.csv row 1 (nttdata.acc.typo): no installed module names this setting",
    ]);
  });
});

const FIXTURE: PackFixture = {
  pack: { id: "itsm", version: "0.27.0", requires: { snagentic: ">=2.1.0" } },
  modules: { core: { label: "ITSM: core", components: [], settings: [VIP] } },
  files: { "modules/core/source/global/src/fluent/core.now.ts": "// core" },
};
const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source: { kind: "directory", directory: "/data" } as const,
  snagentic: "2.40.0",
  signal: new AbortController().signal,
};

// `before` is the property as the plan finds it (null: the module is not installed yet), and
// `delivered` what the module's own step leaves.
function world(options: { before: string | null; delivered: string; csv: Template | null }) {
  const held = memorySettings({ [VIP.property]: { value: options.before ?? "" } });
  const state = { delivered: options.before !== null, reads: 0 };
  const settings = {
    ...held.settings,
    property: async (...args: Parameters<typeof held.settings.property>) => {
      state.reads += 1;
      return state.delivered ? held.settings.property(...args) : null;
    },
  };
  const fake = fakeSteps({ instanceSettings: held });
  const push = fake.steps.push;
  const steps = {
    ...fake.steps,
    push: async (...args: Parameters<typeof push>) => {
      if (!state.delivered) held.write("prop0", options.delivered);
      state.delivered = true;
      return push(...args);
    },
  };
  let ms = 0;
  const deps = {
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
      read: async (_: string, file: string) => (file === "settings.csv" ? options.csv : null),
      parse: () => ({ columns: [], rows: [] }),
    },
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
    settings,
    steps,
    journal: memoryJournal(null).journal,
    now: () => {
      ms += 1000;
      return new Date(ms);
    },
  };
  return { deps, held, state };
}

async function install(options: Parameters<typeof world>[0]) {
  const w = world(options);
  const plan = await planInstall(w.deps, QUERY);
  expect(plan.problems).toEqual([]);
  const result = await installPack(w.deps, { ...QUERY, confirm: plan.planId });
  expect(result.stopped).toBeNull();
  const step = result.steps.find((s) => s.step === "set the ServiceNow settings");
  return { ...w, document: installPlanDocument(plan), detail: step?.detail };
}

describe("installing a setting of the module's own (ADR-0085)", () => {
  it("sets the client's value on a first install, and says the module brings the property", async () => {
    const done = await install({ before: null, delivered: "3", csv: row("4") });
    expect(done.document).toContain(
      `| \`${VIP.property}\` | core | the value "4" | the client's settings.csv | not there yet, the module ships it: set |`,
    );
    expect(done.held.value(VIP.property)).toBe("4");
    expect(done.detail).toBe(`${VIP.property}: set to "4"`);
  });

  it("leaves the module's default alone, and reads nothing, when the client names no value", async () => {
    const done = await install({ before: null, delivered: "3", csv: null });
    expect(done.held.value(VIP.property)).toBe("3");
    expect(done.detail).toBeUndefined();
    expect(done.state.reads).toBe(0);
  });

  it("keeps an admin's value on a reinstall that names none", async () => {
    const done = await install({ before: "off", delivered: "3", csv: null });
    expect(done.held.value(VIP.property)).toBe("off");
  });

  it("has nothing to set on a reinstall with the same data, and does not call it a change", async () => {
    const done = await install({ before: "4", delivered: "3", csv: row("4") });
    expect(done.document).toContain("already holds it: nothing to set");
    expect(done.detail).toBe(`${VIP.property}: already holds "4"`);
  });
});
