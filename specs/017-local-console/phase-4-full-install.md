# Phase 4: a full install from the page

Status: built, 2026-12-22 (ADR-0078 and ADR-0079, both proposed), on the product owner's approval
of the five steps and of one full install on pdi18.

## 1. Goal

A person installs a whole accelerator on a development instance by answering three questions and
pressing one button, leaves the computer, and comes back to a finished install or to one sentence
that says what to do.

## 2. What was measured

On pdi18 with `itsm` 0.26.0, 2026-12-21 and 22:

| What | Seen |
|---|---|
| A check of 24 modules, no licence ticked | All 24 left out, 22 others offered. The question was under a list of 40 modules. |
| A check of everything the instance can take, no demo modules | 52 modules, 58 delivered with those already there, 11 plugins activated for good, 555 rows. Nothing blocks it. |
| Its confirm screen | One button. No word on how long; the plugins are under 52 rows. |
| Time for one new module | 68 to 123 s for five small ones on pdi18, 301 s for foundation. Median 266 s over 79 module steps on other instances. |
| So, for 52 modules | An estimate of 1.5 to 4 hours, before plugins and data. |
| Keeping the computer awake | Nothing in snagentic does it. |
| Past installs, mostly on the instance the pack is developed on | 78 of 320 reports end stopped. The reason is text for a developer (`run snagentic adopt --refresh`). |

Fresh developer instances have gone offline under whole-profile installs; the practice since is one
module at a time with rests. The page does not do it.

## 3. Steps

0. **Nothing is left out unseen.** Built: ADR-0078.
1. **Install the accelerator.** One button on the Modules page. It asks which licence the client
   has (one choice; the higher ones include the lower), where the data comes from, and nothing
   else. It covers all the instance can take, and says what stays out and why. With one
   accelerator, or one used before on the instance, the page opens on it.
2. **A confirm that fits its size.** Totals first: modules by process, plugins that cannot be
   turned off again, rows, and an estimate of the time from this instance's own reports. The
   module list is folded.
3. **A run made to be left alone.** One bar: module 14 of 52, time left, what is happening now. The
   computer is kept awake. A gentle pace rests between modules and checks the instance answers;
   when it does not, the run waits and goes on by itself, up to a limit. Closing the console
   keeps what is done and offers **Continue** next time.
4. **A stop says what to do.** The known reasons get a plain sentence and, where snagentic has a
   command for it, a button. Anything else keeps the full text.
5. **An end that hands over.** What was installed by process, what was left out, what to do by
   hand, and a link to each module's *See it work*.

## 4. Questions for the product owner

Not answered with the approval. The first and the last are built as proposed here; the licences
keep their ticks and the pack is untouched.

- **Pace.** Proposed: gentle by default for developer instances, with a switch to go without rests.
- **Which licence includes which.** Step 1 needs the pack to say it: one key in the pack's
  `accelerator.yaml`, in the other repository. Without it, the page keeps the ticks.
- **Going on by itself.** Proposed: only when the instance stops answering. A module that is
  refused always waits for the person.

## 5. How it would be checked

A full install on a fresh development instance, from the page, started once and not touched.
