# AGENTS.md

Instructions for coding agents working **on snagentic itself**. Read this first, every
session.

## What this is

snagentic lets developers build ServiceNow features with any coding agent, using git.
It has three goals, and every change must serve one of them:

1. **Develop:** mirror instance metadata to git, edit as files, push to development
   update sets.
2. **Audit and troubleshoot:** use the mirrored metadata to explain, search and assess
   an instance.
3. **Guardrails:** validate changes (local, pull request or update set) for architecture,
   performance and security.

This is a clean rebuild of `../snagentic` (v1). v1 is a **reference for algorithms,
fixtures and ServiceNow behavior, not code to copy**. v1 failed through scope creep and
mixed layers; don't repeat that.

**Status:** the 2.x line is current; the version is `VERSION` in `packages/core/src/version.ts`.
v1.0.0 was released on 2026-10-06; 2.0 moved authoring to Fluent (ADR-0031). Each release
since is in `CHANGELOG.md`; the decisions and their status are in `docs/adr/README.md`.
The product story is in `README.md` and `docs/product/`. User documentation:
`docs/getting-started.md` and the generated `docs/reference/commands.md`. `bun run docs`
regenerates the command reference and the ADR index; a test fails when either is stale.

**Live testing on a PDI:** build a release candidate with `bun run build` and run it from
`dist/snagentic` in the PDI's workspace. macOS asks for keychain access again after every
rebuild, because each build is a different binary: choose *Always Allow*, and rebuild as rarely
as you can during a live session. Coordinate with other sessions writing to the same instance:
pushes switch the user's preferences (current application and update sets), and two sessions
pushing at once overwrite each other's.

**Toolchain note:** TypeScript is pinned to 6.x on purpose. TypeScript 7 (the native
compiler) doesn't yet publish the compiler API that dependency-cruiser needs, so the
architecture checks would silently find nothing. Revisit when dependency-cruiser supports 7.
Bun is pinned to the exact version in `.bun-version`: every workflow reads it, and
`bun run verify` fails on another version, because coverage counts and compiled binaries
differ between Bun patch releases. To move Bun, change that file only.

## Principles (ADR-0083, ADR-0086)

1. **Remove before adding.** Say in the pull request what the change replaces or removes, or why
   nothing can go.
2. **Write it once.** Code used in two places moves to the lowest place both may use, with its own
   tests (a test finds copied passages). How much code there is has no limit; how it is divided has.
3. **One area, one job**, used only through its `index.ts`. There are no exceptions.
4. **Decide on codes and types, never on the words of a message** snagentic wrote. Text from
   another program (git, the SDK, ServiceNow) is read in its adapter, and only when it gives no code.
5. **One place for each fact and helper.** Look for it before writing it. Nothing is exported that
   no other file uses (a test checks it).
6. **No feature without a person who needs it.** What nobody uses is removed.

## Read before changing anything

- `docs/architecture/significant-requirements.md`: the requirements (`ASR-nn`).
- `docs/adr/`: accepted decisions. **Don't contradict an accepted ADR.** If one seems
  wrong, stop and propose a new ADR.
- `docs/adr/0010-v1-scope.md`: what is in and out of scope. **Out-of-scope work needs an
  ADR first.**

## Commands

```bash
bun install                # install dependencies
bun test                   # all tests (no network, no live instance)
bun test <path>            # one file or folder
bun run typecheck          # tsc --noEmit, strict
bun run lint               # biome check; warnings fail
bun run format             # biome format --write
bun run arch               # dependency-cruiser boundary rules
bun run size               # no product file over 300 lines
bun run verify             # typecheck + lint + arch + size + test: run before every commit
bun run build              # compile the snagentic binary for this platform
SNAGENTIC_LIVE_INSTANCE=pdi bun test tests/live   # opt-in, real instance
bun scripts/eval/run.ts --variants A,B --reps 2   # opt-in agent evaluations (real cost)
```

## Repository layout

