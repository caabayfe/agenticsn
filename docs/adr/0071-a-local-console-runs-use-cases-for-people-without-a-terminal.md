# 0071. A local console runs use cases for people who don't use a terminal

- Status: Accepted (product owner, 2026-12-13), pending a run on Windows. Asked for as "an
  interface to manage the accelerator build and maintenance: if I want to enable a new module, I
  open the webapp, and run the installation", which "manages the sync and any additional
  information that might be needed"; then "managing all instances and do all actions from there",
  "phase by phase"
- Spike: `specs/017-local-console/spike-console.md`
- Date: 2026-12-13
- Requirements: G1, G2, ASR-02, ASR-03, ASR-05, ASR-08, ASR-10, ASR-15
- Amends: 0002 (a fourth interface, for people), 0003 (the registry generates it
  too), 0004 (a local process on the person's machine), 0010 (adds the console to scope), 0056
  (item 5: the accelerator steps move into the product, in phase 2)
- Amended by: 0072 (the board groups a pack's modules by process and by licence), 0076 (settings
  are saved: decision 4), 0077 (how the accelerator screens are arranged)
- Relates to: ADR-0011 (enforcement layers), ADR-0012 (production read-only), ADR-0020 (instance
  trust), ADR-0038 (accelerator install), ADR-0054 (each developer signs in as themselves),
  ADR-0059 (licences)
- Evidence: read on `main` a214f72b (2.36.0):
  - every interface runs a use case through `executeUseCase` (`registry/execute.ts`): it
    validates the input, checks the instance is a development one when the use case writes,
    takes the lock, runs the handler and validates the output. `cli/run-cli.ts` builds the CLI
    from the registry and names no use case;
  - a use case reports progress and honours a cancellation signal (`RunControl`), and asks for a
    secret through a port (`SecretReader`; the only implementation reads the terminal);
  - `docs serve` already serves pages from the binary on 127.0.0.1
    (`adapters/documentation/static-site-server.ts`), and the build already embeds the packs and
    the SDK's type files as entry points of their own (`scripts/build.ts`);
  - `accelerator install` returns its plan as data (`registry/accelerator-install-view.ts`) and
    runs it with `--confirm <plan id>`; a run that stopped resumes with the same command;
  - `installPack` plans from the mirror and does not pull: a mirror never pulled is a plan
    problem ("pull <instance> first", `plan-install.ts`). Only the confirmed run pulls and
    integrates;
  - no use case says which modules are installed on an instance. `PackWorkspace.installedModules`
    reads it, for the plan's own use and without versions, from the install reports committed
    under `accelerators/installs/<instance>/`. `accelerator check` says whether a module can be
    installed, not whether it is;
  - pinning a pack, the regression property and retiring a profile are in the accelerator team's
    `onboard-pdi.sh` (279 lines; bash, curl, python3) and its PowerShell port (ADR-0056, item 5);
  - a command finds its workspace from the current folder or `--workspace`; nothing lists a
    person's workspaces;
  - the release binaries are not signed (`docs/getting-started.md`).

## Context

Many members of the accelerator team use neither a terminal nor a coding agent. To enable a
module on an instance today, a person must:

- open a terminal in the right workspace;
- know that the mirror must be pulled before the install can be planned;
- know the install's options: a profile or modules, the client's licences, demo data or a folder
  of customer data, a domain;
- read the plan in the terminal and copy its id into a second command;
- after a stop, read the report and run the command again.

The steps before that (the workspace, the sign-in, the pack) are in a script outside the product.

The product owner asked for a web app that does this for them: first the accelerators, then every
instance and every action, one phase at a time.

Three accepted decisions bound the answer:

- ADR-0004 rejected a central server, and ADR-0010 keeps a hosted service, an approval store and
  durable jobs out of scope: they are what buried v1.
- Credentials live only in the OS keychain, bound to the instance (ADR-0020, ADR-0054).
- An interface holds no logic and is generated from the registry (ADR-0003): v1's second
  interface was written by hand and drifted.

## Decision

1. **A fourth generated interface: the local console.** `snagentic ui` starts a process on the
   person's machine that serves a web page and opens it in the browser. Like `snagentic mcp`, it
   is an interface over the registry, not a use case. It is for people: agents keep the CLI and
   MCP, and nothing depends on the console (ASR-01).

2. **The server offers the registry and nothing else.** Three operations:
   - list the use cases: name, help metadata, flags, and the input schema as JSON Schema;
   - run one, through `executeUseCase`, in a workspace given as the CLI's `--workspace` is;
   - follow a run: its progress events, a request for a secret, its output or its error; and
     cancel it.

   No endpoint is written for one use case. Every guarantee enforced in `executeUseCase` and
   below therefore holds unchanged, and a use case added to the registry appears in the console.

3. **Screens hold no logic.** A screen calls use cases and shows their output. Ordering, retries,
   classification and "what is still missing" are computed by a use case, as `onboard` does
   (ADR-0056). The page's code imports the types of the registry's schemas and nothing else of
   the product; `bun run arch` enforces it.

4. **Local only, and nothing durable.**
   - The server listens on 127.0.0.1. There is no option for another address.
   - A token is made at each start, given to the browser in the address it opens, and kept in
     memory only. Every request must carry it.
   - A request with another `Host` or `Origin` is refused, so a web page open in the browser, or
     a name that resolves to 127.0.0.1, cannot drive it.
   - In phase 1 a console serves the workspace it started in. From phase 2, when it lists every
     workspace, there is one console per person: a second `snagentic ui` opens the one that is
     running.
   - It keeps no state of its own. A run it was following when it stopped resumes as that use
     case resumes: for an install, by running it again (ADR-0038). There are no durable jobs and
     no approval store (ADR-0010 unchanged).

5. **Secrets go from the page to the run that asked, then to the keychain.** A use case that
   reads a secret (`auth login`, `onboard`) asks through the same `SecretReader` port. The
   console's implementation shows a password field on the page of that run and passes the value
   to that run only. It is never in the run's events, a log, the address or the browser's
   storage. The console gives an agent nothing the CLI does not: the same use cases, behind a
   token its shell does not hold, and it still has no password.

6. **Instance kinds are derived, never written per screen.**
   - The console offers a use case for an instance only when the registry registers it for that
     instance's kind (ADR-0012, layer 3), from `requiresDevelopmentInstance` and the profile.
   - A `destructive` use case runs only from a screen that shows what will change and asks: for
     an install and a push, that is the plan and its id, as on the CLI.
   - Every screen shows the instance's kind and the user it acts as (ADR-0054).

7. **Three phases.** Each is usable on its own and has its own spec. A use case a phase adds is
   a CLI command too.

   | Phase | The person can | New in the registry |
   |---|---|---|
   | 1. Accelerator manager | In an existing workspace: see a pack's modules on an instance, enable modules or a profile, read the plan, approve it, follow the run, continue after a stop, read the report | `accelerator status`; the install plan syncs first and says what it lacks |
   | 2. Every instance | Start the console from a shortcut; see every workspace and instance; add an instance; get a pack at a release; retire a profile | Packs fetched by the product; a list of workspaces; `onboard` as it is |
   | 3. Every action | Run any everyday use case from a form generated from its input schema | None |

   - **`accelerator status <pack> <instance>`** (read-only) gives each module's state: installed,
     with the report that shows it; ready; needs components the install activates; not covered
     by the stated licences; blocked, and why. It also names an install that stopped and can
     continue.
   - **The plan prepares itself.** Asked to (`--sync`), `accelerator install` without `--confirm`
     pulls and integrates before it plans. Its output names, as data, what it still needs from
     the person: a sign-in, an instance that is awake, the licences, the data source. The page
     asks for those and nothing else.
   - **Phase 2 replaces the script.** A pack is fetched at a named release into a place the
     product owns and never edits, which the workspace then names. The workspaces are the folders
     under one root (default `~/snagentic`), found by their manifest; no file lists them.
   - **Phase 3 leaves out** `mcp`, `hook` and the use cases whose help section is Internal.

8. **What the console is not.** It has no file editor, diff viewer, git or pull-request screen,
   chat or model (ADR-0019, item 3, unchanged). It cannot be reached from another machine, and
   there is no hosted version. Building a feature stays with the coding agent.

## Consequences

- A person enables a module without a terminal. In phase 1 the instance must already be
  onboarded; phase 2 removes that.
- `accelerator status` and a plan that syncs help the CLI and agents as much as the console.
- The repository gains a second kind of code (a web page) with its own tests. The size limits
  apply to it. The spike decides whether it needs a library; none, or one small one, is preferred.
- A local HTTP surface is new. The tests for the token, `Host`, `Origin` and the loopback address
  are safety invariants: never weakened.
- The console is a long-lived process. The instance's lock applies between it and the CLI as
  between two CLI commands.
- Hints name CLI commands ("run: snagentic pull"). The console shows them as text until errors
  carry a next action as data, which is a later decision.
- The binary grows by the page's files. It is still one executable whose only prerequisite is
  `git` (ASR-05); a browser is assumed.
- The spike (2026-12-13) proved, on macOS arm64 and Linux arm64, the page's files embedded in the
  compiled binary, a run's events reaching the page as they happen, and a JSON Schema for every
  input schema in the registry. It found that an event stream must switch off the server's idle
  timeout, or a quiet step cuts it after 10 seconds. Still owed: a run on Windows x64 and on
  Linux x64, where the binary compiled but was not run.

## Open items for the product owner

1. **How team members get NTT DATA's packs** (phase 2). The pack repository is private.
   Proposed: release archives fetched with the person's git platform sign-in and checked as
   `upgrade` checks a binary (ADR-0043).
2. **Where "installed" comes from** (phase 1). The committed reports are per workspace: two
   people with their own workspace for one instance see different boards unless they share the
   workspace's git remote. Accepted as proposed (2026-12-13): read the reports and say so on the
   board; decide in the phase 1 spec whether to verify against the instance (each module's
   update set, read live as ADR-0018 does).
3. **Moving an instance to a newer pack version.** Proposed: the console adds no upgrade logic;
   it shows what `accelerator install` plans with the newer pack.
4. **The password field.** Proposed: a field in the page, the same on every platform, rather
   than a prompt of each operating system.
5. **Signing.** A macOS Developer ID with notarization and a Windows signing certificate remove
   the first-run warnings. It is a cost decision, independent of the phases.

## Alternatives considered

- **A hosted web application.** It needs every instance's credential on a server, workspaces and
  long runs on a server (durable jobs), and customers' metadata off the person's machine.
  ADR-0004 and ADR-0010 exclude each of these. Rejected. A read-only team view built from the
  reports committed to git needs no credential, and can be decided later.
- **A desktop application (Electron, Tauri).** A second toolchain and a second artifact to
  release, sign and update, for what is packaging. A shortcut that starts the console gives the
  same result.
- **A VS Code extension.** One host, and a second runtime with its own code: the shape that
  drifted in v1, and ADR-0010 excludes the proprietary extension.
- **The coding agent as the interface.** Signing in, onboarding, installing and upgrading are
  deliberately not MCP tools: a secret never passes through an agent, and a platform admin
  accepts the install plan (ADR-0038). The people this is for don't use agents.
- **A menu in the terminal.** It is still a terminal, and it shows a plan or a report poorly.
- **Screens with endpoints and logic of their own.** The first screens come sooner, but it is a
  second interface written by hand: what ADR-0003 exists to prevent.
