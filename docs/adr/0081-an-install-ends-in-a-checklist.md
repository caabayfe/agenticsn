# 0081. An install ends in a checklist

- Status: Proposed (2026-12-24; the product owner approved building it, for them to accept or
  change)
- Date: 2026-12-24
- Requirements: G1, ASR-08, ASR-16
- Amends: 0076 (what a person's computer remembers)
- Relates to: 0062 (setup jobs), 0064 and 0067 (settings), 0071 (the page decides nothing),
  0075 (a sheet's sections), 0079 (an install can be left alone)
- Evidence: after 52 modules of `itsm` 0.26.0 were installed on pdi18, what was left to do was in
  three places: the report, the plan, and the *Client steps* of the modules' sheets. 12 sheets of
  the accelerator have that section, 5 of them among the modules installed; 2 of the 12 only say
  *None*.

## Decision

1. **`accelerator checklist <pack> <instance>` says what is left** for the modules the committed
   reports show installed. It is a use case like any other, and changes nothing. The console shows
   it as a page, and a finished install leads there.
2. **It checks what the pack declares**: each setting its modules name, read on the instance now,
   and each plugin or store application, as last pulled. A setting that is empty, or still as
   ServiceNow ships it, is left to do. What is right leaves the list by itself.
3. **What it cannot check, a person ticks**: a setup job, and the *Client steps* section of a
   module's sheet, whole and as written. A section that only says *None* is not listed.
4. **The ticks are kept with the person's settings** (`settings save --done`), by the instance's
   address and the accelerator. They are not the instance's state, and the page says so.
5. **An instance that cannot be read does not hide the list.** What was not read is said to be
   not read, never to be right.

## Consequences

- One request for each setting the installed modules name: 7 for those 52 modules. They go
  through the instance's scheduler, and only when a person opens the page or checks again.
- A colleague on another computer does not see the ticks.
- A setting that holds a value of the client's own counts as set: the list does not judge it.
- Some sheets keep long reading under *Client steps*. Each is folded. Making one step of each, that
  snagentic can check, needs a declared list in the accelerator's modules: a later decision.
- An older snagentic that saves the settings again drops the ticks, because it does not know them.

## Alternatives considered

- **Ticks in the workspace, for everyone.** Each tick would be a commit, or a change left in the
  person's files.
- **Reading each job's last run.** It says that it ran, not that it did what it should; and the
  packs' own jobs are already run by the install.
