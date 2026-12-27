// What a settings job may write, call and use (SN-MNT-020, ADR-0066): the catalogue the rule in
// platform-jobs.ts checks a job's script against. A new entry names the ServiceNow button or page
// that makes the same call, and what the call writes.

// The configuration a settings job may write, as the pack's CI can know it offline (ADR-0066):
// tables that extend sys_metadata (checked on a PDI, 2026-12-06), and sys_variable_value, which
// holds a configuration record's variable values (a Now Assist skill's variable set). The
// install, which reads the instance, also accepts any table whose chain reaches sys_metadata.
export const SETTINGS_TABLES: ReadonlySet<string> = new Set([
  "sys_properties",
  "sys_variable_value",
  "sys_gen_ai_skill_config",
  "sys_now_assist_deployment",
  "sys_now_assist_deployment_channel",
  "sys_now_assist_deployment_config_attributes",
  "sn_nowassist_skill_config",
  "sn_nowassist_skill_config_status",
  "sn_nowassist_skill_config_var_set",
  "sn_nowassist_usage_rules",
  // An agent use case's switch, which AI Agent Studio writes on the row (extends sys_metadata, pdi15 2026-12-11).
  "sn_aia_usecase_config_override",
  // The skills an assistant offers, a row each: what AI Agent Studio's panel switch writes (extends sys_metadata, pdi15 2026-12-27).
  "sys_cs_context_profile_skill",
]);

// ServiceNow's own APIs that switch on, publish or configure (ADR-0066): global classes, and
// classes reached through their application's namespace. sn_ais.StatusApi only reads whether AI
// Search is on, which the AI Search request asks first. NowAssistConfig is Now Assist Admin's: a
// global script reaches it as sn_nowassist_admin.NowAssistConfig. Now Assist in Virtual Agent's
// guided setup is package-private; it calls NowAssistInVAAdminConsoleUtil (a global include,
// the agent chat's portal list) and sn_ais_assist.AISNowAssistAPI (the assistant's AI Search
// upgrade), which a settings job calls the same way. sn_aia.TriggerConfigOverrideDao is AI Agent
// Studio's trigger switch, the public include its activate button calls (the data broker transform
// "Activate/Deactivate trigger"): it writes the trigger's override row and its mapping rows'
// Active flag, all configuration (sys_metadata). AI Agent Studio has no documented route.
// sn_ex_ai_portal.NotificationSwitchService is the employee portal's notification switch, the
// public include its admin console's update button calls (the data broker transform "Notification
// switch data broker"): it turns off each shipped employee notification nobody changed, turns on
// the portal's own, and names the portal in sn_ex_ai_portal.current_experience, all configuration
// (sysevent_email_action, sys_properties). It leaves a customised notification as it is.
export const SETTINGS_APIS = new Set(["NowAssistConfig", "NowAssistInVAAdminConsoleUtil"]);
export const NAMESPACED_APIS = new Map<string, ReadonlySet<string>>([
  ["sn_nowassist_admin", new Set(["NowAssistConfig"])],
  ["sn_ais", new Set(["InfrastructureApi", "StatusApi"])],
  ["sn_ais_assist", new Set(["AISNowAssistAPI"])],
  ["sn_pad", new Set(["PDAutomationProvider"])],
  ["sn_atf", new Set(["TestSuiteProcessor"])],
  ["sn_aia", new Set(["TriggerConfigOverrideDao"])],
  ["sn_ex_ai_portal", new Set(["NotificationSwitchService"])],
]);

// Static calls of a platform class allowed one by one, not the class. SLACacheManager.flushDefinitionTables
// clears the SLA engine's cache of the tables that have SLA definitions: it writes no record and no
// update set entry. The shipped rule that calls it on a definition's save does not run when an
// install loads definitions, so the engine would attach none on a table that had none before.
export const SETTINGS_CALLS = new Map<string, ReadonlySet<string>>([
  ["SLACacheManager", new Set(["flushDefinitionTables"])],
]);

// Globals that only read, compute or log: JavaScript's own and the platform's.
export const SAFE_GLOBALS = new Set([
  "gs",
  "GlideRecord",
  "GlideRecordSecure",
  "GlideAggregate",
  "GlideDateTime",
  "GlideDate",
  "GlideDuration",
  "GlideStringUtil",
  "GSLog",
  "Class",
  "JSON",
  "Math",
  "String",
  "Number",
  "Boolean",
  "Array",
  "Object",
  "Date",
  "Error",
  "parseInt",
  "parseFloat",
  "isNaN",
  "isFinite",
  "undefined",
  "NaN",
  "Infinity",
]);
// gs methods that read, log, or set a system property (a configuration record).
export const GS_METHODS = new Set([
  "getProperty",
  "setProperty",
  "getMessage",
  "info",
  "warn",
  "error",
  "debug",
  "log",
  "logWarning",
  "logError",
  "isInteractive",
  "nil",
  "nowDateTime",
  "getUserID",
  "getUserName",
  "hasRole",
]);
