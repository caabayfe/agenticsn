// The Settings page as it is being edited (ADR-0076). What each folder must be is `settings
// save`'s to say; this only holds what is typed.
export interface SettingsForm {
  readonly workspaces: string;
  readonly accelerators: string;
  readonly data: string;
  // The licences of the instance and accelerator in use; null where there are none to ask for.
  readonly licences: readonly string[] | null;
}
