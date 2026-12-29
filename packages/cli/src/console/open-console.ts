import { type ErrorCategory, SnagenticError } from "@snagentic/core";
import type { ConsoleRecord, Standing } from "./control";

// `snagentic ui` (ADR-0090): there is one console per person. It opens the one that runs, or
// starts one that goes on when this terminal closes, and `--stop` ends it.

// Where the running console is written down, for the person's other terminals.
export interface ConsoleRecords {
  read(): Promise<ConsoleRecord | null>;
  // False when another console is written down already.
  claim(record: ConsoleRecord): Promise<boolean>;
  // Only this console's own; another that took its place stays.
  drop(record: ConsoleRecord): Promise<void>;
}

// Asks the running console. Null, or false, when nothing there answers to the key.
export interface ConsoleClient {
  standing(record: ConsoleRecord): Promise<Standing | null>;
  open(record: ConsoleRecord, workspace: string | null): Promise<boolean>;
  stop(record: ConsoleRecord): Promise<void>;
}

// What a console started in the background says of itself, once.
export type Beginning =
  | { readonly kind: "started"; readonly url: string; readonly opened: boolean }
  | {
      readonly kind: "failed";
      readonly code: string;
      readonly category: ErrorCategory;
      readonly message: string;
      readonly hint: string;
    }
  // It ended without a word.
  | { readonly kind: "silent" };

export interface OpenConsolePorts {
  readonly version: string;
  readonly records: ConsoleRecords;
  readonly client: ConsoleClient;
  readonly start: () => Promise<Beginning>;
  readonly say: (text: string) => void;
  readonly sleep: (milliseconds: number) => Promise<void>;
}

const RUNNING = "console-running";

class ConsoleRunningError extends SnagenticError {
  constructor() {
    super(
      RUNNING,
      "precondition",
      "snagentic's console already runs on this computer",
      "snagentic ui opens it; snagentic ui --stop stops it",
    );
  }
}

class ConsoleNotStartedError extends SnagenticError {
  constructor(said: { code: string; category: ErrorCategory; message: string; hint: string }) {
    super(said.code, said.category, said.message, said.hint);
  }
}

const silent = () =>
  new ConsoleNotStartedError({
    code: "console-not-started",
    category: "precondition",
    message: "the console did not start",
    hint: "run snagentic ui --foreground: it stays in this terminal and says why",
  });

// Where the shortcut is; null when it could not be made.
export interface MadeShortcut {
  readonly file: string | null;
}

class ShortcutNotMadeError extends SnagenticError {
  constructor() {
    super(
      "shortcut-not-made",
      "precondition",
      "the shortcut could not be put on your desktop",
      "let your terminal write to the desktop's folder, or open the console with snagentic ui",
    );
  }
}

export function shortcutMade({ file }: MadeShortcut, say: (text: string) => void): void {
  if (file === null) throw new ShortcutNotMadeError();
  say(`shortcut made: ${file}\n  double-click it to open snagentic's console\n`);
}

interface Found {
  readonly record: ConsoleRecord;
  readonly standing: Standing;
}

// The console that runs. One written down that no longer answers (the computer was restarted)
// is forgotten.
async function running({ records, client }: Pick<OpenConsolePorts, "records" | "client">) {
  const record = await records.read();
  if (record === null) return null;
  const standing = await client.standing(record);
  if (standing !== null) return { record, standing };
  await records.drop(record);
  return null;
}

// Writes this console down as the person's one, unless another runs.
export async function claimConsole(
  record: ConsoleRecord,
  ports: Pick<OpenConsolePorts, "records" | "client">,
): Promise<void> {
  if (await ports.records.claim(record)) return;
  if ((await running(ports)) !== null || !(await ports.records.claim(record))) {
    throw new ConsoleRunningError();
  }
}

const KEEPS =
  "  it goes on when you close the page or this terminal; snagentic ui --stop stops it\n";
export const BROWSER_DID_NOT_OPEN = "  the browser did not open: open the address above yourself\n";
const list = (working: readonly string[]) => working.map((one) => `“${one}”`).join(", ");

const ENDING = "snagentic's console stops once its current step ends\n";
const POLL_MS = 250;
// A run told to stop ends its current step first.
const STOPS_WITHIN_MS = 60_000;

// Stops it and waits until it is gone. False when what it runs takes longer to end.
async function stopped({ record }: Found, ports: OpenConsolePorts): Promise<boolean> {
  await ports.client.stop(record);
  for (let waited = 0; waited < STOPS_WITHIN_MS; waited += POLL_MS) {
    if ((await ports.client.standing(record)) === null) {
      await ports.records.drop(record);
      return true;
    }
    await ports.sleep(POLL_MS);
  }
  return false;
}

export async function stopConsole(ports: OpenConsolePorts): Promise<void> {
  const found = await running(ports);
  if (found === null) return ports.say("snagentic's console is not running\n");
  const { working } = found.standing;
  const left = working.length === 0 ? "" : `  it was running ${list(working)}: start it again\n`;
  const gone = await stopped(found, ports);
  ports.say(gone ? `snagentic's console has stopped\n${left}` : ENDING);
}

async function show(found: Found, workspace: string | null, ports: OpenConsolePorts) {
  const { working } = found.standing;
  const doing = working.length === 0 ? "" : `  it is running ${list(working)}\n`;
  ports.say(`snagentic's console already runs; opening its page\n${doing}`);
  if (await ports.client.open(found.record, workspace)) return;
  ports.say(
    "  the browser did not open. For an address to open yourself:\n" +
      "  snagentic ui --stop, then snagentic ui --no-open\n",
  );
}

// A console of another version was left running over an upgrade: replaced, unless it is working.
const isOutdated = ({ standing }: Found, version: string) =>
  standing.version !== version && standing.working.length === 0;

export async function openConsole(
  open: boolean,
  workspace: string | null,
  ports: OpenConsolePorts,
): Promise<void> {
  const found = await running(ports);
  const replaced =
    found !== null && isOutdated(found, ports.version) && (await stopped(found, ports));
  if (found !== null && !replaced) {
    if (open) return show(found, workspace, ports);
    throw new ConsoleRunningError();
  }
  const said = await ports.start();
  if (said.kind === "started") {
    const where = said.opened ? "open in your browser" : said.url;
    const failed = open && !said.opened ? BROWSER_DID_NOT_OPEN : "";
    return ports.say(`snagentic console: ${where}\n${failed}${KEEPS}`);
  }
  if (said.kind === "silent") throw silent();
  // Two terminals at once: the other one's console won.
  const other = said.code === RUNNING && open ? await running(ports) : null;
  if (other === null) throw new ConsoleNotStartedError(said);
  return show(other, workspace, ports);
}
