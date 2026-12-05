# 0064. The install sets the ServiceNow settings a module names, from the client's data or a default

- Status: Proposed (direction decided by the product owner, 2026-12-05: "I don't want copies, we
  use what is native" and "ideally it should be automatic with some defaults")
- Date: 2026-12-05
- Requirements: G1
- Amends: 0038 (a new install step on development instances), 0062 (a setting that only names a
  record is no longer a setup job)
- Relates to: 0012 (only development instances are written), 0047 and 0049 (settings the install
  writes), 0026 and 0038 section 7 (pack metadata names only anchors; customer-specific references
  live in data)

## Context

Some ServiceNow settings a module needs hold the sys_id of a client's record: the major incident
group (`sn_major_inc_mgmt.major_incident_management_group`) and the knowledge base knowledge from
incidents goes to (`glide.knowman.task_kb`), for example. A client's record has a different sys_id
on each instance unless the instances are clones, so the pack cannot ship the value.

The itsm pack solved it with a copy: a pack property naming the record by its name, and an
on-demand setup job (ADR-0062) that an admin runs to write the sys_id into ServiceNow's setting.
That keeps two places for one setting, and nothing happens until someone runs the job: a demo
instance's major incident group stayed empty because nobody did. The product owner decided the
pack stops copying (itsm `plans/sn-setting-copies.md`, D1) and that the setting is set
automatically, with defaults (D2).

## Decision

1. **A module names the settings it needs** in `module.yaml`:

   ```yaml
   settings:
     - property: sn_major_inc_mgmt.major_incident_management_group
       table: sys_user_group
       by: name
       default: "ITSM - Major Incident Management"
       note: the group major incident candidates go to; its managers get the decision notices
     - property: glide.knowman.task_kb
       table: kb_knowledge_base
       by: title
       default: "IT Self-Help"
       shipped: [dfc19531bf2021003f07e2c1ac0739ab]
       note: the knowledge base knowledge from incidents goes to
   ```

   - `property` (required): the system property, which holds one record's sys_id.
   - `table` and `by` (required): the table of that record, and the field that finds it by its
     business key (a group's `name`, a knowledge base's `title`).
   - `default` (optional): the `by` value of the record to name when the client's data names
     none. Without a default and without a client row, the setting is a client step.
   - `shipped` (optional): sys_ids ServiceNow ships the property with, the same on every
     instance. The install treats them as unset, as it treats an empty value.
   - `note` (required): what the setting does, in one line.

   A property named twice in one pack, an entry without a required key, or a `shipped` value that
   is not a sys_id is a manifest problem.
2. **The client names its own record** in the data kit's `settings.csv` (`property,value`, the
   value being the `by` field of the record). A row wins over the default. A row for a property no
   installed module names is a data problem. The kit's README lists each setting.
3. **The keep rule.** The install writes a setting only when it is empty or holds a `shipped`
   value, or when the client's `settings.csv` names a record. A value the instance chose is kept,
   and the report says so. A name that finds no record, or several, writes nothing and the report
   warns.
4. **When and where it is written.** On development instances only (0012), after the data loads
   (the record named is often data), in the module's own update set, the child for the property's
   scope, with the user's current application and update set put back afterwards. So it is
   promoted with the module. A module with no source in the property's scope is a plan problem.
5. **Test and production** get the setting by promotion. It names the same record where the
   instances are clones of production, ServiceNow's usual practice. Where they are not, the admin
   sets it there: the plan and the module's sheet say so.
6. **The plan and the report.** The install plan lists each setting with the record it will name
   and where that came from (default or client data). The settings and the client's rows are part
   of the plan id. The report says, per setting, whether it was set, already named that record,
   kept the instance's choice, or found no record, naming the record by its business key.
7. **Setup jobs stay for the rest.** ADR-0062 remains for setup that is more than naming a record
   (publishing a playbook, for example).

## Consequences

- A `--demo` install names the pack's own group and knowledge base with no manual step, and a
  client install names the client's from its data kit.
- A client who changes the setting later in ServiceNow's own page keeps that change on the next
  install.
- Pack authors replace each copy (a property plus its setup job) with a `settings` entry.
- One more kind of install write on development instances: the record it names is read first, and
  the value is the sys_id ServiceNow's setting expects.

## Alternatives considered

- **Keep the copies (a pack property plus a setup job):** two places for one setting, and a step
  an admin forgets (the owner's decision D1).
- **A client step snagentic only checks:** recommended in the design and declined by the owner,
  who wants it automatic.
- **Ship the sys_id in the module's source:** only an anchor's sys_id is the same everywhere, and a
  client's group or knowledge base is not one (0038 section 7); it would also overwrite the
  instance's choice at every install.
- **Write it apart, in an update set set to ignore, as 0049 does:** test and production would never
  get it, and a setting that names a record is configuration the client promotes.
- **A data load into `sys_properties`:** a load writes business records through import sets; a
  property written by a load lands in the user's current update set (as noted in 0049).
