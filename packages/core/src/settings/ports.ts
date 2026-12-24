// The person's settings file on this computer, outside every workspace.
export interface SettingsStore {
  readonly file: string;
  // The parsed document; null when there is none. A file that is not JSON gives undefined.
  read(): Promise<unknown>;
  write(document: unknown): Promise<void>;
}

// What a folder the person names holds.
export interface FolderProbe {
  isFolder(path: string): Promise<boolean>;
  // The ids of the accelerator packs directly inside it.
  packsIn(path: string): Promise<readonly string[]>;
  isInsideGitRepository(path: string): Promise<boolean>;
}
