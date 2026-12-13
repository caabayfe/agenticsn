import { describe, expect, it } from "bun:test";
import { manifestFor } from "@snagentic/core";
import { z } from "zod";
import type { UseCaseContext } from "../../src/registry/use-case";
import { serveConsole } from "../../src/serve-console";
import { echoUseCase, FAKE_CONTEXT, waitForCancelUseCase } from "../support/fakes";

// The fake context, started from a workspace's folder.
const IN_A_WORKSPACE: UseCaseContext = {
  ...FAKE_CONTEXT,
  workspaces: { ...FAKE_CONTEXT.workspaces, readManifest: async () => manifestFor("test") },
};

// The console as `snagentic ui` starts it, over a real loopback socket.
async function started(open?: (url: string) => Promise<boolean>) {
  const stop = new AbortController();
  const said: string[] = [];
  const ready = Promise.withResolvers<void>();
  const cancelled = Promise.withResolvers<void>();
  const waiting = waitForCancelUseCase(undefined, cancelled.resolve);
  const serving = serveConsole(
    [echoUseCase(), waiting],
    IN_A_WORKSPACE,
    { port: 0, open: open !== undefined },
    {
      version: "2.36.0",
      signal: stop.signal,
      say: (text) => {
        said.push(text);
        ready.resolve();
      },
      ...(open === undefined ? {} : { open }),
    },
  );
  await Promise.race([ready.promise, serving]);
  const url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]{43}/.exec(said.join(""))?.[0] ?? "";
  return { url, said, serving, stop, cancelled: cancelled.promise };
}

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

  it("does not start outside a workspace: it serves the one it is started in", async () => {
    const said: string[] = [];
    const host = {
      version: "2.36.0",
      signal: new AbortController().signal,
      say: (text: string) => said.push(text),
    };
    const serving = serveConsole([echoUseCase()], FAKE_CONTEXT, { port: 0, open: false }, host);
    await expect(serving).rejects.toMatchObject({ code: "workspace-not-found" });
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
