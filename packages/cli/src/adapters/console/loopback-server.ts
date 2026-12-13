import { SnagenticError } from "@snagentic/core";

class ConsolePortInUseError extends SnagenticError {
  constructor(port: number) {
    super(
      "console-port-in-use",
      "precondition",
      `port ${port} on this computer is in use`,
      "run snagentic ui without --port to take any free port, or name another port",
    );
  }
}

type Handler = (request: Request) => Promise<Response>;

export interface LoopbackServer {
  // Its address as a page names it: 127.0.0.1:<port>.
  readonly host: string;
  // What answers from now on; until then every request gets 503.
  handle(handler: Handler): void;
  stop(): Promise<void>;
}

// What the adapter needs of Bun.serve, so a test can stand in for it.
interface Listening {
  readonly port: number | undefined;
  timeout(request: Request, seconds: number): void;
  stop(closeActiveConnections?: boolean): Promise<void>;
}
type Listen = (options: {
  hostname: string;
  port: number;
  reusePort: false;
  development: false;
  fetch(request: Request, server: Listening): Promise<Response>;
  error(): Response;
}) => Listening;

const isInUse = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "EADDRINUSE";

// A server only this computer can reach (ADR-0071, decision 4): it listens on 127.0.0.1, and
// there is no option for another address. Port 0 takes any free port.
export function listenLoopback(
  port: number,
  listen: Listen = (options) => Bun.serve(options),
): LoopbackServer {
  let handler: Handler | undefined;
  const options: Parameters<Listen>[0] = {
    hostname: "127.0.0.1",
    port,
    // Stated, not left to the default: outside development Bun lets a second listener share the
    // port, and requests would then reach either of them.
    reusePort: false,
    development: false,
    async fetch(request, server) {
      if (handler === undefined) return new Response(null, { status: 503 });
      const response = await handler(request);
      // An event stream says nothing while a step runs. Bun closes a connection idle for 10
      // seconds, so a stream is taken out of that limit (spec 017, spike finding 2).
      if (response.headers.get("content-type") === "text/event-stream") server.timeout(request, 0);
      return response;
    },
    // Never Bun's error page: it would show the page a stack trace.
    error: () => new Response(null, { status: 500 }),
  };
  let server: Listening;
  try {
    server = listen(options);
  } catch (error) {
    throw isInUse(error) ? new ConsolePortInUseError(port) : error;
  }
  return {
    host: `127.0.0.1:${server.port}`,
    handle(next) {
      handler = next;
    },
    stop: () => server.stop(true),
  };
}
