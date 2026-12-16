# 017. The local console, phase 1 (the accelerator manager): plan

- Status: C1 to C3 and U1 to U5 built (2026-12-13); U6, the walk on a development instance,
  waits for the owner. Builds ADR-0071 (accepted), phase 1.
- Decision: ADR-0071
- Spike: `spike-console.md`

## 1. Goal

In a workspace whose instance is already onboarded, a person who uses no terminal enables an
accelerator module from a web page: they see the pack's modules on the instance, choose, answer
only what the install lacks, read the plan, approve it, follow the run, continue after a stop and
read the report.

Phase 1 does not add an instance, fetch a pack or list workspaces (phase 2), and has no screen
for other commands (phase 3).

## 2. What the person sees

1. **The board.** The instance (name, kind, the user it acts as), the pack and its version, and
   one tile per module: installed (with the report that shows it), ready, needs components the
   install activates, not entitled, blocked (and why). The modules are grouped by process or by
   licence (ADR-0072; the owner's review of the first board, 2026-12-14, which listed 88
   modules in one table). A banner when an install stopped, with **Continue**.
2. **Enable.** The person ticks modules or picks a profile. The page asks only what
   `accelerator status` says that selection needs: a sign-in, the client's licences, demo data
   or a folder of the client's data, a domain.
3. **The plan.** The page runs `accelerator install --sync` and shows the plan's data in
   sections: what it activates and installs, the modules and their update sets, what it leaves
   out and why, missing fields, the data, the jobs to run once, the problems that block it.
4. **Approve and install.** Runs the same command with `--confirm <plan id>`. Steps appear as
   they finish. **Stop** cancels the run.
5. **The result.** Done, or stopped at a step with its reason and **Continue**; the report's path.

## 3. Steps (test first, each one commit)

### In the registry and core (CLI commands too)

| # | Test (behaviour) | Build |
|---|---|---|
| C1 | `it("says which modules the committed reports show installed")`, `it("says what a selection still needs: licences, a data source, a domain")`, `it("names an install that stopped and what it was asked")`, `it("reads no instance")` | `core/accelerators/application/pack-status.ts` over the existing ports; `registry/accelerator-status.ts` (`readOnly`, no `mcp`); `bun run docs` |
| C2 | `it("pulls and integrates before it plans, when asked")`, `it("refuses --sync with --confirm")` | `sync` on `InstallQuery`; `installPack` calls the existing `refresh` step before `planInstall` |
| C3 | `it("keeps what the install was asked, so a stopped one continues without retyping")`, `it("reads a journal written before, without the request")` | `request` on `InstallRecord`, written at start |

### The console (an interface: no logic)

| # | Test (behaviour) | Build |
|---|---|---|
| U1 | Safety invariants: `it("refuses a request without the token")`, `it("refuses another Host")`, `it("refuses another Origin")`, `it("exchanges the token for a cookie and takes it out of the address")` | `cli/src/console/guard.ts`, pure |
| U2 | `it("lists every use case with its input as JSON Schema")`, `it("runs a use case through executeUseCase")`, `it("streams a run's progress, then its output")`, `it("gives an error its code and hint")`, `it("passes a secret to the run that asked, and keeps it out of the events")`, `it("cancels a run")` | `cli/src/console/runs.ts`, `console-handler.ts`: a `(Request) => Response` function built from the registry, tested with fake use cases, no network |
| U3 | `it("listens on 127.0.0.1 only")`, `it("keeps a quiet event stream open")` (spike finding 2); the command appears in `--help` | `adapters/console/loopback-server.ts`, `open-browser.ts`; `snagentic ui` wired like `mcp`; the page embedded as a build entry point |
| U4 | Views are pure functions of the use cases' output, tested on their HTML; the enable flow is a reducer, tested step by step | `packages/console`: the page, bundled by Bun, with its own `tsconfig` (DOM); an `arch` rule: it imports types only |
| U5 | The command reference and help golden files | `docs/guides/console.md`, getting started, changelog, `AGENTS.md` layout |
| U6 | A walk on a development PDI: board, plan with `--sync`, approve, a stop and a continue | With the owner: installs on a shared PDI are coordinated |

## 4. Decisions taken in this plan

- **The API is three routes over the registry**: the use cases, a run, a run's events. The page
  gets instances from `instance list` and packs from `accelerator list`, like any caller.
- **`accelerator status` reads the keychain to say whether a sign-in is stored.** It returns
  only yes or no. It calls no instance.
- **"Installed" is what the committed reports show** (ADR-0071, open item 2), and the board says
  so. Verifying against the instance is not in phase 1.
- **`--sync` belongs to the plan.** The confirmed run's plan must match the approved one, whose
  id holds the mirror's commit, so `--sync` with `--confirm` is refused.
- **A destructive use case keeps its own confirmation.** Install runs only with the plan id the
  page showed. The server adds no second mechanism.
- **No library in the page.** Views are functions from data to HTML; the bundle is built by Bun.

## 5. Checked, and how

- The guard, the runs, the three routes, the page's flow and its views: unit tests, no network.
- `snagentic ui` put together: a test over a real loopback socket (token exchange, the page,
  the list of use cases, a run and its events, a stop).
- In a browser (Chrome, macOS), from source, against a scratch workspace with the test pack
  `minimal`, one development and one production profile, and no reachable instance: the token
  leaves the address and the cookie is not readable by the page; the board; a profile ticked;
  the enable screen; the sign-in prompt and **Stop**; the production instance read and not
  installable, and an install on it refused by the server when asked directly; `Ctrl-C` stops
  the console and frees the port.
- The grouped board (ADR-0072), in a browser from source: `itsm` 0.25.0 with the processes
  added on a branch of the pack, on a copy of the `pdi15` workspace whose instance address was
  replaced, so no instance could be reached. By process (11 groups) and by licence (4), the
  counts, folding one group and all, a module's details, only what is not installed.
- The plan, the run in progress and the result screens were looked at in a browser from the
  tests' sample data only. No install has run from the page against an instance: that is U6.

## 6. Open

- U6 needs a development instance and the owner's go: it installs.
- A run on Windows x64 and Linux x64 (spike, "still owed").
- Errors' hints name CLI commands; the page shows them as text (ADR-0071, consequences).
- The browser is opened with the address, token included, as an argument of the system's
  opener, so another account signed in to the same computer can read it from the process list
  while the opener runs. `--no-open` avoids it. Closing it needs a second, single-use address.
- A module already installed cannot be ticked: installing a newer version of an installed
  module from the page is ADR-0071's open item 3.
- The page's one type assertion (`outputOf` in `packages/console/src/api.ts`): it trusts the
  output the server validated against the use case's schema, since the page carries no schema
  library.
