# snagentic: security and governance

*For security, architecture and platform reviewers. Covers snagentic 2.x.*

This document explains where instance data goes, how credentials are handled, what can
write to ServiceNow, and which controls are enforced in code rather than left to an agent.
Each statement links to the decision record (ADR) behind it.

## Architecture at a glance

```mermaid
flowchart LR
    subgraph Dev["Developer machine"]
      AG[Coding agent] -- "MCP (stdio) / CLI" --> SNAG[snagentic binary]
      SNAG --> WS[(Workspace<br/>git repository)]
      KC[(OS keychain)] --> SNAG
    end
    SNAG -- "REST, TLS<br/>through a request scheduler" --> SN[(ServiceNow<br/>instance)]
    WS -- "git push / pull" --> GIT[(Your git server)]
```

- **One self-contained binary** on the developer's machine (and later in CI). There's no
  snagentic server, cloud service or telemetry ([ADR-0004](../adr/0004-deployment-topology.md)).
- **Agents talk to the binary over stdio** (MCP) or by running the CLI. They never receive
  instance credentials.
- **Instance data** goes to the workspace git repository, which is separate from application
  code, and from there to your git server. What a coding agent reads goes to that agent's
  model provider under your agreement with it. snagentic doesn't send data anywhere else.

## What is stored on disk

| Stored | Not stored |
|---|---|
| Metadata records (`sys_metadata` classes): scripts, configuration, child rows such as flow steps and layouts | Business records (incidents, users, CMDB data) |
| Plugin and store app inventory | Password fields: fields of a password type, and fields with secret names, are never written |
| A local search index, rebuilt from the files at any time | System property values, except switches and limits (below) and explicitly allow-listed properties |
| Push plans and a push journal (local state, not committed) | Credentials of any kind |
| | Mail accounts, connection aliases and connections, and the code of protected scripts (ADR-0034) |

A property's value is kept only when the property is a boolean, an integer, a choice, a colour,
a date or time format or a time zone; it isn't private; its name doesn't look like a secret; and
the value has the shape of its type (ADR-0034). Every other value, strings and passwords
included, is redacted.

Pulls also scan what they write for high-confidence secrets and redact them, and `adopt`
refuses a record that carries one (ADR-0035). Redaction happens before anything is written. A field that was redacted can't be pushed back;
the plan tells the user to set it on the instance. An update set export leaves out the updates
that would set a secret, and lists them so they can be moved by hand.

## Credentials

- Stored only in the **OS keychain** (macOS Keychain, Windows Credential Manager, Linux Secret
  Service) or in **environment variables** for CI. Never in files, logs, error messages or
  commits.
- **Bound to the instance they are for**
  ([ADR-0020](../adr/0020-instance-trust-outside-the-repository.md)). The keychain item holds
  the password together with the instance's address and kind. The password is used only while
  `instance.yaml` still matches, so editing the file (even from a shell) cannot send it to
  another host or make a production instance writable. In CI, `SNAGENTIC_<NAME>_URL` and
  `SNAGENTIC_<NAME>_KIND` pin the password the same way. How to set it up and troubleshoot it:
  [credentials and instance trust](../guides/credentials.md).
- **Checked at login.** `auth login` tries the password before storing it, and refuses a test
  or production credential without `snc_read_only`, or a development profile whose credential
  has it. Agents are not allowed to run `snagentic auth`.
- **Password or OAuth client.** Either a user password or an OAuth client id and secret
  (client credentials grant,
  [ADR-0021](../adr/0021-oauth-client-credentials.md)). Access tokens are kept in memory
  only.
- **Checked against the signed-in session.** Role checks, the login check and push
  authorship use the user the instance actually signed in, and snagentic refuses to operate
  when that user differs from the one in `instance.yaml`.
- Each developer uses their **own** ServiceNow account, so update sets and audit history show
  real authorship.
- `snagentic doctor --instance <name>` checks connection, roles and timestamp handling.

