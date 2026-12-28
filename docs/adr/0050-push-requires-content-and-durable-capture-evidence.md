# 0050. Push requires content and durable capture evidence

- Status: Accepted; amendments A1 (2026-11-21), A2 (2026-11-22), A3 (2026-11-28) and A4 (2026-12-16) accepted
- Date: 2026-11-14
- Requirements: G1, G3, ASR-02, ASR-08, ASR-10
- Amends: ADR-0033 items 3, 4 and 6; implements ADR-0028's published-capture requirement
- Scope: the two P1 delivery findings; no new command or MCP tool

## Context

A successful load or publish response does not prove that the reviewed build arrived. The
platform can skip a load while returning success. An older update record in the same update
set then satisfied the capture check. Compiled definitions were treated as matching any live
record. Separately, an applied but uncaptured change advanced its ledger and disappeared from
subsequent plans; even retaining the old ledger was insufficient because the ordinary
already-equal shortcut recorded it without attempting capture.

## Decision

1. Publication requires exactly one successful acknowledgement for every requested flow,
   subflow and action. Missing, duplicate, failed and unexpected acknowledgements stop push.
2. Capture is content evidence. Decode the target update's payload and compare the reviewed
   authored fields and child graph. Compare decoded JSON deterministically. Publication's
   active/status/state/version and label-cache changes on compiled heads are lifecycle changes; authored child
   changes are not. A published flow requires published status and a snapshot linked to its
   definition; an action requires published state and its linked snapshot. Compare the live head and master
   snapshot with that evidence. An unknown shape or unreadable payload fails closed.
3. An update in the application's Default set may be moved only when its content agrees and
   the signed-in user saved it. Read it back after moving. Dictionary capture may still carry
   a matching field label, provided the dictionary itself was applied and captured.
4. Before metadata writes, persist a per-unit pending receipt in the existing atomic push
   journal. Store target instance/URL/batch, project, update name, build digest, target set,
   before/observed versions, operation and verification status. Never store XML, scripts,
   business data or credentials. Keep receipts until verification **and ledger commit** finish.
5. Pending units are plan candidates even if their ledger/build hashes already agree. A new
   plan reconciles their capture read-only. Reuse verified evidence without reloading metadata;
   otherwise show an explicit create/load/delete for review. No write is automatically retried
   after an unknown outcome. A known observed version that moved, changed source, missing
   source, changed target or closed/missing update set blocks delivery. Unknown compiled
   outcomes require content evidence; existence and timestamps cannot establish ownership.
6. Commit ledger changes only for units both applied and captured. Preserve unfinished units
   across preference restoration, partial results, later failures and failed git commits. Bind
   plans to target and pending evidence as well as source, live versions and gate.
7. Legacy journals with metadata steps but no receipts block further delivery until manually
   reconciled. Preference-only legacy journals remain recoverable. A pre-upgrade ledger that
   already advanced with no surviving journal cannot reveal its missing evidence automatically;
   use the recovery procedure, never infer delivery from an empty plan.

## Consequences

Push may conservatively remain pending on a platform payload shape not yet covered by a
fixture. That is preferable to reporting an undeliverable change as complete. Recovery is
reviewed and target-specific. No immutable receipt history, new deployment UI, transaction
protocol or other P2 capability is introduced.

Live acceptance on pdi11 (Brazil patch 1, embedded SDK 4.14.0) verified creation and changed
scripts, inputs and names for a flow, subflow and action. Recorded captures establish the
supported normalization: snapshot-owned graph copies, generated runtime rows, parameter
descriptor enrichment, omitted SDK defaults and generated attributes. Authored values and
rows still require evidence. Snapshot references resolve to their definition through indexed
reads of the referenced snapshot's parent; names alone cannot establish identity. An unreadable
reference remains a mismatch. Deletions require absence and their deletion capture, rather
than a surviving published snapshot.

