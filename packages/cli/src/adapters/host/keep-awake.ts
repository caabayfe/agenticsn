import type { KeepAwake } from "../../registry/use-case";
import { childEnvironment } from "../child-environment";

// Keeps this computer awake while a long run goes on (ADR-0079), with the system's own command.
// It ends with snagentic, however snagentic ends: the command waits for this process.

export function awakeCommand(platform: string, pid: number): string[] | null {
  // -i: no sleep while idle, on battery too; -s: none at all on mains power.
  if (platform === "darwin") return ["caffeinate", "-i", "-s", "-w", String(pid)];
  if (platform === "linux") {
    return [
      "systemd-inhibit",
      "--what=idle:sleep",
      "--who=snagentic",
      "--why=An install is running",
      "tail",
      `--pid=${pid}`,
      "-f",
      "/dev/null",
    ];
  }
  return null;
}

const spawnQuietly = (command: string[]): { kill(): void } =>
  Bun.spawn(command, {
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
    windowsHide: true,
    env: childEnvironment(),
  });

const NOT_HELD = { held: false, release: () => {} } as const;

export const keepAwakeWith =
  (
    platform: string,
    spawn: (command: string[]) => { kill(): void } = spawnQuietly,
    pid: number = process.pid,
  ): KeepAwake =>
  () => {
    const command = awakeCommand(platform, pid);
    if (command === null) return NOT_HELD;
    try {
      const held = spawn(command);
      return { held: true, release: () => held.kill() };
    } catch {
      return NOT_HELD;
    }
  };

export const keepAwake: KeepAwake = keepAwakeWith(process.platform);
