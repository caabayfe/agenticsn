import { childEnvironment } from "../child-environment";

// Opens an address in the person's browser. The console prints its address as well, so a
// browser that does not open costs nothing.

export function browserCommand(platform: string, url: string): string[] {
  if (platform === "darwin") return ["open", url];
  // Not `cmd /c start`: cmd would read the address's own characters as its syntax.
  if (platform === "win32") return ["rundll32", "url.dll,FileProtocolHandler", url];
  return ["xdg-open", url];
}

// The opener, and the browser it starts, get no instance credential (spec 012, step 3).
export const runOpener = (command: string[]): Promise<number> =>
  Bun.spawn(command, {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
    env: childEnvironment(),
  }).exited;

export async function openBrowser(
  url: string,
  platform: string = process.platform,
  spawn: (command: string[]) => Promise<number> = runOpener,
): Promise<boolean> {
  try {
    return (await spawn(browserCommand(platform, url))) === 0;
  } catch {
    return false;
  }
}
