# 0080. What to install is chosen by process

- Status: Proposed (2026-12-24; the product owner asked for it and approved building it, for them
  to accept or change)
- Date: 2026-12-24
- Requirements: G1, ASR-08
- Amends: 0079 (decision 6: one button installs the whole accelerator)
- Relates to: 0059 and 0078 (licences), 0071 (the page decides nothing), 0072 (processes),
  0077 (the install panel)
- Evidence: `itsm` 0.26.0 has 82 modules that are not for demos or tests, in 10 processes. Only
  major incident, with what it needs, is 9 of them; everything is hours of installing and plugins
  that ServiceNow cannot turn off again. The page offered one module, one process or all of it.

## Decision

1. **The page's main button is *Choose what to install*.** It opens the install panel on the
   accelerator's processes. Nothing is ticked at first; **Pick all** ticks everything. An
   accelerator that names no process keeps the button that installs all of it.
2. **The licences are asked first**, because they decide what can be picked, and are not asked
   again. A module whose licence is not ticked cannot be picked.
3. **What comes along is said on both sides**: the process that is ticked says what it brings from
   which other one, and that one says which process needs it.
4. **A process can be opened to leave out single modules.** What needs a module left out stays out
   too, and says why. Ticking it again brings back what it needs.
5. **A process can be kept to the ones ticked**, as reports are: its modules that would bring
   another process along stay out, until that process is ticked.
6. **The page follows the modules' own dependencies and licences**, as `accelerator status` gives
   them, to show what a choice comes to. It asks for modules by name, as before; the plan still
   decides what is installed, and is what is approved (ADR-0038).
7. **A process is never removed.** Plugins stay on and data stays in, so the page only offers to
   add.

## Consequences

- Adding a process later is the same button. What is there already is brought up to the version
  the accelerator has now, when something new needs it.
- The shared foundations are recognised by their dependencies: a process that needs no other and
  that several need. Nothing changes in the accelerator's files.
- Demo modules are still chosen apart, under *Select several*.
- What was picked is kept while the panel is open, and not after it.

## Alternatives considered

- **Options `--processes` and `--without` for the terminal.** `--modules` says the same; nobody
  has asked for it.
- **A key in the accelerator that marks its reports.** It would say it better than decision 5, and
  needs every accelerator changed.
