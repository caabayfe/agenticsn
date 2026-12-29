# 0089. A pack says what a licence includes, and which process is not ready

- Status: Proposed
- Date: 2026-12-29
- Requirements: G1, ASR-08
- Amends: 0059 (a stated licence covers only itself), 0084 (what a process may say)
- Relates to: 0079 (which left "which licence includes which" out), 0080 (the page's form), 0048
- Evidence: the console of 2.41.2 walked on 2026-12-29 with `itsm` 0.29.0, in a copy of a workspace.
  Nothing was installed.
  - ServiceNow sells ITSM in tiers, each holding the one before. An Advanced client had to tick
    Foundation and Advanced. With Advanced alone, 0 of the incident modules that need Foundation
    are offered, and the page says only "needs a licence that is not ticked".
  - *Pick all* takes Request, which its owner says is not ready to install (2026-12-27).

## Context

People who do not know the accelerator set it up from the page, with a client beside them. Both
facts above are known to whoever keeps the pack, and to nobody at the page.

## Decision

1. **A licence may say which others it includes**, in its long form. A label alone still works:

   ```yaml
   licences:
     itsm-foundation: "ITSM Foundation: incident, request"
     itsm-advanced:
       label: "ITSM Advanced: problem, change"
       includes: [itsm-foundation]
   ```

   Stating a licence states every licence it includes, through the ones between them. The page
   shows an included one ticked with it. The plan keeps the ids as they were stated.
2. **A process may say why it is not ready**, in one line: `notReady: "It is still being tested"`.
   It is shown with that line and is not offered: no choice by process and no "everything" installs
   its modules, and the plan names them as left out, with the reason.
3. **Its modules still install by name** (`--modules`), for whoever is finishing them. The page
   offers no button for them.
4. **A module people can pick must not need one of a process that is not ready.** The manifest is
   refused, because the pick would bring it. A module of a process that follows waits for it
   instead (ADR-0084).

## Consequences

- A pack that uses either key needs a snagentic that reads it, so it raises its `requires`.
- Licences saved on a computer with every tier ticked mean the same as before.
- A plan approved with one way of stating the tiers is another plan than one with the other: its id
  holds the licences as stated.

## Alternatives considered

- **Infer the tiers from the order of the licences.** Microsoft Teams is listed last and includes
  nothing.
- **Take the unfinished modules out of the pack.** Its tests and its other modules' links go with
  them, and the person who finishes them needs them installed.
- **Refuse the modules by name too.** Then nobody could test them.
