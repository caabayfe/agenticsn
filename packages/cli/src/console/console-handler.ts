import { z } from "zod";
import { developmentInstances, inputFor } from "../registry/development-instances";
import { qualifiedName, type UseCase, type UseCaseContext } from "../registry/use-case";
import { isInternal } from "../registry/use-case-help";
import { inWorkspace, workspaceIfAny } from "../registry/workspace-root";
import { type ConsoleAccess, guard } from "./guard";
import type { Notice } from "./notices";
import { type AskedOfRun, createRuns, type RunEvent, type Runs, type WorkingRun } from "./runs";

// The local console's server side (ADR-0071, decision 2): the registry and nothing else. It lists
// the use cases, runs one and lets a page follow the run. It knows no use case by name, so every
// guarantee of executeUseCase holds unchanged. A request may name the workspace it is about, as
// --workspace does on the command line; otherwise it is the one the console was started in, if
// any. Built on Request and Response only: the adapter that listens is the composition root's.

interface ConsoleOptions {
  readonly access: ConsoleAccess;
  // The page's files, by name: index.html and what it loads.
  readonly assets: Readonly<Record<string, string>>;
  readonly version: string;
  readonly newId: () => string;
  readonly notify?: (notice: Notice) => void;
}

const TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  svg: "image/svg+xml",
};

// The page loads only its own files, talks only to this server and can be framed by nothing.
const CLOSED = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
    "img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
} as const;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CLOSED, "content-type": "application/json" },
  });

const empty = (status: 204 | 400 | 404 | 409) => new Response(null, { status, headers: CLOSED });

// What a page needs to offer a use case and build its form.
const described = (useCase: UseCase, input: z.ZodObject) => ({
  name: qualifiedName(useCase),
  summary: useCase.help?.summary ?? useCase.description,
  section: useCase.help?.section ?? null,
  details: useCase.help?.details ?? useCase.description,
  effects: useCase.help?.effects ?? null,
  arguments: useCase.arguments ?? [],
  flags: {
    readOnly: useCase.flags.readOnly,
    destructive: useCase.flags.destructive,
    requiresDevelopmentInstance: useCase.flags.requiresDevelopmentInstance,
  },
  input: z.toJSONSchema(input, { io: "input" }),
});

// ADR-0012 layer 3, as for MCP tools: a use case that changes an instance is offered only where
// the workspace has a development instance, and its input can name only those.
function offeredNow(useCases: readonly UseCase[], development: readonly string[]) {
  return useCases.flatMap((useCase) => {
    const input = inputFor(useCase, development);
    return input === null ? [] : [{ useCase, input }];
  });
}

function asset(assets: ConsoleOptions["assets"], path: string): Response {
  const name = path === "/" ? "index.html" : path.slice(1);
  const body = Object.hasOwn(assets, name) ? assets[name] : undefined;
  if (body === undefined) return empty(404);
  const type = TYPES[name.slice(name.lastIndexOf(".") + 1)] ?? "application/octet-stream";
  return new Response(body, { headers: { ...CLOSED, "content-type": type } });
}

const frame = (index: number, event: RunEvent) =>
  `id: ${index}\ndata: ${JSON.stringify(event)}\n\n`;

// What the run was asked, before its events: an event of another name and without a number, so a
// page that reconnects still goes on from the last event it saw.
const askedFrame = (asked: AskedOfRun) => `event: asked\ndata: ${JSON.stringify(asked)}\n\n`;

// A run's events as a stream the page's EventSource reads, from the one after `seen`.
function eventStream(
  events: AsyncGenerator<RunEvent>,
  first: number,
  asked: AskedOfRun | null,
): Response {
  const encoder = new TextEncoder();
  let index = first;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      if (first === 0 && asked !== null) controller.enqueue(encoder.encode(askedFrame(asked)));
    },
    async pull(controller) {
      const next = await events.next();
      if (next.done === true) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(frame(index, next.value)));
      index += 1;
    },
    cancel() {
      // The page went away: stop following. The run goes on, and a page can follow it again.
      void events.return(undefined);
    },
  });
  return new Response(body, { headers: { ...CLOSED, "content-type": "text/event-stream" } });
}

