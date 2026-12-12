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

## Follow-ups, 2026-12-05/06 night (pdi15 free after #291; both other sessions confirmed)

### S-A1b: the portal assistant's save route (read-only)

**Method.** Read only: the instance's scripted REST definitions and the script includes behind them. Nothing was saved. A live save would have to run as the browser user and would replace the demo's display locations.

**The route** is `POST /api/sn_nowassist_va/now_assist_in_virtual_agent/save-assistant` with `{data: {assistantId, displaySources: [...]}}`. It calls `AssistantDataUtils.saveAssistant`, which hands the display locations to `NowAssistHandleSaveAndContinue._updateDisplayLocation`.

**Why it is not usable as an action.** It replaces the whole list rather than adding to it:
- every location sent with `sourceSelected: false` has its `sys_now_assist_deployment_channel` row deleted;
- the agent chat's portal list is rebuilt from the portals selected in that call alone;
- public access comes from the last element of the list;
- the items are the console's own row shapes.

So adding one portal means reading every location, rebuilding the console's list and sending it back. That breaks whenever ServiceNow changes the console.

**What it writes:**
- `sys_now_assist_deployment_channel` (the portal as a display experience);
- `sp_agent_chat_config` (its portal list);
- `sys_now_assist_deployment_config_attributes`;
- for the self-service and integrated chat experiences, a call to `sn_ais_assist.AISNowAssistAPI.upgradeAISApp`.

All three tables extend `sys_metadata`.

**Result.** The portal assistant is a **settings `run-job`**: today's `ACCAIPortal` code, which adds the channel row, adds the portal to the agent chat's list while keeping the others, and upgrades the search application. It is followed by an **`assistant` action** to switch the default Virtual Agent assistant on. The REST save route is not used. The channel row could ship as a record, but the agent chat list belongs to ServiceNow's record and needs a merge, and the search upgrade is an API call. Neither fits a record.

### S-A2b: skill input values (B10) as source (desk)

**Fluent can express the values.** The itsm pack already ships `sys_variable_value` rows as Fluent `Record`s for its own records (`incident-predictive-recommendations.now.ts`), and they install.

**B10 does not fit.** Its values are rows of var sets that ServiceNow ships (for example *Change request summarization › Closed*, scope `sn_itsm_gen_ai`, created 2024). A var set's update carries its values inline: `delete_multiple` on `sys_variable_value`, then one `INSERT_OR_UPDATE` per value. As source:
- **Upgrades revert it.** A row written by our app leaves the var set itself unchanged, so an upgrade that ships the var set again deletes and reinserts its values, silently undoing ours.
- **The keep rule is lost.** Source always overwrites, while `ACCAIInputs` writes a value only where the row still holds what ServiceNow ships.
- **The skill cache is not flushed.** ServiceNow's rule *Flush skill config cache* runs when the var set is saved, which a row write does not do.

**Result.** Per owner decision D7, B10 stays a small **settings `run-job`** (today's `ACCAIInputs`, which already saves each changed var set again).

**The cost:** the run-job's save leaves a customer version on ServiceNow's var set, so an upgrade skips that var set. That is the same trade-off as a run-job on a ServiceNow-shipped job, and it is listed for the owner.

### A6: the ai pack's stray updates in global *Default* (owner decision D6)

**Found:** 374 customer updates the ai pack's setup runs left in global *Default* between 2026-11-28 and 2026-12-03, created by `ghcopilot_api` or `acc.ai.setup`:

| Type | Rows |
|---|---|
| Gen AI control setting data | 162 |
| Now Assist usage rules | 108 |
| Generative AI control data | 49 |
| Skill statuses | 30 |
| Skill var sets | 21 |
| Deployments and channel | 3 |
| Panel settings | 1 |

**Not touched:**
- the request pack's properties and categories;
- updates created by `system`, `admin` or other people;
- *Default*'s other rows (2,929 remain).

**Steps:**
1. Every payload was saved locally first.
2. 324 rows moved to "ACC ai: stray Default updates (A6, …)". The other 50 belong to ServiceNow scoped applications (Otto for ITSM, AI Admin Hub, AI Control Tower and others), and the business rule *Handle updates moving between sets* refuses to move them into a global set.
3. Deleting the set was refused by an ACL, as on every Brazil instance.
4. All 374 `sys_update_xml` rows were deleted (204 each). None remain in the set or among *Default*'s ai rows.
5. The set is now empty, renamed "ACC ai: stray Default updates (A6, deleted, empty)" and set to *ignore*.

The AI configuration itself is unchanged: only what could have been promoted was removed.