```
packages/
  core/src/            one folder per bounded context: domain/ application/, ports.ts where it has ports
    kernel/            SysId, TableName, scope and instance names, canonical text + hash, base errors
    metadata/          artifacts, the record catalog, field rules, redaction, secret scan
    sync/              pull, integrate, shared mirror
    knowledge/         model, graph, search (`find`, `describe`)
    advice/            the rule catalogue, script fields and `advise`
    governance/        `validate` and `check`: record, ACL, flow, Fluent and documentation checks
    authoring/         adopt, Fluent projects, ledgers
    delivery/          plan-push, the gate and waivers, push, update-set batches
    investigation/     bounded live reads (`query`): query policy, redaction
    accelerators/      eight parts, each using only itself and those before it (ADR-0083): pack/
                       (manifest, checks, the gate), data/ (templates, loads), layouts/ (what modules
                       add to lists and forms), add/ (a pack in the workspace), plan/, run/, guide/
                       (sheets, checklist, status), workshop/ (what a client is asked)
    documentation/     verified documentation sites
    updatesets/        list, show, collisions, export
    plugins/           plugin and store app inventory, activation
    instance/          instance profiles, kinds and trust; credentials; the read-only check
    connection/        reader ports, load limits, retry policy
    environment/       `doctor` checks
    upgrade/           self-upgrade of the binary
    settings/          what a person's computer remembers: folders, licences answered
    workspace/         workspace layout, protected paths, agent install
  rules-basic/src/     the script rules (ESLint rule API), one file per category in rules/
  agent-packs/src/     skills/ (one file per skill), instructions, hooks, rendered per host
  cli/src/
    registry/          use cases: zod schemas + handler (single source of truth)
    cli/ mcp/ hooks/   generated interfaces, no logic
    console/           the local console's server side (`snagentic ui`): guard, runs, three routes
    adapters/          implement the ports: servicenow/ git/ fs/ credentials/ yaml/ fluent/ ...
  console/             the console's page: src/ (pure state and views), page/ (DOM, HTML, CSS)
docs/adr/  docs/architecture/  docs/guides/
tests/                 architecture/ quality/ tooling/ (repository checks), live/ and eval/ (opt-in)
tests/fixtures/        hash vectors, Fluent projects, SDK and layout samples, captured delivery records
```

## Architecture rules (enforced by `bun run arch`)

- `domain/` is **pure**. No I/O, `Date.now()`, randomness, `process`, `fetch`, `fs` or
  Bun APIs. Inject a clock or ID source through ports.
- `application/` orchestrates the domain through **ports** declared in that context's
  `ports.ts`.
- `adapters/` implement ports and contain **no business rules**. Bun-specific APIs are
  allowed only here.
- `packages/cli` contains **no business logic**. Every operation is a use case in
  `registry/`, and the CLI, MCP tools, hooks and the local console are generated from it.
  Never hand-write an MCP tool, a CLI command or a console route for one use case.
