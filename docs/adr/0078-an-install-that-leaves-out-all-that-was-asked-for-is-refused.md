# 0078. An install that leaves out everything that was asked for is refused

- Status: Proposed (2026-12-22; built on a branch, for the product owner to accept or change)
- Date: 2026-12-22
- Requirements: G1, ASR-08
- Amends: 0059 (decision 3: "the rest installs"), 0077 (decision 3: the order inside the panel)
- Relates to: 0071 (the page decides nothing), 0076 (saved licences), 0077 (the install panel)
- Evidence: an install checked from the console on 2026-12-21 (plan `802c98ecf0a75fb0`, `itsm`
  0.26.0): 24 modules chosen, no licence ticked. All 24 were left out. The plan had no problem and
  offered to install the 22 modules those need, with 451 rows of data.

## Context

The licences question had no wrong answer: with nothing ticked the check went on, as if the
person had said the client has none. The plan then said what it would install in the open and,
lower down, 24 separate lines of what it left out. The question itself was under a list of 40
modules, out of sight.

## Decision

1. **A plan that keeps none of the modules named one by one, and still holds others, has a
   problem**, so it cannot be confirmed: in the console, the terminal or anywhere else. A plan
   that keeps some of them goes on, as in ADR-0059. So does a profile, which names no module.
2. **The console waits for an answer about the licences.** Nothing ticked is a question not
   answered. *The client has none of these* is an answer. A saved answer of no licence is asked
   again.
3. **The check and the result open with the modules that were chosen and are left out**, each
   reason once.
4. **The panel asks first and lists after.** What the install covers can be a long list.

## Consequences

- `accelerator install --modules a b` with licences that cover neither now exits 1.
- The licences of a pack still do not say which includes which: a person with the highest one
  ticks the others too. **Tick them all** makes it one press.

## Alternatives considered

- **Only a warning.** The plan that prompted this had its reasons written down, and they were
  under the fold.
- **Refusing any plan that leaves out a chosen module.** Installing what a client's licences
  cover, out of a longer list, is what ADR-0059 is for.
