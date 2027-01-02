import { describe, expect, it } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  DataSourceRequiredError,
  type InstallApproval,
  InstallPlanChangedError,
  type InstallRecord,
  InstallSyncConfirmedError,
} from "@snagentic/core";
import { unedited } from "../../../core/test/support/memory-rehearsal";
import { CsvDataTemplates } from "../../src/adapters/accelerators/csv-data-templates";
import { DirectoryPackSource } from "../../src/adapters/accelerators/directory-pack-source";
import { fsWorkspaceFiles } from "../../src/adapters/fs/fs-workspace-files";
import { acceleratorInstall } from "../../src/registry/accelerator-install";
import { executeUseCase } from "../../src/registry/execute";
import { instanceWorkspace } from "../support/instance-workspace";

const PACKS = new DirectoryPackSource([
  resolve(import.meta.dir, "../../../../tests/fixtures/accelerators"),
]);

async function installing(data: Parameters<typeof instanceWorkspace>[0] = {}) {
  const { context, instance } = await instanceWorkspace(data);
  const written: string[] = [];
  return {
    written,
    instance,
    context: {
      ...context,
      packs: PACKS,
      dataTemplates: new CsvDataTemplates(),
      inventory: {
        read: async (_root: string, _instance: string, file: string) =>
          file === "plugins"
            ? [{ id: "com.snc.on_call_rotation", active: "active", version: "1.0.0" }]
            : [],
      },
      packWorkspace: () => ({
        ...unedited,
        installReports: async () => [],
        installedModules: async () => [],
        mirrorCommit: async () => "m1",
        includes: async () => true,
        present: async () => [],
        parse: (text: string) => JSON.parse(text),
        previous: async () => ({ written: [], kept: [] }),
        pendingSource: async () => [],
        commit: async () => "c",
        merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
      }),
      installJournal: () => ({
        read: async () => null,
        write: async () => {},
        clear: async () => {},
      }),
      workspaceFiles: {
        read: async () => null,
        write: async (path: string) => {
          written.push(path);
        },
        remove: async () => {},
        list: async () => [],
      },
    },
  };
}

// What a confirmed run of the same input records as approved, on a workspace of its own.
async function approvedFor(input: Record<string, unknown>): Promise<InstallApproval> {
  const other = await installing();
  const records: InstallRecord[] = [];
  const context = {
    ...other.context,
    workspaceFiles: fsWorkspaceFiles,
    installJournal: () => ({
      ...other.context.installJournal(),
      write: async (record: InstallRecord) => {
        records.push(record);
      },
    }),
  };
  await executeUseCase(acceleratorInstall, input, context);
  const approved = records[0]?.approved;
  if (approved === undefined) throw new Error("the confirmed run journaled no approved pack");
  return approved;
}

// A pack with one module and one demo module, on a workspace that records the files an add
// commits.
async function installingTour(
  data: Parameters<typeof installing>[0] = {},
  more: readonly (readonly [string, string])[] = [],
) {
  const installed = await installing(data);
  const files = new Map([
    [
      "accelerator.yaml",
      JSON.stringify({
        id: "tour",
        version: "0.1.0",
        requires: { snagentic: ">=2.0.0" },
        processes: { all: "All" },
      }),
    ],
    [
      "modules/base/module.yaml",
      JSON.stringify({ label: "Tour: base", process: "all", components: [] }),
    ],
    ["modules/base/source/global/src/fluent/base.now.ts", "// base"],
    [
      "modules/tour-demo/module.yaml",
      JSON.stringify({
        label: "Tour: demo",
        process: "all",
        demo: true,
        dependsOn: ["base"],
        components: [],
      }),
    ],
    ["modules/tour-demo/source/global/src/fluent/tour-demo.now.ts", "// demo"],
    ...more,
  ]);
  const added: string[] = [];
  const workspace = installed.context.packWorkspace();
  const context = {
    ...installed.context,
    packs: {
      ids: async () => ["tour"],
      files: async () => files,
      parse: (text: string) => JSON.parse(text),
    },
    workspaceFiles: fsWorkspaceFiles,
    packWorkspace: () => ({
      ...workspace,
      commit: async (_pack: string, _mirror: string, written: readonly { path: string }[]) => {
        added.push(...written.map((file) => file.path));
        return "c";
      },
    }),
  };
  return { context, added };
}

