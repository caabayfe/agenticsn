# 0070. The install upgrades a store application older than a module needs

- Status: Accepted (product owner, 2026-12-13: "The pack needs to ensure that [a store
  application] has the latest version"). ADR-0088, proposed on 2026-12-29, replaces it once accepted
- Date: 2026-12-13
- Requirements: G1, ASR-15, ASR-16
- Amends: 0038 (section 4, and "Components the install cannot install": a store application too
  old for a module)
- Relates to: 0012 (writes on development only), 0016 (instance load), 0048 (demo data),
  spec 011 (sections 16 and 17)
- Plan: `specs/011-accelerator-install/plan.md`, section 19

## Context

A module names the store applications it needs, each with a `minVersion`. The install plan reads
the mirror's component inventory and, for the selected modules' applications, the store's offer
(`sys_remote_app`, spec 011 section 17). An application the instance lacks and the store offers is
installed by the install. An application the instance has, but older than `minVersion`, is
`too-old`: the plan blocks it ("upgrade it on the instance") and skips the module with its
dependents (ADR-0038, "Components the install cannot install").

On pdi15 (2026-12-13) `sn_coaching` is installed at 7.0.9; the itsm pack's l1-specialist module
needs 9.9.3, which the store offers. The whole module was left out, although the platform's
installer could have brought the application to the version it needs. `apps install` refused the
same case on purpose ("snagentic installs, it does not upgrade", spec 011 section 17, item 3), so
the release notes are read in Application Manager first.

The product owner decided that the pack ensures its store applications are at the version its
modules need.

## Decision

1. **An application too old for a module is upgraded by the install.** When the instance holds a
   store application older than a selected module's `minVersion`, and the store offers a version
   at or above it that it does not block on this instance, the plan's component is `upgradable`
   and its action is `upgrade`, to the version the store offers (`latest_version`, the version an
   install gets). That version is part of the plan id, as an install's is: a new store version
   needs a new approval.
2. **The plan says so.** The component row reads "upgraded by the install from 7.0.9 to 9.9.3, the
   store's version", the summary counts the applications upgraded, the terminal view lists them
   (`Upgrades`: application, from, to, the modules that need it), and the JSON output carries them
   (`upgrades`). The admin approves the upgrade with the plan, by its id.
3. **It runs as an install does.** After the plugin activations and the store installs, one step
   per application (`upgrade <scope> <from> to <to>`), through `apps install --upgrade`: the same
   CI/CD request (`POST /api/sn_cicd/app_repo/install?scope&version`), which installs the store's
   version over the one installed, followed through `/api/sn_cicd/progress` with the same budget,
   lost-outcome handling and refusal rules (a licensed component the instance refuses skips its
   modules). Then the pull. No demo data is loaded by an upgrade (ADR-0048: it loads only on a
   first install).
4. **A resumed upgrade asks for nothing done.** A step the journal records as done is not asked
   again; a lost outcome is read from its progress (spec 011, I3 c). `apps install --upgrade` reads
   the application on the instance before it asks: at the version wanted or newer, it changes
   nothing.
5. **It stays blocked, with a reason, when:**
   - the store offers no version at or above `minVersion` ("the store offers only 8.0.0: upgrade it
     on the instance once the store offers 9.9.3");
   - the store does not offer it, or blocks its install here, so the CI/CD API cannot install it
     ("the store offers no version this instance may install");
   - the plan is not for a development instance ("the install upgrades only on a development
     instance"). Write use cases exist only for development instances (ADR-0012), and this record
     does not change that; the condition is also checked in the plan, so a future test or
     production install (ADR-0038, section 5: parity only) never upgrades on its own.
   - the component is a plugin. Plugins are out of scope: a too-old plugin stays blocked as before.
6. **`apps install` gains `--upgrade`.** Without it, an older installed version is still refused,
   with a hint naming the flag. With it, the version named (or the store's latest) replaces the
   older one. `accelerator check`, which reads no instance (ADR-0026), still shows such an
   application as `too-old`.

## Consequences

- A module whose store application is merely old installs in the same run instead of being left
  out; the admin no longer upgrades by hand and runs the install again.
- **Trade-off: an upgrade is not undone by the install**, the same as activations and installs,
  and the plan's "Risks and recovery" says so. The new version replaces the old one for every user
  of the instance, with the dependencies the store names. The plan asks the admin to read the
  release notes in Application Manager before approving; snagentic does not show them.
- Instance load: none added. The plan already read the store's offer for every application the
  selected modules name (spec 011 section 17), installed or not; the upgrade adds one CI/CD request
  and its progress reads per upgraded application, as an install does (ASR-16).
- Plans without an upgrade keep their ids: `upgradeTo` enters the plan id only when present.
- Not verified on a live instance in this change: that `app_repo/install` upgrades an installed
  store application in place. The run reads the application's version only through the pull that
  follows; a failed upgrade is reported by the progress record, as an install's is.
- Tests: preflight (`upgradable` versus `too-old` with the store's offer, blocked offers, plugins,
  non-development), the component action and reasons, the plan and run with in-memory fakes
  (order, plan id, skip reasons, resume, document), `installStoreApp` (upgrade, latest, already
  there, not offered), `apps install --upgrade`, the install step and the terminal view.

## Alternatives considered

- **Keep blocking and name the upgrade command.** The previous behaviour. Rejected by the owner:
  the pack must ensure the version its modules need.
- **Upgrade to `minVersion` exactly.** The store installs the versions it offers, and
  `sys_remote_app` names only the latest; asking for a version the store does not list could fail
  on the instance. The latest is also what a first install gets.
- **Upgrade plugins too.** Plugins have no store offer read at plan time and are upgraded with the
  platform's family; out of scope until a pack needs it.
- **A separate `apps upgrade` command.** One more command for the same request; `--upgrade` on
  `apps install` keeps one entry point and one refusal rule.
