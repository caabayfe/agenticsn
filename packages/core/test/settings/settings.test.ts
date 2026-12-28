import { describe, expect, it } from "bun:test";
import {
  documentOf,
  type FolderProbe,
  NO_SETTINGS,
  readSettings,
  type SettingsStore,
  saveSettings,
  settingsFrom,
} from "../../src/settings/index";

function store(document: unknown = null): SettingsStore & { saved: unknown } {
  const it = {
    file: "/home/ana/settings.json",
    saved: document,
    read: async () => it.saved,
    write: async (next: unknown) => {
      it.saved = JSON.parse(JSON.stringify(next));
    },
  };
  return it;
}

const probe: FolderProbe = {
  isFolder: async (path) => path === "/data/clients",
  packsIn: async (path) =>
    ["/packs", "/repo/packs", "C:\\repo\\packs"].includes(path) ? ["itsm"] : [],
  isInsideGitRepository: async (path) => path.startsWith("/repo"),
};

const URL = "https://dev1.service-now.com";

describe("the person's settings (ADR-0076)", () => {
  it("is empty on a computer that saved none", async () => {
    expect(await readSettings(store())).toEqual(NO_SETTINGS);
  });

  it("keeps the folders, and reads back what it wrote", async () => {
    const kept = store();
    const folders = { workspaces: "/work", accelerators: "/packs", data: "/data/clients" };
    const saved = await saveSettings({ store: kept, probe }, { folders });
    expect(saved.folders).toEqual(folders);
    expect(await readSettings(kept)).toEqual(saved);
  });

  it("changes only what is named, and forgets a folder named empty", async () => {
    const kept = store();
    await saveSettings(
      { store: kept, probe },
      { folders: { workspaces: "/work", data: "/data/clients" } },
    );
    const next = await saveSettings({ store: kept, probe }, { folders: { data: "" } });
    expect(next.folders).toEqual({ workspaces: "/work", accelerators: null, data: null });
  });

  it("takes a pack repository for the packs folder inside it", async () => {
    const saved = await saveSettings(
      { store: store(), probe },
      { folders: { accelerators: "/repo" } },
    );
    expect(saved.folders.accelerators).toBe("/repo/packs");
    const windows = await saveSettings(
      { store: store(), probe },
      { folders: { accelerators: "C:\\repo" } },
    );
    expect(windows.folders.accelerators).toBe("C:\\repo\\packs");
  });

  it.each([
    [{ accelerators: "/empty" }, "holds no accelerator"],
    [{ workspaces: "/repo/work" }, "is inside a git repository"],
    [{ data: "/nowhere" }, "is not a folder"],
  ])("refuses a folder that cannot serve, and saves nothing: %j", async (folders, reason) => {
    const kept = store();
    const saving = saveSettings({ store: kept, probe }, { folders: { ...folders } });
    await expect(saving).rejects.toThrow(reason);
    expect(kept.saved).toBeNull();
  });

  it("keeps the licences of each instance and pack apart", async () => {
    const kept = store();
    const save = (url: string, pack: string, licences: string[]) =>
      saveSettings({ store: kept, probe }, { licences: { url, pack, licences } });
    await save(URL, "itsm", ["pro", "advanced", "pro"]);
    await save(URL, "ai", []);
    await save("https://dev2.service-now.com", "itsm", ["pro"]);
    expect((await readSettings(kept)).licences).toEqual({
      [URL]: { itsm: ["advanced", "pro"], ai: [] },
      "https://dev2.service-now.com": { itsm: ["pro"] },
    });
  });

  it.each([[undefined], ["text"], [{}], [{ version: 2 }]])(
    "refuses a file it cannot read, so it is never overwritten: %j",
    async (document) => {
      const kept = store();
      kept.saved = document;
      const saving = saveSettings({ store: kept, probe }, { folders: { data: "" } });
      await expect(saving).rejects.toMatchObject({ code: "settings-unreadable" });
      expect(kept.saved).toEqual(document);
    },
  );

  it("ignores what it does not know in a file", () => {
    const odd = {
      version: 1,
      folders: { data: 4, extra: "x" },
      licences: { [URL]: { itsm: [1, "a"] } },
    };
    expect(settingsFrom(odd)).toEqual({ ...NO_SETTINGS, licences: { [URL]: { itsm: ["a"] } } });
    expect(documentOf(NO_SETTINGS).version).toBe(1);
  });

  it("keeps the steps of a set-up that are done, apart from the licences (ADR-0081)", async () => {
    const kept = store();
    const at = { url: URL, pack: "itsm" };
    await saveSettings({ store: kept, probe }, { licences: { ...at, licences: ["pro"] } });
    await saveSettings({ store: kept, probe }, { done: { ...at, done: ["b", "a", "a"] } });
    expect(await readSettings(kept)).toMatchObject({
      licences: { [URL]: { itsm: ["pro"] } },
      done: { [URL]: { itsm: ["a", "b"] } },
    });
    // Saved before there were any.
    expect(settingsFrom({ version: 1, licences: {} }).done).toEqual({});
  });
});
