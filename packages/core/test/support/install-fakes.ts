import type {
  ActivationProgress,
  ColumnList,
  FormFieldFact,
  InstallJournal,
  InstallRecord,
  InstallSteps,
  InstanceSettings,
  ListState,
  SavedRecord,
  SectionState,
} from "@snagentic/core";

type Removals = Parameters<InstallSteps["planPush"]>[3]["removals"];

// An install's steps and journal in memory: each step is recorded as a call, in order.
export function fakeSteps(
  options: {
    notApplied?: Record<string, number>;
    // Update names the platform did not record in the module's update set, by module.
    notCaptured?: Record<string, string[]>;
    notTaken?: { reason: string; action: string; rows: string[] };
    leftRows?: { reason: string; rows: string[] };
    refused?: Record<string, { table: string; reason: string; records: string[]; action: string }>;
    nothingFor?: string[];
    // Deletions each module's plan left pending, as its approved plan does not list them.
    withheld?: Record<string, string[]>;
    // Records changed on the instance since the workspace delivered them.
    savedSince?: readonly SavedRecord[];
    customized?: string[];
    absent?: string[];
    layout?: ListState;
    section?: SectionState;
    // Each fact's section, where facts name different sections.
    sectionOf?: (fact: FormFieldFact) => SectionState;
    // Each view's list, for the columns the modules swap.
    columnList?: (view: string) => ColumnList;
    // Workspace files before the install, by path.
    workspace?: Record<string, string>;
    // Scopes the workspace has no project for yet.
    noProject?: string[];
    // What activating a plugin or installing an application throws, when it does.
    activateFails?: Error;
    installFails?: Error;
    updateFails?: Error;
    // The applications the instance refuses to update, with its reason (ADR-0088).
    updatesRefused?: readonly { scope: string; reason: string }[];
    // The instance's answers to progress reads, in order.
    progress?: ActivationProgress[];
    // The instance's settings, which writeSetting changes (ADR-0064).
    instanceSettings?: MemorySettings;
  } = {},
) {
  const calls: string[] = [];
  const owned: string[] = [];
  // The deletions each plan was allowed, by update set label.
  const approved = new Map<string, Removals>();
  // Development settings asked for, apart from `calls` (ADR-0047).
  const settings: string[] = [];
  // Demo modules' settings asked for (ADR-0049); `calls` records only that they were.
  const demoSettings: string[] = [];
  const files = new Map<string, string>(Object.entries(options.workspace ?? {}));
  const steps: InstallSteps = {
    activatePlugin: async (id) => {
      calls.push(`activate ${id}`);
      if (options.activateFails !== undefined) throw options.activateFails;
      return { seconds: 3 };
    },
    installApp: async (scope, version, demoData) => {
      calls.push(`install ${scope} ${version}${demoData ? " with demo data" : ""}`);
      if (options.installFails !== undefined) throw options.installFails;
      return { seconds: 4 };
    },
    updateApps: async (updates) => {
      calls.push(`update ${updates.map((u) => `${u.scope} ${u.to}`).join(", ")}`);
      if (options.updateFails !== undefined) throw options.updateFails;
      const refused = options.updatesRefused ?? [];
      const updated = updates.length - refused.length;
      return { updated, refused, progressId: "batch", seconds: 4 };
    },
    progress: async (progressId) => {
      calls.push(`progress ${progressId}`);
      const next = options.progress?.shift();
      if (next === undefined) throw new Error(`no progress ${progressId} in the fake`);
      return next;
    },
    refresh: async () => {
      calls.push("refresh");
    },
    savedSince: async () => options.savedSince ?? [],
    developmentSettings: async (values, _signal, purpose) => {
      if (purpose === "demo") {
        calls.push("demo settings");
        demoSettings.push(...Object.keys(values));
        return { changed: Object.keys(values), missing: [] };
      }
      settings.push(...Object.keys(values));
      return { changed: Object.keys(values), missing: [] };
    },
    writeSetting: async (target) => {
      calls.push(`setting ${target.property.sysId} in ${target.label}`);
      options.instanceSettings?.write(target.property.sysId, target.value);
    },
    add: async (modules, drop) => {
      calls.push(
        `add ${modules.join("+")}${drop.length === 0 ? "" : ` dropping ${drop.join(", ")}`}`,
      );
      return { copied: [`source/global/src/fluent/${modules.at(-1)}.now.ts`], conflicts: [] };
    },
    keys: async (paths) => {
      calls.push(`keys ${paths.length}`);
    },
    takeOver: async (records) => {
      calls.push(`take-over ${records.length}`);
      const customized = records
        .filter((r) => (options.customized ?? []).includes(r.sysId) && !r.restated)
        .map((r) => `${r.table} ${r.sysId}`);
      const absent = records
        .filter((r) => (options.absent ?? []).includes(r.sysId))
        .map((r) => `${r.table} ${r.sysId}`);
      return {
        taken: records.length - customized.length - absent.length,
        customized,
        absent,
      };
    },
    changedThere: async (records) => {
      calls.push(`changed ${records.length}`);
      return records.filter((r) => (options.customized ?? []).includes(r.sysId));
    },
    planPush: async (label, _signal, own, scope) => {
      calls.push(`plan ${label}`);
      owned.push(...own);
      approved.set(label, scope.removals);
      const withheld =
        Object.entries(options.withheld ?? {}).find(([m]) => label.includes(m))?.[1] ?? [];
      const nothing = (options.nothingFor ?? []).some((m) => label.includes(m));
      return {
        planId: `p-${label}`,
        ready: !nothing,
        units: nothing ? 0 : 5,
        problems: [],
        stop: "other",
        withheld,
      };
    },
    push: async (planId, label) => {
      calls.push(`push ${planId}`);
      const notApplied =
        Object.entries(options.notApplied ?? {}).find(([m]) => label.includes(m))?.[1] ?? 0;
      const refused = Object.entries(options.refused ?? {})
        .filter(([m]) => label.includes(m))
        .map(([, group]) => group);
      const skipped = refused.reduce((n, g) => n + g.records.length, 0);
      const uncaptured =
        Object.entries(options.notCaptured ?? {}).find(([m]) => label.includes(m))?.[1] ?? [];
      return {
        units: 5,
        notApplied: notApplied + skipped,
        notCaptured: skipped + uncaptured.length,
        uncaptured,
        updateSets: [`snagentic: ${label}`],
        mismatched: Array.from(
          { length: notApplied },
          (_, i) => `sys_script_include U${i}: description: built "a", instance "b"`,
        ),
        refused,
      };
    },
    load: async (modules) => {
      calls.push(`load ${modules.join("+")}`);
      const problems = options.notTaken === undefined ? [] : [options.notTaken];
      const skipped = options.notTaken?.rows.length ?? 0;
      return {
        entities: [
          {
            entity: "group",
            counts: { inserted: 1, updated: 0, ignored: 0, skipped, error: 0 },
            left: options.leftRows === undefined ? [] : [options.leftRows],
            failed: options.notTaken?.rows ?? [],
            problems,
          },
        ],
        complete: skipped === 0,
      };
    },
    completeUpdateSets: async (sets) => {
      calls.push(`complete ${sets.map((set) => set.name).join(", ")}`);
    },
    layouts: async (facts) => {
      calls.push(`layouts ${facts.length}`);
      return facts.map(
        () => options.layout ?? { container: null, view: "Default view", entries: [] },
      );
    },
    sections: async (facts) => {
      calls.push(`sections ${facts.length}`);
      return facts.map(
        (f) =>
          options.sectionOf?.(f) ??
          options.section ?? {
            sysId: null,
            scope: { name: "global", sysId: "global" },
            table: f.table,
            view: f.view,
            caption: f.section,
            title: "",
            header: "",
            elements: [],
            onView: [],
          },
      );
    },
    columnLists: async (targets) => {
      calls.push(`lists ${targets.length}`);
      return targets.map(
        ({ table, view }) =>
          options.columnList?.(view) ?? {
            sysId: null,
            scope: { name: "global", sysId: "global" },
            table,
            view,
            viewId: "",
            columns: [],
          },
      );
    },
    project: async (scope) => {
      calls.push(`project ${scope.name}`);
      const path = `source/${scope.name}`;
      const made = (options.noProject ?? []).includes(scope.name);
      return { path, written: made ? [`${path}/now.config.json`, `${path}/package.json`] : [] };
    },
    writeFile: async (path, text) => {
      files.set(path, text);
    },
    readFile: async (path) => files.get(path) ?? null,
    removeFile: async (path) => {
      files.delete(path);
    },
    listFiles: async (directory) =>
      [...files.keys()]
        .filter(
          (path) =>
            path.startsWith(`${directory}/`) && !path.slice(directory.length + 1).includes("/"),
        )
        .map((path) => path.slice(directory.length + 1))
        .sort(),
    commit: async (paths) => {
      calls.push(`commit ${paths.length}`);
      return "r1";
    },
  };
  return { steps, calls, files, owned, approved, settings, demoSettings };
}

