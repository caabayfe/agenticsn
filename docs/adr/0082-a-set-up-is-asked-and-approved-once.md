# 0082. A set-up is asked and approved once

- Status: Accepted (product owner, 2026-12-24)
- Date: 2026-12-24
- Requirements: G1, ASR-03, ASR-08
- Amends: 0038 (a plan is approved by its id), 0076, 0079
- Relates to: 0012 (only development is written), 0048 (demo data), 0056 (onboarding), 0070 (store
  upgrades), 0080 (processes), 0081 (checklist)
- Evidence: setting up pdi18 took answers at five moments, with waits of minutes to hours between
  them: the connection, the password, the first read, the choice and its questions, and the plan.
  The person had to come back for each.

## Context

Today a person approves a plan by its id, after the instance was read. That is a strong promise:
exactly this, and nothing else. It also means nobody can answer everything and leave, because the
plan does not exist until the instance has been read.

## Decision

1. **One form asks everything**: the instance and who signs in, the licences, the processes, the
   data, and what the set-up may do without asking again.
2. **What it may do is a list of limits**, each ticked by the person and none ticked for them:

   | Limit | Without it |
   |---|---|
   | Turn on the plugins the chosen modules need. ServiceNow cannot turn them off again | It stops and asks |
   | Install or upgrade store applications they need | It stops and asks |
   | Set ServiceNow settings that nobody has changed | It stops and asks |

3. **The plan is still made, and is checked against the limits.** Inside them, the set-up confirms
   the plan's id itself, and the report says who set the limits, when, and which plan they
   covered. One thing outside them, or a module chosen and left out: it stops, and a person
   approves the plan as today.
   - **A warning that changes the result stops it too**: a field that is missing, or an accelerator
     not tested on the instance's release. The others only go in the report: demo data that an
     application already installed cannot load, and notes for the accelerator's author. A new kind
     of warning stops it until it is said to be harmless.
   - **A record someone changed on the instance sets its module aside**, with the modules that
     depend on it. The rest is installed, and the person is asked once, at the end, for each
     module set aside: keep the instance's version, use the accelerator's after seeing the
     difference, or leave the module out.
4. **Never inside any limit:** replacing what someone changed on the instance, going on after the
   gate blocks a change, demo data on an instance not said to be the person's own, and writing to
   anything but a development instance.
5. **The limits last for one set-up on one instance.** They are written with the plan, and cannot
   be saved or reused.
6. **It works in the background.** Closing the page or the terminal does not stop it. The system's
   own notification says when it is done, or that it needs an answer. This needs a program that
   outlives the terminal: how it is started, stopped and found again is a decision of its own.

## What would change for ADR-0038

The approval moves from *this exact plan* to *any plan inside these limits*. A person who wants to
see the plan first leaves the limits unticked, and everything is as it is today.

## Answered by the product owner (2026-12-24)

1. The three limits are the right ones.
2. Only a warning that changes the result stops the set-up.
3. A module whose record someone changed is set aside, and asked about once at the end.
4. It works on a client's development instance and on a developer instance (PDI).

## What the limits do not say, as built

Each of these stops the set-up and asks, because no limit names it:

- **A job that changes records** (ADR-0066, kind `data`). Eleven modules of the accelerators have
  one, so a set-up that holds one of them asks, whatever is ticked. A limit of its own for these
  jobs is the product owner's to add.
- Completing the update sets an earlier version of the accelerator left open.
- A field still missing after the plugins were turned on: the plan could not show it.
- A retired record that someone changed, which the install would delete.

Turning on ServiceNow's test execution is not asked about: every install on a development instance
does it, in an update set that is never promoted (ADR-0047). Skills, assistants and jobs that only
configure count as settings.

In the terminal the limits are `--allow plugins store-apps settings`. `--allow` and `--confirm`
exclude each other: a plan is approved by one or the other.

## Built so far

- 2026-12-24: the limits, the check of the plan against them, and the report's line on who set
  them, in the terminal (`--allow`).
- 2026-12-24: a new module that changes a shipped record someone changed is set aside, with those
  that depend on it. It is asked of the instance before anything is copied into the workspace: a
  module's files cannot be taken back out, and a later install would take them for installed.
- 2026-12-24: the single form on the page, for processes and for modules named. It asks the
  sign-in, the licences, the processes, the data and the limits together. With a limit ticked it
  installs at once, and a plan that does more is shown for approval. The result lists the modules
  set aside, with what the person can do about them.
- Not yet: connecting the instance is still a form of its own, before this one: the choice needs
  what the first read brings. The two become one with point 6.
- Not yet: *use the accelerator's version* for a module set aside, see below.
- A module the workspace already holds is not set aside: its update stops at the changed record, as
  before, since all such modules are delivered together.
- Point 6 needs its own decision.

## What is new work

- *Use the accelerator's* does not exist: snagentic refuses to load over a record someone changed.
  It needs the difference shown, and an approval that names the record and the version seen.
- Deleting a retired record that someone changed is planned today (ADR-0063). Inside limits it
  sets the module aside instead, because nobody has seen the plan.

## Order

Point 1 to 5 can be built without point 6. The page then has to stay open, as today.

## Alternatives considered

- **Approving the plan from a notification.** It keeps ADR-0038 as it is and removes one wait of
  the five.
- **No limits: one yes to everything.** A plugin that cannot be turned off again deserves its own
  words.
