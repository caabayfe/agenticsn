# 0062. A module names the setup jobs an admin runs once after the install

- Status: Accepted (product owner, 2026-12-01: "setup code runs once, when the admin runs it")
- Date: 2026-12-01
- Requirements: G1, ASR-08
- Relates to: 0026 (accelerators as content packs), 0038 (install plan and report), 0049 (demo
  settings, which the install sets itself)

## Context

Some configuration a module needs cannot ship as a record in its update set: the value depends on
the instance (the platform's major incident group, for example, is a property that names a group
by sys_id), or it belongs to the platform rather than the pack. The owner forbids jobs and rules
that apply such configuration by themselves (2026-12-01), so the packs ship it as an on-demand
scheduled job (`sysauto_script`, run *on demand*), named `ACC setup: <what>`, which a platform
admin runs once with *Execute Now*.

Neither the install plan nor the report said so. On a demo instance (2026-12-01) nobody ran
`ACC setup: major incident`; the major incident group setting stayed empty and the decision
notices reached nobody.

## Decision

1. **A module declares its setup jobs** in `module.yaml`, in the order to run them:

   ```yaml
   setup:
     - job: "ACC setup: major incident"
       note: sets the platform's major incident group, so the decision notices reach it
   ```

   `job` is the scheduled job's name, as the admin finds it under System Definition > Scheduled
   Jobs; `note` says, in one line, what running it sets up. Both are required. `setup` that is not
   a list, an entry without either, or a job named twice in one module is a manifest problem.
   The key is `setup`, a single word like the module's other keys; the explanation is `note`, as
   in `fields`, `adopt.yaml` and `ensure.yaml`.
2. **The plan names them.** The plan document's summary counts them, and section 2 ends with
   *After the install, run once*: each job once, in the modules' install order (dependencies
   first), with the modules that name it and what it sets up. Only modules the plan installs
   count: a skipped module's jobs are not listed.
3. **The report names them** when the install finished (*Next: run once*), without the jobs of
   modules the run left out because the instance refused a component. A stopped install lists
   none: its modules are not all there yet.
4. **The install's text output names them** too: in the plan, and after a finished run.
5. **The install never runs them.** Running one is the admin's act, after reviewing it, on each
   instance the update sets reach. snagentic cannot run a job on a test or production instance
   anyway (0012), and a job's effect on the instance is outside the plan's records.
6. **Not part of the plan id on their own:** `module.yaml` is part of the content the plan id
   hashes, so a changed setup already makes a new plan id.

## Consequences

- An admin reading only the plan's summary, the report or the terminal sees what is left to do.
- Pack authors must declare each `ACC setup:` job in its module's `module.yaml`; a job the pack
  ships but does not declare is still not named. A rule that finds undeclared on-demand jobs in a
  module's source could close that gap later.
- The jobs still have to be run on every instance the module reaches, including those its update
  sets are promoted to, where no install plan lists them: the module's sheet must say so too.

## Alternatives considered

- **Run the jobs from the install:** the owner wants setup code to run when the admin runs it;
  it would also run code the plan does not describe record by record.
- **A job or business rule that applies the configuration itself:** forbidden by the owner
  (2026-12-01): configuration that re-applies itself overrides the client's later changes.
- **Leave it to the module's README:** that is what failed on the demo instance; nobody reads
  every module sheet before a demo.
