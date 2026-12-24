// What a person's computer remembers for them (ADR-0076): where they keep things, and the
// licences they answered for each instance. Never a password: those stay in the keychain.
import { SettingsUnreadableError } from "./errors";

export const SETTINGS_VERSION = 1;

export interface SettingsFolders {
  // Where the person's workspaces are kept, and a new one is put.
  readonly workspaces: string | null;
  // Holds accelerator packs, for every workspace.
  readonly accelerators: string | null;
  // Where the clients' own data templates are.
  readonly data: string | null;
}

// Licences by pack, by the instance's address: two workspaces may name one instance differently.
export type SavedLicences = Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

// The steps of a set-up a person said are done, by pack, by the instance's address (ADR-0081).
export type DoneSteps = SavedLicences;

export interface Settings {
  readonly folders: SettingsFolders;
  readonly licences: SavedLicences;
  readonly done: DoneSteps;
}

export const NO_SETTINGS: Settings = {
  folders: { workspaces: null, accelerators: null, data: null },
  licences: {},
  done: {},
};

const entries = (value: unknown): [string, unknown][] =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : [];

const field = (value: unknown, key: string): unknown =>
  entries(value).find(([name]) => name === key)?.[1];

const text = (value: unknown): string | null =>
  typeof value === "string" && value !== "" ? value : null;

const texts = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

const byPack = (value: unknown): Record<string, readonly string[]> =>
  Object.fromEntries(entries(value).map(([pack, ids]) => [pack, texts(ids)]));

const byInstance = (value: unknown): SavedLicences =>
  Object.fromEntries(entries(value).map(([url, packs]) => [url, byPack(packs)]));

// Reads the saved document; null is a computer that saved nothing yet.
export function settingsFrom(document: unknown): Settings {
  if (document === null) return NO_SETTINGS;
  const version = field(document, "version");
  if (typeof version !== "number") throw new SettingsUnreadableError("it is not a settings file");
  if (version > SETTINGS_VERSION) {
    throw new SettingsUnreadableError(`it was saved by a newer snagentic (version ${version})`);
  }
  const folders = field(document, "folders");
  return {
    folders: {
      workspaces: text(field(folders, "workspaces")),
      accelerators: text(field(folders, "accelerators")),
      data: text(field(folders, "data")),
    },
    licences: byInstance(field(document, "licences")),
    done: byInstance(field(document, "done")),
  };
}

export const documentOf = (settings: Settings) => ({ version: SETTINGS_VERSION, ...settings });

export interface LicenceAnswer {
  readonly url: string;
  readonly pack: string;
  readonly licences: readonly string[];
}

export interface DoneAnswer {
  readonly url: string;
  readonly pack: string;
  // Every step that is done: one that is not named is not.
  readonly done: readonly string[];
}

const answered = (
  saved: SavedLicences,
  { url, pack }: { readonly url: string; readonly pack: string },
  ids: readonly string[],
): SavedLicences => ({
  ...saved,
  [url]: { ...saved[url], [pack]: [...new Set(ids)].sort() },
});

export const withLicences = (settings: Settings, answer: LicenceAnswer): Settings => ({
  ...settings,
  licences: answered(settings.licences, answer, answer.licences),
});

export const withDone = (settings: Settings, answer: DoneAnswer): Settings => ({
  ...settings,
  done: answered(settings.done, answer, answer.done),
});
