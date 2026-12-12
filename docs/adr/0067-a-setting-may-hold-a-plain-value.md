# 0067. A module's setting may hold a plain value

- Status: Accepted (product owner, 2026-12-06: "yes"; on the itsm property review the instance
  time zone became "an install-time decision: the install writes it only when the instance's value
  is empty, with Europe/Madrid as the default": "ok")
- Date: 2026-12-06
- Requirements: G1
- Amends: 0064 (a `settings` entry without `table` and `by`)
- Relates to: 0012 (only development instances are written), 0049 (demo settings), 0061 (a
  released shipped record is restored)

## Context

ADR-0064 lets a module name the ServiceNow settings it needs, each holding one record's sys_id,
and the install sets them with a keep rule: only while empty or holding what ServiceNow ships, or
when the client's `settings.csv` names a record.

Some settings a module needs hold a plain value instead. The itsm pack's sla-common needs the
instance's default time zone (`glide.sys.default.tz`) so callers with no time zone of their own
count business hours in the client's. Today it takes over the shipped property and ships
`Europe/Madrid` in its source. That overwrites the instance's choice at every install, and a
client in another country edits pack source to change it. ServiceNow ships the property empty
(pdi2, pdi3, pdi16), so the keep rule would set it on a new instance and leave a client's own
value alone.

## Decision

1. **A `settings` entry with neither `table` nor `by` holds a plain value.** Its `default` is the
   value itself; `shipped` lists the values ServiceNow ships it with, any text. An entry with one
   of `table` and `by` but not the other is a manifest problem.

   ```yaml
   settings:
     - property: glide.sys.default.tz
       default: Europe/Madrid
       note: the time zone of callers with none of their own
   ```

2. **The client's `settings.csv` gives the value as is** (`glide.sys.default.tz,America/Sao_Paulo`).
3. **Everything else is ADR-0064's:** the keep rule, development only, after the data, in the
   module's own update set, part of the plan id. The install looks up no record: the plan shows
   "the value "Europe/Madrid"" and the report "set to "Europe/Madrid"" or "already holds".

## Consequences

- sla-common stops taking over `glide.sys.default.tz`: it names the setting instead, and a client
  sets its own time zone in `settings.csv`, or keeps the one the instance has.
- When a module stops declaring the shipped property, 0061 puts back the platform's version (empty)
  and the settings step then writes the default, so the value an install leaves is the same.
- One more shape of `settings` entry to validate; nothing new is written that 0064 did not write.

## Alternatives considered

- **Keep the take-over:** overwrites a client's time zone at every install (the reason for the
  owner's decision).
- **A demo setting (0049):** set only with `--demo`, in an update set set to ignore: test and
  production would never get it, and the time zone is configuration the client promotes.
- **A separate `values:` section:** a second list with the same keep rule, plan and report; one
  list with two shapes keeps one place to read.