export function memoryJournal(start: InstallRecord | null = null) {
  const state = { record: start, cleared: false };
  const journal: InstallJournal = {
    read: async () => state.record,
    write: async (r) => {
      state.record = r;
    },
    clear: async () => {
      state.record = null;
      state.cleared = true;
    },
  };
  return { journal, state };
}

// The instance's system properties and records in memory, for the settings an install sets
// (ADR-0064): `records` holds the sys_ids found by "table by value".
export interface MemorySettings {
  readonly settings: InstanceSettings;
  write(sysId: string, value: string): void;
  value(name: string): string | undefined;
}

export function memorySettings(
  properties: Record<string, { value: string; scope?: string }>,
  records: Record<string, string[]> = {},
): MemorySettings {
  const rows = new Map(
    Object.entries(properties).map(([name, p], i) => [
      name,
      {
        sysId: `prop${i}`,
        value: p.value,
        scope: {
          name: p.scope ?? "global",
          id: p.scope === undefined ? "global" : `id-${p.scope}`,
        },
      },
    ]),
  );
  return {
    settings: {
      property: async (name) => rows.get(name) ?? null,
      find: async (table, by, value) => (records[`${table} ${by} ${value}`] ?? []).slice(0, 2),
    },
    write(sysId, value) {
      for (const [name, row] of rows) {
        if (row.sysId === sysId) rows.set(name, { ...row, value });
      }
    },
    value: (name) => rows.get(name)?.value,
  };
}
