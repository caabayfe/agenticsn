# 0061. A released shipped record gets the platform's version back

- Status: Accepted (product owner, 2026-11-30: "yes please")
- Date: 2026-11-30
- Requirements: G1, ASR-01, ASR-16
- Amends: 0038 section 8 (the amendment of 2026-10-25: a shipped record the source stops
  restating is released)
- Relates to: 0031 item 7 (deletion is explicit), 0033 (plan by unit, ledger), 0050 (unfinished
  deliveries), 0060 (records without an application scope)

## Context

itsm 0.18.0 took over the platform's `IncidentUtils`, the script include the platform gives a
client for its own overrides, to hide Close on a resolved major incident. 0.18.10 stopped
restating it. Under ADR-0038 section 8 the plan released the record: push dropped its ledger
entry and changed nothing on the instance. pdi15, installed with 0.18.0 and upgraded since,
still runs the pack's old text, while a client installing 0.19.0 gets the platform's. The two
instances behave differently on the same release (incident guide, Q74).

The product owner, 2026-11-30: "what we need to find is a way to let an instance be updated to
a newer version". Until now upgrade paths were not built because there are no clients yet
(2026-10-25). This decision reverses that for one case: a shipped record a release stops changing.

What pdi15 shows (read-only, 2026-11-30): `IncidentUtils` has two versions in
`sys_update_version`. One came with the platform (`source_table` `sys_upgrade_history`, state
previous). The other is the pack's (update set "snagentic: itsm 0.18.0 upgrade", state current).
The shipped version's `payload` uses the same update format a build writes, and
`/api/fluent/load` takes that format.

ADR-0038 section 8 lets a module take over a shipped record only while it is untouched since the
platform shipped it. So for an accelerator the newest shipped version is exactly what the
record held before the pack's first write.

## Decision

1. **A shipped record the source stops restating is restored, not only released.** When a
   ledger entry's definition leaves the source and the record is shipped (ADR-0038 section 8,
   and its amendment for a project in a plugin's scope), the plan reads the record's newest
   version with a shipped source (`sys_store_app`, `sys_plugins` or `sys_upgrade_history`). It
   decodes that version's payload as a unit, the way push decodes a capture.
2. **Only what the pack left is restored.** The plan restores only when the instance's copy is
   still what the ledger recorded: the same version, or the same content (ADR-0033). If someone
   saved the record since, their change wins: the plan releases it as before and says why.
3. **The plan shows it.** The unit's operation is `restore`, with the fields it changes, like a
   load. A plan that would restore a record already holding the shipped version releases it
   instead. When no shipped version is found, or its payload does not decode, the record is
   released as before, with the reason. A record of a table without an application scope stays
   data (ADR-0060), and a unit named by its keys is released as before.
4. **Push loads the version as it loads a build.** The payload, without the version's stamps,
   is loaded through `fluent/load` into the branch's update set and stamped as a save. A client
   who promotes by update set gets the restore too. Push reads the record back. If it holds the
   shipped version, the ledger entry is dropped. If not, the entry stays, so the next plan tries
   again, and the push reports it as not applied.
5. **Reads:** one `sys_update_version` lookup (by update name, indexed, one row) and one read of
   the record per released shipped record, only in a plan that releases one (ADR-0016).

## Consequences

- Upgrading an instance to a release that stops changing a shipped record gives the same record
  a fresh install of that release has. The restore is a new version of the record, so the
  platform's Versions list still holds the pack's text.
- Records released before this decision have no ledger entry left, so no plan sees them again.
  On an instance that still holds them, an admin adopts the record and removes it from source
  again, or reverts it from its Versions list.
- Outside accelerators, a developer who adopted a shipped record the client had already
  customized gets the shipped version back when removing it from source. The plan shows this
  before push, and the client's earlier version stays in the Versions list.
- A pack that moves a shipped record to data or to a setup job (ADR-0060 item 5) restores the
  shipped value first. The data load or the job then writes its own value, so the order matters:
  it must run after the push.

## Alternatives considered

- **Ship the platform's text in the pack:** this would overwrite a client who wrote their own
  overrides into the record, which is why 0.18.10 handed `IncidentUtils` back.
- **Record the version to restore in the ledger at the first write:** this is more exact for
  developers, but older ledgers lack it, and for accelerators the newest shipped version already
  is that version.
- **Revert by hand from the Versions list:** this works once per instance. It is not an upgrade
  path, and nobody knows which records need it.
