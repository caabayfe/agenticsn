# 0072. A pack names the process of each module; the board reads by process and by licence

- Status: Accepted (product owner, 2026-12-14, on the console's first board: "I want to have
  capabilities grouped by license, and by process, so it's easier to understand what module
  belongs where"). The two manifest keys below are this ADR's proposal for it.
- Date: 2026-12-14
- Requirements: G1, ASR-10
- Amends: 0038 (the pack format gains two keys that an install does not read), 0071 (the board)
- Relates to: 0026 (accelerators as content packs), 0059 (licences)
- Evidence: the first board (ADR-0071, phase 1) on `itsm` 0.25.0 and instance `pdi15`,
  2026-12-14:
  - one table of 88 rows, by module id; 72 installed, 16 not;
  - the pack's README sorts the same modules into eleven families by hand ("Processes and
    modules"); nothing in the manifest says which module is in which;
  - `accelerator status` gave a module the licences of its own components only, and listed the
    pack's licences by id (`itsm-advanced` before `itsm-foundation`). A module with no licensed
    component of its own that depends on a licensed one read as needing no licence;
  - with what each module depends on, the 88 modules need seven different sets of licences
    (Advanced; Foundation and Advanced; Advanced and Prime; …).

## Context

A person choosing what to enable reads a pack in two ways: by process (what does incident
have, what does change have) and by licence (what can this client have at all). The board
showed neither. The licence is in the manifest already: a licensed component names it
(ADR-0059), and the pack lists its licences. The process is not.

ADR-0071 (decision 3) keeps classification out of the page: a use case computes it, so the
terminal and any other reader get the same answer.

## Decision

1. **A pack lists its processes, and a module names one.** In `accelerator.yaml`, in the order
   to show them:

   ```yaml
   processes:
     incident: "Incident"
     change: "Change"
   ```

   and in `modules/<module>/module.yaml`:

   ```yaml
   process: incident
   ```

   Both are optional. An id is lowercase letters, digits, `-` or `_`; a process needs a label; a
   module's `process` must be one the pack lists. Anything else is a manifest problem. The word
   is the owner's; a pack may use it for any family of modules (its shared foundations, its
   demo data).
2. **They decide nothing about an install.** The plan, the selection, the order and the update
   sets do not read them. A snagentic released before this ADR ignores both keys, so a pack that
   adds them does not raise its `requires`.
3. **`accelerator status` classifies.** For each module it says:
   - `process`: the one it names, or none;
   - `licences`: the licences it needs to be installed, its own components' and those of every
     module it depends on;
   - `licenceGroup`: the licence it is listed under, the last of those it needs in the pack's
     order, or none.

   It lists the pack's `processes` and `licences` in the pack's order, then any licensed
   component that names no licence. A selection's licences are asked in that order too.
4. **A pack lists a licence after the ones it includes.** ServiceNow's ITSM tiers each include
   the one before, and an add-on comes on top: Foundation, Advanced, Prime, Microsoft Teams. In
   that order, the last licence a module needs is the one a client must hold for it, which is
   what the board's heading says.
5. **The board groups by process or by licence**, the person's choice, each module once. A
   module that names no process is under *Other modules*; one that needs no licence is under *No
   licence needed*. A pack that names no process at all is shown by licence, and the board says
   why the other reading is not offered: one group holding every module reads as a board that
   does not work (owner, 2026-12-16, on a workspace whose pack predated its processes). A group
   says how many of its modules are installed and how many are ready,
   folds, and ticks its ready modules at once. A module's tile names the other reading: its
   licence on the board by process, its process on the board by licence. The board can show
   only what is not installed. The page arranges what the status says and decides nothing.

## Consequences

- A pack's author adds one line per module. A module without one still shows, under *Other
  modules*; the pack's own tests can require the line.
- The order of a pack's `licences` now carries meaning. A pack that listed an add-on before a
  tier would head a module with the wrong licence; decision 4 is the rule to follow.
- In the status, a module's `licences` now include its dependencies', and licences are in the
  pack's order instead of by id. `accelerator status` is new in the same release, so nothing
  read the earlier shape.
- The terminal's text for `accelerator status` is unchanged: one line per module. The fields
  are in its JSON.
- Profiles are untouched. In the ITSM pack they happen to be licence tiers; the board does not
  rely on that.

## Alternatives considered

- **The process from the module's id** (`incident-…`). No pack change, but it is a rule about
  one pack's names, and it is wrong where the pack's own README says otherwise:
  `incident-metrics` is analytics there, `incident-problem` is problem. The headings would be
  raw ids.
- **The first profile that holds the module, as its licence.** Right for the ITSM pack today,
  where the owner made one profile per tier. A profile is what a client promotes, not a
  licence; the ai pack has one profile for three licences.
- **One group per exact set of licences.** Seven groups for the ITSM pack that differ in
  nothing a person decides on: Advanced includes Foundation.
- **A licence that declares what it includes** (`includes:`). Exact where tiers do not nest,
  and a second format change for what the order already says. It can be added when a pack
  needs it.
- **Grouping in the page.** Against ADR-0071, decision 3: the JSON and any later reader would
  not have it.
