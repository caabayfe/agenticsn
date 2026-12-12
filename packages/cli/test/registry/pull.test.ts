import { afterEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createProfile,
  EMPTY_LEDGER,
  InstanceName,
  instancePaths,
  type Row,
  SECRET_SCAN_VERSION,
  withEntries,
} from "@snagentic/core";
import { fakeInstance } from "../../../core/test/support/fake-instance";
import { WorkspaceAuthoring } from "../../src/adapters/fluent/workspace-authoring";
import { gitInspector } from "../../src/adapters/git/git-inspector";
import { gitIntegrator } from "../../src/adapters/git/git-integrator";
import { GitMirror } from "../../src/adapters/git/git-mirror";
import { gitSharedMirror } from "../../src/adapters/git/git-shared-mirror";
import { runGitOrThrow } from "../../src/adapters/git/run-git";
import { YamlProfileStore } from "../../src/adapters/profiles/yaml-profile-store";
import { syncStateStore } from "../../src/adapters/state/mirror-sync-state-store";
import { FsWorkspaceStore } from "../../src/adapters/workspace/fs-workspace-store";
import { executeUseCase } from "../../src/registry/execute";
import { integrate } from "../../src/registry/integrate";
import { pull } from "../../src/registry/pull";
import { status } from "../../src/registry/status";
import type { UseCaseContext } from "../../src/registry/use-case";
import { FAKE_CONTEXT, TRUSTED_PASSWORD } from "../support/fakes";
import { allowSlowGitOnWindows } from "../support/slow-git";
import { TEAM_TIMEOUT } from "../support/team-workspace";

allowSlowGitOnWindows();

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const DATA: Record<string, Row[]> = {
  sys_db_object: [
    { sys_id: "c0", name: "sys_metadata", super_class: "" },
    { sys_id: "c1", name: "sys_script", super_class: "c0" },
  ],
  sys_scope: [{ sys_id: "global", scope: "global" }],
  sys_dictionary: [
    { sys_id: "d1", name: "sys_script", element: "script", internal_type: "script_server" },
  ],
  sys_script: [
    {
      sys_id: "00000000000000000000000000000001",
      sys_class_name: "sys_script",
      name: "Rule",
      script: "run();",
      sys_scope: "global",
    },
  ],
};

async function setup(
  data: Record<string, Row[]> = structuredClone(DATA),
  instance = fakeInstance(data),
) {
  const base = await mkdtemp(join(tmpdir(), "snagentic-pull-"));
  temporary.push(base);
  const root = join(base, "w");
  await new FsWorkspaceStore().create(root, { layout: 2, createdWith: "test" });
  const profiles = new YamlProfileStore();
  await profiles.write(
    root,
    createProfile({
      name: InstanceName.parse("pdi"),
      url: "dev1",
      username: "admin",
      kind: "development",
      acknowledgeReadOnly: false,
    }),
  );
  const context: UseCaseContext = {
    ...FAKE_CONTEXT,
    workspaces: new FsWorkspaceStore(),
    profiles,
    credentials: TRUSTED_PASSWORD,
    connections: { open: () => instance.reader, openForWrite: () => instance.reader },
    syncState: syncStateStore,
    sharedMirror: gitSharedMirror,
    mirrors: { open: (r, instance, mode) => GitMirror.open(r, instance, mode) },
    integrator: gitIntegrator,
    inspector: gitInspector,
    host: { cwd: root, home: base, version: "test" },
  };
  return { root, context, instance };
}

// Another workspace on the same instance that has only fetched the first one's mirror branch.
async function fetchedClone(source: string, instance: ReturnType<typeof fakeInstance>) {
  const clone = await setup(DATA, instance);
  await runGitOrThrow(
    ["fetch", "-q", source, "servicenow-remote/pdi:servicenow-remote/pdi"],
    clone.root,
  );
  return clone;
}

const show = (root: string, path: string) =>
  runGitOrThrow(["show", `servicenow-remote/pdi:${path}`], root);

