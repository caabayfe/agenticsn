import { z } from "zod";
import { type ConsoleAccess, sameToken } from "./guard";
import type { WorkingRun } from "./runs";

// What another `snagentic ui` on this computer may ask of the console that runs (ADR-0090): who
// it is and what it does, to open its page, and to stop. Its key is not the page's token: whoever
// holds the key learns no more than this, and never receives the page's address.

export const KEY_HEADER = "x-snagentic-key";
export const CONTROL_PATH = "/control";

// How another `snagentic ui` finds the console: kept in the person's own folder while it runs.
export interface ConsoleRecord {
  // 127.0.0.1:<port>.
  readonly host: string;
  readonly key: string;
}

export const Standing = z.object({
  version: z.string(),
  // What it runs now, in the commands' own words.
  working: z.array(z.string()),
});
export type Standing = z.infer<typeof Standing>;

const OpenBody = z.object({ workspace: z.string().min(1).nullable() });
export const Opened = z.object({ opened: z.boolean() });

interface ControlOptions {
  readonly record: ConsoleRecord;
  readonly version: string;
  readonly working: () => readonly WorkingRun[];
  // Opens the page in the person's browser; false when no browser opened.
  readonly open: (workspace: string | null) => Promise<boolean>;
  readonly stop: () => void;
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

// A page in a browser cannot send this header to another origin without being allowed to, and
// nothing here allows it; a name that resolves to this machine fails on Host.
const allowed = (request: Request, { host, key }: ConsoleRecord): boolean =>
  request.headers.get("host") === host &&
  request.headers.get("origin") === null &&
  sameToken(request.headers.get(KEY_HEADER) ?? "", key);

export const isControl = (request: Request): boolean =>
  new URL(request.url).pathname.startsWith(CONTROL_PATH);

export async function control(request: Request, options: ControlOptions): Promise<Response> {
  if (!allowed(request, options.record)) return new Response("refused", { status: 403 });
  switch (`${request.method} ${new URL(request.url).pathname}`) {
    case `GET ${CONTROL_PATH}`: {
      const working = options.working().map((run) => run.summary);
      return reply({ version: options.version, working } satisfies Standing);
    }
    case `POST ${CONTROL_PATH}/open`: {
      const body = OpenBody.safeParse(await request.json().catch(() => null));
      if (!body.success) return new Response(null, { status: 400 });
      return reply({ opened: await options.open(body.data.workspace) });
    }
    case `POST ${CONTROL_PATH}/stop`:
      options.stop();
      return new Response(null, { status: 202 });
    default:
      return new Response(null, { status: 404 });
  }
}

// The address that opens the page: with its token, on the workspace asked for, and on the run
// that changes something there while one goes on, so the person finds it again (ADR-0079).
export function pageAddress(
  { host, token }: ConsoleAccess,
  workspace: string | null,
  working: readonly WorkingRun[],
): string {
  const run = working.findLast(
    (one) => one.changes && one.workspace !== null && [null, one.workspace].includes(workspace),
  );
  const at = workspace ?? run?.workspace ?? null;
  const place = at === null ? "" : `#workspace=${encodeURIComponent(at)}`;
  const followed = run === undefined ? "" : `&run=${encodeURIComponent(run.id)}`;
  return `http://${host}/?token=${token}${place}${followed}`;
}
