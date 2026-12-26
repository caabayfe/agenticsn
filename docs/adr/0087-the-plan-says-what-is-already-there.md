# 0087. The plan says what a client's rows find on the instance

- Status: Accepted (product owner, 2026-12-25)
- Date: 2026-12-25
- Requirements: G1, ASR-08, ASR-16
- Amends: 0038 (what an install plan reads and shows)
- Relates to: 0016 (instance load), 0026 (data templates), 0048 (demo data)

## Context

A client's instance already has people, teams, places and services. A pack's loader can now use such
a record and leave it as it is, instead of refusing the row or overwriting the record. The plan
still shows a number of rows only. The person who approves it cannot see that 86 of 90 users are
theirs and stay untouched, or that a team name matches two teams.

## Decision

1. **A data entity marked `ownOnly: true` in `module.yaml` changes only the records its loader
   created.** The pack's transform map enforces it on the instance. snagentic reads the mark to know
   which entities to report. Any other value, or an entity with `idsFrom`, is not reported.
2. **The loader's records are known by their sys_id**: the first 32 characters of the SHA-256 of
   `anchor/<pack>/<module>/<entity>/<key>`, which is how a pack's loader numbers what it creates.
3. **With `--data`, the plan looks up each of those rows by its key**, and says per entity how many
   find a record of the client's, how many one an earlier load created, and how many are new.
4. **It points to a row whose name several records have**, and to one it could not look up. Rows are
   given by number, never by name: the plan is committed, and a row may name a person (ASR-08).
5. **Reading stays small** (ADR-0016): exact names on the key field, many in one query, through the
   shared pager. An entity costs two requests for each 3,000 encoded characters of names: at most
   100 for 5,000 users. A name that would change the query's meaning is not sent.
6. **None of it is part of the plan's id.** What is found changes nothing the install writes that
   the pack's loader does not decide again, so a team created after the approval does not stop it.
7. **Demo data is not looked up.** Its names are fictional.

## Consequences

- The plan is right about what is the client's only as far as the sys_id says. The loader also
  leaves a record it created when someone renamed it, when the user's account is in use, or when the
  group holds a role a load does not grant. The plan counts the last two as *loaded before* and says
  that such records are kept.
- An install reads the rows twice: when planned, and when it plans again before it writes.
- An older snagentic ignores `ownOnly`. The loader's rule holds without it.
- A pack that numbers its records in another way gets every record counted as the client's.

## Alternatives considered

- **Ask the loader to rehearse each row.** Exact, but it writes staging rows on the instance before
  anything is approved.
- **Name the records in the plan.** Easier to check, and people's names would be in git.
- **Make what is found part of the plan's id.** A busy instance would ask for approval again and
  again, for changes the install does not make.
