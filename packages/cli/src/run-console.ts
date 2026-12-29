// `snagentic ui` put together (ADR-0090): serves the console in this process, or has one that
// goes on in the background opened, started or stopped. Part of the composition root.
import { launcherOf, ownCommand, startInBackground } from "./adapters/console/background-console";
import { consoleClient } from "./adapters/console/console-client";
import { consoleRecords } from "./adapters/console/console-records";
import { makeShortcut } from "./adapters/console/shortcut";
import { notify } from "./adapters/host/notify";
import type { ConsoleSettings } from "./cli/console-command";
import { openConsole, shortcutMade, stopConsole } from "./console/open-console";
import type { UseCase, UseCaseContext } from "./registry/use-case";
import { workspaceIfAny } from "./registry/workspace-root";
import { serveConsole } from "./serve-console";

interface Program {
  readonly version: string;
  readonly cancellation: AbortController;
  readonly settingsFile: string;
  // What the person typed, to start the same again in the background.
  readonly args: readonly string[];
}

export async function runConsole(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  asked: ConsoleSettings,
  { version, cancellation, settingsFile, args }: Program,
): Promise<void> {
  const say = (text: string) => void process.stdout.write(text);
  const shared = { version, say, records: consoleRecords(settingsFile), client: consoleClient };
  if (asked.shortcut) {
    return shortcutMade(await makeShortcut(process.execPath, context.host.home), say);
  }
  if (asked.foreground) {
    // Asked to end by the system, or by its terminal closing: what it runs ends cleanly first.
    for (const ends of ["SIGTERM", "SIGHUP"] as const) {
      process.on(ends, () => cancellation.abort());
    }
    const { signal } = cancellation;
    const host = { ...shared, signal, notify, launcher: launcherOf() };
    return serveConsole(useCases, context, asked, host);
  }
  const ports = {
    ...shared,
    start: () => startInBackground(ownCommand(args)),
    sleep: (milliseconds: number) => Bun.sleep(milliseconds),
  };
  if (asked.stop) return stopConsole(ports);
  return openConsole(asked.open, await workspaceIfAny(context), ports);
}
