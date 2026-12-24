import { SettingsFolderError } from "../domain/errors";
import {
  type DoneAnswer,
  documentOf,
  type LicenceAnswer,
  type Settings,
  type SettingsFolders,
  settingsFrom,
  withDone,
  withLicences,
} from "../domain/settings";
import type { FolderProbe, SettingsStore } from "../ports";

export const readSettings = async (store: Pick<SettingsStore, "read">): Promise<Settings> =>
  settingsFrom(await store.read());

export interface SettingsChange {
  // Absolute paths. A folder not named stays as it is; an empty one is forgotten.
  readonly folders?: { readonly [K in keyof SettingsFolders]?: string | undefined };
  readonly licences?: LicenceAnswer;
  readonly done?: DoneAnswer;
}

// Joined with the separator the path itself uses.
const inside = (folder: string, name: string): string => {
  const separator = folder.includes("\\") ? "\\" : "/";
  return `${folder.replace(/[/\\]+$/, "")}${separator}${name}`;
};

// A workspace is a git repository of its own, and cannot be made inside another.
async function workspacesFolder(folder: string, probe: FolderProbe): Promise<string> {
  if (await probe.isInsideGitRepository(folder)) {
    throw new SettingsFolderError(
      folder,
      "is inside a git repository, where no workspace can be made",
      "name a folder outside any repository, such as ~/snagentic",
    );
  }
  return folder;
}

// The folder that holds the packs, or a pack repository whose `packs` folder does.
async function acceleratorsFolder(folder: string, probe: FolderProbe): Promise<string> {
  for (const candidate of [folder, inside(folder, "packs")]) {
    if ((await probe.packsIn(candidate)).length > 0) return candidate;
  }
  throw new SettingsFolderError(
    folder,
    "holds no accelerator",
    "name the folder that holds the accelerators' own folders, each with its accelerator.yaml",
  );
}

async function dataFolder(folder: string, probe: FolderProbe): Promise<string> {
  if (await probe.isFolder(folder)) return folder;
  throw new SettingsFolderError(folder, "is not a folder", "make it first, or name another");
}

const CHECKS = {
  workspaces: workspacesFolder,
  accelerators: acceleratorsFolder,
  data: dataFolder,
} as const;

async function folderAfter(
  kind: keyof SettingsFolders,
  saved: Settings,
  change: SettingsChange,
  probe: FolderProbe,
): Promise<string | null> {
  const named = change.folders?.[kind];
  if (named === undefined) return saved.folders[kind];
  return named === "" ? null : CHECKS[kind](named, probe);
}

// Saves what is named and leaves the rest. Every folder is checked before anything is written.
export async function saveSettings(
  ports: { readonly store: SettingsStore; readonly probe: FolderProbe },
  change: SettingsChange,
): Promise<Settings> {
  const saved = await readSettings(ports.store);
  const after = (kind: keyof SettingsFolders) => folderAfter(kind, saved, change, ports.probe);
  const folders = {
    workspaces: await after("workspaces"),
    accelerators: await after("accelerators"),
    data: await after("data"),
  };
  const next = { ...saved, folders };
  const licensed = change.licences === undefined ? next : withLicences(next, change.licences);
  const settings = change.done === undefined ? licensed : withDone(licensed, change.done);
  await ports.store.write(documentOf(settings));
  return settings;
}
