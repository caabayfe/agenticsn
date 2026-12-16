# Spike: the local console's three unknowns

- Date: 2026-12-13
- Confirms: ADR-0071 (the local console), the spike it owes before phase 1
- Verdict: **go on macOS arm64 and Linux arm64. Windows x64 and Linux x64 compile; a run on each
  is still owed.**
- Machine: macOS (Apple silicon), Bun 1.4.5, zod 4.6.7; Linux arm64 in a container
  (`oven/bun:1.4.2`). Spike code was throwaway (a server, a page, a build script and a probe); it
  is not in the repository.

## Questions

1. Can the page's files travel inside the compiled binary and be served from it?
2. Do a run's events reach the page as they happen?
3. Does every input schema in the registry convert to a JSON Schema a form can be generated from?

## Method

- **The page.** A build script bundles the page's browser code with `Bun.build` (target
  `browser`), writes the HTML, CSS and bundled script into a module of strings, and compiles it as
  a second entry point with the options of `scripts/build.ts` (esm, bytecode, flat names, the
  `STANDALONE` options). The server loads it through a computed specifier. This is how the
  accelerator packs are embedded today.
- **The server.** `Bun.serve` on `127.0.0.1`, port chosen by the system. A token made at start is
  given in the address, exchanged for an `HttpOnly`, `SameSite=Strict` cookie, and required on
  every request. A request whose `Host` is not the server's own address, or whose `Origin` is
  another one, is refused.
- **The events.** A stream (`text/event-stream`) sends four progress events one second apart, and
  in a second run leaves 14 seconds between two of them.
- **The probe** starts the binary from `/`, so nothing is read from the build folder, and
  measures when each event arrives. Chrome then opens the same address.
- **The schemas.** `z.toJSONSchema(useCase.input, { io: "input" })` over `USE_CASES` on `main`
  a214f72b, and the same for the output schemas.

## Results

| Check | macOS arm64 | Linux arm64 (container) | Windows x64, Linux x64 |
|---|---|---|---|
| Compiles with the page embedded | yes | yes (cross-compiled) | yes (cross-compiled) |
| Page and script served by the binary, started from `/` | yes | yes | not run |
| Events arrive as sent (1 s apart: 1.0, 2.0, 3.0, 4.0 s) | yes | yes | not run |
| No token, or a wrong one: 401 | yes | yes | not run |
| Another `Origin`: 403 | yes | yes | not run |
| Another `Host`: 403 | yes | yes | not run |
| Chrome: token leaves the address, cookie hidden from scripts, `EventSource` receives the events | yes | n/a | not run |

Schemas: 49 use cases, 49 input schemas and 49 output schemas converted, no failure. The 166
input fields are of five kinds: string (103), boolean (32), list of strings (16), one of a list
(9) and whole number (6). Descriptions, defaults and required fields come through.

## Findings

1. **Embedding needs nothing new.** A module of strings as its own entry point is the packs'
   mechanism, so the page behaves on each platform as the packs already do. Bun's HTML imports
   were not needed and not tried.
2. **A quiet stream is cut after 10 seconds.** `Bun.serve` closes a connection that sends nothing
   for 10 seconds (`ECONNRESET` at 12 s in the probe), and an install has steps that are silent
   for minutes. Switching the idle timeout off for the stream's request (`server.timeout(request,
   0)`) keeps it open: the event after the 14-second gap arrived. The console must do this for
   every event stream, and a test must hold it.
3. **A generic form needs five inputs**, one per kind of field above. No input schema uses a
   transform, a union or a nested object.
4. **The token can leave the address at once.** The first request answers with a redirect that
   sets the cookie, so the token is not in the page's address, its history entry or anything a
   script can read.

## Decisions for phase 1

- Embed the page as the packs are embedded; bundle it with Bun, with no other build tool.
- Events over `text/event-stream`, the idle timeout off for that request only.
- The token is exchanged for a cookie on the first request; `EventSource` then needs no header.

## Still owed

- A run of the console on Windows x64 and on Linux x64: the page, the events, the refusals, and
  the browser opening. The cross-compiled binaries were not run.
- Safari and Firefox, and Edge on Windows.
