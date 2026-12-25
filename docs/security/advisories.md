# Advisory register

Every advisory `bun audit` reports must have a row here with a decision and a review date.
`scripts/check-advisories.ts` fails CI on an advisory missing from this table, or one past its
review date (spec 012, step 2). Remove a row once the audit no longer reports it.

The check also fails, with its own message and exit code 2, when `bun audit` did not produce a
valid report (no output, output that is not a report, or a failure with no advisory reported):
an audit that did not run says nothing about advisories. The release workflow runs the same
check before it builds anything.

A decision holds for the copies it was made about (spec 014, F2). Each row names the installed
versions the advisory hits (**Versions**) and the direct dependencies of the workspaces that
bring those copies in (**Through**); the check reads both from `bun.lock`. When the advisory is
reported for another version, or reaches snagentic through a dependency the row doesn't name,
the check fails and says what changed: make the decision again for what is installed now. A row
that names more than is still reported only gets a note, so it can be narrowed. `bun audit`'s own
text output names paths by package name only, so it can show paths the lockfile doesn't have:
trust the check's list.

How to decide: fix it with an `overrides` entry in the root `package.json` when a compatible
patched version exists. Otherwise accept it for at most 90 days, with the reason it can't hurt
snagentic, and look again by the review date.

## How the packages reach snagentic (2026-10-22, updated 2026-11-17)

Most of them come in through the ServiceNow SDK (4.15.0 since 2026-12-12; 4.14.0 since 2026-11-02), which the binary
embeds (ADR-0032); the others through the MCP server or ESLint, as noted. snagentic calls only `Orchestrator.build` and `Orchestrator.transform`, on
the developer's own project.

- **Fixed by `overrides`** (2026-10-22): `handlebars` 4.7.10, `fastify` 5.12.7, `@fastify/static`
  10.1.7, `joi` 17.13.8, `undici` 7.30.1. This cleared both critical advisories and 25 of 32.
  The real SDK still builds the `doctor` test flow with them.
- `js-yaml` 3.x is no longer reported (2026-11-03): SDK 4.14 builds its SBOM with `xmlbuilder2` 4,
  which doesn't use it, so its rows are gone.
- **`ip-address` 10.7.4** (2026-10-23) overrides 10.7.3, which reaches the MCP server through
  `express-rate-limit` and the SDK through `socks`; both accept `^10`.
- `sprintf-js` is no longer reported (2026-10-23), so its row is gone.
- **`hono` 4.13.18 and `@hono/node-server` 2.1.8** (2026-11-14) override 4.13.13 and 2.1.3, which reach the MCP
  server through `@modelcontextprotocol/sdk` (`@hono/node-server` brings `hono`). Seven advisories were published
  against them; snagentic serves MCP over stdio only, so none was reachable, but a compatible fix exists, so it is
  applied instead of recorded.
- **`body-parser` 2.4.0** (2026-10-25) overrides 2.3.0, which reaches the MCP server through
  `express` 5 (`^2.2.1`).
- **`fast-uri`** (2026-10-25, paths corrected 2026-11-10) ships twice: 3.1.8 through `ajv` 8
  (`^3.0.1`) and 4.2.2 through `@fastify/ajv-compiler` and `fast-json-stringify` (`^4.0.0`), both
  under the SDK's `fastify`. 3.1.8 also reaches the MCP server: `@modelcontextprotocol/sdk` brings
  its own `ajv` 8. Each major has a fix (3.1.9, 4.2.3), but a Bun override replaces every copy
  with one version, so it can't fix both without forcing a major on one of them. snagentic calls
  only the SDK's build and transform, which give them no URI from an instance; the MCP SDK uses
  `ajv` only to check a client's answer to an elicitation, and snagentic never asks for one. The
  ESLint path `bun audit` prints doesn't exist: both ESLints (snagentic's 10 and the SDK's 9) use
  `ajv` 6, which depends on `uri-js`, not `fast-uri`.
- **`zod` 4.6.7** (2026-11-10) overrides 4.6.5, which SDK 4.14 pins exactly in
  `@servicenow/sdk-api`, `sdk-build-core` and `sdk-build-plugins` (the register's earlier row was
  about the 3.23.8 of SDKs before 4.14). The override moves them two patches to the version
  snagentic itself uses, so one copy is installed. Checked: the real SDK still builds the `doctor`
  test flow (`ServiceNow SDK 4.14.0: built a test flow`, in the sandboxed worker) and the tests that
  drive its build and transform pass (`packages/cli/test/adapters/fluent`, adopt, take-over).
