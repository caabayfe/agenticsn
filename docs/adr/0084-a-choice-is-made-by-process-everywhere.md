# 0084. What to install is chosen by process everywhere, and profiles go

- Status: Accepted (2026-12-24, by the product owner)
- Date: 2026-12-24
- Requirements: G1, ASR-08, ASR-10
- Amends: 0038 (profiles), 0048 (a profile's demo modules), 0072 (processes decide nothing about
  an install), 0080 (what a process brings along; on its own branch, not merged yet)
- Relates to: 0059 (licences), 0068 (modules of other packs), 0083 (remove before adding; on its
  own branch, not merged yet)
- Evidence: `itsm` 0.26.0 at `6c6265bed`, 93 modules, read on 2026-12-24. Nothing was installed.
  - Its three profiles are licence tiers. A client that wants incident and request gets on-call,
    major incident or neither, by the licence it holds and not by what it needs.
  - A pack is read in two ways today: `profiles` in the terminal, `processes` in the console.
  - With the modules regrouped by need, Incident Basic with Request is 30 modules and brings
    nothing from a group that was not picked. The seven analytics modules asked for by name are 31
    modules, across incident, request, problem and change.

## Decision

1. **`processes` is the one way a pack groups its modules, and `profiles` is removed**: the
   manifest key, `--profile`, and the page's profile buttons. A process may be a part of one, such
   as *Incident, basic* and *Incident, advanced*. The key keeps its name.
2. **The terminal takes several at once**: `--processes incident-basic request`, alone or with
   `--modules`. It installs what the page installs for the same choice.
3. **A process may say when to pick it**, in one line shown under its name:

   ```yaml
   processes:
     incident-basic:
       label: "Incident, basic"
       when: "Every client: logging, assigning and resolving incidents"
     analytics:
       label: "Analytics"
       when: "The client's managers want trends"
       follows: true
     change: "Change"          # a label alone still works
   ```

4. **A process that `follows` never brings another process along.** Picked, it adds a module only
   when everything the module needs is in a process picked too, is installed on the instance
   already, or is in the shared foundations. What the same choice brings along counts as installed,
   so a stopped install continues with the modules it started with. The plan names the modules it left out and what each
   waits for. When another process is installed later, picking it again adds the rest.
5. **A process that does not follow brings what it needs**, as today, and the plan says so.
6. **A module that names no process, in a pack that lists some, is installed only by name.** That
   is the test harness's place. Today the rule is "in no profile".
7. **Demo modules are still installed only with `--demo`** (ADR-0048). They are in a process that
   follows, so `--demo` adds the demos of what was picked and no more.
8. **The core works out a choice, once.** The terminal and the page both ask it. The page's own
   copy of the rules goes (ADR-0071: the page decides nothing).

## Consequences

- A pack with groups written as in decision 3 needs a snagentic that reads them, so it raises its
  `requires`. Until then a pack can already regroup with labels alone.
- `--profile` stops working. No client uses it; our own scripts, tests and guides change with the
  pack that drops its profiles.
- A pack released with profiles still loads: its modules and processes are read, its profiles are
  not. An install asked by profile that stopped before is not continued from its journal, since
  without the profile it would mean every module.
- The licence a client holds still limits a choice (ADR-0059). It no longer makes one.
- `ADR-0080`'s "keep to the processes ticked" becomes the pack's word for processes that follow,
  and it counts what is installed, which it does not today.

## Alternatives considered

- **A new key, `groups`, beside `processes`.** Two ways to sort one pack, which a person has to
  tell apart.
- **Several `--profile` at once.** Smallest change, but it keeps two lists of the same modules, and
  a profile cannot follow a choice.
- **Fewer dependencies in the analytics modules.** The dependencies are right: a dashboard of
  problems needs problems.
- **Working out what to follow from the dependencies, with no key.** Problem, basic also needs a
  module of another process, and there it must bring it.