The pdi12 SLA Task fixture (SDK 4.14.0, 2026-11-15, #271) extends known capture shapes with the
native application trigger's runtime input/schema projection. Verification reads the referenced
native output, schema and optional parameter definitions through indexed paged queries. Only
owned rows matching those contracts count as generated. An SDK empty complex default may be
rehydrated into the same empty native value; integer string serialization and reference captions
retain the authored execution values. Native optional empty inputs require an independently
read optional/empty default, matching identity and inactive scripts. Changed scripts/values,
unknown or duplicated inputs, unrelated schemas and generated-record deletions still fail.
Both normal delivery and pending reconciliation use this comparison; published snapshot,
live version, source and target checks remain unchanged. Support is confined to the recorded
SLA Task shape; unavailable native evidence fails closed.

Receipts for deletions by ID match the exact update name, even when two deletion digests are
equal. Digest fallback applies only to keyed deletions whose synthetic ID changes on rebuild.

The missing-capture test remained pending across fresh CLI processes and a reviewed reload.
The unchanged reload did not generate a new capture on this release. Restoring the deliberately
withheld, verified test capture to its original set enabled a reviewed record-only recovery.
A separate external edit blocked both a new plan and the previous reviewed push without
overwriting the edit. This does not establish compatibility with every ServiceNow release;
see spec 014 for the tested scope and remaining checks.

### New-flow draft evidence for a reviewed reload

A load can finish after its client times out, before publication. An original capture of
an inactive draft is not published delivery evidence and cannot advance the ledger. For a
new flow only (create receipt, absent before, no observed acknowledgement, unchanged build),
normal planning may establish ownership for an explicit reload by proving the original
draft capture and independently reading its current authored graph. Read runtime families
even when absent from the build, so an extra branch/action is not hidden by a stale capture.
Use indexed owner queries and the shared keyset pager, with bounds on graph size; unknown
ownership shapes, unreadable evidence, snapshots, foreign domains, changed values or versions
remain refused. Re-read the head, including both snapshot pointers, after the graph reads.

This proof produces an observed version for a **load**, never a verified receipt or record
operation. Source, target, update-set ownership, gate and fresh plan approval still apply;
normal load/publication acknowledgements, published snapshot, capture and live read-back are
required before completion. Receipt-only recovery stays read-only and rejects unpublished
drafts. Existing-flow updates with an unknown outcome remain conservative. No public flag,
new command, automatic retry, journal edit or capture-checker exemption is introduced.

PDI13's recorded native schema confirms the supported ownership field names. Simulated
completed-load/client-timeout tests cover an explicit reviewed reload, publication and final
receipt clearing, plus stale captures, direct child edits, extra branches/mappings, snapshot
pointers, domains, changed source/versions, unreadable evidence and request/row bounds.
Native recovery acceptance remains required; these tests alone do not certify PDI13 delivery.

Complete native draft captures also contain empty `delete_multiple` cleanup directives.
These are not authored rows. Their known native ownership shapes are still read live,
including compiled trigger/subflow plans and input links. Empty choice cleanup directives
query all three exact flow-variable namespaces; an unexpected live row still refuses the
reload. Unknown ownership shapes remain refused. Regression tests run all five complete
recorded native captures through reconciliation with the actual XML decoder.


The mutable draft read projects only fields present in the independently read inherited
native schema. SDK XML defaults such as action-instance `active` and trigger `category`
are absent from the native child tables; a Table API empty projection cannot stand in for
an authored value. Reuse the existing recorded-default comparison only for schema-absent
fields. Preserve readable empty values, require visible owner columns before listing,
and refuse unreadable schema. Cache only schema field sets within one project plan, while
re-reading live content and versions for each proof. Foreign declared domains still refuse.

Native approval capture on pdi12 (Brazil, SDK 4.14.0) additionally records two publication
defaults: computed document references and relative approval deadlines lose only the SDK's
duplicated display label, and Ask for Approval adds an unassigned optional journal-field
descriptor. Recognize only the recorded shapes with unchanged execution values, empty defaults
and disabled scripting. Explicit labels, supplied or missing authored values, changed parameter
types, duplicate descriptors and unknown shapes remain mismatches. The recorded fixture and
negative mutations establish this compatibility; receipt and live-snapshot checks are unchanged.

The recorded pdi12 request subflows extend that evidence to string-variable assignment
parameters and optional branch captions. A generated variable descriptor must match its
independently authored variable identity, type, size, order, mandatory flag and default, contain
only the recorded metadata keys, and leave the assignment value and script unchanged. Empty
branch inputs additionally require indexed native logic-input evidence. Referenced subflow
snapshots still require independently proven ownership; numeric string exports preserve the
exact authored integer, and generated reference captions preserve the exact execution value.
These indexed reads are confined to changed flow/subflow captures with logic; SLA captures reuse their existing contract reads. Missing native
contracts, changed conditions/scripts/defaults, duplicate assignments, unknown descriptor keys
and changed live versions remain refused by the recorded negative cases.

The recorded pdi12 Service Catalog capture extends the same independent native-output and
parameter evidence to its generated request-item input and runtime catalog trigger. Hidden test
outputs are not runtime inputs. The runtime ID belongs to the published head; execution mode
comes from the authored trigger. Native optional action inputs must match independent identity,
type, mandatory flag and empty default. Recorded boolean/integer serialization and implicit
choice captions keep their execution values, while explicit captions, nonempty added inputs,
unknown records-parameter keys, changed trigger mode/target and duplicate/deleted generated
records remain mismatches. Reads are bounded and indexed, confined to changed catalog captures;
logic contracts reuse those reads. Both normal capture and pending reconciliation use the same
comparison. The linked snapshot, unchanged live version and original pending receipt remain
required for recovery.

The recorded catalog-item capture omits the SDK's generated empty `sc_cat_item.view` default;
that column is absent from the native dictionary. Only the empty value is compatible. Nonempty
authored/captured values and missing ordinary fields still fail. Known omitted defaults also
refuse conflicting captured values, including where reference-name compatibility would otherwise
lack evidence. Catalog-item names, active flags, descriptions and fulfilment flow bindings
remain compared. No capture, live-base, receipt or target check is skipped.

The recorded pdi15 on-call flows (Brazil patch 2, SDK 4.14.3, 2026-11-24) extend the known
shapes to a flow that waits, sets its variables and calls a shipped action and a shipped subflow
by ID. In every case the values and scripts that run were identical; publication writes
descriptions and captions beside them.

- Record Created or Updated takes the Record Updated path: the same generated Changed Fields
  output, compared to the trigger's own native definition. Record Created alone has no recorded
  capture and stays refused.
- An input of an action the SDK holds only the ID of is built as a string; the captured type is
  accepted when it is the type of that action's native input definition.
- An input the build gives no description of (a scripted input, the inputs of Wait for a
  duration) may carry the description publication copies in, when it is that input's native
  definition (ID, name, type, mandatory flag, default, size, label, hint, order) and holds only
  description keys, so no value or script.
- A native optional switch the build leaves out is captured as off (`0`, `false`); on, mandatory
  or with a default it is a mismatch.
- A pill assigned to a declared flow variable is repeated as the assignment's caption. A caption
  that is not the assigned value is a mismatch.
- A duration caption has to read back to the stored duration (`30 Seconds`); a missing caption
  agrees with an empty one only beside an empty value.
- A subflow called with some of its inputs has the others captured as empty entries. They are
  removed only against the subflow's own native input definitions, read with one more indexed,
  bounded request, made only for a changed flow that calls a subflow.

The recorded pdi15 flow with a Try and a Catch (SDK 4.15.0, 2026-12-27, fixture
`pdi15-catch-step-2026-12-27`) adds one shape. The build writes a Catch with no inputs;
publication adds its Error Status with every field empty and its `enabled` switch on, both
described by that step's native definitions. They are removed only in that state: an error value,
a script, an unknown field or a Catch switched off is a mismatch.

Missing native evidence, a changed value, script, assignment or description, and an input the
definition does not have remain refused by the recorded negative cases.

## Amendments

### A1. An unfinished delivery can be abandoned (Accepted, 2026-11-21)

Evidence: spec 016, product audit of 2026-11-21, step R3; owner decision D3. Items 5 and 7 block
delivery while a receipt is unfinished, and recovery refuses once the instance version moved, the
update set closed or the journal is a legacy one. Nothing then finished or dropped the delivery,
and the guide forbade removing the journal: the workspace could not push again.

`push --abandon-pending` is the exit. It is a flag of the existing `push` use case, not a new
command or MCP tool, so it exists only where `push` does (development instances, ADR-0012) and
holds the same workspace lock.

1. It takes confirmation as `push` does: `--plan` and `--confirm`. The plan id is the unfinished
   push's, which `status` shows; another id refuses. Without `--confirm` it refuses and lists
   what would stay.
2. The list comes from the journal alone: each receipt's record, operation, update set and
   whether it was verified, written without verification, or of unknown outcome. A legacy
   journal lists its steps, without update set.
3. It sends the instance nothing: no read, no write, no credential. It rolls nothing back and
   says so. Preferences a stopped push switched and did not restore stay journaled for the next
   push, since restoring them is a write.
4. The list is recorded in a commit on the branch, made before the receipts are cleared; a
   failed commit leaves the journal. No ledger changes: item 6 stands, a ledger advances only
   for a unit both applied and captured. The commit therefore changes no file.
5. Nothing is abandoned automatically, and nothing else clears a receipt. Items 5 and 7 now
   read "until recovered, or abandoned by the user"; item 7's "manually reconciled" is this
   command. The scope line's "no new command or MCP tool" still holds.

After abandoning, a normal plan compares source, ledger and instance as for any record: what the
stopped push left appears as already equal, changed on the instance, or to load.

### A2. Corrected source may replace the push's own unverified write (Accepted, 2026-11-22)

Evidence: pdi15, 2026-11-21. An accelerator install loaded a business rule whose condition was
longer than its field. The instance kept a cut value, the read-back found it "not applied as
built", and the receipt stayed unverified at the version the push had written. Correcting the
source was the only fix, and item 5 blocked it: "changed source ... blocks delivery". Restoring
the pushed source cut the value again. Abandoning (A1) left the ledger one version behind the
instance, so the next plan reported drift and asked for `adopt --refresh`, which would have
copied the cut value into source. Owner decision of 2026-11-22.

Item 5 blocks changed source because a load could then overwrite a write nobody verified. That
does not hold while the record is at the version the push itself read back: no one saved it
since, so the load overwrites only the push's own write.

1. A unit with an unfinished receipt and changed source is planned as a `load` when all of
   these hold: the receipt has an observed version (the read-back ran and found the record);
   the instance holds the record at exactly that version; the receipt is for a create or a load;
   and the target checks of item 5 pass (same instance, URL and batch, original update set open).
2. The plan marks that load (`replacesUnfinished`) and prints it as replacing what an unfinished
   delivery wrote and did not verify. Its changes are the differences between the instance and
   the corrected build; its ledger version is the older one, beside the instance's.
3. Nothing else is relaxed. The plan id binds the receipt, the corrected source and the live
   version; the gate, confirmation, capture, read-back and ledger commit are those of any load.
   The new push replaces the receipt with one for the corrected build, in the same update set.
4. It stays blocked, with the earlier exits, when the outcome is unknown (no read-back), the
   record is absent, the version moved, the receipt is for a deletion, or the corrected source
   already equals the instance (that is receipt-only recovery, `--recover-pending`).
5. An accelerator install plans and pushes each module as its admin approved it, so a resumed
   install applies this without a separate review: it replaces only what its own earlier run
   wrote. The install report does not yet name the replaced records.

Item 5 now reads "changed source blocks delivery unless the instance still holds the push's own
observed write (A2)". No new command, flag or MCP tool.

### A3. A load the instance refused is read back (Accepted, 2026-11-28)

Evidence: pdi15, 2026-11-27. An itsm install loaded seven units in one `fluent/load`. The
instance wrote the schedule, then answered HTTP 400 "Found cmn_schedule_span_<id>.xml with
invalid scope." and wrote nothing after it. The push stopped without reading anything back, so
all seven receipts had an unknown outcome. Item 5 then blocked any change to any of them,
including the five the load never touched, and the only exit left was abandoning (A1). Owner
decision of 2026-11-28 (the delivery robustness plan, fix 4).

A refusal is the instance's answer, not a lost request: when it arrives, the load is over.

1. The installer reports an HTTP 400 from `fluent/load` as a refused load
   (`FluentLoadRefusedError`), with the instance's message. A timeout, a lost connection or any
   other failure stays an unknown outcome, as before.
2. After a refused load, the push reads every unit of the load back, and checks captures, as
   after a load that returned. Each receipt gets its observed version and whether it was
   verified.
3. A unit the load neither wrote nor captured (its observed version is the one the plan saw, or
   it is still absent for a create, or still present for a deletion) holds no delivery to finish:
   its receipt is released. The next plan treats it as if the push had never started.
4. A unit with a receipt from an earlier push keeps it, whatever this read shows: this push
   replaced that receipt, and the earlier evidence is not its to drop.
5. A unit the load wrote keeps its receipt, now with evidence. A verified one is recorded by the
   next plan; one not applied as built follows A2.
6. If the read-back fails as well, every receipt keeps its unknown outcome.

No new command, flag or MCP tool.

### A4. A flow loaded again keeps the native schema, captured once for each input (Accepted, 2026-12-16)

Evidence: pdi15, 2026-12-14 (fixture `tests/fixtures/p1-delivery/pdi15-sla-republished-2026-12-14`).
SDK 4.15.0 builds a flow differently from 4.14, so the first install with it delivered the pack's
two SLA Task flows again, unchanged in source, over the versions published on 2026-11-19. Both
loads were applied and published, and both stopped the push: "its trigger could not be checked
against a native definition". Every later install on that instance would stop there too. Owner
decision of 2026-12-16.

The pdi12 fixture records a first publication: the platform copies the native trigger's schema
for the new snapshot, and the capture holds the native record and the copy, once each. Loaded
again over a published version, the platform makes no copy: the new snapshot's input keeps the
native schema, and the capture names that one native record once for each input that uses it.
The comparison asked for exactly one captured record under a schema's name, so it had nothing to
compare the trigger against and failed closed.

1. A captured schema may repeat only when it is the native definition's own record (its `sys_id`
   is the one read from the instance) and every capture of it is identical, action included.
2. Each capture of it is compared with the independently read native definition, as the single
   one was. No captured value becomes an expectation.
3. Two different records under one schema name, a repeated copy, a deletion, a schema nothing
   uses and a missing native definition still fail, as before.

Support stays confined to recorded shapes: this adds the second. No new command, flag or MCP
tool.
