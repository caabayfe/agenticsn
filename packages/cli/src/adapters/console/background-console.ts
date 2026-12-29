import { ERROR_CATEGORIES } from "@snagentic/core";
import { z } from "zod";
import type { Beginning } from "../../console/open-console";
import { ownEnvironment } from "../child-environment";

declare const SNAGENTIC_EMBEDDED_FLUENT: boolean | undefined;

const Said = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("started"), url: z.string(), opened: z.boolean() }),
  z.object({
    kind: z.literal("failed"),
    code: z.string(),
    category: z.enum(ERROR_CATEGORIES),
    message: z.string(),
    hint: z.string(),
  }),
]);

// snagentic again, with what the person asked and `--foreground`: that console is the process.
export const ownCommand = (args: readonly string[]): string[] => [
  process.execPath,
  // The release binary is one program; from source, Bun runs the entry point.
  ...(typeof SNAGENTIC_EMBEDDED_FLUENT === "undefined" ? [Bun.main] : []),
  ...args,
  "--foreground",
];

// Starts the console as a process of its own (ADR-0090): in its own session, so closing the
// terminal does not end it, and tied to this one by nothing once it has said how it began.
export function startInBackground(command: readonly string[]): Promise<Beginning> {
  return new Promise((resolve) => {
    const child = Bun.spawn([...command], {
      detached: true,
      windowsHide: true,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
      env: ownEnvironment(),
      ipc(raw) {
        const said = Said.safeParse(raw);
        child.disconnect();
        child.unref();
        resolve(said.success ? said.data : { kind: "silent" });
      },
    });
    void child.exited.then(() => resolve({ kind: "silent" }));
  });
}

// Told by the console to the terminal that started it. Null when none did: it says what it has
// to say on its own terminal.
export function launcherOf(
  send: ((message: unknown) => unknown) | undefined = process.send?.bind(process),
): ((said: Beginning) => void) | null {
  return send === undefined ? null : (said) => void send(said);
}
