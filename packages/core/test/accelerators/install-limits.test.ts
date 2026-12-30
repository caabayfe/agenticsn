import { describe, expect, it } from "bun:test";
import {
  type InstalledStoreApp,
  type InstallJournal,
  type InstallLimit,
  InstallLimitsConfirmedError,
  type InstallSteps,
  InstanceUnreachableError,
  installPack,
  installPatiently,
} from "@snagentic/core";
import { fakeSteps, memoryJournal, memorySettings } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// A set-up approved once (ADR-0082): the person says what it may do, and it confirms its own plan
// only when the plan stays inside that.

const FILES = {
  "modules/base/source/global/src/fluent/base.now.ts": "// base",
  "modules/next/source/global/src/fluent/next.now.ts": "// next",
};

const pack = (
  base: Record<string, unknown> = {},
  about: Record<string, unknown> = {},
): PackFixture => ({
  pack: { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.1.0" }, ...about },
  modules: {
    base: { label: "ITSM: base", ...base },
    next: { label: "ITSM: next", dependsOn: ["base"] },
  },
  files: FILES,
});

const PLUGIN = { components: [{ kind: "plugin", id: "com.snc.pa" }] };
const APP = { components: [{ kind: "app", id: "sn_app", version: "1.0.0" }] };
const SETTING = {
  settings: [
    { property: "glide.x", table: "sys_user_group", by: "name", default: "Desk", note: "who" },
  ],
};

interface World {
  readonly pack?: PackFixture;
  readonly steps?: InstallSteps;
  readonly journal?: InstallJournal;
  // What glide.x holds; null: the instance does not have it.
  readonly setting?: string | null;
  readonly release?: string;
  readonly openSets?: readonly string[];
  // The record the client's settings.csv names for glide.x.
  readonly clientSetting?: string;
  // Fields the instance has; asked for only once a plugin is on.
  readonly fields?: readonly string[];
  // The store applications installed now, each with the store's version (ADR-0088).
  readonly storeApps?: readonly InstalledStoreApp[];
}

function world(options: World = {}) {
  const properties = memorySettings(
    {
      ...(options.setting === null ? {} : { "glide.x": { value: options.setting ?? "" } }),
      ...(options.release === undefined ? {} : { "glide.war": { value: options.release } }),
    },
    { "sys_user_group name Desk": ["d".repeat(32)] },
  );
  const fake = fakeSteps({ instanceSettings: properties });
  const memory = memoryJournal();
  const deps = {
    packs: memoryPacks({ itsm: packFiles(options.pack ?? pack()) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) =>
        file === "plugins" ? [{ id: "com.snc.pa", active: "inactive", version: "1.0.0" }] : [],
    },
    workspace: {
      mirrorCommit: async () => "m1",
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
    updateSets: {
      open: async () =>
        (options.openSets ?? []).map((name, i) => ({
          sysId: String(i).padStart(32, "0"),
          name,
          parent: "",
          createdOn: "2026-12-01 00:00:00",
        })),
    },
    catalog: {
      available: async () => [
        { scope: "sn_app", version: "1.0.0", demoData: false, blocked: false },
      ],
      installed: async () => options.storeApps ?? [],
    },
    templates: {
      tracked: async () => false,
      read: async (_directory: string, file: string) =>
        file === "settings.csv" && options.clientSetting !== undefined
          ? { columns: ["property", "value"], rows: [["glide.x", options.clientSetting]] }
          : null,
      parse: () => ({ columns: [], rows: [] }),
    },
    schema: {
      ready: async () => true,
      fieldsOf: async () => options.fields ?? [],
      refresh: () => {},
    },
    settings: properties.settings,
    steps: options.steps ?? fake.steps,
    journal: options.journal ?? memory.journal,
    now: () => new Date("2026-12-24T10:00:00.000Z"),
  };
  return { deps, calls: fake.calls, files: fake.files, state: memory.state };
}

const asked = (allow: readonly InstallLimit[]) => ({
  pack: "itsm",
  instance: { root: "/w", name: "dev12345", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.40.0",
  signal: new AbortController().signal,
  limits: { allow, by: "admin" },
});

const pushed = (calls: readonly string[]) => calls.filter((c) => c.startsWith("push "));

describe("an install told what it may do (ADR-0082)", () => {
  it("asks before it updates applications no module needs, even where it may install those they need", async () => {
    const waiting = {
      sysId: "p",
      scope: "sn_portal",
      name: "P",
      version: "1.0.0",
      latest: "2.0.0",
    };
    const { deps, calls } = world({ storeApps: [waiting] });
    const all = ["plugins", "store-apps", "settings"] as const;
    const asks = await installPack(deps, asked(all));
    expect(asks.outside).toEqual([
      "updates 1 store application(s) no module asks for, 1 across a major version (--keep-apps leaves them)",
    ]);
    expect(calls).toEqual([]);
    expect((await installPack(deps, asked([...all, "app-updates"]))).stopped).toBeNull();
    expect(calls[0]).toBe("update sn_portal 2.0.0");
  });

  it("asks before an update lets ServiceNow install by itself, which no limit covers", async () => {
    const hub = { sysId: "h", scope: "sn_ia_common", name: "Setup Hub Common" };
    const { deps, calls } = world({ storeApps: [{ ...hub, version: "4.0.8", latest: "7.0.2" }] });
    const all = ["plugins", "store-apps", "settings", "app-updates"] as const;
    const { outside } = await installPack(deps, asked(all));
    expect(outside).toEqual([expect.stringContaining("Zero Touch Install Entitled Resources")]);
    expect(calls).toEqual([]);
  });

  it("confirms its own plan when it stays inside, and the report says who allowed what", async () => {
    const { deps, calls, files } = world({ pack: pack(PLUGIN) });
    const result = await installPack(deps, asked(["plugins"]));
    expect(result.outside).toEqual([]);
    expect(result.stopped).toBeNull();
    expect(pushed(calls)).toHaveLength(2);
    const report = files.get(result.reportPath ?? "") ?? "";
    expect(report).toContain(`\`${result.plan.planId}\``);
    expect(report).toContain("admin");
    expect(report).toContain("2026-12-24T10:00:00.000Z");
    expect(report).toContain("turn on the plugins");
  });

  it.each([
    ["a plugin", pack(PLUGIN), {}, "com.snc.pa"],
    ["a store application", pack(APP), {}, "sn_app"],
    ["a ServiceNow setting", pack(SETTING), {}, "glide.x"],
  ] as const)("stops before changing anything for %s it may not touch", async (_, p, _w, names) => {
    const { deps, calls, files, state } = world({ pack: p });
    const result = await installPack(deps, asked([]));
    expect(result.outside).toHaveLength(1);
    expect(result.outside[0]).toContain(names);
    expect(result.reportPath).toBeNull();
    expect(calls).toEqual([]);
    expect(state.record).toBeNull();
    expect(files.get(result.planPath)).toContain(result.outside[0] ?? "?");
  });

  it("sets a setting nobody changed when allowed, and asks nothing for one it would keep", async () => {
    const allowed = await installPack(world({ pack: pack(SETTING) }).deps, asked(["settings"]));
    expect(allowed.outside).toEqual([]);
    expect(allowed.stopped).toBeNull();
    const own = world({ pack: pack(SETTING), setting: "e".repeat(32) });
    expect((await installPack(own.deps, asked([]))).outside).toEqual([]);
  });

  it("never replaces a value the instance chose, whatever is allowed", async () => {
    const { deps, calls } = world({
      pack: pack(SETTING),
      setting: "e".repeat(32),
      clientSetting: "Desk",
    });
    const result = await installPack(deps, {
      ...asked(["settings"]),
      source: { kind: "directory", directory: "/data" },
    });
    expect(result.plan.problems).toEqual([]);
    expect(result.outside[0]).toContain("glide.x");
    expect(calls).toEqual([]);
  });

  it("asks for a module's own property the client sets, though the instance lacks it before the module", async () => {
    const own = { settings: [{ property: "glide.x", own: true, note: "how long" }] };
    const request = (allow: readonly InstallLimit[]) => ({
      ...asked(allow),
      source: { kind: "directory", directory: "/data" } as const,
    });
    const set = { pack: pack(own), setting: null, clientSetting: "5" };
    const { deps, calls } = world(set);
    const result = await installPack(deps, request([]));
    expect(result.plan.problems).toEqual([]);
    expect(result.outside).toEqual(["sets glide.x for base"]);
    expect(calls).toEqual([]);
    expect((await installPack(world(set).deps, request(["settings"]))).outside).toEqual([]);
  });

  it("stops for the update sets an earlier version left open", async () => {
    const { deps, calls } = world({ openSets: ["snagentic: ITSM: base 0.9.0"] });
    const result = await installPack(deps, asked(["plugins"]));
    expect(result.outside[0]).toContain("snagentic: ITSM: base 0.9.0");
    expect(calls).toEqual([]);
  });

  it("stops once a plugin is on, when a field a module reads is still missing", async () => {
    const reads = {
      ...PLUGIN,
      fields: [{ field: "incident.u_x", when_missing: "warn", from: "com.snc.pa", note: "less" }],
    };
    const { deps, calls } = world({ pack: pack(reads), fields: ["number"] });
    const result = await installPack(deps, asked(["plugins"]));
    expect(result.outside).toEqual([]);
    expect(result.stopped).toMatchObject({ step: "check fields", code: "needs-approval" });
    expect(pushed(calls)).toEqual([]);
  });

  it("stops for a job that changes records, whatever is allowed", async () => {
    const job = {
      actions: [
        {
          "run-job": {
            job: "Fill history",
            kind: "data",
            affects: { table: "incident", query: "active=false" },
            note: "fills",
          },
        },
        { "run-job": { job: "Turn on search", kind: "settings", note: "search" } },
        { skills: { names: ["Summaries"] } },
        { assistant: { deployment: "Employee assistant" } },
      ],
    };
    const { deps, calls } = world({ pack: pack(job) });
    const result = await installPack(deps, asked(["plugins", "store-apps", "settings"]));
    expect(result.plan.problems).toEqual([]);
    expect(result.outside).toEqual(["runs the job Fill history for base, which changes records"]);
    const nothing = await installPack(world({ pack: pack(job) }).deps, asked([]));
    expect(nothing.outside.slice(1)).toEqual([
      "runs the job Turn on search, which changes settings, for base",
      "turns on the skills Summaries for base",
      "turns on the assistant Employee assistant for base",
    ]);
    expect(calls).toEqual([]);
  });

  it("stops on a release the pack was not tested on", async () => {
    const { deps, calls } = world({
      pack: pack({}, { platform: { tested: ["brazil"] } }),
      release: "glide-australia-02-11-2026__patch1.zip",
    });
    const result = await installPack(deps, asked(["plugins"]));
    expect(result.outside[0]).toContain("australia");
    expect(calls).toEqual([]);
  });

  it("stops when a module that was chosen would be left out", async () => {
    const lacking = pack({ components: [{ kind: "plugin", id: "com.not.there" }] });
    const both = { ...lacking, modules: { ...lacking.modules, alone: { label: "ITSM: alone" } } };
    const { deps, calls } = world({
      pack: {
        ...both,
        files: { ...FILES, "modules/alone/source/global/src/fluent/a.now.ts": "//" },
      },
    });
    const result = await installPack(deps, asked(["plugins", "store-apps", "settings"]));
    expect(result.plan.skipped.map((s) => s.id)).toEqual(["base", "next"]);
    expect(result.outside).toHaveLength(2);
    expect(calls).toEqual([]);
  });

  it("goes on by itself with the plan it confirmed when the instance comes back", async () => {
    const fake = fakeSteps();
    let failures = 1;
    const steps: InstallSteps = {
      ...fake.steps,
      push: async (planId, label, signal) => {
        if (label.includes("next") && failures > 0) {
          failures -= 1;
          throw new InstanceUnreachableError("https://dev12345", "ENOTFOUND");
        }
        return fake.steps.push(planId, label, signal);
      },
    };
    const { deps } = world({ steps });
    const result = await installPatiently(
      deps,
      { ...asked([]), sync: true },
      { pace: "gentle", sleep: async () => {}, answers: async () => true },
    );
    expect(result.stopped).toBeNull();
    expect(result.steps.filter((s) => s.step === "module base")).toHaveLength(1);
    // Read once before planning and once at the end: going on does not read it all again.
    expect(fake.calls.filter((c) => c === "refresh")).toHaveLength(2);
  });

  it("is resumed by the same command, and not by one that allows something else", async () => {
    const { journal, state } = memoryJournal();
    const failing = fakeSteps({ notApplied: { next: 1 } });
    const first = await installPack(world({ steps: failing.steps, journal }).deps, asked([]));
    expect(first.stopped?.step).toBe("module next");
    const planId = state.record?.planId;
    const again = fakeSteps();
    await installPack(world({ steps: again.steps, journal }).deps, asked([]));
    expect(pushed(again.calls)).toHaveLength(1);

    await installPack(world({ steps: failing.steps, journal }).deps, asked([]));
    const other = fakeSteps();
    await installPack(world({ steps: other.steps, journal }).deps, asked(["plugins"]));
    expect(pushed(other.calls)).toHaveLength(2);
    expect(planId).toBeDefined();
  });

  it("starts over when as much is allowed, but not the same", async () => {
    const { journal, state } = memoryJournal();
    const failing = fakeSteps({ notApplied: { next: 1 } });
    await installPack(world({ steps: failing.steps, journal }).deps, asked(["plugins"]));
    expect(state.record?.limits?.allow).toEqual(["plugins"]);
    const same = fakeSteps({ notApplied: { next: 1 } });
    await installPack(world({ steps: same.steps, journal }).deps, asked(["plugins"]));
    expect(pushed(same.calls)).toHaveLength(1);
    const other = fakeSteps();
    await installPack(world({ steps: other.steps, journal }).deps, asked(["settings"]));
    expect(pushed(other.calls)).toHaveLength(2);
  });

  it("never deletes a record someone changed, as nobody saw that it would", async () => {
    const fake = fakeSteps({ changedDeletions: { base: ["sys_script Old rule"] } });
    const { deps } = world({ steps: fake.steps });
    const result = await installPack(deps, asked(["plugins"]));
    expect(result.stopped?.code).toBe("changed-there");
    expect(result.stopped?.detail).toContain("Old rule");
    expect(pushed(fake.calls)).toEqual([]);
  });

  it("refuses limits together with an approved plan's id", async () => {
    const { deps, calls } = world();
    const both = installPack(deps, { ...asked(["plugins"]), confirm: "0123456789abcdef" });
    await expect(both).rejects.toBeInstanceOf(InstallLimitsConfirmedError);
    expect(calls).toEqual([]);
  });

  it("changes nothing for an install that names no limits", async () => {
    const { deps, calls } = world();
    const { limits: _, ...plain } = asked([]);
    const result = await installPack(deps, plain);
    expect(result.outside).toEqual([]);
    expect(result.reportPath).toBeNull();
    expect(calls).toEqual([]);
  });

  describe("and a record someone changed on the instance", () => {
    const CHANGED = "c".repeat(32);
    const adopting = (): PackFixture => {
      const base = pack();
      return {
        ...base,
        modules: { ...base.modules, alone: { label: "ITSM: alone" } },
        files: {
          ...FILES,
          "modules/alone/source/global/src/fluent/alone.now.ts": "// alone",
          "modules/base/adopt.yaml": JSON.stringify([
            { table: "sys_script", sys_id: CHANGED, note: "turns the rule off" },
          ]),
        },
      };
    };

    it("sets its module aside with those that need it, and installs the rest", async () => {
      const fake = fakeSteps({ customized: [CHANGED] });
      const { deps, files } = world({ pack: adopting(), steps: fake.steps });
      const result = await installPack(deps, asked(["plugins"]));
      expect(result.stopped).toBeNull();
      expect(result.setAside).toEqual([
        {
          id: "base",
          reason: `someone changed on the instance sys_script ${CHANGED} (turns the rule off)`,
        },
        { id: "next", reason: "depends on base, which is set aside" },
      ]);
      // Never copied into the workspace: a later install finds them still to do.
      expect(fake.calls.filter((c) => c.startsWith("add "))).toEqual(["add alone"]);
      expect(pushed(fake.calls)).toHaveLength(1);
      expect(fake.files.get(result.reportPath ?? "")).toContain(
        "installed without base, next, set aside because someone changed a record",
      );
      expect(files.size).toBe(0);
    });

    it("asks once for all the modules, and leaves none aside when nobody changed anything", async () => {
      const fake = fakeSteps();
      const { deps } = world({ pack: adopting(), steps: fake.steps });
      const result = await installPack(deps, asked(["plugins"]));
      expect(result.setAside).toEqual([]);
      expect(fake.calls.filter((c) => c.startsWith("changed "))).toEqual(["changed 1"]);
      expect(pushed(fake.calls)).toHaveLength(3);
    });

    it("stops at the module as before when a person approved the plan", async () => {
      const fake = fakeSteps({ customized: [CHANGED] });
      const { deps } = world({ pack: adopting(), steps: fake.steps });
      const { limits: _, ...plain } = asked([]);
      const { plan } = await installPack(deps, plain);
      const result = await installPack(deps, { ...plain, confirm: plan.planId });
      expect(result.setAside).toEqual([]);
      expect(result.stopped).toMatchObject({ step: "module base", code: "changed-there" });
    });
  });
});