## Instance kinds: production is read-only by construction

Every instance profile has a kind: `development`, `test` or `production`
([ADR-0012](../adr/0012-production-read-only-by-construction.md)).

| | development | test, production |
|---|---|---|
| Pull, status, update sets (read) | yes | yes |
| `push`, `adopt`, `plugins activate`, `apps install`, `apps update`, `accelerator install` | yes, gated | **not registered**: the commands and MCP tools don't exist for these instances |
| Credential requirement | normal developer roles | must hold `snc_read_only`; checked **before every connection**, refused otherwise |
| Adding the profile | — | needs an explicit `--acknowledge-read-only` |

snagentic never uses "reads" that write: no background scripts, debug properties, job or
flow execution, cache flushes or impersonation.

## The write path

Only development instances are written: by `push`, by plugin and store application
activation, and by accelerator installs, which run the same push for each module. A push needs
every one of these:

1. **A plan id** from `plan-push`, bound to the exact content of the workspace. If anything
   changes after planning, the push is refused.
2. **A passing gate:** `validate` finds no blocking finding, or each one is covered by a
   waiver in `waivers.yaml` with a rule, path, reason, approver and expiry date. Which copy of
   the file the gate reads depends on the mode (ADR-0058):
   - **Team mode** (the instance profile names a shared mirror): only waivers on the reviewed
     branch apply, that is the default branch of that git remote as the clone last fetched it,
     for example `origin/main`. A waiver that is only on the developer's branch, or not
     committed, waives nothing, and the plan says so: open a pull request for it, and fetch
     once it is merged. The gate fetches nothing itself. If the clone has no record of the
     remote's default branch, no waiver applies (`git remote set-head origin --auto` records
     it).
   - **Solo mode:** the gate reads `waivers.yaml` as committed on the current branch.
     Uncommitted changes are reported and don't apply. The plan lists every waived finding
     with its approver and reason, for the person who confirms the push.

   In both modes a waiver path must start with `source/<scope>/`, so no waiver covers a whole
   workspace, and the expiry is at most 366 days ahead. The approver is text, not a checked
   identity: in team mode, who approved is the reviewer of the pull request. Where the host
   runs snagentic's hooks (Claude Code, Copilot CLI), they refuse an agent's edit to the file,
   and Claude Code also has a permission rule for it; other hosts have no such protection.

   Limits: the team rule is as strong as the review of the default branch, so protect that
   branch and require review. The gate reads the clone's own record of that branch and the
   committed profile; both are files on the developer's machine. The pull request check and
   branch protection are the controls that don't depend on it.
3. **The confirm flag** (`--confirm`, or `confirm=true` over MCP). `push` refuses without it.
   What asks the user depends on the host:

   | Host | What asks the user before a push |
   |---|---|
   | Claude Code | A permission rule (`ask`) on the `push` MCP tool and on `snagentic push` in the shell: the host prompts the user |
   | Copilot CLI | No ask rule. It runs snagentic's hooks, and they don't ask about a push |
   | Codex | No ask rule and no hooks |

   The MCP tool is also marked destructive, a hint each host handles in its own way. On a
   host without an ask rule the flag is an instruction to the agent, not a control. The
   controls that always apply are the plan id, the gate and development-only writes.
4. **An unchanged remote base:** each record is compared with the version last pulled. If
   someone changed it on the instance since then, the push stops.
5. **No collisions** with records held in another open update set, unless overridden
   explicitly. A Default update set never counts: it is the platform's catch-all, not
   someone's work in progress.

The push writes into its own update set, `snagentic: <branch> [<scope>]`, restores the user's
current update set afterwards, journals each step before writing, verifies each write was
captured, and never retries a write automatically. It deletes only what the source deletes
(`Now.del`), and the plan lists each deletion. An accelerator's install also deletes the records of
its own that the new version no longer has. Its plan names each one, nothing goes before a person
approves the plan, and a record somebody changed on the instance stops it
([ADR-0095](../adr/0095-an-install-deletes-what-the-new-version-no-longer-has.md)).

