// What a person calls a ServiceNow record, by its table: the plan's first page names records
// without their tables (ADR-0095). Pure.

import type { PlannedDeletion } from "./planned-changes";

interface RecordWords {
  readonly one: string;
  // Tables with the same plural are counted together.
  readonly many: string;
}

const both = (one: string, many = `${one}s`): RecordWords => ({ one, many });
const email = (one: string) => both(one, "emails and email replies");
const button = (one: string) => both(one, "buttons");

const WORDS: Readonly<Record<string, RecordWords>> = {
  contract_sla: both("time target"),
  sysevent_email_action: email("email"),
  sysevent_in_email_action: email("email reply"),
  sys_script_email: email("email text"),
  std_ticket_config_action: both("portal button"),
  ticket_configuration: both("portal page setting"),
  sys_properties: both("setting"),
  sys_script: both("rule"),
  sys_script_include: both("script"),
  sys_script_client: both("form script"),
  sysauto_script: both("scheduled job"),
  sysauto_pa: both("data collection job"),
  sys_ui_action: button("button"),
  sys_ux_form_action: button("workspace button"),
  sys_hub_flow: both("flow"),
  sys_security_acl: both("access rule"),
  sys_security_acl_role: both("role on an access rule", "roles on access rules"),
  sys_user_role: both("role"),
  sys_db_object: both("table"),
  sys_dictionary: both("field"),
  sys_documentation: both("field label"),
  sys_choice_set: both("choice list"),
  sys_ui_view: both("view"),
  sys_ui_section: both("form section"),
  sys_ui_list: both("list layout"),
  sys_ui_related_list: both("related list"),
  sys_ui_related_list_entry: both("related list"),
  sys_template: both("template"),
  sys_atf_test: both("test"),
  sys_atf_step: both("test step"),
  sys_atf_test_suite: both("test suite"),
  sn_nb_action_recommended_action: both("recommendation"),
  ml_capability_definition_classification: both("prediction"),
  metric_definition: both("metric"),
};

interface Named {
  readonly table: string;
  readonly column?: PlannedDeletion["column"];
}

export const wordsOf = ({ table, column }: Named): RecordWords => {
  if (column?.field === "") return { one: "table's own entry", many: "others" };
  return WORDS[table] ?? { one: `${table} record`, many: "others" };
};

// "the rule "Copy the location"": one record, by what it is and its name.
export const namedRecord = (record: Named & { readonly name: string }): string =>
  `the ${wordsOf(record).one} "${record.name}"`;
