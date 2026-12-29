import { describe, expect, it } from "bun:test";
import { manifestFor } from "@snagentic/core";
import { z } from "zod";
import { consoleClient } from "../../src/adapters/console/console-client";
import type { Beginning } from "../../src/console/open-console";
import type { UseCaseContext } from "../../src/registry/use-case";
import { serveConsole } from "../../src/serve-console";
import { memoryRecords } from "../support/console-ports";
import { echoUseCase, FAKE_CONTEXT, waitForCancelUseCase } from "../support/fakes";

// The fake context, started from a workspace's folder.
const IN_A_WORKSPACE: UseCaseContext = {
  ...FAKE_CONTEXT,
  workspaces: { ...FAKE_CONTEXT.workspaces, readManifest: async () => manifestFor("test") },
};

// The console as `snagentic ui` starts it, over a real loopback socket.
async function started(
  open?: (url: string) => Promise<boolean>,
  context = IN_A_WORKSPACE,
  records = memoryRecords(),
) {
  const stop = new AbortController();
  const said: string[] = [];
  const ready = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  const waiting = waitForCancelUseCase(undefined, cancelled.resolve);
  const serving = serveConsole(
    [echoUseCase(), waiting],
    context,
    { port: 0, open: open !== undefined },
    {
      version: "2.36.0",
      signal: stop.signal,
      say: (text) => {
        said.push(text);
        ready.resolve();
      },
      records,
      client: consoleClient,
      ...(open === undefined ? {} : { open }),
    },
  );
  await Promise.race([ready.promise, serving]);
  const url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]{43}/.exec(said.join(""))?.[0] ?? "";
  return { url, said, serving, stop, records, cancelled: cancelled.promise };
}

// The cookie the console gives for the token in its address.
const cookieOf = async (url: string): Promise<string> =>
  ((await fetch(url, { redirect: "manual" })).headers.get("set-cookie") ?? "").split(";")[0] ?? "";

describe("snagentic ui, put together (ADR-0071)", () => {
  it("serves the page and the registry at the address it prints, to that address's token only", async () => {
    const { url, said, serving, stop } = await started();
    try {
      const origin = new URL(url).origin;
      expect(said.join("")).toContain("\n  workspace: /work\n");
      expect((await fetch(`${origin}/`)).status).toBe(401);
      expect((await fetch(`${origin}/api/use-cases`)).status).toBe(401);
      const exchange = await fetch(url, { redirect: "manual" });
      expect(exchange.status).toBe(303);
      const cookie = (exchange.headers.get("set-cookie") ?? "").split(";")[0] ?? "";
      const page = await fetch(`${origin}/`, { headers: { cookie } });
      expect(await page.text()).toContain("<title>snagentic console</title>");
      const script = await fetch(`${origin}/app.js`, { headers: { cookie } });
      expect(script.headers.get("content-type")).toBe("text/javascript; charset=utf-8");
      const list = await (await fetch(`${origin}/api/use-cases`, { headers: { cookie } })).json();
      expect(list).toMatchObject({ version: "2.36.0", useCases: [{ name: "echo-text" }, {}] });
      const run = await fetch(`${origin}/api/runs`, {
        method: "POST",
        headers: { cookie, origin, "content-type": "application/json" },
        body: JSON.stringify({ useCase: "echo-text", input: { message: "hi" } }),
      });
      const { id } = z.object({ id: z.string() }).parse(await run.json());
      const events = await fetch(`${origin}/api/runs/${id}/events`, { headers: { cookie } });
      expect(await events.text()).toContain('"output":{"echoed":"hi"}');
    } finally {
      stop.abort();
      await serving;
    }
  });

  it("starts outside a workspace too, and says the page lists the person's instances", async () => {
    const { url, said, serving, stop } = await started(undefined, FAKE_CONTEXT);
    try {
      expect(said.join("")).toContain("\n  no workspace in this folder: the page lists your");
      expect(said.join("")).not.toContain("workspace: ");
      const cookie = await cookieOf(url);
      const list = await fetch(`${new URL(url).origin}/api/use-cases`, { headers: { cookie } });
      expect(await list.json()).toMatchObject({ workspace: null });
    } finally {
      stop.abort();
      await serving;
    }
  });

  it("does not start in a workspace it cannot read", async () => {
    const old: UseCaseContext = {
      ...FAKE_CONTEXT,
      workspaces: { ...FAKE_CONTEXT.workspaces, readManifest: async () => ({ layout: 1 }) },
    };
    const said: string[] = [];
    const host = {
      version: "2.36.0",
      signal: new AbortController().signal,
      say: (text: string) => said.push(text),
      records: memoryRecords(),
      client: consoleClient,
    };
    const serving = serveConsole([echoUseCase()], old, { port: 0, open: false }, host);
    await expect(serving).rejects.toThrow("older or unreadable layout");
    expect(said).toEqual([]);
  });

  it("makes a new token at each start", async () => {
    const first = await started();
    const second = await started();
    first.stop.abort();
    second.stop.abort();
    await Promise.all([first.serving, second.serving]);
    const token = (url: string) => new URL(url).searchParams.get("token");
    expect(token(first.url)).not.toBe(token(second.url));
  });

  it("opens the address in the browser, and says so when the browser does not open", async () => {
    const opened: string[] = [];
    const ok = await started(async (url) => {
      opened.push(url);
      return true;
    });
    ok.stop.abort();
    await ok.serving;
    expect(opened).toEqual([ok.url]);
    expect(ok.said.join("")).not.toContain("did not open");
    const failed = await started(async () => false);
    failed.stop.abort();
    await failed.serving;
    expect(failed.said.join("")).toContain("the browser did not open: open the address above");
  });

  it("cancels what is running, then stops answering, when it is stopped", async () => {
    const { url, serving, stop, cancelled } = await started();
    const origin = new URL(url).origin;
    const cookie =
      ((await fetch(url, { redirect: "manual" })).headers.get("set-cookie") ?? "").split(";")[0] ??
      "";
    await fetch(`${origin}/api/runs`, {
      method: "POST",
      headers: { cookie, origin, "content-type": "application/json" },
      body: JSON.stringify({ useCase: "wait-for-cancel", input: { message: "x" } }),
    });
    stop.abort();
    await serving;
    await cancelled;
    await expect(fetch(`${origin}/`)).rejects.toThrow();
  });
});

