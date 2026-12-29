import { describe, expect, it } from "bun:test";
import { type InstallRecord, packStatus } from "@snagentic/core";
import { memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// The ITSM shape, small: a foundation with data, a free module on it, and a licensed one.
const PACK: PackFixture = {
  pack: {
    id: "itsm",
    version: "0.3.0",
    requires: { snagentic: ">=2.1.0" },
    licences: { "itsm-pro": "ITSM Professional" },
  },
  modules: {
    foundation: {
      label: "Foundation",
      data: [{ entity: "location", table: "imp_location", key: ["name"], after: [] }],
    },
    incident: {
      label: "Incident",
      dependsOn: ["foundation"],
      components: [{ kind: "plugin", id: "com.snc.incident", entitlement: "free" }],
    },
    predict: {
      label: "Predictive",
      dependsOn: ["incident"],
      components: [
        { kind: "plugin", id: "com.glide.ml", entitlement: "licensed", licence: "itsm-pro" },
      ],
    },
    walkthrough: { label: "Walkthrough", demo: true },
  },
};

const PLUGINS = [
  { id: "com.snc.incident", active: "active", version: "1.0.0" },
  { id: "com.glide.ml", active: "inactive", version: "1.0.0" },
];

interface World {
  readonly plugins?: Record<string, string>[] | null;
  readonly domains?: Record<string, string>[];
  readonly apps?: Record<string, string>[];
  readonly installed?: readonly { module: string; report: string }[];
  readonly journal?: InstallRecord | null;
  readonly pack?: PackFixture;
}

function world(given: World = {}) {
  const reads: string[] = [];
  const plugins = given.plugins === undefined ? PLUGINS : given.plugins;
  const deps = {
    packs: memoryPacks({ itsm: packFiles(PACK), tiered: packFiles(given.pack ?? PACK) }),
    inventory: {
      read: async (_root: string, _instance: string, file: string) => {
        reads.push(file);
        if (file === "plugins") return plugins;
        if (file === "store_apps") return given.apps ?? [];
        return file === "domains" ? (given.domains ?? []) : [];
      },
    },
    workspace: { installedModules: async () => given.installed ?? [] },
    journal: memoryJournal(given.journal ?? null).journal,
  };
  return { deps, reads };
}

// Licences as the ITSM pack lists them: each tier after the one it includes, an add-on last. In
// that order "advanced" comes after "foundation", which their ids alone would not give.
const TIERED: PackFixture = {
  pack: {
    id: "tiered",
    version: "0.1.0",
    requires: { snagentic: ">=2.1.0" },
    licences: { foundation: "ITSM Foundation", advanced: "ITSM Advanced", teams: "Teams" },
    processes: { shared: "Shared foundations", incident: "Incident", problem: "Problem" },
  },
  modules: {
    base: { label: "Base", process: "shared" },
    incident: {
      label: "Incident",
      process: "incident",
      dependsOn: ["base"],
      components: [licensed("com.va", "foundation")],
    },
    problem: {
      label: "Problem",
      process: "problem",
      dependsOn: ["incident"],
      components: [licensed("com.problem", "advanced")],
    },
    chat: {
      label: "Chat",
      process: "incident",
      dependsOn: ["problem"],
      components: [licensed("sn_teams", "teams")],
    },
    reports: { label: "Reports", process: "problem", dependsOn: ["problem"] },
    mobile: { label: "Mobile", components: [licensed("sn_mobile")] },
    harness: { label: "Harness" },
  },
};

function licensed(id: string, licence?: string) {
  return { kind: "plugin", id, entitlement: "licensed", ...(licence ? { licence } : {}) };
}

// DEX: an application that brings its own demo data, and a demo module on it (ADR-0048).
const DEX: PackFixture = {
  pack: { id: "tiered", version: "0.1.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    dex: { label: "DEX", components: [{ kind: "app", id: "sn_dex", demoData: true }] },
    "dex-tour": { label: "DEX tour", demo: true, dependsOn: ["dex"] },
  },
};

// A selection with data and nothing only the demo data brings.
const NO_DEMO = { modules: [], applications: [] };

const tiered = () => packStatus(world({ pack: TIERED }).deps, { ...QUERY, pack: "tiered" });

const QUERY = {
  pack: "itsm",
  instance: { root: "/w", name: "pdi2" },
  snagentic: "2.36.0",
  signedIn: true,
};

const moduleOf = (status: Awaited<ReturnType<typeof packStatus>>, id: string) =>
  status.modules.find((m) => m.id === id);

describe("accelerator status", () => {
  it("lists every module of the pack with its label, what it depends on and its state", async () => {
    const status = await packStatus(world().deps, QUERY);
    expect(status.pack).toEqual({ id: "itsm", version: "0.3.0" });
    expect(status.pulled).toBe(true);
    expect(status.licences).toEqual([{ id: "itsm-pro", label: "ITSM Professional" }]);
    expect(status.modules.map((m) => m.id)).toEqual([
      "foundation",
      "incident",
      "predict",
      "walkthrough",
    ]);
    expect(moduleOf(status, "incident")).toMatchObject({
      label: "Incident",
      dependsOn: ["foundation"],
      state: "ready",
      installable: true,
      installed: false,
      report: null,
      licences: [],
      demo: false,
    });
    expect(moduleOf(status, "predict")).toMatchObject({
      state: "needs-components",
      licences: ["itsm-pro"],
    });
    expect(moduleOf(status, "predict")?.components).toEqual([
      expect.objectContaining({ kind: "plugin", id: "com.glide.ml", state: "inactive" }),
    ]);
    expect(moduleOf(status, "walkthrough")?.demo).toBe(true);
  });

  it("says what the pack and each module provide, from the opening of their sheets", async () => {
    const files = {
      "README.md": "# ITSM\n\nA service-centred ITSM implementation.\n\n## Modules\n",
      "modules/incident/README.md":
        "# incident\n\n> A new incident reaches the **right** team.\n\n## 1. Purpose\n",
      "modules/predict/README.md": "# predict\n\n## 1. Purpose\n\nA sheet with no opening.",
    };
    const { deps } = world({ pack: { ...PACK, files } });
    const status = await packStatus(deps, { ...QUERY, pack: "tiered" });
    expect(status.summary).toBe("A service-centred ITSM implementation.");
    expect(moduleOf(status, "incident")?.summary).toBe("A new incident reaches the right team.");
    expect(moduleOf(status, "predict")?.summary).toBeNull();
    expect(moduleOf(status, "foundation")?.summary).toBeNull();
    expect((await packStatus(world().deps, QUERY)).summary).toBeNull();
  });

  it("names the pack's processes in its order, and the process of each module", async () => {
    const status = await tiered();
    expect(status.processes).toEqual([
      { id: "shared", label: "Shared foundations" },
      { id: "incident", label: "Incident" },
      { id: "problem", label: "Problem" },
    ]);
    expect(moduleOf(status, "chat")?.process).toBe("incident");
    expect(moduleOf(status, "harness")?.process).toBeNull();
    expect((await packStatus(world().deps, QUERY)).processes).toEqual([]);
  });

  it("lists the licences in the pack's order, then a licensed component that names none", async () => {
    expect((await tiered()).licences).toEqual([
      { id: "foundation", label: "ITSM Foundation" },
      { id: "advanced", label: "ITSM Advanced" },
      { id: "teams", label: "Teams" },
      { id: "sn_mobile", label: "sn_mobile" },
    ]);
  });

  // ADR-0089: what a licence includes is said, so nobody ticks every tier by hand.
  it("says every licence a licence includes, through the ones between them", async () => {
    const licences = {
      foundation: "ITSM Foundation",
      advanced: { label: "ITSM Advanced", includes: ["foundation"] },
      teams: { label: "Teams", includes: ["advanced"] },
    };
    const pack = { ...TIERED, pack: { ...TIERED.pack, licences } };
    const status = await packStatus(world({ pack }).deps, { ...QUERY, pack: "tiered" });
    expect(status.licences.slice(0, 3)).toEqual([
      { id: "foundation", label: "ITSM Foundation" },
      { id: "advanced", label: "ITSM Advanced", includes: ["foundation"] },
      { id: "teams", label: "Teams", includes: ["foundation", "advanced"] },
    ]);
  });

  it("shows a module of a process that is not ready, and does not offer it (ADR-0089)", async () => {
    const problem = { label: "Problem", notReady: "It is still being tested" };
    const pack = {
      ...TIERED,
      pack: { ...TIERED.pack, processes: { shared: "Shared", incident: "Incident", problem } },
      modules: { base: TIERED.modules["base"] ?? {}, fix: { label: "Fix", process: "problem" } },
    };
    const status = await packStatus(world({ pack }).deps, {
      ...QUERY,
      pack: "tiered",
      processes: ["shared", "problem"],
    });
    expect(status.processes.at(-1)).toEqual({ id: "problem", ...problem });
    expect(moduleOf(status, "fix")).toMatchObject({ state: "not-ready", installable: false });
    expect(status.selected).toEqual(["base"]);
    expect(status.waiting).toEqual([
      { id: "fix", reason: "Problem is not ready: It is still being tested" },
    ]);
    expect(status.choice).toMatchObject({ modules: ["base"], total: 1 });
    expect(status.choice?.processes.find((p) => p.id === "problem")?.modules).toEqual([]);
  });

  it("says the licences a module needs: its own and those of what it depends on", async () => {
    const status = await tiered();
    expect(moduleOf(status, "base")?.licences).toEqual([]);
    expect(moduleOf(status, "incident")?.licences).toEqual(["foundation"]);
    expect(moduleOf(status, "reports")?.licences).toEqual(["foundation", "advanced"]);
    expect(moduleOf(status, "chat")?.licences).toEqual(["foundation", "advanced", "teams"]);
    expect(moduleOf(status, "mobile")?.licences).toEqual(["sn_mobile"]);
  });

  it("lists a module under the last licence it needs, and under none when it needs none", async () => {
    const status = await tiered();
    const groups = Object.fromEntries(status.modules.map((m) => [m.id, m.licenceGroup]));
    expect(groups).toEqual({
      base: null,
      harness: null,
      incident: "foundation",
      problem: "advanced",
      reports: "advanced",
      chat: "teams",
      mobile: "sn_mobile",
    });
  });

  it("asks for a selection's licences in the pack's order", async () => {
    const status = await packStatus(world({ pack: TIERED }).deps, {
      ...QUERY,
      pack: "tiered",
      modules: ["chat"],
    });
    expect(status.needs).toEqual([
      {
        kind: "licences",
        licences: [
          { id: "foundation", label: "ITSM Foundation" },
          { id: "advanced", label: "ITSM Advanced" },
          { id: "teams", label: "Teams" },
        ],
      },
    ]);
  });

  it("says which modules the committed reports show installed", async () => {
    const report = "accelerators/installs/pdi2/itsm-abc123/report.md";
    const status = await packStatus(
      world({ installed: [{ module: "foundation", report }] }).deps,
      QUERY,
    );
    expect(moduleOf(status, "foundation")).toMatchObject({ installed: true, report });
    expect(moduleOf(status, "incident")).toMatchObject({ installed: false, report: null });
  });

  it("does not know a module's state before the instance's first pull", async () => {
    const status = await packStatus(world({ plugins: null }).deps, QUERY);
    expect(status.pulled).toBe(false);
    expect(status.modules.every((m) => m.state === "unknown" && !m.installable)).toBe(true);
  });

  it("asks nothing without a selection", async () => {
    const status = await packStatus(world().deps, QUERY);
    expect(status.selected).toEqual([]);
    expect(status.needs).toEqual([]);
  });

  it("names a selection's modules with what they need, dependencies first", async () => {
    const status = await packStatus(world().deps, { ...QUERY, modules: ["predict"] });
    expect(status.selected).toEqual(["foundation", "incident", "predict"]);
    expect(status.unknown).toEqual([]);
  });

  it("names a module or a process the pack does not have", async () => {
    const status = await packStatus(world().deps, {
      ...QUERY,
      modules: ["nope"],
      processes: ["x"],
    });
    expect(status.unknown).toEqual(["process x", "nope"]);
  });

  it("says what a selection still needs: licences and a data source", async () => {
    const status = await packStatus(world().deps, { ...QUERY, modules: ["predict"] });
    expect(status.needs).toEqual([
      { kind: "licences", licences: [{ id: "itsm-pro", label: "ITSM Professional" }] },
      { kind: "data-source", demo: NO_DEMO },
    ]);
  });

  it("asks for no licences once they are stated, nor for data a selection does not have", async () => {
    const stated = await packStatus(world().deps, {
      ...QUERY,
      modules: ["predict"],
      licences: [],
    });
    expect(stated.needs).toEqual([{ kind: "data-source", demo: NO_DEMO }]);
    const demoOnly = await packStatus(world().deps, { ...QUERY, modules: ["walkthrough"] });
    expect(demoOnly.needs).toEqual([
      { kind: "data-source", demo: { modules: ["walkthrough"], applications: [] } },
    ]);
  });

  it("says what the demo data brings for a selection: its demo modules", async () => {
    const status = await packStatus(world().deps, {
      ...QUERY,
      modules: ["incident", "walkthrough"],
    });
    expect(status.needs).toEqual([
      { kind: "data-source", demo: { modules: ["walkthrough"], applications: [] } },
    ]);
  });

  it("says which store applications come with their own demo data, unless the instance has them", async () => {
    const query = { ...QUERY, pack: "tiered", modules: ["dex", "dex-tour"] };
    const fresh = await packStatus(world({ pack: DEX }).deps, query);
    expect(fresh.needs).toEqual([
      { kind: "data-source", demo: { modules: ["dex-tour"], applications: ["sn_dex"] } },
    ]);
    const apps = [{ scope: "sn_dex", active: "true", version: "5.3.2" }];
    const there = await packStatus(world({ pack: DEX, apps }).deps, query);
    expect(there.needs).toEqual([
      { kind: "data-source", demo: { modules: ["dex-tour"], applications: [] } },
    ]);
  });

  it("asks for the domain where the instance separates data by domain", async () => {
    const domains = [
      { name: "TOP/Acme", sys_id: "d1", active: "true" },
      { name: "TOP/Old", sys_id: "d2", active: "false" },
    ];
    const status = await packStatus(world({ domains }).deps, { ...QUERY, modules: ["incident"] });
    expect(status.needs).toEqual([
      { kind: "data-source", demo: NO_DEMO },
      { kind: "domain", domains: ["TOP/Acme"] },
    ]);
  });

  it("asks for a sign-in first when no credential is stored", async () => {
    const status = await packStatus(world().deps, {
      ...QUERY,
      signedIn: false,
      modules: ["incident"],
    });
    expect(status.needs[0]).toEqual({ kind: "sign-in" });
  });

  it("names an install that has not finished, and the step it stopped at", async () => {
    const journal: InstallRecord = {
      planId: "abc123",
      startedAt: "2026-12-13T10:00:00.000Z",
      steps: [
        { step: "module foundation", outcome: "done", detail: "3 records", seconds: 40 },
        { step: "module incident", outcome: "stopped", detail: "the gate blocks 1", seconds: 12 },
      ],
      approved: {
        pack: "itsm",
        version: "0.3.0",
        modules: ["foundation", "incident"],
        content: "h",
      },
    };
    const status = await packStatus(world({ journal }).deps, QUERY);
    expect(status.unfinished).toEqual({
      planId: "abc123",
      startedAt: "2026-12-13T10:00:00.000Z",
      pack: "itsm",
      modules: ["foundation", "incident"],
      done: 1,
      last: { step: "module incident", outcome: "stopped", detail: "the gate blocks 1" },
      says: "This step did not finish.",
      request: null,
    });
    expect((await packStatus(world().deps, QUERY)).unfinished).toBeNull();
  });

  it("reads the mirror's inventory only", async () => {
    const { deps, reads } = world();
    await packStatus(deps, { ...QUERY, modules: ["incident"] });
    expect([...new Set(reads)].sort()).toEqual(["domains", "plugins", "store_apps"]);
  });
});
