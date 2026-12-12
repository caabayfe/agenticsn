import { afterEach, describe, expect, it } from "bun:test";
import {
  actionKey,
  boundedPlatformApi,
  boundedPlatformWriter,
  createProfile,
  type InstallRecord,
  InstanceName,
  type ParityRecord,
  type Row,
} from "@snagentic/core";
import { fakeInstance } from "../../../core/test/support/fake-instance";
import { memoryPacks, packFiles } from "../../../core/test/support/memory-packs";
import { YamlProfileStore } from "../../src/adapters/profiles/yaml-profile-store";
import { acceleratorInstallPlatform } from "../../src/registry/accelerator-install-platform";
import type { InstallerCredential } from "../../src/registry/connection-ports";
import { executeUseCase } from "../../src/registry/execute";
import { instanceWorkspace } from "../support/instance-workspace";

// accelerator install-platform (ADR-0038 §5, ADR-0066 d6): the one write to test and production,
// through a credential supplied for the run, never stored.
const SECRET = "s3cr3t-installer-password";
const ALL = ["development", "test", "production"] as const;
const SKILLS = { type: "skills" as const, on: ALL, names: ["Summarize"] };
const PACK = packFiles({
  pack: { id: "solo", version: "1.0.0", requires: { snagentic: ">=2.0.0" } },
  modules: {
    base: {
      label: "Solo: base",
      components: [
        { kind: "plugin", id: "com.snc.x", minVersion: null, entitlement: "free" },
        { kind: "app", id: "sn_agents", minVersion: null, entitlement: "free" },
      ],
      actions: [{ skills: { names: ["Summarize"], on: ALL } }],
    },
  },
  files: { "modules/base/source/global/src/fluent/base.now.ts": "// base" },
});
const RECORD: ParityRecord = {
  pack: "solo",
  version: "1.0.0",
  instance: "dev",
  planId: "d1d1d1d1d1d1d1d1",
  completedAt: "2026-12-01T10:00:00.000Z",
  selection: { profile: null, modules: [] },
  modules: ["base"],
  components: [
    { kind: "plugin", id: "com.snc.x", version: "1.0" },
    { kind: "app", id: "sn_agents", version: "2.0.0" },
  ],
  actions: [{ module: "base", key: actionKey(SKILLS), done: true, script: null }],
};
const OFFER = {
  sys_id: "r1",
  scope: "sn_agents",
  name: "Agents",
  latest_version: "2.1.0",
  block_install: "false",
};
const READ_ONLY_ROLE = { sys_id: "r0", user: "u1", state: "active", "role.name": "snc_read_only" };

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function setup(
  kind: "development" | "test" | "production",
  options: { credential?: InstallerCredential | null; installerRoles?: Row[] } = {},
) {
  const ws = await instanceWorkspace(
    { sys_user_has_role: [READ_ONLY_ROLE], sys_remote_app: [OFFER] },
    kind,
  );
  cleanups.push(ws.cleanup);
  const profiles = new YamlProfileStore();
  await profiles.write(
    ws.root,
    createProfile({
      name: InstanceName.parse("dev"),
      url: "dev2",
      username: "dev.admin",
      kind: "development",
      acknowledgeReadOnly: false,
    }),
  );
  const target = fakeInstance({
    sys_user_has_role: options.installerRoles ?? [],
    sys_remote_app: [OFFER],
    v_plugin: [{ sys_id: "p1", id: "com.snc.x", name: "X", active: "inactive" }],
  });
  const asked: (string | undefined)[] = [];
  const opened: InstallerCredential[] = [];
  const journal: { record: InstallRecord | null } = { record: null };
  const credential =
    options.credential === undefined
      ? { username: "acme.installer", password: SECRET }
      : options.credential;
  const context = {
    ...ws.context,
    packs: memoryPacks({ solo: PACK }),
    // The mirror shows the plugin active once the installer activated it and a pull ran.
    inventory: {
      read: async (_r: string, _i: string, file: string) =>
        file === "plugins"
          ? [
              {
                id: "com.snc.x",
                active: target.activations.length > 0 ? "active" : "inactive",
                version: "1.0",
              },
            ]
          : file === "store_apps" && target.installs.length > 0
            ? [{ scope: "sn_agents", active: "true", version: "2.0.0" }]
            : [],
    },
    parityRecords: () => ({ read: async () => [RECORD] }),
    installJournal: () => ({
      read: async () => journal.record,
      write: async (r: InstallRecord) => {
        journal.record = r;
      },
      clear: async () => {
        journal.record = null;
      },
    }),
    installerCredentials: {
      read: async (_p: unknown, username: string | undefined) => {
        asked.push(username);
        return credential;
      },
      variables: () => ["SNAGENTIC_PDI_INSTALLER_USERNAME", "SNAGENTIC_PDI_INSTALLER_PASSWORD"],
    },
    connections: {
      ...ws.context.connections,
      openInstaller: (_p: unknown, c: InstallerCredential) => {
        opened.push(c);
        return {
          reader: target.reader,
          plugins: target.reader.plugins,
          apps: target.reader.apps,
          writer: boundedPlatformWriter(target.reader.writer),
          api: boundedPlatformApi({ callApi: async () => ({}) }),
        };
      },
    },
  };
  return { ws, context, target, asked, opened, journal };
}

