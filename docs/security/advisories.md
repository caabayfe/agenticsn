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
- **`minimatch`** (2026-11-03) ships as 3.1.5, 9.0.9 and 11.0.28; the advisories hit only
  9.0.9 (the SDK's `ts-morph`), which accepts no newer major. The flaw is slow expansion of a hostile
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
- **`minimatch` 9.0.9** (2026-12-04, GHSA-c859-jr93-m5j4): an `escape()` that does not match its
  literal. It comes with the SDK's `ts-morph`; every pattern is the tools' own or set in code.
- **All of it updated on 2026-12-28, for 2.41.2**, within the majors the SDK, the MCP SDK and ESLint
  accept: `fastify` 5.12.10, `@fastify/static` 10.1.12, `@hono/node-server` 2.2.0, `ip-address` 10.7.8,
  `qs` 6.17.2, `undici` 7.30.5, `ws` 8.23.4 and `fast-xml-parser` 5.12.2 as overrides, the rest by
  refreshing `bun.lock`. `fast-uri` (3.1.9 and 4.2.4), `glob` 14.0.9 and `minimatch` 11.0.28 are fixed
  that way, so their seven rows are gone.
- **`hono` 4.13.28** (2026-12-25) overrides 4.13.18 (GHSA-fchq-xxfc-3c5m, low: the AWS Lambda
  adapter trusts the `Host` header). snagentic serves MCP over stdio only; the fix is compatible.
- **`domutils` 3.2.2** (2026-12-25, six advisories) comes with the SDK's `htmlparser2` 8, which
  requires it with `require` and accepts `^3`; the only fix is 4.1, a major published as an ES module.
  The flaws are slow or failed work on deeply nested HTML. The SDK reads HTML in two places: a UI
  page of the project while it is built, in the sandboxed worker, and the answer of a background
  script, which snagentic never runs. The worst case is a build that is slow or stops on the
  developer's own computer.
- **`glob` 14.0.9** (2026-12-31, two advisories published that night): ignore patterns that leave out
  too much or too little. It comes with the SDK's `@fastify/static`, which accepts `^14`; the only fix
  is 15.0.14, a new major. Only that package's file server calls it, to list the folder it serves, and
  snagentic never starts a server of the SDK: it calls `build` and `transform`.

## Register

| Advisory | Package | Versions | Through | Severity | Decision | Reason | Review by |
|---|---|---|---|---|---|---|---|
| GHSA-g3hv-75wg-m249 | minimatch | 9.0.9 | `@servicenow/sdk`, `@servicenow/sdk-api`, `@servicenow/sdk-build-core`, `ts-morph` | moderate | accepted | Slow expansion of a hostile pattern; 9.x and 10.x come with ts-morph, ESLint and glob, the only fix is a new major; every pattern is the tools' own or set in code; the CLI declares the SDK's own ts-morph (2026-12-04) only for its TypeScript parser, which takes no pattern | 2027-02-01 |
| GHSA-c859-jr93-m5j4 | minimatch | 9.0.9 | `@servicenow/sdk`, `@servicenow/sdk-api`, `@servicenow/sdk-build-core`, `ts-morph` | moderate | accepted | escape() output matches more or less than its literal; 9.x and 10.x come with ts-morph and glob, the fix is a new major; every pattern is the tools' own or set in code; the CLI declares the SDK's own ts-morph (2026-12-04) only for its TypeScript parser | 2027-03-04 |
| GHSA-42h4-gpjh-8xhf | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | high | accepted | Excessive CPU in removeSubsets(), which nothing here calls; the only fix is a new major the SDK's htmlparser2 cannot load; see above | 2027-03-25 |
| GHSA-67qx-9g9r-35qr | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | high | accepted | Nested feed items multiply in getFeed(), which nothing here calls: no feed is read; same fix | 2027-03-25 |
| GHSA-qx47-vpjg-465w | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Slow find() on deeply nested HTML: a UI page of the developer's own project, at build; same fix | 2027-03-25 |
| GHSA-f3vc-4w2g-4762 | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Stack overflow in text extraction, used only on a background script's answer, which snagentic never runs; same fix | 2027-03-25 |
| GHSA-5pwf-qwq7-cwxj | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Stack overflow in findOne(), used only on a background script's answer, which snagentic never runs; same fix | 2027-03-25 |
| GHSA-pvqx-4ghw-x6gp | domutils | 3.2.2 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | Slow comparison of nested nodes' positions, which nothing here calls; same fix | 2027-03-25 |
| GHSA-ph72-6qx5-m2gq | glob | 14.0.9 | `@servicenow/sdk`, `@servicenow/sdk-api` | moderate | accepted | An option (`includeChildMatches: false`) that nothing here sets, in a file server snagentic never starts; the only fix is a new major the SDK's @fastify/static does not accept; see above | 2027-03-31 |
| GHSA-w4g8-mp59-hhc3 | glob | 14.0.9 | `@servicenow/sdk`, `@servicenow/sdk-api` | low | accepted | An ignored folder is still read when the pattern names it literally, in a file server snagentic never starts; same fix | 2027-03-31 |