- **`fast-xml-parser` 5.12.0** (2026-11-12) overrides 5.7.2, which SDK 4.14 pins exactly in
  `@servicenow/sdk-api` and `sdk-build-plugins`, and snagentic's own 5.11.2 (it reads the SDK's
  build output in `built-units.ts`), so one copy is installed (GHSA-474x-hrwr-fgx4, low).
  Checked: the real SDK still builds the `doctor` test flow and the tests that drive its build
  and transform pass (`packages/cli/test/adapters/fluent`, adopt, take-over).
- **`semver` 7.8.6** (2026-12-16) overrides 7.8.5, which SDK 4.15 pins exactly in
  `@servicenow/sdk-cli` and which the SDK's `fastify` brought too (`^7.6.0`). `dependency-cruiser`
  already used 7.8.6, so one copy is installed (GHSA-rfgr-cjwv-66j6, moderate: a hostile range
  is slow to parse). The override moves the SDK's copy one patch. Checked: the tests that drive
  the SDK's build and transform pass (`packages/cli/test/adapters/fluent`).
- `braces` is no longer reported (2026-10-25), so its row is gone.
- **`joi` 17.13.9 and `qs` 6.16.1** (2026-11-03) override 17.13.8 and 6.16.0. `joi` is pinned
  by the SDK's `@servicenow/isomorphic-rollup` (17.13.8, so the override moves it one patch);
  `qs` reaches the MCP server through `express` 5 (`^6.14.0`) and `body-parser` (`^6.16.1`).
- **`glob`** (2026-11-03) ships as 13.0.6 through the SDK's `@fastify/static` (`^13`). The
  only fix is 14.0.2, a major it doesn't accept. The flaw is a walk that ignores its AbortSignal
  after a timeout; snagentic never serves static files. The 10.5.0 copy came through `cacache`,
  with the optional `libxmljs2` build tooling (`node-gyp`), which SDK 4.15.0 dropped (2026-12-12).
- **`minimatch`** (2026-11-03) ships as 3.1.5, 9.0.9 and 10.2.6; the advisory hits 9.0.9 (SDK
  `ts-morph`) and 10.2.6 (ESLint, and the SDK's `glob`), not 3.1.5. The only fix is 11.0.1, a
  major none of them accept. The flaw is slow expansion of a hostile
  pattern; the patterns are ESLint's and the SDK's own, and snagentic's script checker builds
  its ESLint configuration in code, so no pattern comes from a workspace or an instance.


- **`cross-spawn` 7.1.2, `ws` 8.23.1 and `fast-xml-parser` 5.12.1** (2026-12-04) override 7.0.6,
  8.22.0 and 5.12.0. `cross-spawn` (GHSA-ghv9-86vm-4v8m, critical: command injection when a batch
  file is spawned on Windows) reaches the MCP server through `@modelcontextprotocol/sdk` (`^7.0.5`)
  and ESLint (`^7.0.6`); snagentic runs on Windows, so the compatible fix is applied. `ws`
  (GHSA-37g9-w4hg-h9qr) comes with the SDK's development server (`@fastify/http-proxy`,
  `livereload`), which snagentic never starts; both accept `^8`. `fast-xml-parser`
  (GHSA-7cfw-w2rf-f3jc) moves one patch, the version snagentic's CLI already names.
- `tar` 7.5.22 is no longer installed (2026-12-12): it came only with `node-gyp` and `cacache`,
  the tooling for the SDK's optional native `libxmljs2`, which SDK 4.15.0 no longer depends on, so
  its 23 rows are gone.
- **`glob` 13.0.6** (2026-12-04, GHSA-qxr8-q827-836c) and **`minimatch` 9.0.9 and 10.2.6**
  (GHSA-c859-jr93-m5j4) come with the SDK's `@fastify/static`, `ts-morph` and `glob`, as in the
  rows above; the fixes are new majors (`glob` 14.0.6, `minimatch` 11.0.8). The flaws are a missing
  brace-expansion limit on `ignore` patterns and an `escape()` that does not match its literal;
  snagentic serves no files and every pattern is the tools' own or set in code.
- **Two more on 2026-12-05**, published after 2.27.0, with no compatible fix (a third, `glob`'s
  GHSA-c6wh-w8c3-cv3g, is no longer reported since 2026-12-25):
  - `tar` 7.5.22 (GHSA-9239-v992-p74f): memory exhaustion while extracting; gone with SDK 4.15.0.
  - `minimatch` 11.0.9 (GHSA-3924-r96c-gp9w, low): a crafted pattern can skew the matcher cache. It
    comes with ESLint's config matching, fed only the rule pack's own file patterns.
- **`hono` 4.13.28** (2026-12-25) overrides 4.13.18 (GHSA-fchq-xxfc-3c5m, low: the AWS Lambda
  adapter trusts the `Host` header). snagentic serves MCP over stdio only; the fix is compatible.
