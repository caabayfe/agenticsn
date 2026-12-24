import { describe, expect, it } from "bun:test";
import { dirname } from "node:path";
import { z } from "zod";
import { createConsole } from "../../src/console/console-handler";
import { cookieName } from "../../src/console/guard";
import { defineUseCase, type UseCase, type UseCaseContext } from "../../src/registry/use-case";
import { echoUseCase, FAKE_CONTEXT, progressUseCase } from "../support/fakes";
import { instanceWorkspace } from "../support/instance-workspace";

const HOST = "127.0.0.1:4170";
const TOKEN = "t".repeat(43);
const ASSETS = { "index.html": "<!doctype html><title>console</title>", "app.js": "// app" };

const secretUseCase = (): UseCase =>
  defineUseCase({
    group: "auth",
    name: "login",
    description: "Ask for a secret.",
    help: {
      summary: "Sign in",
      section: "Manage",
      details: "Ask for the password.",
      effects: "Writes the keychain.",
      examples: [],
    },
    input: z.object({ instance: z.string() }),
    output: z.object({ length: z.number() }),
    flags: {
      readOnly: false,
      destructive: false,
      requiresDevelopmentInstance: false,
      lock: "none",
    },
    mcp: false,
    arguments: ["instance"],
    async handle(input, context) {
      return { length: (await context.secrets.read(`password for ${input.instance}: `)).length };
    },
    render: (output) => `stored ${output.length} characters`,
    exitCode: () => 0,
  });

const internalUseCase = (): UseCase =>
  echoUseCase({
    name: "hook-check",
    help: { summary: "s", section: "Internal", details: "d", effects: "e", examples: [] },
  });

// A use case that changes an instance, as push does.
const writeUseCase = (): UseCase =>
  echoUseCase({
    name: "push-it",
    input: z.object({ instance: z.string(), message: z.string().default("pushed") }),
    flags: { readOnly: false, destructive: true, requiresDevelopmentInstance: true, lock: "none" },
  });

// Says where it ran: the workspace its context names and the packs it reads there.
const whereUseCase = (): UseCase =>
  echoUseCase({
    name: "where",
    handle: async (_input, context) => ({
      echoed: `${context.host.workspaceOverride} with ${(await context.packs.ids()).join()}`,
    }),
  });

// A workspace with a development instance, and a console started in the folder above it:
// outside any workspace.
async function startedOutside(...useCases: UseCase[]) {
  const workspace = await instanceWorkspace({});
  const context: UseCaseContext = {
    ...workspace.context,
    host: { ...workspace.context.host, cwd: dirname(workspace.root) },
    packsIn: (start) => ({ ...FAKE_CONTEXT.packs, ids: async () => [`the packs of ${start}`] }),
  };
  return { ...consoleIn(context, ...useCases), root: workspace.root };
}

const consoleOf = (...useCases: UseCase[]) => consoleIn(FAKE_CONTEXT, ...useCases);

