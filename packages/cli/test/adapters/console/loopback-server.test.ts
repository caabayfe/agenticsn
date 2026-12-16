import { describe, expect, it } from "bun:test";
import { networkInterfaces } from "node:os";
import { listenLoopback } from "../../../src/adapters/console/loopback-server";

const hello = async () => new Response("hello");

describe("the console's server (ADR-0071, decision 4)", () => {
  it("listens on 127.0.0.1 only, on any free port", async () => {
    const server = listenLoopback(0);
    try {
      server.handle(hello);
      expect(server.host).toMatch(/^127\.0\.0\.1:[1-9]\d*$/);
      expect(await (await fetch(`http://${server.host}/`)).text()).toBe("hello");
      const port = server.host.split(":")[1];
      const others = Object.values(networkInterfaces())
        .flatMap((addresses) => addresses ?? [])
        .filter((address) => !address.internal && address.family === "IPv4");
      for (const other of others) {
        // Another address of this computer: nothing listens there.
        await expect(fetch(`http://${other.address}:${port}/`)).rejects.toThrow();
      }
    } finally {
      await server.stop();
    }
  });

  it("answers 503 until it is given what answers", async () => {
    const server = listenLoopback(0);
    try {
      expect((await fetch(`http://${server.host}/`)).status).toBe(503);
    } finally {
      await server.stop();
    }
  });

  it("shows nothing of an error it did not expect", async () => {
    const server = listenLoopback(0);
    try {
      server.handle(async () => {
        throw new Error("internal detail");
      });
      const response = await fetch(`http://${server.host}/`);
      expect(response.status).toBe(500);
      expect(await response.text()).toBe("");
    } finally {
      await server.stop();
    }
  });

  it("shares its port with no other listener, and says so when the port is in use", async () => {
    const first = listenLoopback(0);
    try {
      const port = Number(first.host.split(":")[1]);
      expect(() => listenLoopback(port)).toThrow(
        expect.objectContaining({ code: "console-port-in-use", category: "precondition" }),
      );
    } finally {
      await first.stop();
    }
  });

  it("keeps a quiet event stream open: it takes the stream out of the idle limit", async () => {
    const limits: [string, number][] = [];
    let fetchOf: ((request: Request) => Promise<Response>) | undefined;
    const server = listenLoopback(4170, (options) => {
      const listening = {
        port: options.port,
        timeout: (request: Request, seconds: number) => {
          limits.push([new URL(request.url).pathname, seconds]);
        },
        stop: async () => {},
      };
      fetchOf = (request) => options.fetch(request, listening);
      expect(options.hostname).toBe("127.0.0.1");
      return listening;
    });
    expect(server.host).toBe("127.0.0.1:4170");
    server.handle(async (request) =>
      new URL(request.url).pathname === "/events"
        ? new Response("", { headers: { "content-type": "text/event-stream" } })
        : new Response("plain"),
    );
    await fetchOf?.(new Request("http://127.0.0.1:4170/events"));
    await fetchOf?.(new Request("http://127.0.0.1:4170/page"));
    expect(limits).toEqual([["/events", 0]]);
  });
});