## Enforcement layers

Skills and instructions guide an agent; **they never count as enforcement**
([ADR-0011](../adr/0011-enforcement-layers.md)). Guarantees come from code, credentials, git
and CI:

| # | Layer | What it stops | Status |
|---|---|---|---|
| 1 | Host hooks: refuse edits to protected files (including the hook settings themselves), `check` after each edit, `validate` before the agent ends its turn | Agent mistakes, immediately | Claude Code, Copilot CLI |
| 2 | Host permission rules and a shell hook: deny direct HTTP to the instance, deny skipping git hooks, ask before every operation that writes to an instance or can't be undone | The agent working around snagentic | Claude Code; Copilot CLI (shell hook, no `ask`) |
| 3 | Push gate (above) | Unvalidated pushes through the tool | **Yes** |
| 4 | Git pre-commit hook running `validate` | Bad commits | **Yes** |
| 5 | Git server branch protection and CI checks | Anything merged, whoever wrote it | Planned (CI templates) |
| 6 | Credential isolation: in governed mode only CI can write | Every direct-API bypass | Planned |
| 7 | Update-set validation in CI before promotion | Browser-built work promoted through CI | Planned |
| 8 | ServiceNow roles, checked by `doctor`; `snc_read_only` for test and production | What a credential can do at all | **Yes** |
| 9 | Optional promotion guard app on test and production | Everything, including manual promotion | Planned |

Hooks fail open, so a broken hook never blocks a developer. That is acceptable because the
push gate and the git hooks hold regardless. Copilot CLI reads the hooks from
`.claude/settings.json`; it does not apply Claude Code's permission rules, so the shell hook
refuses the same commands. The shell hook matches command text, so it stops an agent's
mistakes, not a determined bypass; layers 3 to 9 cover that. VS Code runs these hooks only
with `chat.useClaudeHooks` enabled, and the Copilot cloud agent doesn't run them.

## The runtime inside the binary

The binary is a compiled Bun program, and the runtime inside it reads two environment variables
before snagentic's own code starts:

- `BUN_OPTIONS` gives the runtime arguments of its own. snagentic refuses to start when it is
  set (`runtime-options-set`): it runs only with the options it was built with. The runtime has
  applied the options by then, so the refusal stops the command; it does not undo them.
- `BUN_BE_BUN` makes the runtime start as itself and not as snagentic. No snagentic code runs
  in that mode, so snagentic cannot refuse it, and Bun 1.4 has no build option that turns it
  off.

The environment that starts the binary is therefore trusted input, like the binary's own file.
What snagentic does about it: the binary reads no `bunfig.toml`, `.env`, `tsconfig.json` or
`package.json` from its working directory; its SDK worker starts with a reduced environment
(ADR-0044); the MCP configs and hooks the agent pack writes set neither variable; the shell hook
refuses commands that set them (guidance, layer 2); and `doctor` fails when a committed MCP
config or the host's settings file sets one.

## Guardrail content

`validate` applies 43 rules, each with an id, severity, rationale and remediation, in five
categories:

- **Security**, for example no dynamic code evaluation, no credentials in scripts, no
  concatenated encoded queries, no ACL scripts that grant unconditionally.
- **Performance**, for example no queries inside loops, no `GlideRecord` or synchronous
  calls in client scripts, no `current.update()` in business rules.
- **Upgradability**, for example no DOM manipulation in client scripts. *Prefer not to modify
  out-of-box records* is listed but not checked yet.
- **Manageability**, for example new scripts need a description, and scripts must parse.
- **User experience.**

Only findings a change introduces are reported; what already exists in the base version is
left out, matched by rule, field and line. Lines flagged as containing credentials are masked
in every finding.

## Live queries

