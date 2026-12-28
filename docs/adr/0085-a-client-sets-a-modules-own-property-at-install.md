# 0085. A client sets a module's own property at install

- Status: Accepted (product owner, 2026-12-24)
- Date: 2026-12-24
- Requirements: G1, ASR-16
- Amends: 0064 and 0067 (a third shape of `settings` entry)
- Relates to: 0012 (only development instances are written), 0081 (the checklist)

## Context

ADR-0064 and ADR-0067 let a client's `settings.csv` set ServiceNow's properties at install. An
accelerator also ships properties of its own: the lowest priority of a VIP's incident, how long
before its planned time a change may start. A client decides those too, and today changes each by
hand after the install.

Declaring one as an ADR-0067 setting already sets it, but says wrong things. The module's value has
to be repeated as `default` and `shipped`, where it can go stale. The report of a first install
says the value *changed after the plan*, because the plan ran before the module brought the
property. The checklist lists every accepted default as left to do. And each property costs a
request on every plan, whether the client chose a value or not.

## Decision

1. **A `settings` entry with `own: true` is a property the module ships.** It takes `property` and
   `note` only. `table`, `by`, `default` and `shipped` are a manifest problem: the module's source
   holds the value.

   ```yaml
   settings:
     - property: nttdata.acc.incident_core.vip_minimum_priority
       own: true
       note: the lowest priority of a VIP caller's incident
   ```

2. **Only the client's data sets it.** With a row in `settings.csv` the install writes the value
   after the data, in the module's own update set, as ADR-0064 does. With no row the setting is not
   in the plan: nothing is read or written, and the module's value, or one an admin chose, stays.
3. **The plan says the module brings the property** when the instance does not have it yet.
4. **The checklist leaves it out.** A property that comes with its value is never left to do.
5. **A plain value the instance already holds is planned as held**, whoever asked for it, so a
   reinstall with the same data does not say the value changed.

## Consequences

- A pack turns a hand-made change into a row of client data, with one line per property.
- An older snagentic reads `own: true` as a setting with no default and warns that it names no
  record. A pack that uses it requires the version that has it.
- **snagentic does not check the value.** A value the property's choices do not list is written as
  given: the pack's own tools check it before the install.
- A name the module does not ship is found only at install, as "no such property". A pack's tests
  can find it sooner.
- An empty value cannot be given, as in ADR-0064.
- A later version of the module that changes the same property record stops for review, as it does
  after an admin changes the value by hand.

## Alternatives considered

- **Declare them as ADR-0067 settings.** No new key, and the wrong report, checklist and copies of
  the default described above.
- **Any property of the pack may be named, declared or not.** A pack could not say which of its
  properties are a client's to decide, and a mistyped name would not be found before the install.
- **Write the client's value into the module's source in the workspace.** The value would survive
  an upgrade, but the pack's files would then differ for each client.
