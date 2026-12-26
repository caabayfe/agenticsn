# snagentic

**Build ServiceNow with any coding agent, in git, with guardrails.**

snagentic mirrors a ServiceNow instance's metadata into a git repository, so developers and
their coding agents (Claude Code, GitHub Copilot, Codex, Cursor…) can understand and review it
as files, and write changes as **Fluent**, the ServiceNow SDK's TypeScript. Changes go back to a
**development** instance through a validated, reviewed plan, loaded the way the platform records
them, into a normal update set. Test and production stay read-only by construction.

```text
ServiceNow instance ──pull──▶ read-only mirror ──▶ adopt ──▶ agent + developer edit Fluent source
        ▲                                                              │
        └──── push: fluent/load (development only) ◀── plan ◀── validate (platform rules)
```

> Status: **v2.41.0**. Sync, knowledge, guardrails, Fluent authoring delivered to development instances, verified documentation, and accelerators installed by plan.
> See the [changelog](CHANGELOG.md) and the [roadmap](docs/product/overview.md#roadmap).

## Why

ServiceNow work happens in the browser, one record at a time. Teams can't easily see what
already runs on a table, review a change before it lands, or let a coding agent help, because
the agent can't see the instance. Generic AI assistants then write code that ignores what
already exists and breaks platform practice.

snagentic puts the whole instance on disk, gives agents the right ServiceNow tools and
advice, and enforces checks in code instead of trusting prompts.

## What it does

| | Capability | Commands and tools |
|---|---|---|
| **Develop** | Mirror every metadata record into git and keep it fresh with almost no instance load; adopt records into Fluent source with the ServiceNow SDK; push a reviewed plan to a development update set, recorded as the platform records it | `pull`, `integrate`, `adopt`, `status`, `plan-push`, `push` |
| **Understand and audit** | Find anything in the instance in milliseconds; explain a table's behavior in execution order (client scripts, UI policies, business rules, notifications, ACLs); show who uses a record | `find`, `describe`, `update-sets`, `plugins` |
| **Guardrails** | Advice before building (least custom option first); 43 platform rules for security, performance, upgradability, manageability and UX (24 script rules; 7 record, ACL, role and flow checks; 6 Fluent build and workspace checks; 5 documentation and accelerator checks; 1 listed but not checked yet), reporting only what a change introduced; checks after each agent edit, at commit and inside `push` | `advise`, `validate`, `check`, hooks |
| **Agents** | Bundled investigate/develop MCP profiles (legacy interface: 13 tools), eight workflow skills at user level, workspace instructions and host hooks, installed with one command | `mcp`, `agent install` |

## Safe by design

- **Production is read-only by construction.** For test and production instances, write
  commands are not registered at all, and the credential must hold `snc_read_only`, checked
  before every connection.
- **Every push is gated.** It needs a plan id, passing validation (or a committed, expiring
  waiver), the confirm flag and unchanged records on the instance. It loads only into its own
  update set, verifies each load was captured and reads it back; an edit someone made on the
  instance is never overwritten silently.
- **The SDK never holds a credential.** It runs inside snagentic and reads the instance through
  snagentic's own connection, limited to reads.
- **Light on the instance.** Keyset paging, named fields, an adaptive request scheduler.
  An incremental pull with no changes costs 22 small requests and about 4 seconds.
- **No secrets on disk.** Credentials (a password or an OAuth client) live in the OS keychain or environment variables, each
  bound to the instance URL and kind it was stored for, so editing a file can't redirect it
  or make production writable ([credentials](docs/guides/credentials.md)).
  snagentic sends instance data nowhere except your machines and your git server; what your
  coding agent reads goes to that agent's model provider, under your agreement with it.
- **Enforcement isn't left to the agent.** Skills and instructions guide it; hooks,
  permission rules, the git pre-commit hook and the push gate enforce.

Details: [security and governance](docs/product/security-and-governance.md).

## Install

macOS (Apple silicon) and Linux:

```sh
curl -fsSL https://github.com/caabayfe/agenticsn/releases/latest/download/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://github.com/caabayfe/agenticsn/releases/latest/download/install.ps1 | iex
```

Windows x64 is a **preview**. Every command's test suite passes on the Windows CI runner: pull,
integrate, plan-push, push, validate, check, `find`, `describe`, `advise`, `docs`, agent install
and its hooks (Claude Code and Copilot CLI), accelerator installs, `upgrade` and `install.ps1`.
What is not yet the same as on macOS:

- the Fluent SDK worker holds no credential and runs at **low integrity** in a job on Windows:
  it can't write outside its build copy or start another program, but unlike on macOS it can
  still reach the network ([ADR-0044](docs/adr/0044-the-sdk-runs-in-a-worker-without-credentials.md),
  [ADR-0055](docs/adr/0055-the-sdk-worker-on-windows-runs-at-low-integrity.md); closing the
  network needs an AppContainer, not built);
- it has not yet been run end to end against an instance by a developer on Windows, only in CI;
- the Windows Credential Manager, which holds the instance secret, lets any program you run read
  it (macOS asks per application).

Test files that still fail there, if any, are listed in
[`tests/windows-known-failures.txt`](tests/windows-known-failures.txt).

One self-contained binary; its only prerequisite is `git`. The installers check SHA-256 sums.
The binaries aren't signed yet, so Gatekeeper and SmartScreen may warn on first run.

## Quick start

```sh
snagentic onboard dev --url dev12345 --username svc_snagentic   # workspace, profile, sign-in, check, pull, integrate
snagentic agent install        # instructions, skills, hooks and MCP (--host claude|copilot)
```

Then ask your agent, for example: *"Why does the assignment group change when I save an
incident?"* or *"Make Business service mandatory for P1 incidents."*

The full walkthrough is in [getting started](docs/getting-started.md); every command and
MCP tool is in the [command reference](docs/reference/commands.md).

## Documentation

| For | Read |
|---|---|
| Stakeholders and decision makers | [Product overview](docs/product/overview.md) |
| Security and architecture reviewers | [Security and governance](docs/product/security-and-governance.md) |
| Users | [Getting started](docs/getting-started.md), [command reference](docs/reference/commands.md) |
| Everyone | [Start here](docs/guides/start-here.md) (by role, a 10-minute path, troubleshooting), [glossary](docs/guides/glossary.md), the [product videos](media/product-videos/README.md) |
| Onboarding and sync | [Onboard an instance](docs/guides/onboarding.md) (`snagentic onboard`; macOS, Linux, Windows), [sync: pull, integrate, keep fresh](docs/guides/sync.md) |
| Without a terminal | [The console](docs/guides/console.md) (`snagentic ui`): connect an instance and enable accelerator modules from a web page on your own computer |
| Building a change | [Build a new capability: a worked example](docs/guides/build-a-capability.md), [with spec-driven development](docs/guides/spec-driven-development.md), [recipes for everything else](docs/guides/recipes.md) |
| Documenting | [Generate verified documentation](docs/guides/generate-documentation.md) |
| Teams | [Team mode: one pull per instance](docs/guides/team-mode.md), with a scheduled CI pull template |
| Contributors | [AGENTS.md](AGENTS.md), [extending snagentic: use case, rule, skill](docs/guides/extend-snagentic.md), [the live tests and their nightly run](docs/guides/live-tests.md), [requirements](docs/architecture/significant-requirements.md), [decisions (ADRs)](docs/adr/README.md) |
| Evidence | [Pull baseline](docs/reports/pull-baseline-pdi.md), [performance targets](docs/reports/v1.0-targets.md), [agent evaluation baseline](docs/reports/agent-eval-baseline-2026-10-06.md) |

## Build from source

Requires [Bun](https://bun.sh) at the exact version in `.bun-version` (1.5.0) and git;
`bun run verify` fails on any other version.

```sh
bun install
bun run verify      # typecheck, lint, architecture rules, size limits, tests
bun run build       # writes dist/snagentic
```

## License

The license hasn't been chosen yet ([ADR-0008](docs/adr/0008-commercial-boundary.md)).
Until then, all rights are reserved.