const StartBody = z.object({
  useCase: z.string(),
  input: z.record(z.string(), z.unknown()).default({}),
  workspace: z.string().min(1).optional(),
});
const SecretBody = z.object({ secret: z.string().min(1) });

async function bodyOf<T>(request: Request, schema: z.ZodType<T>): Promise<T | null> {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

// The workspace a folder is in, as the page shows it; null where there is none, or none this
// snagentic reads: what is then run there says why.
const servedBy = (context: UseCaseContext): Promise<string | null> =>
  workspaceIfAny(context).catch(() => null);

function follow(request: Request, runs: Runs, id: string): Response {
  const seen = Number(request.headers.get("last-event-id") ?? "-1");
  const first = Number.isInteger(seen) && seen >= 0 ? seen + 1 : 0;
  const events = runs.follow(id, first);
  return events === null ? empty(404) : eventStream(events, first, runs.asked(id));
}

async function answer(request: Request, runs: Runs, id: string): Promise<Response> {
  const body = await bodyOf(request, SecretBody);
  if (body === null) return empty(400);
  return empty(runs.answer(id, body.secret) ? 204 : 409);
}

const RUN = /^\/api\/runs\/([^/]+)\/(events|secret|cancel)$/;

function runRoute(request: Request, runs: Runs, path: string): Promise<Response> | Response {
  const [, id = "", action] = RUN.exec(path) ?? [];
  const route = `${request.method} ${action}`;
  if (route === "GET events") return follow(request, runs, id);
  if (route === "POST secret") return answer(request, runs, id);
  if (route === "POST cancel") return empty(runs.cancel(id) ? 204 : 404);
  return empty(404);
}

export interface Console {
  handle(request: Request): Promise<Response>;
  // What it is running now.
  working(): readonly WorkingRun[];
  // Cancels what is running and waits for it: the console is stopping.
  stop(): Promise<void>;
}

export function createConsole(
  useCases: readonly UseCase[],
  context: UseCaseContext,
  options: ConsoleOptions,
): Console {
  const forPeople = useCases.filter((u) => u.cli !== false && !isInternal(u.help));
  const { newId, notify } = options;
  const runs = createRuns(forPeople, context, {
    newId,
    ...(notify === undefined ? {} : { notify }),
  });
  const contextOf = (workspace: string | null | undefined): UseCaseContext =>
    workspace === null || workspace === undefined ? context : inWorkspace(context, workspace);
  // Read at each request: an instance added while the console runs is offered at once.
  const offered = async (inContext: UseCaseContext) =>
    offeredNow(forPeople, await developmentInstances(inContext));
  const catalog = async (inContext: UseCaseContext): Promise<Response> => {
    const list = (await offered(inContext)).map(({ useCase, input }) => described(useCase, input));
    const workspace = await servedBy(inContext);
    return json({ version: options.version, workspace, useCases: list });
  };
  const start = async (request: Request): Promise<Response> => {
    const body = await bodyOf(request, StartBody);
    if (body === null) return empty(400);
    const inContext = contextOf(body.workspace);
    const names = (await offered(inContext)).map(({ useCase }) => qualifiedName(useCase));
    const id = names.includes(body.useCase)
      ? runs.start(body.useCase, body.input, inContext, await servedBy(inContext))
      : null;
    return id === null ? empty(404) : json({ id }, 201);
  };
  const routes = async (request: Request, url: URL): Promise<Response> => {
    const path = url.pathname;
    const route = `${request.method} ${path}`;
    if (route === "GET /api/use-cases")
      return catalog(contextOf(url.searchParams.get("workspace")));
    if (route === "POST /api/runs") return start(request);
    if (path.startsWith("/api/")) return runRoute(request, runs, path);
    return request.method === "GET" ? asset(options.assets, path) : empty(404);
  };
  return {
    async handle(request) {
      const checked = guard(request, options.access);
      if (checked.kind !== "allowed") return checked.response;
      return routes(request, new URL(request.url));
    },
    working: () => runs.working(),
    stop: () => runs.stop(),
  };
}