const input = { pack: "solo", instance: "pdi", from: "dev", componentsOnly: true };

describe("accelerator install-platform", () => {
  it("plans with the read-only credential and asks for no installer credential", async () => {
    const { context, asked, opened, target } = await setup("test");
    const { output, exitCode } = await executeUseCase(acceleratorInstallPlatform, input, context);
    expect(output).toMatchObject({
      kind: "test",
      mode: "components-only",
      problems: [],
      // An application installs at development's version, not the store's latest (2.1.0).
      components: [
        { id: "plugin com.snc.x", action: "activate", version: "1.0" },
        { id: "app sn_agents", action: "install", version: "2.0.0" },
      ],
      reportPath: null,
    });
    expect(exitCode).toBe(0);
    expect(asked).toEqual([]);
    expect(opened).toEqual([]);
    expect(target.queries).toEqual([]);
  });

  it("plans the platform actions development did, unless --components-only", async () => {
    const { context } = await setup("production");
    const plan = { ...input, componentsOnly: false };
    const { output } = await executeUseCase(acceleratorInstallPlatform, plan, context);
    expect(output).toMatchObject({
      mode: "platform",
      problems: [],
      actions: [{ step: "base: skills", disposition: "perform" }],
    });
  });

  it("refuses a development instance before anything runs", async () => {
    const { context, asked } = await setup("development");
    await expect(executeUseCase(acceleratorInstallPlatform, input, context)).rejects.toMatchObject({
      code: "platform-install-on-development",
    });
    expect(asked).toEqual([]);
  });

  it("refuses to run without the installer credential, naming the pipeline's variables", async () => {
    const { context } = await setup("production", { credential: null });
    const { output } = await executeUseCase(acceleratorInstallPlatform, input, context);
    const planId = (output as { planId: string }).planId;
    await expect(
      executeUseCase(acceleratorInstallPlatform, { ...input, confirm: planId }, context),
    ).rejects.toMatchObject({
      code: "installer-credential-required",
      hint: expect.stringContaining("SNAGENTIC_PDI_INSTALLER_PASSWORD"),
    });
  });

  it("refuses the instance's read-only credential as the installer", async () => {
    const { context, target } = await setup("test", {
      credential: { username: "admin", password: SECRET },
    });
    await expect(
      executeUseCase(acceleratorInstallPlatform, { ...input, confirm: "x" }, context),
    ).rejects.toMatchObject({ code: "installer-credential-read-only" });
    expect(target.writes).toEqual([]);
  });

  it("refuses an installer credential that holds snc_read_only", async () => {
    const { context, target } = await setup("test", { installerRoles: [READ_ONLY_ROLE] });
    await expect(
      executeUseCase(acceleratorInstallPlatform, { ...input, confirm: "x" }, context),
    ).rejects.toMatchObject({ code: "installer-credential-read-only" });
    expect(target.writes).toEqual([]);
  });

  it("refuses to repeat an install of an instance that is not development", async () => {
    const { context } = await setup("test");
    await expect(
      executeUseCase(acceleratorInstallPlatform, { ...input, from: "pdi" }, context),
    ).rejects.toMatchObject({ code: "parity-source-not-development" });
  });

  it("installs the component through the installer connection and never keeps the credential", async () => {
    const { context, opened, journal, ws, target } = await setup("test");
    const { output: plan } = await executeUseCase(acceleratorInstallPlatform, input, context);
    const planId = (plan as { planId: string }).planId;
    const run = { ...input, confirm: planId, installer: "acme.installer" };
    const { output } = await executeUseCase(acceleratorInstallPlatform, run, context);
    expect(opened.map((c) => c.username)).toEqual(["acme.installer"]);
    expect((output as { steps: { step: string; outcome: string }[] }).steps[0]).toMatchObject({
      step: "activate com.snc.x",
      outcome: "done",
    });
    expect(output).toMatchObject({ stopped: null, drift: [] });
    expect(target.installs).toEqual(["sn_agents 2.0.0"]);
    expect(JSON.stringify(output)).not.toContain(SECRET);
    expect(JSON.stringify(journal.record)).not.toContain(SECRET);
    for (const text of ws.written.values()) expect(text).not.toContain(SECRET);
  });
});
