import { chmod, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { MadeShortcut } from "../../console/open-console";
import { replaceFile } from "../fs/replace-file";
import { runProcess } from "../run-process";

// A shortcut on the person's desktop that opens the console (ADR-0071, phase 2; ADR-0090), so
// the terminal is needed once. It names this snagentic by its whole path: a program opened from
// the desktop does not have the terminal's PATH. Made again, it replaces the one before.

const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

// The file of a desktop that opens text files as programs: macOS and Linux.
export function shortcutFile(
  platform: string,
  program: string,
): { readonly name: string; readonly text: string } {
  if (platform === "darwin") {
    return { name: "snagentic.command", text: `#!/bin/sh\nexec ${quoted(program)} ui\n` };
  }
  const name = program.replaceAll(/[\\"`$]/g, "\\$&").replaceAll("%", "%%");
  return {
    name: "snagentic.desktop",
    text:
      "[Desktop Entry]\nType=Application\nName=snagentic\n" +
      `Comment=Open snagentic's console\nExec="${name}" ui\nTerminal=false\n`,
  };
}

// Windows says where the desktop is: a company often keeps it in OneDrive.
const WINDOWS = `
$ErrorActionPreference = "Stop"
$file = Join-Path ([Environment]::GetFolderPath("Desktop")) "snagentic.lnk"
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($file)
$link.TargetPath = $env:SNAGENTIC_PROGRAM
$link.Arguments = "ui"
$link.WindowStyle = 7
$link.Description = "Open snagentic's console"
$link.Save()
[Console]::Out.Write($file)
`;

async function onWindows(program: string): Promise<string | null> {
  const made = await runProcess(
    ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", WINDOWS],
    { env: { SNAGENTIC_PROGRAM: program } },
  );
  return made.exitCode === 0 ? made.stdout : null;
}

export async function makeShortcut(
  program: string,
  home: string,
  platform: string = process.platform,
): Promise<MadeShortcut> {
  try {
    if (platform === "win32") return { file: await onWindows(program) };
    const { name, text } = shortcutFile(platform, program);
    const file = join(home, "Desktop", name);
    await mkdir(join(home, "Desktop"), { recursive: true });
    await replaceFile(file, text);
    await chmod(file, 0o755);
    return { file };
  } catch {
    return { file: null };
  }
}
