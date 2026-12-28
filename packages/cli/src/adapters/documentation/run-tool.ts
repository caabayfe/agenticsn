import { type ProcessResult, runForBytes } from "../run-process";

// Runs an external media program (ffmpeg, piper, say) with an argument list, never a shell.
export const runTool = (
  command: readonly string[],
  signal: AbortSignal,
  input?: Uint8Array,
): Promise<ProcessResult<Uint8Array>> =>
  runForBytes(command, { signal, ...(input === undefined ? {} : { input }) });

export async function toolAvailable(command: readonly string[]): Promise<boolean> {
  try {
    return (await runTool(command, new AbortController().signal)).exitCode === 0;
  } catch {
    return false;
  }
}

export class MediaToolFailedError extends Error {
  constructor(tool: string, stderr: string) {
    super(`${tool} failed: ${stderr.trim().split("\n").slice(-3).join(" ")}`);
  }
}
