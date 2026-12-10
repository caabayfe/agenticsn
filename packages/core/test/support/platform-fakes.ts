import {
  type ActionCheck,
  actionKey,
  JobNotFoundError,
  type ParityRecord,
  type PlatformAction,
  type PlatformActions,
  type PlatformInstaller,
  type Row,
} from "@snagentic/core";
import { memoryJournal } from "./install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "./memory-packs";

// The install of a test or production instance (ADR-0038 section 5, ADR-0066 decision 6): only
// the components and actions a completed development install recorded, through the installer
// credential, then a read-only check against development.
const ALL = ["development", "test", "production"];
const SKILLS = { names: ["Incident summarization"], on: ALL };
const SETTINGS_JOB = { job: "ACC action: Now Assist", kind: "settings", on: ALL, note: "on" };
const DATA_JOB = {
  job: "ACC backfill: approvals",
  kind: "data",
  on: ALL,
  affects: { table: "problem", query: "active=true" },
  note: "marks open problems",
};
const PLUGIN = { kind: "plugin", id: "com.snc.x", minVersion: null, entitlement: "free" };
const APP = { kind: "app", id: "sn_agents", minVersion: null, entitlement: "free" };
export const PACK: PackFixture = {
  pack: { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.0.0" } },
  modules: {
    base: {
      label: "ITSM: base",
      components: [PLUGIN],
      actions: [{ skills: SKILLS }],
      data: [
        {
          entity: "location",
          table: "imp_location",
          key: ["name"],
          after: [],
          columns: { name: { required: true } },
        },
      ],
    },
    agents: {
      label: "ITSM: agents",
      dependsOn: ["base"],
      components: [APP],
      actions: [{ "run-job": SETTINGS_JOB }, { "run-job": DATA_JOB }],
    },
  },
  files: {
    "modules/base/source/global/src/fluent/base.now.ts": "// base",
    "modules/agents/source/global/src/fluent/agents.now.ts": "// agents",
  },
};

export const skills: PlatformAction = {
  type: "skills",
  on: ["development", "test", "production"],
  names: SKILLS.names,
};
export const settingsJob: PlatformAction = {
  type: "run-job",
  on: ["development", "test", "production"],
  job: SETTINGS_JOB.job,
  kind: "settings",
  note: SETTINGS_JOB.note,
};
export const dataJob: PlatformAction = {
  type: "run-job",
  on: ["development", "test", "production"],
  job: DATA_JOB.job,
  kind: "data",
  affects: DATA_JOB.affects,
  note: DATA_JOB.note,
};

export function devRecord(overrides: Partial<ParityRecord> = {}): ParityRecord {
  return {
    pack: "itsm",
    version: "1.0.0",
    instance: "dev",
    planId: "d1d1d1d1d1d1d1d1",
    completedAt: "2026-12-01T10:00:00.000Z",
    selection: { profile: null, modules: [] },
    modules: ["base", "agents"],
    components: [
      { kind: "plugin", id: "com.snc.x", version: "1.0" },
      { kind: "app", id: "sn_agents", version: "2.0.0" },
    ],
    actions: [
      { module: "base", key: actionKey(skills), done: true, script: null },
      { module: "agents", key: actionKey(settingsJob), done: true, script: "0123456789ab" },
      { module: "agents", key: actionKey(dataJob), done: true, script: "fedcba987654" },
    ],
    ...overrides,
  };
}

export const query = (kind: string, mode: "platform" | "components-only" = "platform") => ({
  pack: "itsm",
  instance: { root: "/w", name: "uat", kind },
  from: "dev",
  fromKind: "development",
  mode,
  snagentic: "2.35.0",
  signal: new AbortController().signal,
});

// The test instance's mirror: the plugin installed but inactive, the application not installed;
// a pull after the install shows both active.
export function planDeps(records: readonly ParityRecord[] = [devRecord()]) {
  const inventory: Record<string, Row[]> = {
    plugins: [{ id: "com.snc.x", active: "inactive", version: "1.0" }],
    store_apps: [],
  };
  return {
    inventory,
    deps: {
      packs: memoryPacks({ itsm: packFiles(PACK) }),
      inventory: { read: async (_r: string, _i: string, file: string) => inventory[file] ?? null },
      workspace: { mirrorCommit: async () => "m1" },
      catalog: {
        available: async () => [{ scope: "sn_agents", version: "2.1.0", blocked: false }],
      },
      parity: { read: async () => records },
    },
  };
}

const keyOf = (a: PlatformAction) =>
  a.type === "skills" ? a.names.join(", ") : a.type === "assistant" ? a.deployment : a.job;

// The installer connection in memory: every call it receives, in order.
export function fakeInstaller(
  options: { script?: string; stuck?: boolean; missingJob?: boolean } = {},
) {
  const calls: string[] = [];
  const states = new Map<string, ActionCheck>();
  const actions: PlatformActions = {
    async check(action) {
      calls.push(`check ${keyOf(action)}`);
      if (action.type === "run-job") {
        if (options.missingJob === true) {
          throw new JobNotFoundError(action.job, 0);
        }
        const script = action.job === SETTINGS_JOB.job ? "0123456789ab" : "fedcba987654";
        return { state: "applies", detail: `script ${options.script ?? script}` };
      }
      return states.get(keyOf(action)) ?? { state: "applies" };
    },
    async apply(action) {
      calls.push(`apply ${keyOf(action)}`);
      if (options.stuck !== true) states.set(keyOf(action), { state: "done", detail: "on" });
    },
    async apart(work) {
      calls.push("apart");
      await work();
    },
  };
  const installer: PlatformInstaller = {
    activatePlugin: async (id) => {
      calls.push(`activate ${id}`);
      return { seconds: 2 };
    },
    installApp: async (scope, version) => {
      calls.push(`install ${scope} ${version}`);
      return { seconds: 3 };
    },
    progress: async () => {
      throw new Error("no progress in the fake");
    },
    actions,
  };
  return { calls, installer, states };
}

export function runDeps(installer: PlatformInstaller | null, records?: readonly ParityRecord[]) {
  const plan = planDeps(records);
  const memory = memoryJournal();
  const files = new Map<string, string>();
  const commits: string[][] = [];
  const clock = { ms: 0 };
  return {
    plan,
    memory,
    files,
    commits,
    deps: {
      ...plan.deps,
      journal: memory.journal,
      now: () => {
        clock.ms += 1000;
        return new Date(clock.ms);
      },
      files: {
        writeFile: async (path: string, text: string) => {
          files.set(path, text);
        },
        commit: async (paths: readonly string[]) => {
          commits.push([...paths]);
          return "c1";
        },
      },
      refresh: async () => {
        plan.inventory["plugins"] = [{ id: "com.snc.x", active: "active", version: "1.0" }];
        plan.inventory["store_apps"] = [{ scope: "sn_agents", active: "true", version: "2.0.0" }];
      },
      reports: async () => [],
      ...(installer === null ? {} : { installer }),
    },
  };
}
