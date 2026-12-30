import { describe, expect, it } from "bun:test";
import {
  type AvailableApp,
  type InstalledStoreApp,
  type InstallJournal,
  type InstallPlan,
  type InstallSteps,
  installApproval,
  installPack,
  installPlanDocument,
  planInstall,
} from "@snagentic/core";
import { fakeSteps, memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// A module that needs a store application the instance lacks (spec 011, I3).
const PACK: PackFixture = {
  pack: { id: "zt", version: "0.1.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    foundation: {
      label: "ZT: foundation",
      components: [{ kind: "plugin", id: "com.snc.incident" }],
    },
    specialist: {
      label: "ZT: specialist",
      dependsOn: ["foundation"],
      components: [
        { kind: "app", id: "sn_ztsd", minVersion: "3.0.0", entitlement: "licensed" },
        { kind: "app", id: "sn_aia", minVersion: "8.3.4" },
      ],
    },
  },
  files: {
    "modules/foundation/source/global/src/fluent/foundation.now.ts": "// foundation",
    "modules/specialist/source/global/src/fluent/specialist.now.ts": "// specialist",
  },
};

const QUERY = {
  pack: "zt",
  instance: { root: "/w", name: "everis2", kind: "development" },
  source: { kind: "demo" } as const,
  snagentic: "2.16.0",
  signal: new AbortController().signal,
};

const OFFER: readonly AvailableApp[] = [{ scope: "sn_ztsd", version: "3.3.3", blocked: false }];

const INSTALLED_APPS = [{ scope: "sn_aia", active: "true", version: "8.3.6" }];