- **`domutils` 3.2.2** (2026-12-25, six advisories) comes with the SDK's `htmlparser2` 8, which
  requires it with `require` and accepts `^3`; the only fix is 4.1, a major published as an ES module.
  The flaws are slow or failed work on deeply nested HTML. The SDK reads HTML in two places: a UI
  page of the project while it is built, in the sandboxed worker, and the answer of a background
  script, which snagentic never runs. The worst case is a build that is slow or stops on the
  developer's own computer.

## Register

| Advisory | Package | Versions | Through | Severity | Decision | Reason | Review by |
|---|---|---|---|---|---|---|---|
| GHSA-w74x-v6f9-j3xg | fast-uri | 3.1.8, 4.2.2 | `@modelcontextprotocol/sdk`, `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Scheme spoofing via percent-encoded schemes; both majors come with the SDK, one override can't fix both; snagentic gives it no URI from an instance, and the MCP SDK uses it only for elicitation, which snagentic never asks for | 2027-02-08 |
| GHSA-wjr9-j795-jxcr | fast-uri | 3.1.8, 4.2.2 | `@modelcontextprotocol/sdk`, `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Host confusion in WHATWG host canonicalization; same reason | 2027-02-08 |
| GHSA-xhq7-xmqj-769h | fast-uri | 3.1.8, 4.2.2 | `@modelcontextprotocol/sdk`, `@servicenow/sdk`, `@servicenow/sdk-api` | low | accepted | Path equivalence in relative reference normalization; same reason | 2027-02-08 |
| GHSA-333x-w4r6-6crp | fast-uri | 3.1.8, 4.2.2 | `@modelcontextprotocol/sdk`, `@servicenow/sdk`, `@servicenow/sdk-api` | low | accepted | Scheme injection via a first-segment colon; same reason | 2027-02-08 |
| GHSA-3g3m-2fjr-6pw4 | glob | 13.0.6 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | AbortSignal cancellation ignored after a timeout; 13.x comes with the SDK's static file server, the only fix is a new major; snagentic serves no files (10.5.0 left with SDK 4.15.0, 2026-12-12) | 2027-02-01 |
| GHSA-g3hv-75wg-m249 | minimatch | 9.0.9, 10.2.6 | `@servicenow/sdk`, `@servicenow/sdk-api`, `@servicenow/sdk-build-core`, `ts-morph` | moderate | accepted | Slow expansion of a hostile pattern; 9.x and 10.x come with ts-morph, ESLint and glob, the only fix is a new major; every pattern is the tools' own or set in code; the CLI declares the SDK's own ts-morph (2026-12-04) only for its TypeScript parser, which takes no pattern | 2027-02-01 |
| GHSA-qxr8-q827-836c | glob | 13.0.6 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Ignore patterns lack the brace-expansion limit; 13.x comes with the SDK's static file server, the fix is a new major; snagentic serves no files and passes no pattern | 2027-03-04 |
| GHSA-c859-jr93-m5j4 | minimatch | 9.0.9, 10.2.6 | `@servicenow/sdk`, `@servicenow/sdk-api`, `@servicenow/sdk-build-core`, `ts-morph` | moderate | accepted | escape() output matches more or less than its literal; 9.x and 10.x come with ts-morph and glob, the fix is a new major; every pattern is the tools' own or set in code; the CLI declares the SDK's own ts-morph (2026-12-04) only for its TypeScript parser | 2027-03-04 |
| GHSA-3924-r96c-gp9w | minimatch | 11.0.9 | `eslint` | low | accepted | A proto key bypasses the matcher cache's key weighting; it comes with ESLint's config matching, which sees only the rule pack's own file patterns; no fixed 11.x is published | 2027-03-05 |
| GHSA-42h4-gpjh-8xhf | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | high | accepted | Excessive CPU in removeSubsets(), which nothing here calls; the only fix is a new major the SDK's htmlparser2 cannot load; see above | 2027-03-25 |
| GHSA-67qx-9g9r-35qr | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | high | accepted | Nested feed items multiply in getFeed(), which nothing here calls: no feed is read; same fix | 2027-03-25 |
| GHSA-qx47-vpjg-465w | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Slow find() on deeply nested HTML: a UI page of the developer's own project, at build; same fix | 2027-03-25 |
| GHSA-f3vc-4w2g-4762 | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Stack overflow in text extraction, used only on a background script's answer, which snagentic never runs; same fix | 2027-03-25 |
| GHSA-5pwf-qwq7-cwxj | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Stack overflow in findOne(), used only on a background script's answer, which snagentic never runs; same fix | 2027-03-25 |
| GHSA-pvqx-4ghw-x6gp | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Slow comparison of nested nodes' positions, which nothing here calls; same fix | 2027-03-25 |
