import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, posix, win32 } from "node:path";
import type { SettingsStore } from "@snagentic/core";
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

  // Written beside it and moved over it, so a stop half way never leaves half a file.
  async write(document: unknown): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const next = `${this.file}.${process.pid}.next`;
    await writeFile(next, `${JSON.stringify(document, null, 2)}\n`);
    await rename(next, this.file);
  }
}