The `query` commands (`query table`, `query record`, `query aggregate`, `query schema`) and
the matching tools of the investigate MCP profile read live rows from an instance
([ADR-0057](../adr/0057-bundled-user-skills-and-mcp-profiles.md), amendment A1). They write
nothing to the instance. Unlike the mirror, they can read business records.

**Which instances.** On a `development` instance they run. On a `test` or `production`
instance they are off: each of the four commands is refused with the code
`live-queries-disabled`, before the instance is called. To turn
them on for one instance, add this to `instances/<name>/instance.yaml` and commit it, so the
decision passes the team's review:

```yaml
live_queries:
  enabled: true
```

The setting is read from the file in the workspace, like every other profile setting; snagentic
does not check that the change is committed. On a development instance the key has no effect.
The credential checks above still apply to an enabled test or production instance.

**The query log.** Every live query that passes the checks below on the instance kind, the
table and the filter syntax is recorded before its first request, on every kind of instance:
one line in `.snagentic/<name>/live-queries.jsonl`, in the workspace's local state, which git
ignores. A line holds the time, the instance's name and kind, the user name the profile signs
in with, the command (`table`, `record`, `aggregate` or `schema`), the table, and the field
name and operator of each filter condition. It never holds a filter's values, the fields
asked for, the rows returned, or a credential. Each page of a paged query is one line. If the
line cannot be written, the query is refused (`live-query-log-unavailable`) and not run. The
log is local to one clone: it is not sent anywhere, not rotated, and whoever can write the
workspace can change it.

The validator enforces these bounds on every kind of instance:

- **Tables.** A table whose name contains `credential`, `oauth`, `certificate`,
  `private_key`, `sys_auth`, `sys_user_token`, `sys_user_session` or `sys_user_preference` is
  refused. Every other table the credential can read can be queried, business tables such as
  `sys_user`, `incident` and `sys_email` included.
- **Fields.** 1 to 40 named fields, each checked against the live dictionary.
- **Filters.** Literal comparisons only, at most 32 terms and 4,096 characters; no scripts
  or dynamic filters. Each `^NQ` branch needs an equality or `IN` on `sys_id` or a unique
  field, or `sys_updated_on` bounds at most 31 days apart. A field whose values are masked in
  output cannot be used in a filter condition or as the group field (`masked-field`).
- **Size.** At most 100 rows a page and about 100,000 characters; a text value is cut at
  8,000 characters and marked. An aggregate only counts, and refuses more than 100 groups.

Password and encrypted field types, fields with secret-like names and the values the mirror
redacts are returned as `[redacted]`; other text is scanned for secrets first. Results go to
the agent that asked, and so to that agent's model provider, under your agreement with it.
Check what a credential can read before you enable these commands on test or production.

## Load on the instance

Instance load is treated as a product requirement
([ADR-0016](../adr/0016-instance-load-and-pagination.md)): keyset paging (no offsets, no row
counts), named fields only, filters on indexed fields only, and one scheduler per instance
that limits concurrency and rate and honors `Retry-After`. Measured on a PDI: an incremental
pull with no changes costs 22 requests and 3.2 s of server time.

## Supply chain

- Release binaries are built by GitHub Actions from a tag, with `SHA256SUMS` and GitHub build
  provenance attestations. `snagentic upgrade` and the install scripts check the checksum, and,
  when the GitHub CLI is installed and signed in, that the release workflow built the binary
  from the release's tag; without `gh` they say provenance was not checked (ADR-0043).
- Not yet: Apple notarization and Windows code signing.
- Few runtime dependencies; each new dependency must be justified in its commit.

## Open items

- **Spike S6:** an in-depth confirmation of `snc_read_only` behavior across ServiceNow
  releases. The check already ships, but this confirmation is needed before production
  troubleshooting features are built.
- Hooks for VS Code without `chat.useClaudeHooks`, the Copilot cloud agent and Codex.
- Code signing.
- Components-only installs on test and production (ADR-0038, section 5) are accepted but not
  built. Until they are, snagentic writes to no test or production instance.
