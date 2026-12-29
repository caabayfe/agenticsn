// The local console put together (ADR-0071): the registry behind its guard, the page, and a
// server only this computer can reach. Part of the composition root: main.ts hands it the
// context it built.
import { randomBytes, randomUUID } from "node:crypto";
import { SnagenticError } from "@snagentic/core";
import { loadConsoleAssets } from "./adapters/console/console-assets";
import { listenLoopback } from "./adapters/console/loopback-server";
import { openBrowser } from "./adapters/console/open-browser";
import type { ConsoleSettings } from "./cli/console-command";
import { createConsole } from "./console/console-handler";
import { control, isControl, pageAddress } from "./console/control";
import type { Notice } from "./console/notices";
import {
  type Beginning,
  BROWSER_DID_NOT_OPEN,
  type ConsoleClient,
  type ConsoleRecords,
  claimConsole,
} from "./console/open-console";
import type { UseCase, UseCaseContext } from "./registry/use-case";
import { workspaceIfAny } from "./registry/workspace-root";

interface ConsoleHost {
  readonly version: string;
  // Aborted on Ctrl-C: the console stops, and what it was running is cancelled first.
  readonly signal: AbortSignal;
  readonly say: (text: string) => void;
  readonly records: ConsoleRecords;
  readonly client: ConsoleClient;
  readonly open?: (url: string) => Promise<boolean>;
  readonly notify?: (notice: Notice) => void;
  // The terminal that started this console in the background, told once how it began (ADR-0090).
  readonly launcher?: ((said: Beginning) => void) | null;
  // How often it looks whether anyone still uses it.
  readonly lookEveryMs?: number;
}

// A console in the background that nobody has used for this long, and that runs nothing, stops.
const UNUSED_MS = 12 * 60 * 60_000;

const aborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve();
    signal.addEventListener("abort", () => resolve(), { once: true });
  });

const failure = (error: unknown): Beginning =>
  error instanceof SnagenticError
    ? {
        kind: "failed",
        code: error.code,
        category: error.category,
        message: error.message,
        hint: error.hint,
      }
    : { kind: "silent" };

const greeting = (url: string, workspace: string | null): string =>
  `snagentic console: ${url}\n${
    workspace === null
      ? "  no workspace in this folder: the page lists your instances\n"
      : `  workspace: ${workspace}\n`
  }  only this computer can open it; the address works until the console stops (Ctrl-C)\n`;

export async function serveConsole(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  settings: Pick<ConsoleSettings, "port" | "open">,
  host: ConsoleHost,
): Promise<void> {
  try {
    await serve(useCases, context, settings, host);
  } catch (error) {
    host.launcher?.(failure(error));
    throw error;
  }
}

async function serve(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  settings: Pick<ConsoleSettings, "port" | "open">,
  host: ConsoleHost,
): Promise<void> {
  // It serves the workspace it is started in. Started outside one, its page lists the person's
  // instances, and connects a new one (ADR-0071, phase 2). A workspace that cannot be read
  // still stops it here, in the terminal.
  const workspace = await workspaceIfAny(context);
  const assets = await loadConsoleAssets();
  // Made at each start and kept in memory only: it reaches the browser in the address it
  // opens, and is then a cookie the page's scripts cannot read.
  const token = randomBytes(32).toString("base64url");
  const server = listenLoopback(settings.port);
  const access = { host: server.host, token };
  const record = { host: server.host, key: randomBytes(32).toString("base64url") };
  const { version, notify } = host;
  const made = createConsole(useCases, context, {
    access,
    assets,
    version,
    newId: () => randomUUID(),
    ...(notify === undefined ? {} : { notify }),
  });
  const ending = new AbortController();
  const open = (at: string | null) =>
    (host.open ?? openBrowser)(pageAddress(access, at, made.working()));
  let used = context.clock().getTime();
  server.handle((request) => {
    used = context.clock().getTime();
    return isControl(request)
      ? control(request, {
          record,
          version,
          working: made.working,
          open,
          stop: () => ending.abort(),
        })
      : made.handle(request);
  });
  const looking = setInterval(() => {
    const unused = context.clock().getTime() - used > UNUSED_MS;
    if (host.launcher && unused && made.working().length === 0) ending.abort();
  }, host.lookEveryMs ?? 60_000);
  try {
    await claimConsole(record, host);
    const url = pageAddress(access, null, []);
    if (!host.launcher) host.say(greeting(url, workspace));
    const opened = settings.open && (await (host.open ?? openBrowser)(url));
    if (host.launcher) host.launcher({ kind: "started", url, opened });
    else if (settings.open && !opened) host.say(BROWSER_DID_NOT_OPEN);
    await aborted(AbortSignal.any([host.signal, ending.signal]));
  } finally {
    clearInterval(looking);
    await made.stop();
    await server.stop();
    await host.records.drop(record);
  }
}