function consoleIn(context: UseCaseContext, ...useCases: UseCase[]) {
  let next = 0;
  const { handle: handler, stop } = createConsole(useCases, context, {
    access: { host: HOST, token: TOKEN },
    assets: ASSETS,
    version: "2.36.0",
    newId: () => {
      next += 1;
      return `run-${next}`;
    },
  });
  const call = (
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) =>
    handler(
      new Request(`http://${HOST}${path}`, {
        method,
        headers: {
          host: HOST,
          cookie: `${cookieName(HOST)}=${TOKEN}`,
          ...(method === "GET"
            ? {}
            : { origin: `http://${HOST}`, "content-type": "application/json" }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  return { handler, call, stop };
}

// The list as the page reads it.
const Catalog = z.object({
  version: z.string(),
  workspace: z.string().nullable(),
  useCases: z.array(
    z.looseObject({
      name: z.string(),
      input: z.looseObject({ properties: z.record(z.string(), z.unknown()) }),
    }),
  ),
});

// A stream's events, as the page's EventSource would hand them over.
async function eventsOf(response: Response) {
  const text = await response.text();
  return text
    .split("\n\n")
    .filter((block) => block.trim() !== "" && !block.startsWith("event: asked"))
    .map((block) => {
      const id = /^id: (\d+)$/m.exec(block)?.[1];
      const data = /^data: (.*)$/m.exec(block)?.[1] ?? "null";
      return { id: Number(id), event: JSON.parse(data) };
    });
}

describe("the console's handler (ADR-0071)", () => {
  it("refuses whatever the guard refuses, before anything else", async () => {
    const { handler } = consoleOf(echoUseCase());
    const bare = await handler(
      new Request(`http://${HOST}/api/use-cases`, { headers: { host: HOST } }),
    );
    expect(bare.status).toBe(401);
    const elsewhere = await handler(
      new Request(`http://${HOST}/api/use-cases`, {
        headers: { host: "evil.example", cookie: `${cookieName(HOST)}=${TOKEN}` },
      }),
    );
    expect(elsewhere.status).toBe(403);
  });

  it("exchanges the token in the address for the cookie", async () => {
    const { handler } = consoleOf(echoUseCase());
    const first = await handler(
      new Request(`http://${HOST}/?token=${TOKEN}`, { headers: { host: HOST } }),
    );
    expect(first.status).toBe(303);
    expect(first.headers.get("set-cookie")).toContain(`${cookieName(HOST)}=${TOKEN}`);
  });

  it("serves the page and its files, closed to anything but itself", async () => {
    const { call } = consoleOf(echoUseCase());
    const page = await call("GET", "/");
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(await page.text()).toBe(ASSETS["index.html"]);
    const policy = page.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain("script-src 'self'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(page.headers.get("x-content-type-options")).toBe("nosniff");
    expect(page.headers.get("cache-control")).toBe("no-store");
    const script = await call("GET", "/app.js");
    expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
    expect((await call("GET", "/nope.js")).status).toBe(404);
    expect((await call("GET", "/../secret")).status).toBe(404);
  });

  it("lists every use case with its input as JSON Schema, and none that is internal", async () => {
    const { call } = consoleOf(echoUseCase(), secretUseCase(), internalUseCase());
    const response = await call("GET", "/api/use-cases");
    expect(response.headers.get("content-type")).toBe("application/json");
    const body = Catalog.parse(await response.json());
    expect(body.version).toBe("2.36.0");
    expect(body.useCases.map((u) => u.name)).toEqual(["echo-text", "auth login"]);
    expect(body.useCases[1]).toMatchObject({
      name: "auth login",
      summary: "Sign in",
      section: "Manage",
      details: "Ask for the password.",
      effects: "Writes the keychain.",
      arguments: ["instance"],
      flags: { readOnly: false, destructive: false, requiresDevelopmentInstance: false },
      input: {
        type: "object",
        properties: { instance: { type: "string" } },
        required: ["instance"],
      },
    });
    expect(body.useCases[0]?.input).toMatchObject({
      properties: { times: { type: "integer", default: 1 } },
    });
  });

  it("runs a use case and streams its progress, then its output", async () => {
    const { call } = consoleOf(progressUseCase());
    const started = await call("POST", "/api/runs", {
      useCase: "progress-steps",
      input: { message: "x" },
    });
    expect(started.status).toBe(201);
    expect(await started.json()).toEqual({ id: "run-1" });
    const stream = await call("GET", "/api/runs/run-1/events");
    expect(stream.headers.get("content-type")).toBe("text/event-stream");
    expect(await eventsOf(stream)).toEqual([
      { id: 0, event: { type: "progress", message: "reading catalog", completed: 1, total: 2 } },
      { id: 1, event: { type: "progress", message: "writing records", completed: 2, total: 2 } },
      {
        id: 2,
        event: { type: "result", output: { echoed: "done" }, text: "echo: done", exitCode: 0 },
      },
    ]);
  });

  it("says first what the run was asked, once, to a page that finds it again (ADR-0079)", async () => {
    const { call } = consoleOf(progressUseCase());
    const asked = { useCase: "progress-steps", input: { message: "x" } };
    await call("POST", "/api/runs", asked);
    const whole = await (await call("GET", "/api/runs/run-1/events")).text();
    expect(whole.split("\n\n")[0]).toBe(`event: asked\ndata: ${JSON.stringify(asked)}`);
    const seen = { "last-event-id": "1" };
    const rest = await (await call("GET", "/api/runs/run-1/events", undefined, seen)).text();
    expect(rest).not.toContain("event: asked");
  });

  it("gives a page that reconnects only the events after the last it saw", async () => {
    const { call } = consoleOf(progressUseCase());
    await call("POST", "/api/runs", { useCase: "progress-steps", input: { message: "x" } });
    await (await call("GET", "/api/runs/run-1/events")).text();
    const again = await call("GET", "/api/runs/run-1/events", undefined, { "last-event-id": "1" });
    expect((await eventsOf(again)).map((e) => e.id)).toEqual([2]);
  });

  it("gives an error its code and hint", async () => {
    const { call } = consoleOf(echoUseCase());
    await call("POST", "/api/runs", { useCase: "echo-text", input: { message: "stale" } });
    expect(await eventsOf(await call("GET", "/api/runs/run-1/events"))).toEqual([
      {
        id: 0,
        event: {
          type: "error",
          code: "stale-mirror",
          message: "mirror is stale",
          hint: "run: snagentic pull",
          exitCode: 3,
        },
      },
    ]);
  });

  it("passes a secret to the run that asked, and keeps it out of the events", async () => {
    const { call } = consoleOf(secretUseCase());
    await call("POST", "/api/runs", { useCase: "auth login", input: { instance: "dev" } });
    const stream = call("GET", "/api/runs/run-1/events");
    expect((await call("POST", "/api/runs/run-1/secret", { secret: "" })).status).toBe(400);
    // The run asks as soon as it starts; the answer may arrive before the page reads the ask.
    await Bun.sleep(0);
    expect(
      (await call("POST", "/api/runs/run-1/secret", { secret: "hunter2-secret" })).status,
    ).toBe(204);
    const text = await (await stream).text();
    expect(text).toContain('"type":"secret","prompt":"password for dev: "');
    expect(text).toContain('"output":{"length":14}');
    expect(text).not.toContain("hunter2");
    expect((await call("POST", "/api/runs/run-1/secret", { secret: "again" })).status).toBe(409);
  });

  it("cancels a run", async () => {
    const { call } = consoleOf(secretUseCase());
    await call("POST", "/api/runs", { useCase: "auth login", input: { instance: "dev" } });
    expect((await call("POST", "/api/runs/run-1/cancel")).status).toBe(204);
    const events = await eventsOf(await call("GET", "/api/runs/run-1/events"));
    expect(events.at(-1)?.event).toMatchObject({ type: "error", code: "cancelled" });
  });

  it("stops following when the page goes away, and the run goes on", async () => {
    const { call } = consoleOf(secretUseCase());
    await call("POST", "/api/runs", { useCase: "auth login", input: { instance: "dev" } });
    const stream = await call("GET", "/api/runs/run-1/events");
    const reader = stream.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain("event: asked");
    expect(new TextDecoder().decode((await reader?.read())?.value)).toContain('"type":"secret"');
    await reader?.cancel();
    expect((await call("POST", "/api/runs/run-1/secret", { secret: "pw" })).status).toBe(204);
    const again = await eventsOf(await call("GET", "/api/runs/run-1/events"));
    expect(again.map((e) => e.event.type)).toEqual(["secret", "result"]);
  });

  it("cancels what is running when it stops", async () => {
    const { call, stop } = consoleOf(secretUseCase());
    await call("POST", "/api/runs", { useCase: "auth login", input: { instance: "dev" } });
    await stop();
    const events = await eventsOf(await call("GET", "/api/runs/run-1/events"));
    expect(events.at(-1)?.event).toMatchObject({ type: "error", code: "cancelled" });
  });

  it("offers a use case that changes an instance only for development instances (ADR-0012)", async () => {
    const development = await instanceWorkspace({});
    const { call } = consoleIn(development.context, writeUseCase(), echoUseCase());
    const body = Catalog.parse(await (await call("GET", "/api/use-cases")).json());
    expect(body.useCases.map((u) => u.name)).toEqual(["push-it", "echo-text"]);
    expect(body.useCases[0]?.input).toMatchObject({
      properties: { instance: { type: "string", enum: ["pdi"] } },
    });
    const started = await call("POST", "/api/runs", {
      useCase: "push-it",
      input: { instance: "pdi" },
    });
    expect(started.status).toBe(201);
  });

  it("has no use case that changes an instance where none is a development one (ADR-0012)", async () => {
    // No workspace, so no development instance: as for a test or a production instance.
    const { call } = consoleOf(writeUseCase(), echoUseCase());
    const body = Catalog.parse(await (await call("GET", "/api/use-cases")).json());
    expect(body.useCases.map((u) => u.name)).toEqual(["echo-text"]);
    const started = await call("POST", "/api/runs", {
      useCase: "push-it",
      input: { instance: "prod" },
    });
    expect(started.status).toBe(404);
  });

  it("says which workspace it serves: the one it was started in, or none", async () => {
    const outside = await consoleOf(echoUseCase()).call("GET", "/api/use-cases");
    expect(Catalog.parse(await outside.json()).workspace).toBeNull();
    const workspace = await instanceWorkspace({});
    const inside = await consoleIn(workspace.context, echoUseCase()).call("GET", "/api/use-cases");
    expect(Catalog.parse(await inside.json()).workspace).toBe(workspace.root);
  });

  it("serves the workspace a request names, as --workspace does (ADR-0071, decision 2)", async () => {
    const { call, root } = await startedOutside(writeUseCase(), whereUseCase());
    const none = Catalog.parse(await (await call("GET", "/api/use-cases")).json());
    expect(none.workspace).toBeNull();
    expect(none.useCases.map((u) => u.name)).toEqual(["where"]);
    const asked = `/api/use-cases?workspace=${encodeURIComponent(root)}`;
    const there = Catalog.parse(await (await call("GET", asked)).json());
    expect(there.workspace).toBe(root);
    expect(there.useCases[0]).toMatchObject({
      name: "push-it",
      input: { properties: { instance: { enum: ["pdi"] } } },
    });
    await call("POST", "/api/runs", { useCase: "where", input: { message: "x" }, workspace: root });
    const events = await eventsOf(await call("GET", "/api/runs/run-1/events"));
    expect(events.at(-1)?.event.output).toEqual({ echoed: `${root} with the packs of ${root}` });
  });

  it("changes an instance only in a workspace that has it as a development one (ADR-0012)", async () => {
    const { call, root } = await startedOutside(writeUseCase());
    const push = { useCase: "push-it", input: { instance: "pdi" } };
    expect((await call("POST", "/api/runs", push)).status).toBe(404);
    expect((await call("POST", "/api/runs", { ...push, workspace: dirname(root) })).status).toBe(
      404,
    );
    expect((await call("POST", "/api/runs", { ...push, workspace: root })).status).toBe(201);
  });

  it("answers a folder that is no workspace with no workspace", async () => {
    const { call, root } = await startedOutside(echoUseCase());
    const asked = `/api/use-cases?workspace=${encodeURIComponent(dirname(root))}`;
    expect(Catalog.parse(await (await call("GET", asked)).json()).workspace).toBeNull();
    const bodies = [{ workspace: "" }, { workspace: 5 }];
    for (const body of bodies) {
      const run = { useCase: "echo-text", input: { message: "x" }, ...body };
      expect((await call("POST", "/api/runs", run)).status).toBe(400);
    }
  });

  it("answers what it does not have with 404, and a body it cannot read with 400", async () => {
    const { call } = consoleOf(echoUseCase(), internalUseCase());
    expect((await call("POST", "/api/runs", { useCase: "nope", input: {} })).status).toBe(404);
    expect((await call("POST", "/api/runs", { useCase: "hook-check", input: {} })).status).toBe(
      404,
    );
    expect((await call("POST", "/api/runs", { input: {} })).status).toBe(400);
    expect((await call("POST", "/api/runs", "not an object")).status).toBe(400);
    expect((await call("GET", "/api/runs/run-9/events")).status).toBe(404);
    expect((await call("POST", "/api/runs/run-9/cancel")).status).toBe(404);
    expect((await call("GET", "/api/nope")).status).toBe(404);
    expect((await call("POST", "/api/use-cases", {})).status).toBe(404);
  });
});