describe("the console in the background (ADR-0090)", () => {
  // As the process `snagentic ui` starts: it tells its launcher how it began, not a terminal.
  async function inBackground(clock: () => Date = () => new Date(), port = 0) {
    const records = memoryRecords();
    const began = Promise.withResolvers<Beginning>();
    const opened: string[] = [];
    const cancelled = Promise.withResolvers<void>();
    const stop = new AbortController();
    const serving = serveConsole(
      [waitForCancelUseCase(undefined, cancelled.resolve)],
      { ...IN_A_WORKSPACE, clock },
      { port, open: true },
      {
        version: "2.42.0",
        signal: stop.signal,
        say: () => {
          throw new Error("a console in the background has no terminal to speak to");
        },
        records,
        client: consoleClient,
        launcher: began.resolve,
        lookEveryMs: 5,
        open: async (url) => {
          opened.push(url);
          return true;
        },
      },
    );
    return { records, serving, stop, opened, began: await began.promise, cancelled };
  }

  const startIn = async (url: string): Promise<void> => {
    const { origin } = new URL(url);
    await fetch(`${origin}/api/runs`, {
      method: "POST",
      headers: { cookie: await cookieOf(url), origin, "content-type": "application/json" },
      body: JSON.stringify({ useCase: "wait-for-cancel", input: { message: "x" } }),
    });
  };

  it("is found, opened again and stopped by another terminal, and forgotten once it is gone", async () => {
    const { records, serving, opened, began, cancelled } = await inBackground();
    expect(began).toMatchObject({ kind: "started", opened: true });
    const record = await records.read();
    if (record === null) throw new Error("it is not written down");
    expect(await consoleClient.standing(record)).toEqual({ version: "2.42.0", working: [] });
    await startIn(opened[0] ?? "");
    expect((await consoleClient.standing(record))?.working).toHaveLength(1);
    expect(await consoleClient.open(record, "/other")).toBe(true);
    expect(opened[1]).toBe(`${opened[0]}#workspace=%2Fother`);
    await consoleClient.stop(record);
    await cancelled.promise;
    await serving;
    expect(await records.read()).toBeNull();
    expect(await consoleClient.standing(record)).toBeNull();
    expect(await consoleClient.open(record, null)).toBe(false);
  });

  it("stops by itself once nobody has used it for 12 hours, but never while it works", async () => {
    let now = Date.UTC(2026, 11, 29);
    const { serving, opened, cancelled, records } = await inBackground(() => new Date(now));
    await startIn(opened[0] ?? "");
    now += 13 * 60 * 60_000;
    await Bun.sleep(30);
    const record = await records.read();
    if (record === null) throw new Error("it stopped while it worked");
    await consoleClient.stop(record);
    await cancelled.promise;
    await serving;
    const idle = await inBackground(() => new Date(now));
    now += 13 * 60 * 60_000;
    await idle.serving;
    expect(await idle.records.read()).toBeNull();
  });

  it("tells its launcher why it did not start", async () => {
    const first = await inBackground();
    const port = Number((await first.records.read())?.host.split(":")[1]);
    const failed = Promise.withResolvers<Beginning>();
    const second = serveConsole(
      [echoUseCase()],
      IN_A_WORKSPACE,
      { port, open: true },
      {
        version: "2.42.0",
        signal: new AbortController().signal,
        say: () => {},
        records: memoryRecords(),
        client: consoleClient,
        launcher: failed.resolve,
      },
    );
    await expect(second).rejects.toMatchObject({ code: "console-port-in-use" });
    expect(await failed.promise).toMatchObject({ kind: "failed", code: "console-port-in-use" });
    first.stop.abort();
    await first.serving;
  });

  it("does not start beside another", async () => {
    const { records, serving, stop } = await started();
    const other = started(undefined, IN_A_WORKSPACE, records);
    await expect(other).rejects.toMatchObject({ code: "console-running" });
    stop.abort();
    await serving;
  });
});
