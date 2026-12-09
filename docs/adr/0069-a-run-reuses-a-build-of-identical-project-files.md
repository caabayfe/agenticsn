# 0069. A run reuses a build of identical project files

- Status: Proposed (2026-12-08, for the product owner: "the system needs to be faster")
- Date: 2026-12-08
- Requirements: G1, ASR-02, ASR-13, ASR-16
- Relates to: 0028 (the embedded SDK), 0031 (Fluent authoring), 0033 (plans compare the build with
  the instance), 0038 (install by plan), 0044 (the SDK runs in a worker), 0050 (push requires
  content and capture evidence)

## Context

On pdi15 (2026-12-08, about 5,500 units in `source/global`, 11 Fluent projects), each module step
of `accelerator install` took 510 to 1,150 s, whatever the module's size: 4 units took 837 s. Read
offline on a copy of that workspace, a step's time went to:

| Part of one module step | Calls per step | Cost per call | Per step |
|---|---|---|---|
| `accelerator add`: tree on a private index of the 1M-file mirror, one `update-index` per file | 1 (981 files) | ~0.3 s per file | ~300 s |
| plan's SDK builds, one per project (`planProject`) | 2 to 3 plans (plan, plan again when the collisions are the install's own, the push's own plan) | 60 to 80 s (11 projects; 15 to 30 s for global, 4 to 6 s each for the others) | 120 to 240 s |
| gate (`validate`): every project changed since the mirror commit, built now and at its ledger commit | 2 to 3 | 2 × 60 to 80 s | 240 to 480 s |
| gate: documentation evidence, one search of the mirror per record | 2 to 3 | 73 to 106 s | 150 to 300 s |
| instance reads and the load | 1 | proportional to the units planned | tens of s |

Measured: one SDK build of global 15 to 31 s, of each other project 4 to 6 s; `validate` of the
pdi15 workspace 110 to 140 s, of which the documentation evidence 73 to 106 s. The add's
timestamps in the workspace's history put it at 306 s; rebuilt offline from the same files, 492 s.
That one is fixed without a decision (one `update-index` for all files, the same tree); this record
is about the builds. The instance was not the bottleneck: a
plan reads only the units whose build moved from their ledger entry, plus the checks on them.

Within one step, and across the steps of one install, the same projects are built again and again
from identical files: the plan, the gate (the working tree and each ledger commit; a project
unchanged since its ledger commit has the same files at both), the plan again, the push's own
plan. Only the projects the step changes differ.

The SDK is not byte-deterministic. Two builds of the same files can differ in a reference the SDK
cannot resolve, which it fills with a random id: a `sys_ui_section` view, the `super_class` of a
table extending `sys_import_set_row` (pdi15: 38 files of global, 3 of sn_sow_inc). Until now the
plan and the push's own plan could each see a different one.

## Decision

1. **A run reuses a build of identical files.** The SDK runtime snagentic builds with (the worker,
   ADR-0044) answers a build of a project copy whose files are byte-identical to a copy it already
   built in this process, with the SDK's version unchanged, with that build's output, written into
   the new copy. The key is a SHA-256 of every file's path and content in the copy, so any change
   to any file (source, keys, ledger, configuration) builds again.

2. **Only a clean build is reused.** A build is reused only when it succeeded and wrote nothing
   outside `dist/`. A build that generated keys (`keys.ts`), changed or removed any other file, or
   failed, runs again next time, as before. A copy holding anything but folders and regular files
   (a link) is never reused: its content is not in the key.

3. **The reuse lives in memory, for one process.** Nothing is written to disk and nothing is shared
   between processes: a pre-commit hook or a later command builds afresh. Least recently used
   builds are dropped past 256 MB of output.

4. **Every check still runs.** The plan still compares each unit's build with the instance's live
   copy (ADR-0033); the push still builds, plans again, refuses a changed plan id or a record that
   moved on the instance since the plan, and requires content and capture evidence (ADR-0050). The
   gate still runs whole, and every instance read still goes through the scheduler (ADR-0016). Only
   SDK work on identical input is not repeated.

5. **Reused builds pin the SDK's random fill-ins for the run.** A reused build carries the first
   build's random ids for unresolved references. Within a run, the plan and the push now load the
   same bytes; the platform reads the reference's value, not these attributes, and a unit's digest
   was already stable across such builds.

## Consequences

- A module step builds each project once per distinct content: the projects the step changed
  (global, after the add) once now and once at the ledger commit, the others not at all after the
  install's first step. On the pdi15 copy, three plans' worth of local work (builds and gate) went
  from 456 s to 90 s, with the same 376 findings; with the documentation index (same pull request)
  a gate whose builds are all reused takes about 20 s.
- Memory grows by the output kept: 6 MB for pdi15's global project, bounded at 256 MB.
- Each build reads its copy's files once more to compute the key and, when it may be kept, once
  after the build: under a second for pdi15's global.
- Tests: `reused-builds.test.ts` (reuse, any changed file, keys written, failure, links, eviction)
  and `push-reused-builds.test.ts` (with reuse, a plan and its push build once; a push still
  refuses source changed after the plan and a record changed on the instance; a plan still stops
  on drift; a load the update set did not capture is still reported and keeps its ledger).

## Alternatives considered

- **A build cache on disk, shared with hooks and later commands.** It would also speed up the
  pre-commit hook, which builds in its own process. Not chosen now: a cache outside the process
  can be written by anything else running as the user, and push would load what it holds;
  it would need integrity checks and an invalidation story of its own.
- **Leaving the ledger file out of build copies**, so a project's build at its ledger commit
  matches the working tree after a push. Not chosen: it assumes the SDK never reads
  `snagentic.ledger.yaml`; the reuse must not depend on what the SDK reads.
- **One plan per step instead of two when the collisions are the install's own.** With builds
  reused, the second plan costs its gate and its instance reads only. Left for a later change: it
  would duplicate the plan's readiness rule outside the plan.
- **Gating only the projects a push loads.** The gate checks every project changed since the
  mirror commit, which on a workspace whose source never reached the mirror branch is all of
  them. Changing what the gate checks is a guardrail change (ASR-03), not a performance one.