describe("an install left alone (ADR-0079)", () => {
  const input = { pack: "minimal", instance: "pdi", processes: ["core"], demo: true };

  it("plans how long it takes at each pace, and keeps nothing awake", async () => {
    const { context } = await installing();
    const held: string[] = [];
    const keepAwake = () => {
      held.push("held");
      return { held: true, release: () => {} };
    };
    const { output } = await executeUseCase(acceleratorInstall, input, { ...context, keepAwake });
    expect(output).toMatchObject({ rows: expect.any(Number), stop: null });
    const { time } = output as { time: Record<"gentle" | "steady", { low: number }> };
    expect(time.gentle.low).toBeGreaterThanOrEqual(time.steady.low);
    expect(held).toEqual([]);
  });

  it("keeps the computer awake while it runs, says when it cannot, and what a stop means", async () => {
    const installed = await installing();
    const seen: string[] = [];
    const context = {
      ...installed.context,
      workspaceFiles: fsWorkspaceFiles,
      keepAwake: () => ({ held: false, release: () => seen.push("released") }),
    };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, context);
    const { planId } = plan as { planId: string };
    const { output } = await executeUseCase(
      acceleratorInstall,
      { ...input, confirm: planId, pace: "steady" },
      context,
      { signal: new AbortController().signal, progress: (e) => seen.push(e.message) },
    );
    expect(seen[0]).toContain("cannot keep this computer awake");
    expect(seen.at(-1)).toBe("released");
    const { stopped, stop } = output as { stopped: object | null; stop: { says: string } | null };
    expect(stop === null).toBe(stopped === null);
  });
});

