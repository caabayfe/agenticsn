# 0063. Drift on a record that source cannot refresh

- Status: Accepted (product owner, 2026-12-04: "ok, i acept both")
- Date: 2026-12-04
- Requirements: G1, ASR-08
- Amends: 0033 item 4 (drift is refused until `adopt --refresh`)
- Relates to: 0031 item 7 (deletion is explicit), 0033 amendment of 2026-10-22 (records gone
  from the instance), 0034 (string property values stay redacted), 0061 (released shipped
  records)

## Context

A plan refuses a unit that changed on the instance since it last agreed with source, and says
"run snagentic adopt --refresh, then plan again" (ADR-0033 item 4). The refresh merges the
instance's copy into source, and the ledger then records the new agreement.

Two kinds of unit have no refresh:

1. **A record the source deletes.** On pdi15 (2026-12-03) the AI pack 0.2.0 retired the string
   property `guardian_threshold`. A test run the day before had set it on the instance, so the
   install stopped: "changed on the instance since it last agreed with source". A refresh would
   write the record back into source, which is the opposite of what the pack asks. It refused
   anyway (next point). The owner approved deleting the property by hand, and the install then
   finished.
2. **A record holding a redacted value.** `adopt` never copies a value the mirror redacts
   (security finding S2, ADR-0034). That includes every `string` and `short_string` property.
   So when an admin changes one of the pack's own string properties on the instance, for example
   `nttdata.acc.incident_task.inherit_fields`, the next install stops on drift. The refresh
   refuses with `adopt-secret`, and no command gets past it.

In both cases the only way through today is a change by hand on the instance, outside snagentic
and outside the update set.

## Decision

1. **A deletion of a changed record is planned, not refused.** The plan lists it as `delete`,
   with the ledger's version beside the instance's and the note "changed on the instance since it
   last agreed with source". The plan id covers both, so approving the plan approves deleting the
   changed record. This follows the 2026-10-22 amendment to ADR-0033, where a record gone from the
   instance is created again on the same terms. The install report repeats the note, so the person
   who confirmed the install sees which deleted records someone had changed.
2. **A refresh keeps the source's redacted values.** When the only thing keeping `adopt --refresh`
   from a unit is a redacted field, the refresh takes every other field from the instance and
   leaves that field as source holds it. The ledger then records the instance's version, but not
   the build as agreed, since source and instance still differ on that field. The instance's value
   never reaches source or git. The next plan therefore shows that field as a change: loading it
   sets the instance back to the source's value. If the admin wants to keep the
   instance's value, they write it into source themselves, as a reviewed change.

   The refresh names each field it left as source holds it, never the values. Every other
   `adopt-secret` refusal is unchanged: a redacted value is still never copied from the instance,
   and adopting a new record with one is still refused.
3. **The drift message names the way through** for each kind. A deletion of a changed record needs
   no message, since it is planned (item 1). A unit refused for a redacted value says that
   `adopt --refresh` keeps the source's value for that field and loads it, and that the admin can
   write the instance's value into source to keep it.

## Consequences

- An install no longer stops on a retired record that someone changed. The change is lost with the
  record, which is what the pack's deletion means, and the plan and report say so.
- A client who customizes a pack's string property gets a working refresh. The next load resets
  the value unless they put it in source. That's the same rule as for every other field the source
  owns, and the plan shows it before anything is written.
- No new command, flag or MCP tool (ASR-09). `adopt --refresh` and `plan-push` change behaviour;
  `docs/getting-started.md` and the command reference say so.
- S2 is not loosened: nothing new flows from the instance into source.

## Note on implementation (2026-12-04)

- Item 1: a deletion whose record's version moved since the ledger agreed is planned as `delete`
  with `changedOnInstance`. The plan prints "(changed on the instance since it last agreed with
  source: deleted all the same, with that change)", and the install report puts the records
  before its update sets: "deleted although changed on the instance since it last agreed with
  source: <table> <name>".
- Item 2 covers what the redaction policy hides by value: `sys_properties.value`, for a property
  that source already held. Fields typed as passwords and records of classes the mirror never
  holds are still refused. The SDK converts the record in a scratch copy of the project; the
  refresh sets the value back there before reading the files, so the instance's value never
  reaches the workspace. The ledger entry records the instance's version and the digest of the
  converted unit, which matches the source's build only once source holds the instance's value.
  It records no content tokens either, so not even a hash of the value is kept.

## Note on implementation (2026-12-08): inside an install, the approved plan is the install plan

Item 1 rests on the person approving the plan that lists the deletion. An install's step builds
and pushes the whole workspace, which other packs and the pack's other modules share, and the
admin approves the install plan, not the step's push plan. On pdi15 (2026-12-08) the itsm step
"modules already installed" deleted four `nttdata.acc.ai_enablement` properties and the job
"ACC setup: AI Search": the ai pack's add had put their `Now.del`s in the shared global project,
the itsm install plan listed none of them, and all five had changed on the instance.

A step's push now deletes only the records its approved install plan lists for the step's own
modules ("Records the modules delete", by sys_id or by keys). Any other deletion is withheld: not
pushed, its ledger entry kept, so it stays pending for the install that lists it, and the report
names it. A changed record is therefore deleted only when the approved plan lists it. `plan-push`
and `push` are unchanged: their plan is the one the person approves.

The same run also loaded the ai pack's three modules, whose add had merged and whose own install
had not pushed, into "snagentic: itsm 0.21.0 upgrade". A step's push still builds the whole
workspace, so before it adds anything a step now stops when source changed since the last push
to the instance is not the installing pack's (another pack's files, or the developer's own),
naming the files and their pack: that pack's install, or the developer's own push, delivers them
into its own update set first.

## Alternatives considered

- **Keep refusing, and document the manual fix.** Rejected: it sends the admin to change the
  instance by hand, outside any update set, which is what snagentic exists to avoid.
- **Allow-list the pack's own string properties** (the ADR-0034 route for string values). Kept as a
  separate option for values that are safe to version, but it doesn't solve deletions, and a
  pack's string property can hold a URL or a token as well as any other.
- **Acknowledge the drift and keep the instance's value without loading it.** Rejected: source and
  instance would then differ with nothing saying so, until the next change to that record loaded
  the source's value without warning.
- **Delete without showing the drift.** Rejected: a deletion that loses someone's change must be
  visible in the plan, as a re-creation is.
