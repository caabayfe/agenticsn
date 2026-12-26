import { posix, win32 } from "node:path";
import type { SettingsStore } from "@snagentic/core";
import { replaceFile } from "../fs/replace-file";
import { readStateText } from "../state/state-file";

// Where a person's settings are (ADR-0076): their own configuration folder, never a workspace.
// The path is for `platform`, joined with that platform's separator.
export function settingsFile(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  platform: string,
): string {
  const { join } = platform === "win32" ? win32 : posix;
  const folder =
    env["XDG_CONFIG_HOME"] ??
    (platform === "darwin"
      ? join(home, "Library", "Application Support")
      : platform === "win32"
        ? (env["APPDATA"] ?? join(home, "AppData", "Roaming"))
        : join(home, ".config"));
  return join(folder, "snagentic", "settings.json");
}

export class JsonSettingsStore implements SettingsStore {
  constructor(readonly file: string) {}

  async read(): Promise<unknown> {
    const text = await readStateText(this.file);
    if (text === null) return null;
    try {
      return JSON.parse(text);
    } catch {
      return undefined;
    }
  }

  async write(document: unknown): Promise<void> {
    await replaceFile(this.file, `${JSON.stringify(document, null, 2)}\n`);
  }
}
