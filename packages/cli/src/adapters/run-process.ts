import { childEnvironment } from "./child-environment";

// Runs another program (git, a media tool, a new binary) to its end and answers all it wrote.
// Always an argument list, never a shell, and never an instance credential in its environment
// (spec 012, step 3). A program that streams, or is killed on time, is started by its own adapter.

interface ProcessOptions {
  readonly cwd?: string;
  // Added to what the program inherits.
  readonly env?: Readonly<Record<string, string>>;
  // What it reads from its standard input; nothing without it.
  readonly input?: string | Uint8Array;
  readonly signal?: AbortSignal;
}

export interface ProcessResult<Output = string> {
  readonly exitCode: number;
  readonly stdout: Output;
  readonly stderr: string;
}

export async function runForBytes(
  command: readonly string[],
  { cwd, env, input, signal }: ProcessOptions = {},
): Promise<ProcessResult<Uint8Array>> {
  const child = Bun.spawn([...command], {
    ...(cwd === undefined ? {} : { cwd }),
    ...(signal === undefined ? {} : { signal }),
    stdin: input === undefined ? "ignore" : new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
    windowsHide: true,
    env: childEnvironment(env),
  });
  // Read together, so neither pipe fills up and blocks the program.
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).bytes(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stdout, stderr };
}

export async function runProcess(
  command: readonly string[],
  options: ProcessOptions = {},
): Promise<ProcessResult> {
  const result = await runForBytes(command, options);
  return { ...result, stdout: new TextDecoder().decode(result.stdout) };
}