// Two pulls and a clone each: git on the Windows runner has taken over 5 s (run 42875825752).
describe("the pull state travels with the mirror (ADR-0052)", () => {
  it(
    "commits the state and catalog with the mirror and keeps neither locally",
    async () => {
      const { root, context } = await setup();
      await executeUseCase(pull, { instance: "pdi" }, context);
      const state = await show(root, "instances/pdi/pull/state.yaml");
      expect(state).toContain("watermark: 2026-10-05 12:00:00");
      expect(state).toContain("pulledBy: admin");
      expect(state).toContain("snagenticVersion: test");
      expect(await show(root, "instances/pdi/pull/catalog.yaml")).toContain(
        "sys_script: sys_metadata",
      );
      expect(existsSync(join(root, ".snagentic/pdi/sync-state.json"))).toBe(false);
      expect(existsSync(join(root, ".snagentic/pdi/catalog.json"))).toBe(false);
    },
    TEAM_TIMEOUT,
  );

  it(
    "continues incrementally in a clone that never pulled, from the fetched mirror",
    async () => {
      const first = await setup();
      await executeUseCase(pull, { instance: "pdi" }, first.context);
      const clone = await fetchedClone(first.root, first.instance);
      const rule = first.instance.tables["sys_script"]?.[0];
      Object.assign(rule ?? {}, { script: "changed();", sys_updated_on: "2026-10-05 12:30:00" });
      const later = { ...clone.context, clock: () => new Date("2026-10-05T13:00:00Z") };
      const { output } = await executeUseCase(pull, { instance: "pdi" }, later);
      expect(output).toMatchObject({ mode: "incremental", changed: true, records: 1 });
      expect(
        await show(
          clone.root,
          "instances/pdi/metadata/global/sys_script/rule--00000000000000000000000000000001.script.js",
        ),
      ).toBe("changed();\n");
      expect(await show(clone.root, "instances/pdi/pull/state.yaml")).toContain(
        "watermark: 2026-10-05 13:00:00",
      );
    },
    TEAM_TIMEOUT,
  );

  it(
    "moves an earlier version's local state into its next pull commit, without a full pull",
    async () => {
      const { root, context } = await setup();
      await executeUseCase(pull, { instance: "pdi" }, context);
      const name = InstanceName.parse("pdi");
      const store = syncStateStore(root, name);
      const [state, catalog] = [await store.readState(), await store.readCatalog()];
      const local = join(root, ".snagentic/pdi");
      await mkdir(local, { recursive: true });
      await writeFile(join(local, "sync-state.json"), JSON.stringify(state));
      await writeFile(join(local, "catalog.json"), JSON.stringify(catalog));
      const older = await GitMirror.open(root, name, "incremental");
      await older.prepare();
      await older.remove("instances/pdi", "pull/state.yaml");
      await older.remove("instances/pdi", "pull/catalog.yaml");
      await older.finish("a pull by an earlier version");
      const { output } = await executeUseCase(pull, { instance: "pdi" }, context);
      expect(output).toMatchObject({ mode: "incremental", records: 0 });
      expect(await show(root, "instances/pdi/pull/state.yaml")).toContain("pulledBy: admin");
      expect(await show(root, "instances/pdi/pull/catalog.yaml")).toContain(
        "sys_script: sys_metadata",
      );
      expect(existsSync(join(local, "sync-state.json"))).toBe(false);
      expect(existsSync(join(local, "catalog.json"))).toBe(false);
    },
    TEAM_TIMEOUT,
  );

  it(
    "makes no commit when nothing changed, and status shows when this clone checked",
    async () => {
      const { root, context } = await setup();
      const first = await executeUseCase(pull, { instance: "pdi" }, context);
      const later = { ...context, clock: () => new Date("2026-10-05T12:40:00Z") };
      const idle = await executeUseCase(pull, { instance: "pdi" }, later);
      expect(idle.output).toMatchObject({ changed: false, commit: first.output["commit"] });
      const { output } = await executeUseCase(status, {}, later);
      expect(output["instances"]).toMatchObject([{ lastPull: "2026-10-05 12:40:00" }]);
      expect(await show(root, "instances/pdi/pull/state.yaml")).toContain(
        "watermark: 2026-10-05 12:00:00",
      );
    },
    TEAM_TIMEOUT,
  );
});

