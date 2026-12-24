import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadPackSource } from "../../src/adapters/accelerators/pack-source-loader";
import { YamlProfileStore } from "../../src/adapters/profiles/yaml-profile-store";
import { folderProbe } from "../../src/adapters/settings/folder-probe";
import { JsonSettingsStore, settingsFile } from "../../src/adapters/settings/json-settings-store";
import { FsWorkspaceStore } from "../../src/adapters/workspace/fs-workspace-store";
import { executeUseCase } from "../../src/registry/execute";
import { init } from "../../src/registry/init";
import { instanceAdd } from "../../src/registry/instance-add";
import { settingsSave } from "../../src/registry/settings-save";
import { settingsShow } from "../../src/registry/settings-show";
import type { UseCaseContext } from "../../src/registry/use-case";
import { inWorkspace } from "../../src/registry/workspace-root";
import { workspaces } from "../../src/registry/workspaces";
import { FAKE_CONTEXT } from "../support/fakes";

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

async function computer() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "snagentic-settings-")));
  temporary.push(home);
  const file = join(home, "config", "snagentic", "settings.json");
  const context: UseCaseContext = {
    ...FAKE_CONTEXT,
    workspaces: new FsWorkspaceStore(),
    profiles: new YamlProfileStore(),
    settings: { store: new JsonSettingsStore(file), probe: folderProbe },
    host: { cwd: home, home, version: "test" },
  };
  const pack = async (folder: string) => {
    await mkdir(join(home, folder, "itsm"), { recursive: true });
    await writeFile(join(home, folder, "itsm", "accelerator.yaml"), "id: itsm\n");
    return resolve(home, folder);
  };
  return { home, file, context, pack };
}

const save = async (context: UseCaseContext, input: Record<string, unknown>) =>
  settingsSave.output.parse((await executeUseCase(settingsSave, input, context)).output);
const show = async (context: UseCaseContext) =>
  settingsShow.output.parse((await executeUseCase(settingsShow, {}, context)).output);

describe("settings (ADR-0076)", () => {
  it("says the defaults where nothing is saved, and writes nothing to say it", async () => {
    const { home, file, context } = await computer();
    const shown = await show(context);
    expect(shown.workspaces).toEqual({
      folder: join(home, "snagentic"),
      from: "default",
      saved: null,
    });
    expect(shown).toMatchObject({
      accelerators: { saved: null, packs: [] },
      data: null,
      licences: [],
    });
    expect(await readFile(file, "utf8").catch(() => null)).toBeNull();
  });

  it("keeps workspaces where the saved folder says: listed there, and made there", async () => {
    const { home, context } = await computer();
    await save(context, { workspaces: "~/spaces" });
    const { output } = await executeUseCase(init, { name: "acme" }, context);
    expect(output).toMatchObject({ root: join(home, "spaces", "acme") });
    const listed = workspaces.output.parse((await executeUseCase(workspaces, {}, context)).output);
    expect(listed.folder).toBe(join(home, "spaces"));
    expect(listed.workspaces.map((w) => w.path)).toEqual([join(home, "spaces", "acme")]);
  });

  it("lets SNAGENTIC_WORKSPACES_DIR win, and says so", async () => {
    const { home, context } = await computer();
    await save(context, { workspaces: "spaces" });
    const named = { ...context, host: { ...context.host, workspacesDir: join(home, "other") } };
    expect((await show(named)).workspaces).toEqual({
      folder: join(home, "other"),
      from: "environment",
      saved: join(home, "spaces"),
    });
  });

  it("finds the accelerators of the saved folder in every workspace, under the workspace's own", async () => {
    const { home, context, pack } = await computer();
    const packs = await pack(join("accelerators", "packs"));
    const saved = await save(context, { accelerators: "~/accelerators" });
    expect(saved.accelerators).toEqual({ saved: packs, packs: ["itsm"] });
    const source = await loadPackSource(home, async () => saved.accelerators.saved);
    expect(await source.ids()).toContain("itsm");
    expect(await (await loadPackSource(home)).ids()).not.toContain("itsm");
  });

  it("refuses a folder that holds no accelerator and keeps the one it had", async () => {
    const { context, pack } = await computer();
    const packs = await pack("packs");
    await save(context, { accelerators: packs });
    await expect(save(context, { accelerators: "~/nothing" })).rejects.toMatchObject({
      code: "settings-folder",
    });
    expect((await show(context)).accelerators.saved).toBe(packs);
  });

  it("saves an instance's licences by its address, and only with both of their names", async () => {
    const { home, context } = await computer();
    const root = join(home, "snagentic", "dev");
    await executeUseCase(init, { path: root }, context);
    const here = inWorkspace(context, root);
    const url = "https://dev1.service-now.com";
    await executeUseCase(instanceAdd, { name: "dev", url, username: "ana" }, here);
    const saved = await save(here, { instance: "dev", pack: "itsm", licences: ["itsm-pro"] });
    expect(saved.licences).toEqual([{ url, pack: "itsm", licences: ["itsm-pro"] }]);
    await expect(save(here, { licences: ["itsm-pro"] })).rejects.toThrow("--instance");
    const text = settingsShow.render(saved, "text");
    expect(text).toContain(`${url} itsm: itsm-pro`);
  });

  it("does not write over a file it cannot read", async () => {
    const { file, context } = await computer();
    await save(context, { workspaces: "~/spaces" });
    await writeFile(file, "{ half");
    await expect(save(context, { data: "" })).rejects.toMatchObject({
      code: "settings-unreadable",
    });
    expect(await readFile(file, "utf8")).toBe("{ half");
  });

  it("keeps the file in the person's configuration folder on each system", () => {
    const at = (platform: string, env = {}) => settingsFile(env, "/home/ana", platform);
    expect(at("linux")).toBe("/home/ana/.config/snagentic/settings.json");
    expect(at("darwin")).toBe("/home/ana/Library/Application Support/snagentic/settings.json");
    expect(at("linux", { XDG_CONFIG_HOME: "/cfg" })).toBe("/cfg/snagentic/settings.json");
    expect(settingsFile({ APPDATA: "C:\\Roaming" }, "C:\\Users\\ana", "win32")).toBe(
      "C:\\Roaming\\snagentic\\settings.json",
    );
  });
});
