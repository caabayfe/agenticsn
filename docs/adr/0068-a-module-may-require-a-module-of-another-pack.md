# 0068. A module may require a module of another pack

- Status: Accepted (product owner, 2026-12-07: "itsm should get a small ai-search module, so it
  can be called independently")
- Date: 2026-12-07
- Requirements: G1
- Amends: 0038 (a module's dependencies), 0066 (which jobs a `run-job` may name)
- Relates to: 0026 (capabilities), 0061 (a released shipped record is restored)

## Context

The ai pack's ai-enablement module needs AI Search on. So does the itsm pack, whose
incident-swarming-knowledge module asks ServiceNow for it through its own job. The ai pack copies
the same request in another job. On 2026-12-07 the product owner decided that itsm owns this code.
When AI Search is not on, the ai pack checks for it and uses itsm's code, so the code exists once.

snagentic cannot say that today:

- `dependsOn` is pack-local. `capability-graph.ts` refuses a name the pack does not have.
- One install runs one pack (`accelerator install <pack> <instance>`, ADR-0038). Its plan, update
  sets, report and journal all belong to that pack.
- A `run-job` finds its job by name on the instance (`run-job.ts`, `shippedJob`), whatever pack
  shipped it. So the ai module could already name itsm's job. Nothing checks the link, though, and
  when itsm's module is missing the action fails with "job not found", which names no next step.
- No query answers "is module X of pack Y on this instance". The committed install reports
  (`accelerators/installs/<instance>/<pack>-<planId>/report.md`) hold the answer as text.

## Decision

1. **A module may `require` a module of another pack.**

   ```yaml
   requires:
     - { pack: itsm, module: ai-search, why: "asks ServiceNow for AI Search; this module needs it on" }
   ```

   - `requires` is separate from `dependsOn`. `dependsOn` stays pack-local and the install adds
     those modules by itself. `requires` names a module that another pack's install brings.
   - The named pack must be one the workspace knows. Its manifest must have the module.
     Validation checks both.
   - One level only. A required module's own `requires` are not followed, and a cycle between
     packs is a manifest problem.

2. **The plan checks the requirement, and never installs another pack.**
   - If the workspace's install reports show the required module installed on the instance, at
     any version, the requirement is met. The plan shows it as met.
   - Otherwise the plan refuses. Its hint gives the exact command, for example:
     `snagentic accelerator install itsm <instance> --modules ai-search`.
   - The report states each requirement and where it was met.

3. **A `run-job` may name a job of a required module.** Validation accepts a job shipped by the
   module's own pack or by a module it `requires`, and refuses any other. The job is still found
   on the instance by name (0066). The requirement means it is there.

4. **An install-report query becomes a port method:** `workspace.installedModules(pack,
   instance)`, read from the committed reports, so the plan does not parse text in core.

## Consequences

- itsm gains a small `ai-search` module: the AI Search request job, its component and readiness.
  It depends on nothing (`dependsOn: []`), so it installs on its own, with no other itsm module
  (owner, 2026-12-07: "so it can be called independently"). incident-swarming-knowledge depends on
  it. ai-enablement `requires` it and its own copy of the job goes, so the code exists once.
- On a new instance a client installs itsm's ai-search first, or as part of itsm, which every ai
  client installs anyway. The plan names the exact command when it is missing.
- On test and production the requirement is met by itsm's own promoted update sets. The check
  reads the same reports, because `install --platform` (0066 decision 6) records them too.
- Removing a required module while a module that requires it is installed is not checked in this
  ADR. ADR-0061's restore puts back only shipped records, never another pack's.
- Cost: one manifest field and its validation; one port method and its adapter; a plan check and
  report line; one validation rule for `run-job` names.

## Alternatives considered

- **Cross-pack `dependsOn`: the ai install installs itsm's module itself.** This matches the
  owner's wording most closely, but one install would span two packs: two module sets, two
  update set families and two journals under one plan id and one approval. That is the multi-pack
  install ADR-0038 left out, for one small job. If a second case needs it, this ADR's `requires`
  becomes its input.
- **Keep the copy in both packs.** Two scripts to keep equal, which the owner refused.
- **Move AI Search to the ai pack, with itsm requiring it.** itsm's knowledge in Sidebar would
  then need the ai pack, which a client without Now Assist would not install. The owner chose itsm.
- **Name itsm's job with no declaration.** It works today, but the dependency is invisible:
  nothing validates it, and a missing module fails at run time with no next step.
