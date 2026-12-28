// Public API of the settings context: what a person's computer remembers for them (ADR-0076).
export { readSettings, type SettingsChange, saveSettings } from "./application/save-settings";
export { SettingsFolderError, SettingsUnreadableError } from "./domain/errors";
export {
  type DoneAnswer,
  documentOf,
  type LicenceAnswer,
  NO_SETTINGS,
  type Settings,
  type SettingsFolders,
  settingsFrom,
} from "./domain/settings";
export type { FolderProbe, SettingsStore } from "./ports";
