# 0094. A client who differs can finish the workshop

- Status: Accepted (2026-12-31, the product owner approved the fixes of the console audit)
- Date: 2026-12-31
- Requirements: G1, ASR-08, ASR-11
- Amends: 0091 (when a question is settled, what goes into the files), 0093 (how long a time is)
- Relates to: 0092 (clients with an instance in use), 0076 (the clients' data folder)

## Context

The console was walked on 2026-12-31 as a consultant and as a client. For a client who is like the one
our answers were written for, the workshop works. For others it gave a wrong result, or none:

- *Is the instance new?* answered No stayed open for ever, so no files could be made. ADR-0092
  supports these clients. The only way on was to answer Yes, on a page the client signs.
- *Do you have a change board?* answered None was accepted, while our own answers to two other
  questions send changes to that board. Nobody could then approve them, and nothing said so.
- A target of 3 business days was 27 hours, for a day of 9 hours. A client who works 8 hours a day
  signed 3 days and got 3.4.
- An install's form started from the folder of all clients, which is no client's data.

## Decision

1. **No to a condition is an answer, with a note** of who assessed it and what they decided. Without
   the note it stays open. The page the client signs shows both.
2. **None may bring something**, which the pack says in `ifNone`: `hand`, what a person then does, and
   `rulesOut`, the questions whose own answer of ours needs what the client does not have. Such a
   question is open until the client gives another answer, also when our defaults are taken for the
   rest. The page says so before it is asked.
3. **A target may be in working days.** A column of hours names in `days` the targets of ours that
   count them. The client may write `2 days` for those, and a story's time may say `days`. A day is as
   long as the hours the client works. Where that is not our day, the files hold our own targets too,
   with their minutes worked out again.
4. **`workshop show` lists the files made**, by client and day, and the install's form offers them.
   The files made a moment ago are filled in.

## Consequences

- The client signs *3 business days* and gets three of theirs.
- A target the client gives in hours stays in hours, whatever their day.
- A pack that uses `ifNone` or `days` needs the snagentic that reads them, and says so in `requires`.
  Without them, a pack's workshop works as before.
- Only the targets a pack loads as data can follow the client's day. One fixed in a module's source
  is work by hand, and the pack says so in the question's `hand`.
- snagentic does not judge the note under a No. A person wrote it and the client signs it.

## Alternatives

- **Let No pass without a note.** Nobody would know later whether somebody looked at it.
- **Write None's own work whenever a question has work by hand.** For most of them None means there is
  nothing to do.
- **Ask for every target in hours.** The client says days, and the hours change with their answer to
  another question.
