// The local console put together (ADR-0071): the registry behind its guard, the page, and a
// server only this computer can reach. Part of the composition root: main.ts hands it the
// context it built.
import { randomBytes, randomUUID } from "node:crypto";
import { loadConsoleAssets } from "./adapters/console/console-assets";
import { listenLoopback } from "./adapters/console/loopback-server";
import { openBrowser } from "./adapters/console/open-browser";
import type { ConsoleSettings } from "./cli/console-command";
import { createConsole } from "./console/console-handler";
import type { UseCase, UseCaseContext } from "./registry/use-case";
import { workspaceIfAny } from "./registry/workspace-root";

export interface ConsoleHost {
  readonly version: string;
  // Aborted on Ctrl-C: the console stops, and what it was running is cancelled first.
  readonly signal: AbortSignal;
  readonly say: (text: string) => void;
  readonly open?: (url: string) => Promise<boolean>;
}

const aborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

export async function serveConsole(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  settings: ConsoleSettings,
  host: ConsoleHost,
): Promise<void> {
  // It serves the workspace it is started in. Started outside one, its page connects an
  // instance, which makes the workspace (ADR-0071, phase 2). A workspace that cannot be read
  // still stops it here, in the terminal.
  const workspace = await workspaceIfAny(context);
  const assets = await loadConsoleAssets();
  // Made at each start and kept in memory only: it reaches the browser in the address it
  // opens, and is then a cookie the page's scripts cannot read.
  const token = randomBytes(32).toString("base64url");
  const server = listenLoopback(settings.port);
  const made = createConsole(useCases, context, {
    access: { host: server.host, token },
    assets,
    version: host.version,
    newId: () => randomUUID(),
  });
  server.handle(made.handle);
  try {
    const url = `http://${server.host}/?token=${token}`;
    host.say(
      `snagentic console: ${url}\n` +
        (workspace === null
          ? "  no workspace in this folder: connect an instance from the page to make one\n"
          : `  workspace: ${workspace}\n`) +
        "  only this computer can open it; the address works until the console stops (Ctrl-C)\n",
    );
    if (settings.open && !(await (host.open ?? openBrowser)(url))) {
      host.say("  the browser did not open: open the address above yourself\n");
    }
    await aborted(host.signal);
  } finally {
    await made.stop();
    await server.stop();
  }
}
