import { type Command, InvalidArgumentError, Option } from "commander";
import { z } from "zod";

export interface ConsoleSettings {
  // 0: any free port.
  readonly port: number;
  // Open the address in the browser; otherwise only print it.
  readonly open: boolean;
}

const Settings = z.object({ port: z.number(), open: z.boolean() });

function port(value: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new InvalidArgumentError("a port is a whole number from 0 to 65535");
  }
  return parsed;
}

// The local console (ADR-0071): like mcp, an interface over the registry and not a use case.
// It has no option for the address it listens on: 127.0.0.1 only.
export function addConsoleCommand(
  program: Command,
  serve: (settings: ConsoleSettings) => Promise<void>,
): void {
  program
    .command("ui")
    .helpGroup("Get started:")
    .summary("Open the console in your browser")
    .description(
      "Serve snagentic's console on this computer and open it in the browser. The page runs " +
        "snagentic's commands for you: it lists your instances, connects a new one, and shows " +
        "an accelerator's modules on an instance, the install plan, its approval and its run. " +
        "Started in a workspace, it opens in that one; started anywhere else, on the list of " +
        "your instances. Only this computer can reach it. Ctrl-C stops it.",
    )
    .addOption(
      new Option("--port <port>", "port to listen on").argParser(port).default(0, "any free port"),
    )
    .option("--no-open", "print the address without opening the browser")
    .action((args) => serve(Settings.parse(args)));
}