describe("accelerator install (ADR-0038)", () => {
  it("pulls and integrates before it plans with --sync, and refuses --sync with --confirm", async () => {
    const { context } = await installing();
    const said: string[] = [];
    const run = {
      signal: new AbortController().signal,
      progress: (event: { message: string }) => said.push(event.message),
    };
    const input = {
      pack: "minimal",
      instance: "pdi",
      processes: ["extra"],
      demo: true,
      sync: true,
    };
    const { output } = await executeUseCase(acceleratorInstall, input, context, run);
    expect(said[0]).toBe("pull and integrate before planning");
    expect(said).toContain("pulling the instance into the mirror");
    expect(said).toContain("merging the mirror into the working branch");
    expect(said.at(-2)).toContain("pull and integrate before planning (");
    expect(said.at(-1)).toBe("building this version to see what it adds, changes and deletes");
    expect(output).toMatchObject({ modules: ["base", "extra"], reportPath: null, steps: [] });
    await expect(
      executeUseCase(acceleratorInstall, { ...input, confirm: "abc123" }, context),
    ).rejects.toBeInstanceOf(InstallSyncConfirmedError);
  });

  it("writes the plan for the admin and changes nothing without --confirm", async () => {
    const { context, written } = await installing();
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "minimal", instance: "pdi", processes: ["extra"], demo: true },
      context,
    );
    expect(output).toMatchObject({
      modules: ["base", "extra"],
      problems: [],
      reportPath: null,
      steps: [],
      dataSource: "demo",
    });
    const planId = (output as { planId: string }).planId;
    expect(written).toEqual([
      expect.stringContaining(join("accelerators/installs/pdi", `minimal-${planId}`, "plan.md")),
    ]);
    const text = acceleratorInstall.render(output as never, "text");
    expect(text).toContain(`--confirm ${planId}`);
  });

  it("runs a plan that stays inside --allow, and asks for one that does not (ADR-0082)", async () => {
    const { context, added } = await installingTour();
    const input = { pack: "tour", instance: "pdi", modules: ["base"], demo: true };
    const inside = await executeUseCase(acceleratorInstall, { ...input, allow: [] }, context);
    expect(inside.output).toMatchObject({ outside: [], stopped: null });
    expect(added).toContain("source/global/src/fluent/base.now.ts");

    const inactive = {
      ...context,
      inventory: {
        read: async () => [{ id: "com.snc.pa", active: "inactive", version: "1.0.0" }],
      },
      packs: {
        ids: async () => ["tour"],
        parse: (text: string) => JSON.parse(text),
        files: async () =>
          new Map([
            [
              "accelerator.yaml",
              JSON.stringify({ id: "tour", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
            ],
            [
              "modules/base/module.yaml",
              JSON.stringify({
                label: "Tour: base",
                components: [{ kind: "plugin", id: "com.snc.pa" }],
              }),
            ],
            ["modules/base/source/global/src/fluent/base.now.ts", "// base"],
          ]),
      },
    };
    const { output } = await executeUseCase(
      acceleratorInstall,
      { ...input, allow: ["settings"] },
      inactive,
    );
    const asks = output as Parameters<typeof acceleratorInstall.render>[0];
    expect(asks).toMatchObject({ reportPath: null, steps: [], problems: [] });
    expect(acceleratorInstall.exitCode?.(asks)).toBe(1);
    const text = acceleratorInstall.render(asks, "text");
    expect(text).toContain("Not covered by --allow (1): nothing was changed");
    expect(text).toContain("com.snc.pa");
    expect(text).toContain(`--confirm ${asks.planId}`);
  });

  it("sets aside a module that changes a record someone changed on the instance (ADR-0082)", async () => {
    const changed = "c".repeat(32);
    const { context, added } = await installingTour(
      {
        sys_script: [{ sys_id: changed, sys_update_name: `sys_script_${changed}` }],
        sys_update_xml: [{ sys_id: "d".repeat(32), name: `sys_script_${changed}` }],
      },
      [
        [
          "modules/base/adopt.yaml",
          JSON.stringify([{ table: "sys_script", sys_id: changed, note: "turns it off" }]),
        ],
      ],
    );
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "tour", instance: "pdi", modules: ["base"], demo: true, allow: [] },
      context,
    );
    expect(output).toMatchObject({
      outside: [],
      setAside: [{ id: "base", reason: expect.stringContaining(`sys_script ${changed}`) }],
    });
    expect(added).toEqual([]);
  });

  it("names the setup jobs the modules declare in module.yaml, to run once after the install (ADR-0062)", async () => {
    const { context } = await installing();
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "minimal", instance: "pdi", processes: ["extra"], demo: true },
      context,
    );
    expect(output).toMatchObject({
      setup: [
        {
          job: "snagentic test: extra setup",
          note: "sets the extra module's group",
          modules: ["extra"],
        },
      ],
    });
  });

  it("blocks a module that reads a platform field until the mirror holds the instance's tables", async () => {
    const { context } = await installing();
    // A pack whose module declares the platform field it reads (plan gap G13).
    const files = new Map([
      [
        "accelerator.yaml",
        JSON.stringify({ id: "fields", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
      ],
      [
        "modules/base/module.yaml",
        JSON.stringify({ label: "Fields: base", fields: [{ field: "incident.caused_by" }] }),
      ],
      ["modules/base/source/global/src/fluent/base.now.ts", "// base"],
    ]);
    const packs = {
      ids: async () => ["fields"],
      files: async () => files,
      parse: (text: string) => JSON.parse(text),
    };
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "fields", instance: "pdi", demo: true },
      { ...context, packs },
    );
    expect((output as { problems: string[] }).problems).toContain(
      "pull pdi first: the mirror holds no tables, so the fields the modules read cannot be checked",
    );
  });

  it("reads on the instance which of the client's rows find a record of theirs (ADR-0087)", async () => {
    const { context } = await installing({
      sys_user_group: [{ sys_id: "a".repeat(32), name: "Service Desk" }],
    });
    const files = new Map([
      [
        "accelerator.yaml",
        JSON.stringify({ id: "teams", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
      ],
      [
        "modules/base/module.yaml",
        JSON.stringify({
          label: "Teams: base",
          components: [],
          data: [
            {
              entity: "group",
              table: "u_acc_imp_group",
              target: "sys_user_group",
              key: ["name"],
              ownOnly: true,
              columns: { name: { required: true, field: "name" } },
            },
          ],
        }),
      ],
      ["modules/base/source/global/src/fluent/base.now.ts", "// base"],
    ]);
    const packs = {
      ids: async () => ["teams"],
      files: async () => files,
      parse: (text: string) => JSON.parse(text),
    };
    const directory = mkdtempSync(join(tmpdir(), "client-rows-"));
    writeFileSync(join(directory, "group.csv"), "name\nService Desk\nNew team\n");
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "teams", instance: "pdi", data: directory },
      { ...context, packs },
    );
    expect(output).toMatchObject({
      existing: [{ entity: "group", rows: 2, kept: 1, loaded: 0, several: [], unread: [] }],
    });
  });

  it("installs a pack whose modules load no data without --data or --demo", async () => {
    const { context } = await installing();
    // A pack like itsm-advanced-agents: source only, no data templates, no demo data.
    const files = new Map([
      [
        "accelerator.yaml",
        JSON.stringify({ id: "agents", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
      ],
      ["modules/agents/module.yaml", JSON.stringify({ label: "Agents", components: [] })],
      ["modules/agents/source/global/src/fluent/agents.now.ts", "// agents"],
    ]);
    const packs = {
      ids: async () => ["agents"],
      files: async () => files,
      parse: (text: string) => JSON.parse(text),
    };
    const { output } = await executeUseCase(
      acceleratorInstall,
      { pack: "agents", instance: "pdi" },
      { ...context, packs },
    );
    expect(output).toMatchObject({
      modules: ["agents"],
      problems: [],
      reportPath: null,
      dataSource: "none",
    });
    await expect(
      executeUseCase(
        acceleratorInstall,
        { pack: "agents", instance: "pdi", demo: true, data: "/d" },
        { ...context, packs },
      ),
    ).rejects.toThrow(DataSourceRequiredError);
  });

  // Found by the end-to-end run of 2.38.0 on 2026-12-20: once `accelerator add` left demo modules
  // out without --demo, the install's own add step, which names the plan's modules, was refused
  // ("demo-on-call is a demo module: install it with --demo, or leave it out").
  it("writes the demo modules of an install made with --demo into the workspace", async () => {
    const { context, added } = await installingTour();
    const input = { pack: "tour", instance: "pdi", processes: ["all"], demo: true };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, context);
    expect(plan).toMatchObject({ modules: ["base", "tour-demo"], problems: [] });
    const planId = (plan as { planId: string }).planId;
    const { output } = await executeUseCase(
      acceleratorInstall,
      { ...input, confirm: planId },
      context,
    );
    const details = (output as { steps: { detail: string }[] }).steps.map((s) => s.detail);
    expect(details.filter((detail) => detail.includes("is a demo module"))).toEqual([]);
    expect(added).toContain("source/global/src/fluent/tour-demo.now.ts");
  });

  it("writes none of a process's demo modules into the workspace without --demo", async () => {
    const { context, added } = await installingTour();
    // The client's own data: a process that holds a demo module needs a data source named.
    const data = mkdtempSync(join(tmpdir(), "snagentic-client-data-"));
    const input = { pack: "tour", instance: "pdi", processes: ["all"], data };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, context);
    expect(plan).toMatchObject({ modules: ["base"], demoOnly: ["tour-demo"], problems: [] });
    const planId = (plan as { planId: string }).planId;
    await executeUseCase(acceleratorInstall, { ...input, confirm: planId }, context);
    expect(added).toContain("source/global/src/fluent/base.now.ts");
    expect(added).not.toContain("source/global/src/fluent/tour-demo.now.ts");
  });

  it("still needs --data or --demo for a pack whose modules load data", async () => {
    const { context } = await installing();
    await expect(
      executeUseCase(acceleratorInstall, { pack: "minimal", instance: "pdi" }, context),
    ).rejects.toThrow(DataSourceRequiredError);
  });

  it("completes the pack's earlier update sets on the instance before anything else", async () => {
    const earlier = "e".repeat(32);
    const installed = await installing({
      sys_update_set: [
        {
          sys_id: earlier,
          name: "snagentic: snagentic test pack: base 0.9.0",
          state: "in progress",
          parent: "",
        },
        {
          sys_id: "f".repeat(32),
          name: "snagentic: someone's fix",
          state: "in progress",
          parent: "",
        },
      ],
    });
    // The run commits its plan and report: they must be on disk.
    const context = { ...installed.context, workspaceFiles: fsWorkspaceFiles };
    const { instance } = installed;
    const input = { pack: "minimal", instance: "pdi", processes: ["core"], demo: true };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, context);
    const planId = (plan as { planId: string }).planId;
    const { output } = await executeUseCase(
      acceleratorInstall,
      { ...input, confirm: planId },
      context,
    );
    // Test execution is already on, or absent, on this instance: that step writes nothing.
    expect((output as { steps: { step: string }[] }).steps.map((s) => s.step).slice(0, 2)).toEqual([
      "turn on ATF test execution",
      "complete earlier update sets",
    ]);
    expect(instance.writes[0]).toBe("update sys_update_set state=complete");
    const states = (instance.tables["sys_update_set"] ?? []).map((r) => [r["name"], r["state"]]);
    expect(states).toEqual([
      ["snagentic: snagentic test pack: base 0.9.0", "complete"],
      ["snagentic: someone's fix", "in progress"],
    ]);
  });

  it("reads the outcome an earlier run lost from the instance's progress, not by asking again (spec 011, I3 c)", async () => {
    const installed = await installing();
    const input = { pack: "minimal", instance: "pdi", processes: ["core"], demo: true };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, installed.context);
    const planId = (plan as { planId: string }).planId;
    const lost = {
      planId,
      approved: await approvedFor({ ...input, confirm: planId }),
      startedAt: "2026-11-03T10:00:00.000Z",
      steps: [
        {
          step: "install sn_dex 5.3.2",
          outcome: "stopped" as const,
          detail: "the state of sn_dex's install is unknown: socket hang up",
          seconds: 60,
          progressId: "progress-lost",
        },
      ],
    };
    const context = {
      ...installed.context,
      workspaceFiles: fsWorkspaceFiles,
      installJournal: () => ({ ...installed.context.installJournal(), read: async () => lost }),
    };
    const { output } = await executeUseCase(
      acceleratorInstall,
      { ...input, confirm: planId },
      context,
    );
    const steps = (output as { steps: { step: string; detail: string }[] }).steps;
    expect(
      steps.find((s) => s.step === "install sn_dex 5.3.2" && s.detail.startsWith("finished")),
    ).toMatchObject({
      detail: "finished on the instance after the run lost it (progress progress-lost)",
    });
    expect(installed.instance.installs).toEqual([]);
  });

  it("reads the layouts, form sections and lists its modules change from the instance, live (ADR-0042)", async () => {
    const SOW = "f5c0a49877413010dc2c885d9f5a999e";
    const installed = await installing({
      sys_ui_view: [{ sys_id: SOW, name: "sow" }],
      sys_ui_section: [
        {
          sys_id: "s1",
          name: "sc_task",
          view: SOW,
          caption: "Catalog task",
          sys_domain: "global",
          sys_user: "",
          sys_scope: "global",
        },
      ],
      sys_ui_element: [{ sys_id: "e1", sys_ui_section: "s1", element: "comments", position: "0" }],
      sys_ui_list: [
        {
          sys_id: "l1",
          name: "sc_task",
          view: SOW,
          parent: "",
          relationship: "",
          sys_domain: "global",
          sys_user: "",
          sys_scope: "global",
        },
      ],
      sys_ui_list_element: [{ sys_id: "c1", list_id: "l1", element: "number", position: "0" }],
    });
    const files = new Map([
      [
        "accelerator.yaml",
        JSON.stringify({ id: "forms", version: "0.1.0", requires: { snagentic: ">=2.0.0" } }),
      ],
      ["modules/base/module.yaml", JSON.stringify({ label: "Forms: base" })],
      ["modules/base/source/global/src/fluent/base.now.ts", "// base"],
      [
        "modules/base/ensure.yaml",
        JSON.stringify([
          {
            kind: "related_list",
            table: "sc_task",
            view: "sow",
            list: "task_sla.task",
            note: "SLAs",
          },
          {
            kind: "form_field",
            table: "sc_task",
            view: "sow",
            section: "Catalog task",
            field: "comments",
            note: "compose",
          },
          {
            kind: "list_column",
            table: "sc_task",
            view: "sow",
            column: "service_offering",
            in_place_of: "business_service",
            note: "the application",
          },
        ]),
      ],
    ]);
    const packs = {
      ids: async () => ["forms"],
      files: async () => files,
      parse: (text: string) => JSON.parse(text),
    };
    const read: string[] = [];
    const reader = installed.instance.reader;
    const recording = {
      ...reader,
      query: (request: Parameters<typeof reader.query>[0], signal: AbortSignal) => {
        read.push(String(request.table));
        return reader.query(request, signal);
      },
    };
    const context = {
      ...installed.context,
      packs,
      workspaceFiles: fsWorkspaceFiles,
      connections: { open: () => recording, openForWrite: () => recording },
    };
    const input = { pack: "forms", instance: "pdi", demo: true };
    const { output: plan } = await executeUseCase(acceleratorInstall, input, context);
    const planId = (plan as { planId: string }).planId;
    const { output: done } = await executeUseCase(
      acceleratorInstall,
      { ...input, confirm: planId },
      context,
    );
    const { steps } = done as { steps: readonly { step: string; detail: string }[] };
    expect(steps.find((s) => s.step === "check the layouts and forms")?.detail).toContain(
      "left as it is, the list shows neither column: sc_task sow: column service_offering",
    );
    expect(read).toContain("sys_ui_related_list");
    expect(read).toContain("sys_ui_section");
    expect(read).toContain("sys_ui_element");
  });

  it("refuses a confirmation that is not the current plan's id", async () => {
    const { context } = await installing();
    const run = executeUseCase(
      acceleratorInstall,
      {
        pack: "minimal",
        instance: "pdi",
        processes: ["core"],
        demo: true,
        confirm: "0000000000000000",
      },
      context,
    );
    await expect(run).rejects.toBeInstanceOf(InstallPlanChangedError);
  });

  // The plan pdi3 gave on 2026-10-24, shortened.
  const VIEW = {
    page: {
      title: "5 modules, itsm 0.8.1 on pdi3 (development)",
      lines: [
        {
          part: "delete" as const,
          title: "We delete",
          text: "1 of ours, which version 0.8.1 no longer has",
          items: ['the rule "Copy the location to the ticket"'],
        },
        { part: "no-undo" as const, title: "Can't be undone:", text: "nothing" },
        {
          part: "afterwards" as const,
          title: "You do afterwards:",
          text: "1 thing",
          steps: [{ text: "Give the name of your mail gateway", module: "incident-core" }],
        },
      ],
    },
    rows: 0,
    existing: [],
    pace: "gentle" as const,
    time: { gentle: { low: 7200, high: 16200 }, steady: { low: 3600, high: 12600 } },
    stop: null,
    pack: "itsm",
    version: "0.8.1",
    instance: "pdi3",
    planId: "adc383e455869b0c",
    planPath: "accelerators/installs/pdi3/itsm-adc383e455869b0c/plan.md",
    reportPath: null,
    problems: [],
    outside: [],
    setAside: [],
    warnings: [],
    modules: [
      "foundation",
      "incident-core",
      "incident-problem",
      "incident-analytics",
      "major-incident",
    ],
    activates: [{ id: "com.snc.pa.premium", modules: ["incident-analytics"] }],
    installs: [],
    updates: [],
    demoOnly: [],
    dataSource: "demo" as const,
    skipped: [],
    missingFields: [
      {
        field: "incident.problem_id",
        from: "com.snc.incident",
        blocking: false,
        modules: [
          {
            module: "incident-problem",
            effect: "the problem is linked only as first reported by the incident",
          },
          {
            module: "major-incident",
            effect: "the problem is linked only as first reported by the major incident",
          },
        ],
      },
    ],
    notes: ["tested on australia only"],
    setup: [],
    settings: [],
    steps: [],
    stopped: null,
    commit: null,
  };

  it("shows the plan's first page, then its sections: modules, activations, missing fields, warnings and the next step", () => {
    expect(acceleratorInstall.render(VIEW, "text").split("\n")).toEqual([
      "Install plan adc383e455869b0c: 5 modules, itsm 0.8.1 on pdi3 (development)",
      "  review: accelerators/installs/pdi3/itsm-adc383e455869b0c/plan.md",
      "  time: about 2 h to 4.5 h, resting between modules (--pace steady goes straight on)",
      "",
      "  We delete 1 of ours, which version 0.8.1 no longer has",
      '    - the rule "Copy the location to the ticket"',
      "  Can't be undone: nothing",
      "  You do afterwards: 1 thing",
      "    - Give the name of your mail gateway (snagentic accelerator describe itsm",
      "      incident-core)",
      "",
      "Modules (5)",
      "  foundation, incident-core, incident-problem, incident-analytics, major-incident",
      "",
      "Activates (1)",
      "  com.snc.pa.premium   for incident-analytics",
      "",
      "Settings",
      "  ATF test execution: turned on where it is off, in an update set set to ignore (ADR-0047)",
      "",
      "Missing fields (1): the install goes on without them",
      "  incident.problem_id   (ships with com.snc.incident)",
      "    incident-problem  the problem is linked only as first reported by the incident",
      "    major-incident    the problem is linked only as first reported by the major incident",
      "  fix: repair or activate the plugin that ships each field, then pull",
      "",
      "Warnings (1)",
      "  - tested on australia only",
      "",
      "Next",
      "  have the plan reviewed, then run the same command with:",
      "    --confirm adc383e455869b0c",
    ]);
    expect(acceleratorInstall.exitCode(VIEW)).toBe(0);
  });

  it("shows the store applications it installs, with their demo data, and the demo modules it leaves out (spec 011 I3, ADR-0048)", () => {
    const lines = acceleratorInstall
      .render(
        {
          ...VIEW,
          installs: [
            { id: "sn_dex", version: "5.3.2", demoData: true, modules: ["zt-dex"] },
            { id: "sn_ztsd", version: "3.3.3", demoData: false, modules: ["zt-l1-specialist"] },
          ],
          demoOnly: ["zt-dex-demo", "zt-demo-history"],
        },
        "text",
      )
      .split("\n");
    const at = lines.indexOf("Installs (2)");
    expect(lines.slice(at, at + 3)).toEqual([
      "Installs (2)",
      "  sn_dex 5.3.2 with its demo data   for zt-dex",
      "  sn_ztsd 3.3.3   for zt-l1-specialist",
    ]);
    const left = lines.indexOf("Demo modules left out (2): install them with --demo");
    expect(lines[left + 1]).toBe("  zt-dex-demo, zt-demo-history");
  });

  it("shows the store applications it updates first, from and to (ADR-0088)", () => {
    const update = { scope: "sn_coaching", name: "Coaching", from: "7.0.9", to: "9.9.3" };
    const lines = acceleratorInstall
      .render({ ...VIEW, updates: [{ ...update, major: true }] }, "text")
      .split("\n");
    const at = lines.indexOf("Store applications updated first (1): --keep-apps leaves them");
    expect(lines[at + 1]).toBe("  major  sn_coaching 7.0.9 to 9.9.3   Coaching");
  });

  it("shows the modules it leaves out and why, such as a licence --licences does not state (ADR-0059)", () => {
    const reason =
      "needs the licence itsm-pro (ITSM Professional), which --licences does not state";
    const lines = acceleratorInstall
      .render({ ...VIEW, skipped: [{ id: "incident-analytics", reason }] }, "text")
      .split("\n");
    const at = lines.indexOf("Left out (1)");
    expect(
      lines
        .slice(at + 1, at + 3)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    ).toBe(`- incident-analytics: ${reason}`);
  });

  const SETUP = [
    {
      job: "ACC setup: major incident",
      note: "sets the platform's major incident group, so the decision notices reach it",
      modules: ["major-incident"],
    },
    {
      job: "ACC setup: AI enablement",
      note: "turns on the skills",
      modules: ["incident-analytics"],
    },
  ];

  it("after a finished install, names the setup jobs to run next, but not those of a module it left out (ADR-0062)", () => {
    const step = (name: string, outcome: "done" | "skipped" | "stopped") => ({
      step: name,
      outcome,
      detail: "d",
      seconds: 60,
    });
    const steps = [
      step("skip module incident-analytics", "skipped"),
      step("module foundation", "done"),
    ];
    const run = { ...VIEW, setup: SETUP, reportPath: "report.md", steps, commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(-6)).toEqual([
      "Left out (1), the instance refused a component they need: incident-analytics",
      "  run the install again once the instance is entitled",
      "",
      "Next: run once, in this order (Execute Now on each, under System Definition > Scheduled Jobs)",
      "  1. ACC setup: major incident   for major-incident",
      "       sets the platform's major incident group, so the decision notices reach it",
    ]);
    const stopped = step("module major-incident", "stopped");
    expect(acceleratorInstall.render({ ...run, steps: [stopped], stopped }, "text")).not.toContain(
      "run once",
    );
  });

  it("shows the ServiceNow settings the install sets, and one line per setting in the run (ADR-0064)", () => {
    const settings = [
      {
        property: "glide.knowman.task_kb",
        module: "incident-knowledge",
        names: 'kb_knowledge_base title "IT Self-Help"',
        from: "the module's default",
        onInstance: "ServiceNow's shipped value: set",
      },
    ];
    const lines = acceleratorInstall.render({ ...VIEW, settings }, "text").split("\n");
    const at = lines.indexOf("Settings");
    expect(lines.slice(at, at + 5)).toEqual([
      "Settings",
      "  glide.knowman.task_kb   for incident-knowledge",
      `    kb_knowledge_base title "IT Self-Help", from the module's default; ServiceNow's`,
      "    shipped value: set",
      "  ATF test execution: turned on where it is off, in an update set set to ignore (ADR-0047)",
    ]);
    const step = {
      step: "set the ServiceNow settings",
      outcome: "done" as const,
      detail: "a: set to x; b: kept the instance's own value",
      seconds: 2,
    };
    const run = { ...VIEW, reportPath: "report.md", steps: [step], commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(2, 5)).toEqual([
      "  ✓ set the ServiceNow settings      2 s",
      "      a: set to x",
      "      b: kept the instance's own value",
    ]);
  });

  it("shows a blocked plan's problems and exits 1", () => {
    const blocked = {
      ...VIEW,
      problems: [
        "plugin x (base): not on the instance",
        "field incident.u_y (base) is not on the instance. Find the plugin that ships it",
      ],
      activates: [],
      missingFields: [
        {
          field: "incident.u_y",
          from: null,
          blocking: true,
          modules: [{ module: "base", effect: null }],
        },
      ],
      notes: [],
    };
    const text = acceleratorInstall.render(blocked, "text");
    expect(text).toContain(
      "Blocked (2)\n  - plugin x (base): not on the instance\n  incident.u_y\n    base\n",
    );
    expect(text).toContain("fix the blocking problems, then plan again");
    expect(text).not.toContain("--confirm");
    expect(acceleratorInstall.exitCode(blocked)).toBe(1);
  });

  it("wraps a long step name instead of widening every line (pdi3, 2026-10-24)", () => {
    const long = {
      step: "modules already installed: foundation, incident-core, incident-relations, incident-task",
      outcome: "skipped" as const,
      detail: "the instance already holds it as built",
      seconds: 84,
    };
    const data = {
      step: "data",
      outcome: "done" as const,
      detail: "0 inserted, 0 updated, 335 unchanged",
      seconds: 85,
    };
    const run = { ...VIEW, reportPath: "report.md", steps: [long, data], commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(2, 8)).toEqual([
      "  – modules already installed: foundation,               84 s",
      "    incident-core, incident-relations, incident-task",
      "      the instance already holds it as built",
      "  ✓ data                                                 85 s",
      "      0 inserted, 0 updated, 335 unchanged",
      "",
    ]);
  });

  it("reports the steps it ran and where it stopped", () => {
    const step = {
      step: "module base",
      outcome: "stopped" as const,
      detail: "the instance refused 2 pa_indicators record(s) (permission denied)",
      seconds: 3.4,
    };
    const done = {
      step: "activate com.snc.pa.premium",
      outcome: "done" as const,
      detail: "active after 35 s",
      seconds: 35,
    };
    const run = {
      ...VIEW,
      reportPath: "report.md",
      steps: [done, step],
      stopped: step,
      commit: "c",
    };
    expect(acceleratorInstall.render(run, "text").split("\n")).toEqual([
      "Install adc383e455869b0c: itsm 0.8.1 on pdi3",
      "",
      "  ✓ activate com.snc.pa.premium     35 s",
      "      active after 35 s",
      "  ✗ module base                      3 s",
      "      the instance refused 2 pa_indicators record(s) (permission denied)",
      "",
      "Stopped at module base, 1 min so far.",
      "0 of 5 module(s) installed; still to install (5):",
      "  foundation, incident-core, incident-problem, incident-analytics, major-incident",
      "Run the same command to resume.",
      "Report: report.md",
    ]);
    expect(acceleratorInstall.exitCode(run)).toBe(1);
    expect(acceleratorInstall.exitCode({ ...run, stopped: null })).toBe(0);
  });

  it("says what a stop means and what to do, before the command that goes on (ADR-0079)", () => {
    const stopped = { step: "module base", outcome: "stopped" as const, detail: "d", seconds: 3 };
    const stop = {
      kind: "asleep" as const,
      says: "The instance is asleep.",
      next: "Wake it.",
      action: null,
    };
    const run = { ...VIEW, reportPath: "report.md", steps: [stopped], stopped, stop, commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(-4)).toEqual([
      "The instance is asleep.",
      "Wake it.",
      "Run the same command to resume.",
      "Report: report.md",
    ]);
  });

  it("names the modules set aside, and why, apart from those left to install (ADR-0082)", () => {
    const step = (name: string, outcome: "done" | "skipped") => ({
      step: name,
      outcome,
      detail: "d",
      seconds: 60,
    });
    const run = {
      ...VIEW,
      reportPath: "report.md",
      steps: [
        step("set aside module major-incident", "skipped"),
        step("module foundation", "done"),
      ],
      setAside: [{ id: "major-incident", reason: "someone changed on the instance sys_script x" }],
      stopped: null,
      commit: "c",
    };
    const text = acceleratorInstall.render(run, "text");
    expect(text).toContain("Set aside (1): decide which version stays, then install them");
    expect(text).toContain("  - major-incident: someone changed on the instance sys_script x");
    expect(text).not.toContain("the instance refused a component");
  });

  it("names the modules left out because the instance refused a component, apart from those left to install", () => {
    const step = (name: string, outcome: "done" | "skipped" | "stopped") => ({
      step: name,
      outcome,
      detail: "d",
      seconds: 60,
    });
    const stopped = step("module incident-analytics", "stopped");
    const steps = [
      step("install sn_adv 9.4.2", "skipped"),
      step("skip module major-incident", "skipped"),
      step("module foundation", "done"),
      stopped,
    ];
    const run = { ...VIEW, reportPath: "report.md", steps, stopped, commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(-7, -2)).toEqual([
      "Stopped at module incident-analytics, 4 min so far.",
      "1 of 4 module(s) installed; still to install (3):",
      "  incident-core, incident-problem, incident-analytics",
      "Left out (1), the instance refused a component they need: major-incident",
      "  run the install again once the instance is entitled",
    ]);
    const finished = { ...run, steps: steps.slice(0, 3), stopped: null };
    expect(acceleratorInstall.render(finished, "text").split("\n").slice(-3)).toEqual([
      "Installed in 3 min. Report: report.md",
      "Left out (1), the instance refused a component they need: major-incident",
      "  run the install again once the instance is entitled",
    ]);
  });

  it("counts the modules installed before and in earlier runs, and names those left", () => {
    const step = (name: string, outcome: "done" | "skipped" | "stopped", seconds = 60) => ({
      step: name,
      outcome,
      detail: "d",
      seconds,
    });
    const stopped = step("module incident-analytics", "stopped");
    const steps = [
      step("modules already installed: foundation, incident-core", "skipped"),
      step("module incident-problem", "stopped"),
      step("module incident-problem", "done"),
      stopped,
    ];
    const run = { ...VIEW, reportPath: "report.md", steps, stopped, commit: "c" };
    expect(acceleratorInstall.render(run, "text").split("\n").slice(-5, -2)).toEqual([
      "Stopped at module incident-analytics, 4 min so far.",
      "3 of 5 module(s) installed; still to install (2):",
      "  incident-analytics, major-incident",
    ]);
    const done = { ...run, steps: [steps[0], steps[2]].flatMap((s) => (s ? [s] : [])) };
    expect(acceleratorInstall.render({ ...done, stopped: null }, "text")).toContain(
      "Installed in 2 min. Report: report.md",
    );
  });
});