- `packages/console` (the console's page, ADR-0071) holds **no product code**: outside its own
  package it imports types only, and it decides nothing a use case's output does not say. Its
  request guard (`cli/src/console/guard.ts`) is a safety invariant.
- Contexts use `kernel` and `metadata` directly. Otherwise they talk through application
  services, never each other's internals: a context imports another only through its
  `index.ts`, with no exceptions (`bun run arch`). Pure `domain/` code cannot import an `index.ts`:
  what the domains of two contexts share belongs in `kernel` or `metadata`.

## How to work (TDD, always)

1. Find the requirement (goal, ASR or ADR) the change serves. If none exists, stop and
   ask.
2. Write a **failing test** named as behavior, for example
   `it("refuses to push to a production instance")`.
3. Write the minimum code to pass it. Then refactor while staying green.
4. Run `bun run verify`. Commit only when it passes.

Choosing the test:

| Code | Test with |
|---|---|
| Domain logic | Unit tests; `fast-check` for properties (round-trips, hashing, diffs) |
| Use cases | In-memory fake ports in `packages/core/test/support/` |
| Adapters | Tests in `packages/cli/test/adapters/`: HTTP through a hand-written fake `Transport` (no HTTP mocking library); git against temporary repositories; files in temporary folders |
| Disk format, agent output, SARIF | Golden files |
| Never in default tests | Real network, real credentials, live instances |

## Code conventions

- TypeScript `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`.
  **No `any`**, no `as` casts to escape the type system, no `!` non-null assertions in
  production code.
- Identifiers are **branded types** created by validating factories
  (`SysId.parse(value)`). Domain data is `readonly`; prefer discriminated unions to flags.
- Functions and plain data by default. Classes only for adapters and errors.
- Expected failures throw `SnagenticError` subclasses with a stable `code` and a `hint`
  naming the next action. Never throw bare strings or `Error` for expected conditions.
- **Naming:**
  - files `kebab-case.ts`;
  - types `PascalCase`;
  - functions and variables `camelCase`;
  - constants `UPPER_SNAKE_CASE`;
  - named exports only, no default exports.
- Each package exposes its public API through `src/index.ts`. Don't import another
  package's internals.
- Size limits are enforced, not advisory: product files ≤ 300 lines (`bun run size`),
  function bodies ≤ 50 lines and cognitive complexity ≤ 15 (Biome). Test files are
  exempt from the function-length limit. Split by responsibility, not by line count.
- Comments explain **why**, not what. No commented-out code.

## Adding things

- **A use case** ([worked example](docs/guides/extend-snagentic.md#add-a-use-case)): a zod input and output schema plus a handler in
  `packages/cli/src/registry/`, calling one application service. Set `readOnly`,
  `destructive` and `requiresDevelopmentInstance` correctly. `mcp: true` controls the legacy
  interface; `mcpProfiles` selects investigate/develop. Every profile has a **13-tool MCP
  budget** (ADR-0057); investigate may contain only read-only operations.
- **A rule:** three parts.
  - Metadata (ID, category, severity, title, why, remediation, which scripts or classes it
    applies to): an entry in the catalog in `packages/core/src/advice/domain/` (`rules.ts`,
    or the ACL, Fluent, documentation or accelerator list it imports). `validate` checks it
    and `advise` cites it from there.
  - The implementation. Script rules use the ESLint rule API in
    `packages/rules-basic/src/rules/<category>.ts`. Rules on records (ACLs, roles, flows,
    Fluent, documentation) are checks in `packages/core/src/governance/` (pure ones in
    `domain/`); accelerator pack rules are in
    `packages/core/src/accelerators/pack/`.
  - Spec tests with at least one triggering and one passing sample: a row in the `CASES`
    table of `packages/rules-basic/test/rules.test.ts` for a script rule (a test fails when
    a catalog script rule has no implementation or no samples), or a test next to the
    record check in `packages/core/test/`.

  Never reuse or renumber a rule ID.
- **A script class the rules check:** add its script fields and where each runs (server, client
  or portal client) to `SCRIPT_FIELDS` in `packages/core/src/advice/domain/script-fields.ts`. A
  field missing there is not checked. No per-class special cases elsewhere.
- **A dependency:** justify it in the commit message. Prefer the standard library. No
  native add-ons beyond those named in ADR-0005.

## Safety invariants (never weaken, always tested)

- Only instances of kind `development` can be written. For `test` and `production`,
  write use cases are **not registered at all**: they are absent, not just refused
  (ADR-0012).
- Before calling a test or production instance, verify the credential is read-only
  (`snc_read_only`, no write roles). If it isn't, refuse to operate (ADR-0012).
- Never add production "reads" that write: debug properties, background scripts, job,
  ATF or flow execution, cache flushes, impersonation, scripted REST calls.
- Skills and instructions are guidance, never enforcement. Every guarantee must be
  enforced in code, credentials, git or CI (ADR-0011).
- A push requires a plan id, a passing gate and an unchanged remote base hash.
- Credentials live only in the OS keychain or environment variables. Never in files,
  logs, errors, fixtures or commits.
- Password fields, secret-like properties and business records are redacted or
  quarantined **before** anything is written to disk.
- Mirror branch commits use git plumbing. Never touch the user's working tree or index.
- Serialization is deterministic and matches `tests/fixtures/hash-vectors.json` byte
  for byte.

## Talking to a ServiceNow instance (ADR-0016)

Instance load is a product requirement (ASR-16), not an optimization.

- Every listing goes through the shared `KeysetPager`. **Never** use `sysparm_offset`,
  never ask for a row count (`sysparm_no_count=true`), and end a listing only on an empty
  page (ACLs shorten pages).
- Every request names its fields, asks for raw values, excludes reference links, and
  filters only on indexed fields. No `LIKE` or `CONTAINS` on large tables.
  Bounded live investigation may refine a selective indexed anchor with schema-validated
  post-filters (ADR-0057); every NQ branch needs its own anchor.
- Every request goes through the instance's request scheduler (concurrency, rate limit,
  `Retry-After`, budget). Never call `fetch` around it.
- Honor the use case's cancellation signal in every loop and request.
- Prefer the fast change feed and fingerprints over listing records. A change that adds
  requests to an incremental pull with no changes needs a measured reason.

## Don't

- Add features, MCP tools, skills or commands outside `docs/adr/0010-v1-scope.md`
  without an ADR.
- Put logic in `packages/cli`, or I/O in `domain/`.
- Copy v1 code wholesale. Port behavior test-first.
- Weaken a test, a boundary rule or a budget to make something pass. Fix the cause or
  raise it.
- Mark work done while `bun run verify` fails, or claim something was verified that
  wasn't run.

## Commits

Conventional prefixes: `feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `build:`, `ci:`,
`chore:`, with a scope where useful, for example `feat(sync): ...`. One logical change
per commit. Reference the ADR when a commit implements one.
