# Spike: platform actions on pdi15 (ADR-0066)

> 2026-12-05, about 21:00–21:15 UTC. Instance pdi15 (everisspainsludemo3, Brazil, a ServiceNow demo image with Now Assist).
> API user `ghcopilot_api` (admin), over REST only. Every write went to one of two update sets set to ignore afterwards:
> "SPIKE ADR-0066 actions (ignore)" (`b998452493091fd004d5b70b6aba1037`) and "SPIKE ADR-0066 run-as (ignore)"
> (`4bea81a893091fd004d5b70b6aba1027`). Afterwards nothing was captured outside them, and the API user's current update set
> was back to global Default.

## Results

| # | What | Route | Result |
|---|---|---|---|
| A1.1 | Activate a skill ("Generate Trigger Summary", off as shipped) | `POST /api/sn_nowassist_admin/now_assist_admin_console_api/util` `{"operation":"ACTIVATE_SKILL_CONFIG","skillConfigId":…,"hasVarSet":false}` | 200. Status row active and in-product active. **One** customer update: the status row, in the current (ignore) set |
| A1.2 | Switch it off as an admin would | same, `DEACTIVATE_SKILL_CONFIG` | 200, off. The version history now ends in a version whose source is the update set |
| A1.3 | Keep-rule signal | `sys_update_version` by the record's update name | **As shipped:** no version, or a current version from `sys_store_app` / upgrade. **Changed here:** current version from an update set |
| A1.4 | Creator as a signal | status rows' `sys_created_by` | **Wrong on pdi15:** ServiceNow's install created them as `admin` (mod count 0). The ai-enablement check is affected |
| A1.5 | Toggle an assistant | `PUT /api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant/{id}` | Inactive voice assistant: 200 `validation: failure` ("select at least one display experience"), nothing changed. Otto for Widget Builder: off, then on, 200 `validation: success`. **Three** records captured: deployment, context profile, agent chat configuration |
| A1.6 | Now Assist / panel settings through the Table API | `PATCH sys_variable_value` | **Refused** by ACL ("ACL Exception Update Failed due to security constraints"), even for admin |
| A1.7 | Now Assist / panel settings through AI Admin Hub's route | UI data broker "Update NAP settings" (`sn_na_center`) via `/api/now/uxf/databroker/exec` | Not usable: the request format is internal to the UI framework ("No DataBroker requests found"). Dropped |
| A3 | Publish a playbook | `POST /api/now/wfa_fluent/activate_flows` with the playbook's sys_id | 200, `total: 0`: **playbooks are ignored**. ServiceNow's SDK (`@servicenow/sdk-api` flow-activation) activates only `sys_hub_flow` and `sys_hub_action_type_definition` |
| A4.1 | Run a job via a `sys_trigger` added with the Table API | `POST sys_trigger` (RunScriptJob) | **Refused in effect:** `document`, `document_key`, `name` and `trigger_type` came back blank (field ACLs), and the scheduler never picked it up in 60 s. Deleted. Same as on everis2 |
| A4.2 | Run a job by scheduling it once | `PATCH sysauto_script` `run_type: once`, `run_start: now + 40 s` | ServiceNow created the trigger itself. The job ran at `run_start`, logged as its `run_as`, and its once-trigger removed itself |
| A4.3 | Idempotence | the same job run twice | "created", then "unchanged". One marker record |
| A4.4 | Where a job's writes are captured | `run_as` admin vs `run_as` the API user | As admin: in **admin's** current set (Default), a leak. As the API user: in the API user's current set (the ignore set). **`run-job` runs as the installer user** |
| A2.1 | Usage rules as records | `sys_db_object` | `sn_nowassist_usage_rules` extends `sys_metadata`: application files, can ship |
| A2.2 | Summary Fields rows | `sys_db_object` | `standard_ticket_summary_fields` extends `sys_metadata`: already shipped as records |
| A2.3 | Skill input values (B10) | `sys_db_object`, one captured var set | `sys_variable_value` has no application scope. A var set's update (`sn_nowassist_skill_config_var_set`) embeds its values (`delete_multiple` plus `INSERT_OR_UPDATE` rows). Whether the SDK can express that is **S-A2b** |

## Side finding

pdi15's global *Default* update set holds customer updates from earlier ai-enablement runs:
`sn_nowassist_usage_rules_*`, `sn_nowassist_skill_config_var_set_*`, and skill status rows by `acc.ai.setup` and others.
Promoting Default would carry them. ADR-0066's ignore set and its run-as rule are what prevent this.

## Not run

- **S-A5, after promotion:** needs a second instance with Now Assist.
- **The AI Search request:** pdi15 is already provisioned, so only the read check could run.
- **S-A2b:** whether a var set with its values can ship as source.

## Left on pdi15

- The two ignore sets, with their captured rows.
- "Generate Trigger Summary" is off as shipped, but its version history shows the spike's two versions (in the ignore set).
- Otto for Widget Builder is active, as before.
