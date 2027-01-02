# 0095. An install deletes what the new version no longer has, and says so on its first page

- Status: Accepted (2026-12-31, the product owner approved the design of the install plan)
- Date: 2026-12-31
- Requirements: G1, ASR-02, ASR-10, ASR-16
- Amends: 0031 item 7 and 0033 item 5 (deletion is explicit), 0038 sections 2, 3 and 8 (the plan, and
  what happens to records a version drops), 0026 (files a version drops are never deleted)
- Relates to: 0060 (records without a scope), 0061 (shipped records get ServiceNow's version back),
  0063 (a deletion of a record changed on the instance), 0082 (an install inside limits)

## Context

Two things made an accelerator's install plan hard to approve.

**Nobody could read it.** The plan was a document of several hundred lines, with records by sys_id. The
person who approves it wants to know what it adds, what it changes of ServiceNow's, what it deletes,
what cannot be undone and what is left to them.

**A deletion needed a note.** ADR-0031 says a record goes only with a `Now.del`, so that a definition
deleted by mistake never deletes a record. In a workspace where people write their own source, that
is right. In an accelerator nobody deletes a line by mistake: a version is released, tested and
approved as a whole. The note then only repeats what the installer knows, and it can never be taken
out, because some client may still come from an older version. The ITSM pack carried about 3,800 of
them in 90 files, with tools and tests of their own. It also could not tell a client what would go:
most of the notes name records that client never had.

snagentic already knows. Each project's ledger is the list of everything the workspace put on each
instance, with the version it left there.

## Decision

1. **An accelerator install works out by itself what the new version no longer has.** The plan builds
   the version in a copy of the workspace's source, beside the workspace, and compares it with the
   ledger. It does this for an accelerator's install only. In any other push a deletion still
   needs its `Now.del`.
2. **What happens to each record the version no longer has:**

   | The record | The install |
   |---|---|
   | is ours, as we left it | deletes it. The plan names it, and it goes only once the plan is approved |
   | is ours, and somebody changed it on the instance | stops before it starts, and names it |
   | is ServiceNow's | puts ServiceNow's newest version back (ADR-0061) |
   | has no application scope | leaves it, as data (ADR-0060) |
   | was the client's before it was in the source (`adopt`) | stops before it starts, and names it |
   | still comes with another installed module | leaves it: it only moved |

   *As we left it* is the version the ledger holds. It is also a later version, when the record's
   version history shows that only the account that installed it saved it since, and everything we
   wrote is still there: the installer itself saves a scheduled job that it runs once. A save by
   anybody else counts as a change, because it may have set a field our source does not name.
   A record in the `global` package is ServiceNow's when its version history says ServiceNow shipped
   it. When the history cannot be read, the plan stops. A version dated before the record was
   created does not count: ServiceNow writes one from our own record, dated at its last upgrade, when
   it deletes a column it has no earlier version of (pdi15, 2027-01-01).
3. **The approved plan is the limit.** A step deletes only the records the plan lists, each in the
   version the plan saw. One changed after that stops the step. It also gives back to ServiceNow, and
   stops holding in the ledger, only the records the plan lists. Any other it leaves as it is: the
   record may have moved to a module of a later step, or belong to another accelerator. The whole list
   is part of the plan id. An install that resumes works from the approved list, which its journal
   keeps, and not from the one its new plan makes: it may do nothing to any other record, and it
   cannot say it is done with one of these still pending. Its new plan also looks at the projects
   that the stopped run took the last file of. An install inside limits (ADR-0082) never deletes
   without a person's yes.
4. **Files a version drops go too.** The pack's branch stops keeping them, so the merge takes out of
   the workspace the ones nobody changed there. One somebody changed stops the plan, which names it.
   A file goes with the module it came with: if the plan leaves that module out, or the install does
   while it runs, the file waits. The branch's commits now say which module each file came with.
   `accelerator add` by hand keeps them, as before.
5. **Only the pack's own source counts.** When the workspace holds source that no push delivered yet
   and that is not this pack's, the plan stops and names the files and whose they are. Without this, a
   rule that the client's team took out of its own source would be on the first page as one of ours.
   Each step makes the same check again before it delivers.
6. **The first page** opens the plan's document, its text in the terminal and the console's install
   panel. It has the same five lines everywhere, from one place in the code: what we add, what we
   change of ServiceNow's, what we delete, what cannot be undone, and what is left to a person. The
   long lists come after it. Records go by what a person calls them and by their name.
   It counts what this version is about to change. What an earlier install already changed of
   ServiceNow's, and this version leaves so, is one sentence at the end of its line; a field or a list
   that is already on a form is not counted. The forms of a module that is not installed yet are not
   read: all of its fields count.
7. **A module says itself what it leaves to the client**, in one sentence of its `module.yaml`
   (`afterwards`), starting with what to do. The page prints it, with where the steps are. A module
   without one leaves nothing, whatever sections its sheet has.

## Consequences

- A pack carries no notes about earlier versions. Leaving a record out of a version is enough, with
  one exception: a flow that loses its only step of a kind. The ledger holds a flow as one record,
  steps included, so the plan does not see the step, and the SDK does not remove it. The install stops
  at that flow unless the source deletes the step with a `Now.del`.
- Planning takes longer: it builds each project the version touches, and reads the records the new
  version no longer has. The ITSM pack takes about 15 seconds on an empty instance, and about a minute
  on one that has all of it (67 modules, pdi15, 2027-01-01).
- A version that does not build is found before anything is approved.
- A deletion the instance took, but that the install could not confirm before it stopped, is finished
  by the next plan: the record is gone and its update set holds the deletion.
- A list layout of ours in a view other than the default stops the plan, which names it: ServiceNow
  would record its deletion under another name. No pack has one.
- A table of ours that goes leaves the labels ServiceNow gave its system fields ("Sys ID"). Nothing
  uses them.
- One change is not seen: somebody signs in with the account that installs, and sets a field our
  source does not name. An account used only for installing avoids it.
- The ledger says which records were adopted from this version on. For one adopted earlier the plan
  cannot tell, and would list it as ours. This matters only when its source is taken out later, and
  the plan names it before anything goes.
- Records put on an instance from another workspace are not in this workspace's ledger. An install
  neither deletes them nor names them.
- Who decides when both sides changed a record is not part of this decision. Until it is, the
  install stops and names the record.

## Alternatives

- **Keep the notes, and write them with a tool.** They were. They still grew with every version, and
  still named records the client never had.
- **Never delete, and switch records off.** What is switched off stays in the client's instance for
  ever, and somebody has to ask what it is.
- **Delete without naming.** Nobody could approve that.