describe("pull and integrate", () => {
  it("pulls an instance into its remote branch, reports the load, and integrates it", async () => {
    const { root, context } = await setup();
    const { output } = await executeUseCase(pull, { instance: "pdi" }, context);
    expect(output).toMatchObject({ serverCost: null, serverCostRequested: false, timeouts: 0 });
    expect(output).toMatchObject({
      instance: "pdi",
      mode: "full",
      resumed: false,
      records: 1,
      watermark: "2026-10-05 12:00:00",
    });
    expect(
      await runGitOrThrow(["ls-tree", "-r", "--name-only", "servicenow-remote/pdi"], root),
    ).toContain("rule--00000000000000000000000000000001.script.js");
    const integrated = await executeUseCase(integrate, { instance: "pdi" }, context);
    // The record and its script, the three (here empty) inventory files, and the pull state and
    // catalog (ADR-0052).
    expect(integrated.output["changedFiles"]).toBe(7);
  });

  it("measures the server cost from the transaction log only when asked (ADR-0053)", async () => {
    const { context, instance } = await setup();
    let measured = 0;
    const connection = {
      ...instance.reader,
      serverCost: (since: string, signal: AbortSignal) => {
        measured += 1;
        return instance.reader.serverCost(since, signal);
      },
    };
    const counting = {
      ...context,
      connections: { open: () => connection, openForWrite: () => connection },
    };
    await executeUseCase(pull, { instance: "pdi" }, counting);
    expect(measured).toBe(0);
    const { output } = await executeUseCase(pull, { instance: "pdi", cost: true }, counting);
    expect(measured).toBe(1);
    expect(output).toMatchObject({
      serverCostRequested: true,
      serverCost: { transactions: expect.any(Number) },
    });
  });

  it("refuses to measure the server cost of a test or production instance", async () => {
    const { root, context } = await setup();
    await context.profiles.write(
      root,
      createProfile({
        name: InstanceName.parse("prod"),
        url: "prod1",
        username: "reader",
        kind: "production",
        acknowledgeReadOnly: true,
      }),
    );
    await expect(
      executeUseCase(pull, { instance: "prod", cost: true }, context),
    ).rejects.toMatchObject({ code: "cost-needs-development" });
  });

  it("reports a redacted secret by path and pattern, never by value", async () => {
    const data = structuredClone(DATA);
    const leaked = "AKIAIOSFODNN7EXAMPLE";
    Object.assign(data["sys_script"]?.[0] ?? {}, { script: `const key = '${leaked}';` });
    const { root, context } = await setup(data);
    const result = await executeUseCase(pull, { instance: "pdi" }, context);
    expect(result.output["secretRedactions"]).toEqual([
      {
        path: "instances/pdi/metadata/global/sys_script/rule--00000000000000000000000000000001.yaml",
        patterns: ["aws-access-key-id"],
      },
    ]);
    expect(JSON.stringify(result.output)).not.toContain(leaked);
    const text = pull.render(result.output as never, "text");
    expect(text).toContain("remove the secret from the instance and rotate the credential");
    expect(text).toContain("earlier git history may still contain it");
    expect(text).not.toContain(leaked);
    expect(
      await runGitOrThrow(
        [
          "show",
          "servicenow-remote/pdi:instances/pdi/metadata/global/sys_script/rule--00000000000000000000000000000001.script.js",
        ],
        root,
      ),
    ).toBe("const key = '[redacted:aws-access-key-id]';\n");
  });

  it("migrates an older committed mirror and records completion after the pull commit", async () => {
    const leaked = "AKIAIOSFODNN7EXAMPLE";
    const { root, context } = await setup();
    await executeUseCase(pull, { instance: "pdi" }, context);
    const name = InstanceName.parse("pdi");
    const paths = instancePaths(name);
    const oldMirror = await GitMirror.open(root, name, "incremental");
    await oldMirror.prepare();
    const field = "global/sys_script/rule--00000000000000000000000000000001.script.js";
    await oldMirror.writeText(paths.metadata, field, `const key = '${leaked}';\n`);
    const state = syncStateStore(root, name);
    const stored = await state.readState();
    if (stored === null) throw new Error("the first pull did not store sync state");
    await oldMirror.writeDocument(paths.root, "pull/state.yaml", {
      ...stored,
      secretScanVersion: 0,
    });
    await oldMirror.finish("old mirror with a secret");

    const result = await executeUseCase(pull, { instance: "pdi" }, context);
    expect(result.output["secretRedactions"]).toContainEqual({
      path: `${paths.metadata}/${field}`,
      patterns: ["aws-access-key-id"],
    });
    expect(JSON.stringify(result.output)).not.toContain(leaked);
    expect((await state.readState())?.secretScanVersion).toBe(SECRET_SCAN_VERSION);
    expect(
      await runGitOrThrow(["show", `${paths.remoteBranch}:${paths.metadata}/${field}`], root),
    ).toBe("const key = '[redacted:aws-access-key-id]';\n");
  });

  // Spec 014, SEC2-03: a mirror commit may come from anyone who can push the mirror branch.
  it("redacts with the instance's catalog when the mirror's is not the one this clone read", async () => {
    const { root, context, instance } = await setup();
    await executeUseCase(pull, { instance: "pdi" }, context);
    const name = InstanceName.parse("pdi");
    const paths = instancePaths(name);
    const state = syncStateStore(root, name);
    const read = await state.readCatalog();
    if (read === null) throw new Error("the first pull did not store the catalog");
    const pushed = await GitMirror.open(root, name, "incremental");
    await pushed.prepare();
    await pushed.writeDocument(paths.root, "pull/catalog.yaml", { ...read, typedFields: {} });
    await pushed.finish("a catalog this clone did not read");
    const rule = instance.tables["sys_script"]?.[0];
    Object.assign(rule ?? {}, { script: "changed();", sys_updated_on: "2026-10-05 12:30:00" });
    await executeUseCase(pull, { instance: "pdi" }, context);
    expect(await state.readCatalog()).toEqual(read);
  });

  it("pulls only what changed after the first pull, and reports when nothing did", async () => {
    const { root, context, instance } = await setup();
    await executeUseCase(pull, { instance: "pdi" }, context);
    const idle = await executeUseCase(pull, { instance: "pdi" }, context);
    expect(idle.output).toMatchObject({ mode: "incremental", changed: false, records: 0 });
    const rule = instance.tables["sys_script"]?.[0];
    Object.assign(rule ?? {}, { script: "changed();", sys_updated_on: "2026-10-05 12:30:00" });
    const changed = await executeUseCase(pull, { instance: "pdi" }, context);
    expect(changed.output).toMatchObject({ mode: "incremental", changed: true, records: 1 });
    const script = await runGitOrThrow(
      [
        "show",
        `servicenow-remote/pdi:${instancePaths(InstanceName.parse("pdi")).metadata}/global/sys_script/rule--00000000000000000000000000000001.script.js`,
      ],
      root,
    );
    expect(script).toBe("changed();\n");
    const verified = await executeUseCase(pull, { instance: "pdi", verify: true }, context);
    expect(verified.output["incremental"]).toMatchObject({ verification: { scopesDiffering: 0 } });
    const again = await executeUseCase(pull, { instance: "pdi", full: true }, context);
    expect(again.output).toMatchObject({ mode: "full", records: 1 });
    await expect(
      executeUseCase(pull, { instance: "pdi", full: true, verify: true }, context),
    ).rejects.toMatchObject({ code: "verify-needs-pull" });
  });

  it("names adopted units the instance changed since they agreed with source (ADR-0033)", async () => {
    const { root, context, instance } = await setup();
    const runtime = async () => ({
      sdkVersion: "4.13.6",
      build: async () => ({ success: true as const, records: [] }),
      transform: async () => ({ success: false as const, message: "unused" }),
    });
    const authoring = new WorkspaceAuthoring(root, runtime);
    const withSource = {
      ...context,
      authoring: () => ({ ...context.authoring(root), workspace: authoring }),
    };
    const project = await authoring.scaffold({ name: "global", sysId: "global" });
    const name = "sys_script_00000000000000000000000000000001";
    const entry = { build: "b", instance: "1|2026-10-05 12:00:00", losses: [] };
    await authoring.writeLedger(
      project,
      withEntries(EMPTY_LEDGER, "pdi", new Map([[name, entry]])),
    );
    await executeUseCase(pull, { instance: "pdi" }, withSource);
    await executeUseCase(integrate, { instance: "pdi" }, withSource);
    const rule = instance.tables["sys_script"]?.[0];
    Object.assign(rule ?? {}, {
      script: "changed();",
      sys_update_name: name,
      sys_mod_count: "2",
      sys_updated_on: "2026-10-05 12:30:00",
    });
    await executeUseCase(pull, { instance: "pdi" }, withSource);
    const { output } = await executeUseCase(integrate, { instance: "pdi" }, withSource);
    expect(output).toMatchObject({ drift: [name], discarded: [] });
  });

  it("tells where each instance stands, from local state only, through pull and integrate", async () => {
    const { context, instance } = await setup();
    const phase = async () => {
      const { output } = await executeUseCase(status, {}, context);
      return (output["instances"] as { phase: string; next: string }[])[0];
    };
    expect(await phase()).toMatchObject({ phase: "never-pulled", next: "snagentic pull pdi" });
    await executeUseCase(pull, { instance: "pdi" }, context);
    expect(await phase()).toMatchObject({
      phase: "not-integrated",
      next: "snagentic integrate pdi",
    });
    await executeUseCase(integrate, { instance: "pdi" }, context);
    const requests = instance.queries.length;
    expect(await phase()).toMatchObject({ phase: "integrated" });
    expect(instance.queries.length).toBe(requests);
  });

  it("renders the summary with the instance load and the next step", () => {
    const text = pull.render(
      {
        instance: "pdi",
        mode: "full",
        resumed: true,
        commit: "abcdef1234567",
        changed: true,
        records: 10,
        secretRedactions: [],
        full: {
          classes: 3,
          childRows: 2,
          operationalRows: 4,
          skippedRows: 0,
          malformedValues: 0,
          phaseSeconds: { catalog: 0.1, records: 1, children: 0.2, operational: 0.1, commit: 0.1 },
        },
        unreadable: ["sys_x"],
        watermark: "w",
        requests: 9,
        retries: 1,
        semaphoreWaitMs: 5,
        seconds: 1.5,
        peakConcurrency: 3,
        requestSeconds: 2.4,
        peakMemoryMb: 120,
        warnings: [],
        timeouts: 2,
        serverCostRequested: true,
        serverCost: {
          transactions: 9,
          responseMs: 21_340,
          maxResponseMs: 3_100,
          sqlMs: 9_120,
          sqlQueries: 812,
          cpuMs: 4_200,
          businessRuleMs: 100,
          aclMs: 300,
          semaphoreWaitMs: 0,
        },
      },
      "text",
    );
    expect(text).toContain(
      "server cost: 21.3 s in 9 logged transactions (slowest 3.1 s); SQL 9.1 s in 812 queries; CPU 4.2 s; ACLs 0.3 s; business rules 0.1 s",
    );
    expect(text).toContain("pulled pdi (resumed) in 1.5 s -> abcdef1234 on servicenow-remote/pdi");
    expect(text).toContain(
      "instance load: 9 requests, 1 retries, semaphore wait 5 ms, peak concurrency 3, 2 timed out",
    );
    expect(text).toContain(
      "time: catalog 0.1 s, records 1 s, child rows 0.2 s, inventory 0.1 s, commit 0.1 s; 2.4 s in requests; peak memory 120 MB",
    );
    expect(text).toContain("not readable by this user: sys_x");
    expect(text).toContain("next: snagentic integrate pdi");
    expect(
      integrate.render(
        { instance: "pdi", commit: null, changedFiles: 0, discarded: [], drift: [] },
        "text",
      ),
    ).toBe("pdi: already up to date");
    expect(
      integrate.render(
        {
          instance: "pdi",
          commit: "abcdef0123456",
          changedFiles: 2,
          discarded: ["instances/pdi/metadata/a/b.yaml"],
          drift: ["sys_script_1"],
        },
        "text",
      ),
    ).toBe(
      [
        "discarded a local edit to the mirror: instances/pdi/metadata/a/b.yaml",
        "changed on the instance: sys_script_1; run snagentic adopt --refresh --instance pdi on it",
        "pdi: integrated 2 changed file(s) -> abcdef0123",
      ].join("\n"),
    );
  });

  it("renders an incremental pull's changes, or that the instance is up to date", () => {
    const base = {
      instance: "pdi",
      mode: "incremental" as const,
      resumed: false,
      commit: "abcdef1234567",
      records: 2,
      unreadable: [],
      secretRedactions: [],
      watermark: "w",
      requests: 24,
      retries: 0,
      semaphoreWaitMs: 0,
      seconds: 3.2,
      peakConcurrency: 4,
      requestSeconds: 9,
      peakMemoryMb: 80,
      warnings: [],
      timeouts: 0,
      serverCostRequested: false,
      serverCost: null,
    };
    const incremental = {
      changedSources: ["sys_metadata", "sys_ui_element"],
      catalogRefreshed: false,
      renamed: 1,
      deleted: 1,
      skippedRows: 0,
      malformedValues: 0,
      rereadForRedaction: [] as string[],
      childFiles: 3,
      removedChildFiles: 0,
      lostRecords: 0,
      unstored: { count: 0, inMirror: 0, recovered: 0, records: [] as UnstoredView[] },
      inventoryRefreshed: ["plugins"],
      verification: null,
    };
    const changed = pull.render({ ...base, changed: true, incremental }, "text");
    expect(changed).toContain("pulled pdi changes in 3.2 s -> abcdef1234");
    expect(changed).toContain("records: 2 written, 1 renamed, 1 deleted, 0 skipped");
    expect(changed).toContain("child rows: 3 files refreshed, 0 removed");
    expect(changed).toContain("inventory listed again: plugins");
    expect(changed).not.toContain("redaction");
    const upgraded = pull.render(
      {
        ...base,
        changed: true,
        incremental: {
          ...incremental,
          malformedValues: 2,
          rereadForRedaction: ["sys_properties", "sys_choice"],
        },
      },
      "text",
    );
    expect(upgraded).toContain(
      "read again for the new redaction rules: sys_properties, sys_choice",
    );
    expect(upgraded).toContain("2 property values redacted: not shaped like their property's type");
    expect(changed).toContain("next: snagentic integrate pdi");
    const idle = pull.render({ ...base, changed: false, incremental }, "text");
    expect(idle).toStartWith("pdi is up to date (3.2 s)");
    expect(idle).not.toContain("next:");
    expect(idle).not.toContain("server cost");
    expect(idle).not.toContain("timed out");
    const unreadableLog = pull.render(
      { ...base, serverCostRequested: true, changed: false, incremental },
      "text",
    );
    expect(unreadableLog).toContain(
      "server cost: unavailable (this user cannot read the transaction log)",
    );
    const lost = pull.render(
      { ...base, changed: false, incremental: { ...incremental, lostRecords: 2 } },
      "text",
    );
    expect(lost).toStartWith("pdi has no new changes to mirror");
    expect(lost).toContain("warning: 2 records left the instance without a deletion record");
    expect(lost).toContain("snagentic pull pdi --full");
    const verification = {
      scopes: 771,
      scopesDiffering: 3,
      countRequests: 33,
      listedRows: 120,
      hiddenRows: 67,
      unverifiable: 0,
      unmirrorable: 4,
      unlisted: [{ scope: "sn_kmf", prefix: "83d7", records: 1 }],
      recovered: 1,
      removed: 2,
    };
    const verified = pull.render(
      { ...base, changed: true, incremental: { ...incremental, verification } },
      "text",
    );
    expect(verified).toContain(
      "verified: 771 scopes by count, 3 differing; 33 count requests, 120 ids listed",
    );
    expect(verified).toContain(
      "repaired: 1 records recovered, 2 removed; 67 records counted but hidden from this user",
    );
    expect(verified).toContain(
      "warning: the instance fails to list sn_kmf ids starting 83d7 (server error, typically a record whose read ACL throws); its 1 records were not verified",
    );
  });
});