function deps(
  extra: {
    offer?: readonly AvailableApp[];
    asked?: string[][];
    steps?: InstallSteps;
    journal?: InstallJournal;
    pack?: PackFixture;
    apps?: readonly Record<string, string>[];
    // The store applications installed now, each with the store's version (ADR-0088).
    installed?: readonly InstalledStoreApp[];
  } = {},
) {
  const clock = { ms: 0 };
  return {
    packs: memoryPacks({ zt: packFiles(extra.pack ?? PACK) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) =>
        file === "plugins"
          ? [{ id: "com.snc.incident", active: "active", version: "1.0.0" }]
          : (extra.apps ?? INSTALLED_APPS),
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
    updateSets: { open: async () => [] },
    catalog: {
      available: async (scopes: readonly string[]) => {
        extra.asked?.push([...scopes]);
        return extra.offer ?? OFFER;
      },
      installed: async () => extra.installed ?? [],
    },
    templates: {
      tracked: async () => false,
      read: async () => null,
      parse: () => ({ columns: [], rows: [] }),
    },
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
    steps: extra.steps ?? fakeSteps().steps,
    journal: extra.journal ?? memoryJournal().journal,
    now: () => {
      clock.ms += 1000;
      return new Date(clock.ms);
    },
  };
}

describe("installing store applications (spec 011, I3)", () => {
  it("asks the store only for the selected modules' applications", async () => {
    const asked: string[][] = [];
    await planInstall(deps({ asked }), QUERY);
    expect(asked).toEqual([["sn_ztsd", "sn_aia"]]);
  });

  it("does not ask the store when no selected module needs an application", async () => {
    const asked: string[][] = [];
    await planInstall(deps({ asked }), { ...QUERY, modules: ["foundation"] });
    expect(asked).toEqual([]);
  });

  it("plans an application the store offers as installed at the store's version", async () => {
    const plan = await planInstall(deps(), QUERY);
    expect(plan.components.map((c) => [c.id, c.state, c.version, c.action])).toEqual([
      ["com.snc.incident", "active", "1.0.0", "none"],
      ["sn_ztsd", "available", "3.3.3", "install"],
      ["sn_aia", "active", "8.3.6", "none"],
    ]);
    expect(plan.skipped).toEqual([]);
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation", "specialist"]);
  });

  it("skips the module when the store does not offer its application", async () => {
    const plan = await planInstall(deps({ offer: [] }), QUERY);
    expect(plan.skipped).toEqual([
      {
        id: "specialist",
        reason:
          "needs app sn_ztsd: not on the instance: it needs an entitlement this instance lacks",
      },
    ]);
  });

  // pdi15, 2026-12-29: the server stopped during an install. The application stayed, inactive.
  const CUT = [...INSTALLED_APPS, { scope: "sn_ztsd", active: "false", version: "2.0.0" }];

  it("plans an application that is there but inactive as installed again, saying so", async () => {
    const plan = await planInstall(deps({ apps: CUT }), QUERY);
    expect(plan.components.find((c) => c.id === "sn_ztsd")).toMatchObject({
      state: "available",
      version: "3.3.3",
      action: "install",
      reason:
        "there but inactive, as an install that was cut leaves it: installed again by the install at 3.3.3",
    });
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation", "specialist"]);
  });

  it("leaves the module out when the store does not offer the inactive application", async () => {
    const plan = await planInstall(deps({ apps: CUT, offer: [] }), QUERY);
    expect(plan.skipped.map((s) => s.id)).toEqual(["specialist"]);
    expect(plan.skipped[0]?.reason).toContain("repair it in Application Manager");
  });

  it("changes the plan id when the store's version changes, so the admin approves the version installed", async () => {
    const one = await planInstall(deps(), QUERY);
    const two = await planInstall(
      deps({ offer: [{ scope: "sn_ztsd", version: "3.4.0", blocked: false }] }),
      QUERY,
    );
    expect(one.planId).not.toBe(two.planId);
  });

  it("installs the application before the modules, then pulls", async () => {
    const { steps, calls } = fakeSteps();
    const plan = await planInstall(deps(), QUERY);
    const result = await installPack(deps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls.slice(0, 3)).toEqual(["install sn_ztsd 3.3.3", "refresh", "add foundation"]);
    expect(result.steps[0]).toMatchObject({ step: "install sn_ztsd 3.3.3", outcome: "done" });
  });

  it("tells the admin which applications it installs, and that it cannot remove them", async () => {
    const document = installPlanDocument(await planInstall(deps(), QUERY));
    expect(document).toContain("1 store application(s) installed");
    expect(document).toContain("| `sn_ztsd` | app | specialist | available 3.3.3 | **install**:");
    expect(document).toContain("Installing a store application cannot be undone by the install");
  });
});

// Two applications with updates waiting: sn_aia, older than the 8.3.4 the specialist module needs,
// and sn_portal, which no module names.
const OLD_AIA = [{ scope: "sn_aia", active: "true", version: "8.3.0" }];
const store = (scope: string, version: string, latest: string): InstalledStoreApp => ({
  sysId: `id-${scope}`,
  scope,
  name: scope,
  version,
  latest,
});
const WAITING = [store("sn_aia", "8.3.0", "8.4.0"), store("sn_portal", "1.0.0", "2.0.0")];
const updateDeps = (extra: Parameters<typeof deps>[0] = {}) =>
  deps({ apps: OLD_AIA, installed: WAITING, ...extra });
const updateKeys = (plan: InstallPlan) => (plan.updates ?? []).map((u) => `${u.scope} ${u.to}`);

describe("an install brings store applications to their latest version first (ADR-0088)", () => {
  it("plans every update waiting, major versions first, and keeps the module that needs one", async () => {
    const plan = await planInstall(updateDeps(), QUERY);
    expect(updateKeys(plan)).toEqual(["sn_portal 2.0.0", "sn_aia 8.4.0"]);
    expect(plan.components.find((c) => c.id === "sn_aia")).toMatchObject({
      state: "upgradable",
      version: "8.3.0",
      upgradeTo: "8.4.0",
      action: "upgrade",
    });
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation", "specialist"]);
  });

  it("with --keep-apps, updates only those a module needs newer", async () => {
    const plan = await planInstall(updateDeps(), { ...QUERY, keepApps: true });
    expect(updateKeys(plan)).toEqual(["sn_aia 8.4.0"]);
    expect(installPlanDocument(plan)).toContain("--keep-apps --confirm");
  });

  // Setup Hub Common starts, from 7.0.2, a job of ServiceNow's own that installs licensed applications.
  it("warns when an update lets ServiceNow install applications by itself", async () => {
    const warned = async (from: string, to: string, more: { keepApps?: boolean } = {}) => {
      const installed = [store("sn_aia", "8.3.0", "8.4.0"), store("sn_ia_common", from, to)];
      const plan = await planInstall(updateDeps({ installed }), { ...QUERY, ...more });
      return plan.warnings.filter((w) => w.kind === "own-installs").map((w) => w.text);
    };
    const [text, ...rest] = await warned("4.0.8", "7.0.2");
    expect(text).toContain("Zero Touch Install Entitled Resources");
    expect(text).toContain("leave the applications as they are: --keep-apps");
    expect(rest).toEqual([]);
    expect(await warned("7.0.2", "7.1.0")).toEqual([]);
    expect(await warned("4.0.8", "6.1.2")).toEqual([]);
    expect(await warned("4.0.8", "7.0.2", { keepApps: true })).toEqual([]);
  });

  it("changes the plan id when a version changes, so the admin approves the versions", async () => {
    const one = await planInstall(updateDeps(), QUERY);
    const installed = [store("sn_aia", "8.3.0", "8.4.0"), store("sn_portal", "1.0.0", "2.1.0")];
    expect((await planInstall(updateDeps({ installed }), QUERY)).planId).not.toBe(one.planId);
  });

  it("skips the module, saying why, when the store has nothing new enough", async () => {
    const installed = [store("sn_aia", "8.3.0", "8.3.2")];
    const plan = await planInstall(updateDeps({ installed }), QUERY);
    expect(plan.skipped.map((s) => s.reason)).toEqual([
      "needs app sn_aia: 8.3.0 is older than 8.3.4, and the store offers only 8.3.2: upgrade it on the instance once the store offers 8.3.4",
    ]);
  });

  it("updates nothing on an instance that is not development", async () => {
    const instance = { ...QUERY.instance, kind: "test" };
    const plan = await planInstall(updateDeps(), { ...QUERY, instance });
    expect(plan.updates).toBeUndefined();
    expect(plan.skipped.map((s) => s.id)).toEqual(["specialist"]);
  });

  it("updates before it installs anything, all in one step, and lists the versions in the report", async () => {
    const { steps, calls, files } = fakeSteps();
    const plan = await planInstall(updateDeps(), QUERY);
    const result = await installPack(updateDeps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls.slice(0, 3)).toEqual([
      "update sn_portal 2.0.0, sn_aia 8.4.0",
      "install sn_ztsd 3.3.3",
      "refresh",
    ]);
    expect(result.steps[0]).toMatchObject({
      step: "update the store applications",
      outcome: "done",
      detail: "2 updated after 4 s",
    });
    expect(files.get(result.reportPath ?? "")).toContain(
      "| `sn_portal` | sn_portal | 1.0.0 | 2.0.0 | **yes** |",
    );
  });

  it("goes on when the instance refuses an application no module needs, and names it", async () => {
    const { steps } = fakeSteps({ updatesRefused: [{ scope: "sn_portal", reason: "No licence" }] });
    const plan = await planInstall(updateDeps(), QUERY);
    const result = await installPack(updateDeps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(result.steps[0]?.detail).toBe("1 updated after 4 s; not updated: sn_portal: No licence");
  });

  it("stops when the instance refuses one a module needs", async () => {
    const { steps, calls } = fakeSteps({ updatesRefused: [{ scope: "sn_aia", reason: "Broken" }] });
    const plan = await planInstall(updateDeps(), QUERY);
    const result = await installPack(updateDeps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toMatchObject({ code: "store-app-install-failed" });
    expect(calls.some((c) => c.startsWith("add "))).toBe(false);
  });

  const stoppedAfterUpdates = async (updates: readonly InstalledStoreApp[]) => {
    const plan = await planInstall(updateDeps(), QUERY);
    const { steps, calls } = fakeSteps();
    const { journal } = memoryJournal({
      planId: plan.planId,
      approved: installApproval(plan),
      startedAt: "2026-12-29T10:00:00.000Z",
      steps: [{ step: "update the store applications", outcome: "done", detail: "", seconds: 4 }],
    });
    const resumed = updateDeps({ steps, journal, installed: updates });
    return { result: await installPack(resumed, { ...QUERY, confirm: plan.planId }), calls };
  };

  it("resumes after the updates although the mirror still shows the old version", async () => {
    const now = [store("sn_aia", "8.4.0", "8.4.0"), store("sn_portal", "2.0.0", "2.0.0")];
    const { result, calls } = await stoppedAfterUpdates(now);
    expect(result.stopped).toBeNull();
    expect(calls.some((c) => c.startsWith("update "))).toBe(false);
  });

  it("does not update again for a version published after the updates were done", async () => {
    const now = [store("sn_aia", "8.4.0", "8.4.0"), store("sn_portal", "2.0.0", "2.0.1")];
    const { result, calls } = await stoppedAfterUpdates(now);
    expect(result.stopped).toBeNull();
    expect(calls.some((c) => c.startsWith("update "))).toBe(false);
  });

  it("stops a resumed run that would make an update nobody approved", async () => {
    const plan = await planInstall(updateDeps(), { ...QUERY, keepApps: true });
    const { steps, calls } = fakeSteps();
    const { journal } = memoryJournal({
      planId: plan.planId,
      approved: installApproval(plan),
      startedAt: "2026-12-29T10:00:00.000Z",
      steps: [],
    });
    const query = { ...QUERY, confirm: plan.planId };
    const result = await installPack(updateDeps({ steps, journal }), query);
    expect(result.stopped).toMatchObject({ code: "needs-approval" });
    expect(result.stopped?.detail).toContain("sn_portal 2.0.0");
    expect(calls.some((c) => c.startsWith("update "))).toBe(false);
  });

  it("tells the admin what it updates, from and to, and how it is undone", async () => {
    const document = installPlanDocument(await planInstall(updateDeps(), QUERY));
    expect(document).toContain("1 store application(s) installed and 2 updated");
    expect(document).toContain(
      "**Store applications updated first (2, 1 across a major version).**",
    );
    expect(document).toContain("| `sn_aia` | sn_aia | 8.3.0 | 8.4.0 |  |");
    expect(document).toContain(
      "| `sn_aia` | app | specialist | upgradable 8.3.0 | **update**: 8.3.0 is older than 8.3.4: updated first, to 8.4.0 |",
    );
    expect(document).toContain("ServiceNow keeps a rollback of the batch for some days");
  });
});

// What a new application brings comes at the versions it was built with, not the store's latest: the
// ITSM Advanced app brought 45 to pdi15 (2026-12-29), 39 of them outdated.
const NOTHING_WAITING = [store("sn_aia", "8.3.6", "8.3.6")];
const BROUGHT = [
  ...NOTHING_WAITING,
  store("sn_ztsd", "3.3.3", "3.3.3"),
  store("sn_zt_admin", "3.4.0", "3.5.0"),
];
// The list of installed applications: the first when planned, the second once one was installed.
function broughtDeps(steps: InstallSteps, calls: readonly string[], journal?: InstallJournal) {
  const made = deps({ steps, ...(journal === undefined ? {} : { journal }) });
  const installed = async () =>
    calls.some((c) => c.startsWith("install ")) ? BROUGHT : NOTHING_WAITING;
  return { ...made, catalog: { ...made.catalog, installed } };
}

describe("what the new applications bring ends at its latest version too (ADR-0088)", () => {
  const stoppedInstall = async (extra: Parameters<typeof fakeSteps>[0]) => {
    const { steps, calls } = fakeSteps(extra);
    const { journal } = memoryJournal();
    const plan = await planInstall(broughtDeps(steps, calls), QUERY);
    const query = { ...QUERY, confirm: plan.planId };
    const run = () => installPack(broughtDeps(steps, calls, journal), query);
    return { plan, calls, run };
  };

  it("updates it once the applications are installed, before the pull", async () => {
    const { calls, run } = await stoppedInstall({});
    const result = await run();
    expect(result.stopped).toBeNull();
    expect(calls.slice(0, 3)).toEqual([
      "install sn_ztsd 3.3.3",
      "update sn_zt_admin 3.5.0",
      "refresh",
    ]);
    expect(result.steps[1]).toMatchObject({
      step: "update what the new applications brought",
      outcome: "done",
      detail: "2 new application(s): 1 updated after 4 s",
    });
  });

  it("says so when everything that came is at its latest version", async () => {
    const { steps, calls } = fakeSteps();
    const made = deps({ steps });
    const installed = async () =>
      calls.length === 0 ? NOTHING_WAITING : [...NOTHING_WAITING, store("sn_ztsd", "3.3.3", "")];
    const run = { ...made, catalog: { ...made.catalog, installed } };
    const plan = await planInstall(run, QUERY);
    const result = await installPack(run, { ...QUERY, confirm: plan.planId });
    expect(calls.some((c) => c.startsWith("update "))).toBe(false);
    expect(result.steps[1]?.detail).toBe(
      "1 new application(s): none to update; the store names no version yet for: sn_ztsd",
    );
  });

  it("goes on when the instance refuses one of them, and names it", async () => {
    const refused = [{ scope: "sn_zt_admin", reason: "No licence" }];
    const { run } = await stoppedInstall({ updatesRefused: refused });
    const result = await run();
    expect(result.stopped).toBeNull();
    expect(result.steps[1]?.detail).toContain("not updated: sn_zt_admin: No licence");
  });

  it("leaves it with --keep-apps", async () => {
    const { steps, calls } = fakeSteps();
    const made = broughtDeps(steps, calls);
    const plan = await planInstall(made, { ...QUERY, keepApps: true });
    await installPack(made, { ...QUERY, keepApps: true, confirm: plan.planId });
    expect(calls.some((c) => c.startsWith("update "))).toBe(false);
  });

  it("does it when a stopped install goes on, without asking for another approval", async () => {
    const { steps, calls } = fakeSteps();
    const plan = await planInstall(broughtDeps(steps, []), QUERY);
    const { journal } = memoryJournal({
      planId: plan.planId,
      approved: installApproval(plan),
      startedAt: "2026-12-29T10:00:00.000Z",
      apps: ["sn_aia"],
      steps: [{ step: "install sn_ztsd 3.3.3", outcome: "done", detail: "", seconds: 4 }],
    });
    const resumed = deps({
      steps,
      journal,
      installed: BROUGHT,
      apps: [...INSTALLED_APPS, { scope: "sn_ztsd", active: "true", version: "3.3.3" }],
    });
    const result = await installPack(resumed, { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls.slice(0, 2)).toEqual(["update sn_zt_admin 3.5.0", "refresh"]);
  });

  it("tells the admin before the approval", async () => {
    expect(installPlanDocument(await planInstall(deps(), QUERY))).toContain(
      "What the new applications bring with them is then updated to its latest version as well",
    );
  });
});

// DEX: an application that brings its demo data, and a demo module (ADR-0048).
const DEMO_PACK: PackFixture = {
  ...PACK,
  modules: {
    ...PACK.modules,
    dex: {
      label: "ZT: dex",
      dependsOn: ["foundation"],
      components: [{ kind: "app", id: "sn_dex", demoData: true }],
    },
    "dex-demo": {
      label: "ZT: dex demo",
      demo: true,
      dependsOn: ["dex"],
      components: [{ kind: "app", id: "sn_dex_demo_data" }],
    },
  },
  files: {
    ...PACK.files,
    "modules/dex/source/global/src/fluent/dex.now.ts": "// dex",
    "modules/dex-demo/source/global/src/fluent/dex-demo.now.ts": "// dex demo",
  },
};
const DEX_OFFER: readonly AvailableApp[] = [
  ...OFFER,
  { scope: "sn_dex", version: "5.3.2", blocked: false },
  { scope: "sn_dex_demo_data", version: "5.0.2", blocked: false },
];
const CUSTOMER = { ...QUERY, source: { kind: "directory", directory: "/data" } as const };
const demoDeps = (extra: Parameters<typeof deps>[0] = {}) =>
  deps({ pack: DEMO_PACK, offer: DEX_OFFER, ...extra });

describe("--demo: demo modules and store applications' demo data (ADR-0048)", () => {
  it("with --demo, installs an application that declares demo data with it, and the demo modules", async () => {
    const plan = await planInstall(demoDeps(), QUERY);
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation", "dex", "dex-demo", "specialist"]);
    expect(plan.demoOnly).toEqual([]);
    expect(plan.components.filter((c) => c.demoData === true).map((c) => c.id)).toEqual(["sn_dex"]);
  });

  it("with --data, leaves the demo modules out, names them, and loads no application's demo data", async () => {
    const asked: string[][] = [];
    const plan = await planInstall(demoDeps({ asked }), CUSTOMER);
    expect(plan.modules.map((m) => m.id)).toEqual(["foundation", "dex", "specialist"]);
    expect(plan.demoOnly).toEqual(["dex-demo"]);
    expect(plan.components.some((c) => c.demoData === true)).toBe(false);
    expect(asked).toEqual([["sn_dex", "sn_ztsd", "sn_aia"]]);
  });

  it("with --data, does not ask for the data file of a demo module it leaves out", async () => {
    const pack: PackFixture = {
      ...DEMO_PACK,
      modules: {
        ...DEMO_PACK.modules,
        "dex-demo": {
          label: "ZT: dex demo",
          demo: true,
          dependsOn: ["dex"],
          components: [{ kind: "app", id: "sn_dex_demo_data" }],
          data: [
            {
              entity: "rota",
              table: "x_t_rota",
              key: ["name"],
              columns: { name: { required: true } },
            },
          ],
        },
      },
    };
    const plan = await planInstall(demoDeps({ pack }), CUSTOMER);
    expect(plan.demoOnly).toEqual(["dex-demo"]);
    expect(plan.data.entities).toEqual([]);
    expect(plan.problems).toEqual([]);
  });

  it("with --data, does not ask for the data file of a module it skips", async () => {
    const pack: PackFixture = {
      ...PACK,
      modules: {
        ...PACK.modules,
        specialist: {
          label: "ZT: specialist",
          dependsOn: ["foundation"],
          components: [
            { kind: "app", id: "sn_ztsd", minVersion: "3.0.0", entitlement: "licensed" },
          ],
          data: [
            {
              entity: "desk",
              table: "x_t_desk",
              key: ["name"],
              columns: { name: { required: true } },
            },
          ],
        },
      },
    };
    const plan = await planInstall(deps({ pack, offer: [] }), CUSTOMER);
    expect(plan.skipped.map((s) => s.id)).toEqual(["specialist"]);
    expect(plan.problems.filter((p) => p.startsWith("data "))).toEqual([]);
  });

  it("loads no application's demo data on an instance that is not development", async () => {
    const plan = await planInstall(demoDeps(), {
      ...QUERY,
      instance: { ...QUERY.instance, kind: "test" },
    });
    expect(plan.components.some((c) => c.demoData === true)).toBe(false);
  });

  it("refuses a demo module named without --demo", async () => {
    const plan = await planInstall(demoDeps(), { ...CUSTOMER, modules: ["dex-demo"] });
    expect(plan.problems).toContain(
      "dex-demo is a demo module: install it with --demo, or leave it out",
    );
  });

  it("warns that an application already installed cannot load its demo data any more", async () => {
    const plan = await planInstall(
      demoDeps({
        apps: [...INSTALLED_APPS, { scope: "sn_dex", active: "true", version: "5.3.2" }],
      }),
      QUERY,
    );
    expect(plan.warnings).toContainEqual({
      kind: "demo-data",
      text: "sn_dex is already installed: its demo data loads only when it is installed, so --demo cannot add it",
    });
  });

  it("changes the plan id with the demo choice", async () => {
    const demo = await planInstall(demoDeps(), QUERY);
    const plain = await planInstall(demoDeps({ pack: PACK, offer: OFFER }), QUERY);
    expect(demo.planId).not.toBe(plain.planId);
  });

  it("installs the application with its demo data", async () => {
    const { steps, calls } = fakeSteps();
    const plan = await planInstall(demoDeps(), QUERY);
    const result = await installPack(demoDeps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(calls.slice(0, 4)).toEqual([
      "install sn_dex 5.3.2 with demo data",
      "install sn_dex_demo_data 5.0.2",
      "install sn_ztsd 3.3.3",
      "refresh",
    ]);
  });

  it("tells the admin which applications bring demo data, and which demo modules it leaves out", async () => {
    const demo = installPlanDocument(await planInstall(demoDeps(), QUERY));
    expect(demo).toContain(
      "| `sn_dex` | app | dex | available 5.3.2 | **install with its demo data**:",
    );
    expect(demo).toContain("Demo data a store application loads cannot be removed by snagentic");
    const customer = installPlanDocument(await planInstall(demoDeps(), CUSTOMER));
    expect(customer).toContain(
      "**Demo modules left out** (installed only with `--demo`): dex-demo",
    );
  });
});

// A demo module whose loader refuses until its property is on (ADR-0049).
const SETTINGS_PACK: PackFixture = {
  ...DEMO_PACK,
  modules: {
    ...DEMO_PACK.modules,
    "dex-demo": {
      label: "ZT: dex demo",
      demo: true,
      dependsOn: ["dex"],
      components: [{ kind: "app", id: "sn_dex_demo_data" }],
      demoSettings: { "nttdata.acc.dex_demo.allowed": "true" },
    },
  },
};
const settingsDeps = (extra: Parameters<typeof deps>[0] = {}) =>
  demoDeps({ pack: SETTINGS_PACK, ...extra });

describe("--demo turns on the demo modules it installs (ADR-0049)", () => {
  it("plans the demo modules' settings with --demo, and none with --data", async () => {
    const demo = await planInstall(settingsDeps(), QUERY);
    expect(demo.demoSettings).toEqual({ "nttdata.acc.dex_demo.allowed": "true" });
    const customer = await planInstall(settingsDeps(), CUSTOMER);
    expect(customer.demoSettings).toEqual({});
    expect(demo.planId).not.toBe((await planInstall(demoDeps(), QUERY)).planId);
  });

  it("refuses demo settings on a module that is not a demo module", async () => {
    const pack: PackFixture = {
      ...DEMO_PACK,
      modules: {
        ...DEMO_PACK.modules,
        dex: {
          label: "ZT: dex",
          dependsOn: ["foundation"],
          components: [{ kind: "app", id: "sn_dex", demoData: true }],
          demoSettings: { "nttdata.acc.dex.allowed": "true" },
        },
      },
    };
    await expect(planInstall(demoDeps({ pack }), QUERY)).rejects.toThrow(
      "module dex: demoSettings is for demo modules only",
    );
  });

  it("refuses --demo on an instance that is not development, and plans no settings for it", async () => {
    const plan = await planInstall(settingsDeps(), {
      ...QUERY,
      instance: { ...QUERY.instance, kind: "test" },
    });
    expect(plan.problems).toContain("--demo is for development instances only");
    expect(plan.demoSettings).toEqual({});
  });

  it("sets them once the modules are delivered, so a module's own update set cannot turn them off", async () => {
    const { steps, calls, demoSettings } = fakeSteps();
    const plan = await planInstall(settingsDeps(), QUERY);
    const result = await installPack(settingsDeps({ steps }), { ...QUERY, confirm: plan.planId });
    expect(result.stopped).toBeNull();
    expect(demoSettings).toEqual(["nttdata.acc.dex_demo.allowed"]);
    const at = result.steps.findIndex((s) => s.step === "turn on the demo modules");
    expect(at).toBeGreaterThan(result.steps.findIndex((s) => s.step === "module dex-demo"));
    expect(result.steps[at]?.detail).toBe(
      "set nttdata.acc.dex_demo.allowed, in an update set set to ignore",
    );
    expect(calls.indexOf("demo settings")).toBeGreaterThan(
      calls.lastIndexOf("push p-ZT: dex demo"),
    );
  });

  it("tells the admin which properties it turns on, and that they are never promoted", async () => {
    const document = installPlanDocument(await planInstall(settingsDeps(), QUERY));
    expect(document).toContain(
      "**Demo modules turned on.** After the modules, the install sets `nttdata.acc.dex_demo.allowed` = `true`",
    );
  });
});