type UnstoredView = {
  table: string;
  sysId: string;
  inMirror: boolean;
  reason: "not-returned" | "hidden" | "table-unreadable" | "not-listed";
};

describe("a pull's records their table did not return", () => {
  const output = (found: { count: number; inMirror: number; records: UnstoredView[] }) => ({
    instance: "pdi",
    mode: "incremental" as const,
    resumed: false,
    commit: "abcdef1234567",
    changed: false,
    records: 0,
    unreadable: [],
    secretRedactions: [],
    warnings: [],
    watermark: "w",
    requests: 24,
    retries: 0,
    semaphoreWaitMs: 0,
    seconds: 3.2,
    peakConcurrency: 4,
    requestSeconds: 9,
    peakMemoryMb: 80,
    timeouts: 0,
    serverCostRequested: false,
    serverCost: null,
    incremental: {
      changedSources: ["sys_metadata"],
      catalogRefreshed: false,
      renamed: 0,
      deleted: 0,
      skippedRows: 0,
      malformedValues: 0,
      rereadForRedaction: [],
      childFiles: 0,
      removedChildFiles: 0,
      lostRecords: 0,
      unstored: { recovered: 0, ...found },
      inventoryRefreshed: [],
      verification: null,
    },
  });
  const records = [
    { table: "sys_script", sysId: "a1", inMirror: true, reason: "not-returned" as const },
    { table: "sys_script", sysId: "b2", inMirror: false, reason: "not-returned" as const },
  ];

  it("names them, says which the mirror holds as they were, and gives the next step", () => {
    expect(pull.render(output({ count: 3, inMirror: 1, records }), "text")).toBe(
      [
        "pdi has no new changes to mirror (3.2 s)",
        "  warning: 3 changed records were not returned by their table to this user (a read ACL or the domain hides them, or they were deleted since); the mirror holds 1 of them as they were before the change",
        "    sys_script a1 (in the mirror, not updated)",
        "    sys_script b2",
        "    and 1 more",
        "  to read them again: snagentic pull pdi --verify",
        "  instance load: 24 requests, 0 retries, semaphore wait 0 ms, peak concurrency 4",
        "  not readable by this user: none",
      ].join("\n"),
    );
  });

  it("does not warn when the mirror holds none of them", () => {
    const text = pull.render(output({ count: 1, inMirror: 0, records: records.slice(1) }), "agent");
    expect(text).toContain(
      "  1 changed records were not returned by their table to this user (a read ACL or the domain hides them, or they were deleted since); the mirror holds none of them",
    );
    expect(text).not.toContain("warning");
    expect(text).toContain("snagentic pull pdi --verify");
  });

  it("does not send to pull --verify the pull that just verified", () => {
    const verification = {
      scopes: 1,
      scopesDiffering: 0,
      countRequests: 1,
      listedRows: 0,
      hiddenRows: 0,
      unverifiable: 0,
      unmirrorable: 0,
      unlisted: [],
      recovered: 0,
      removed: 0,
    };
    const verified = output({ count: 1, inMirror: 1, records: records.slice(0, 1) });
    const text = pull.render(
      { ...verified, incremental: { ...verified.incremental, verification } },
      "text",
    );
    expect(text).toContain("the mirror holds 1 of them as they were before the change");
    expect(text).not.toContain("--verify");
  });

  it("after pull --verify read them again, says what it stored and what each one was answered", () => {
    const base = output({
      count: 3,
      inMirror: 2,
      records: [
        { table: "sys_script", sysId: "a1", inMirror: true, reason: "hidden" },
        { table: "sys_script", sysId: "b2", inMirror: false, reason: "table-unreadable" },
        { table: "sys_script", sysId: "c3", inMirror: true, reason: "not-listed" },
      ],
    });
    const incremental = {
      ...base.incremental,
      unstored: { ...base.incremental.unstored, recovered: 2 },
    };
    expect(
      pull
        .render({ ...base, incremental }, "text")
        .split("\n")
        .slice(1, 7),
    ).toEqual([
      "  2 records an earlier pull could not store were read again and stored",
      "  warning: 3 records are still not stored after reading them again; the mirror holds 2 of them as they were before the change",
      "    sys_script a1: the instance lists it and its table does not return it to this user (a read ACL or the domain hides it) (in the mirror, not updated)",
      "    sys_script b2: this user cannot read its table",
      "    sys_script c3: the instance no longer lists it for this user (deleted, or hidden there too) (in the mirror, not updated)",
      "  once this user can read them: snagentic pull pdi --verify",
    ]);
  });

  it("says nothing when every changed record was stored", () => {
    const text = pull.render(output({ count: 0, inMirror: 0, records: [] }), "text");
    expect(text).toStartWith("pdi is up to date");
    expect(text).not.toContain("returned");
  });
});

describe("a pull's spilled child rows (PERF-07)", () => {
  it("spills under the instance's local state and removes what a crashed pull left there", async () => {
    const { root, context } = await setup();
    const spills = join(root, ".snagentic/pdi/spill");
    const leftover = join(spills, "snagentic-spill-crashed");
    await mkdir(leftover, { recursive: true });
    await writeFile(join(leftover, "b1"), '["owner",{}]\n');
    const opened: string[] = [];
    const watching: UseCaseContext = {
      ...context,
      spills: (r, instance) => {
        const store = context.spills(r, instance);
        return {
          sweep: () => store.sweep(),
          open: async <T>() => {
            const spill = await store.open<T>();
            opened.push(...(await readdir(spills)));
            return spill;
          },
        };
      },
    };
    await executeUseCase(pull, { instance: "pdi" }, watching);
    expect(existsSync(leftover)).toBe(false);
    expect(opened.length).toBeGreaterThan(0);
    expect(opened.every((name) => name.startsWith("snagentic-spill-"))).toBe(true);
    if (process.platform !== "win32") {
      expect((await stat(spills)).mode & 0o077).toBe(0);
    }
    expect(await readdir(spills)).toEqual([]);
  });
});
