import type { Rule } from "eslint";
import type * as ESTree from "estree";
import {
  constructedName,
  type JobSettings,
  methodName,
  receiverName,
  recordOf,
  report,
  stringValue,
} from "../ast";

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
const SETTINGS_APIS = new Set(["NowAssistConfig", "NowAssistInVAAdminConsoleUtil"]);
const NAMESPACED_APIS = new Map<string, ReadonlySet<string>>([
  ["sn_nowassist_admin", new Set(["NowAssistConfig"])],
  ["sn_ais", new Set(["InfrastructureApi", "StatusApi"])],
  ["sn_ais_assist", new Set(["AISNowAssistAPI"])],
  ["sn_pad", new Set(["PDAutomationProvider"])],
  ["sn_atf", new Set(["TestSuiteProcessor"])],
  ["sn_aia", new Set(["TriggerConfigOverrideDao"])],
]);

// Static calls of a platform class allowed one by one, not the class. SLACacheManager.flushDefinitionTables
// clears the SLA engine's cache of the tables that have SLA definitions: it writes no record and no
// update set entry. The shipped rule that calls it on a definition's save does not run when an
// install loads definitions, so the engine would attach none on a table that had none before.
const SETTINGS_CALLS = new Map<string, ReadonlySet<string>>([
  ["SLACacheManager", new Set(["flushDefinitionTables"])],
]);

// Globals that only read, compute or log: JavaScript's own and the platform's.
const SAFE_GLOBALS = new Set([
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
const GS_METHODS = new Set([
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
const RECORD_CLASSES = new Set(["GlideRecord", "GlideRecordSecure", "GlideAggregate"]);
const WRITES = new Set([
  "insert",
  "update",
  "updateMultiple",
  "deleteRecord",
  "deleteMultiple",
  "insertWithReferences",
  "updateWithReferences",
]);
const DATA_HINT = "declare the job kind: data, with affects";

// `new GlideRecord('table')` → the table; null when it is not a literal; undefined when the
// expression opens no record.
function openedTable(node: ESTree.Node | null | undefined): string | null | undefined {
  if (node?.type !== "NewExpression") return undefined;
  const name = constructedName(node);
  return name !== null && RECORD_CLASSES.has(name) ? stringValue(node.arguments[0]) : undefined;
}

interface Write {
  readonly node: ESTree.CallExpression;
  readonly receiver: string | null;
  readonly method: string;
}

function writeProblem(
  write: Write,
  bindings: ReadonlyMap<string, (string | null)[]>,
  instanceTables: ReadonlySet<string>,
) {
  const tables = write.receiver === null ? undefined : bindings.get(write.receiver);
  if (tables === undefined) {
    return `a settings job calls ${write.method}() on a record the rule cannot trace to a configuration table: open it with new GlideRecord('<table>') in the job, or ${DATA_HINT}`;
  }
  if (tables.includes(null)) {
    return `a settings job writes through a GlideRecord whose table is not a literal: name the table, or ${DATA_HINT}`;
  }
  const other = tables.find(
    (table) => table !== null && !SETTINGS_TABLES.has(table) && !instanceTables.has(table),
  );
  return other === undefined || other === null
    ? null
    : `a settings job writes table '${other}', which is neither on the rule's list of configuration tables nor, on the instance, under sys_metadata: ${DATA_HINT}`;
}

// A namespaced API reached as namespace.Class: with Class on the rule's list, or, through global,
// a script include the program declares (validate joins the job with the includes it reaches).
function namespacedApi(
  context: Rule.RuleContext,
  id: ESTree.Identifier,
  declared: ReadonlySet<string>,
): boolean {
  const parent = context.sourceCode.getAncestors(id).at(-1);
  if (
    parent?.type !== "MemberExpression" ||
    parent.object !== id ||
    parent.computed ||
    parent.property.type !== "Identifier"
  ) {
    return false;
  }
  const member = parent.property.name;
  return id.name === "global"
    ? declared.has(member) || SETTINGS_APIS.has(member)
    : NAMESPACED_APIS.get(id.name)?.has(member) === true;
}

// `Class.method(...)`, called, with the method on SETTINGS_CALLS for that class.
function settingsCall(context: Rule.RuleContext, id: ESTree.Identifier): boolean {
  const methods = SETTINGS_CALLS.get(id.name);
  if (methods === undefined) return false;
  const [call, member] = context.sourceCode.getAncestors(id).slice(-2);
  return (
    member?.type === "MemberExpression" &&
    member.object === id &&
    !member.computed &&
    member.property.type === "Identifier" &&
    methods.has(member.property.name) &&
    call?.type === "CallExpression" &&
    call.callee === member
  );
}

// Globals the script uses that the rule cannot vouch for: a script include, another
// application's API, a platform class that writes.
function reportUnknownGlobals(context: Rule.RuleContext, program: ESTree.Program): void {
  const reported = new Set<string>();
  const scope = context.sourceCode.getScope(program);
  const declared = new Set(scope.variables.map((variable) => variable.name));
  for (const reference of scope.through) {
    const id = reference.identifier;
    if (id.type !== "Identifier" || reported.has(id.name)) continue;
    if (
      SAFE_GLOBALS.has(id.name) ||
      SETTINGS_APIS.has(id.name) ||
      settingsCall(context, id) ||
      namespacedApi(context, id, declared)
    ) {
      continue;
    }
    reported.add(id.name);
    report(
      context,
      id,
      `a settings job uses ${id.name}, which is not on the rule's list of configuration APIs: ${DATA_HINT}`,
    );
  }
}

function settingsJob(context: Rule.RuleContext): Rule.RuleListener {
  const instanceTables = recordOf(context).configurationTables;
  const bindings = new Map<string, (string | null)[]>();
  const writes: Write[] = [];
  const bind = (name: string, table: string | null | undefined) => {
    if (table !== undefined) bindings.set(name, [...(bindings.get(name) ?? []), table]);
  };
  return {
    VariableDeclarator(node) {
      if (node.id.type === "Identifier") bind(node.id.name, openedTable(node.init));
    },
    AssignmentExpression(node) {
      if (node.left.type === "Identifier") bind(node.left.name, openedTable(node.right));
    },
    CallExpression(node) {
      const method = methodName(node);
      if (method === null || node.callee.type !== "MemberExpression") return;
      const receiver = receiverName(node);
      if (WRITES.has(method)) writes.push({ node, receiver, method });
      if (receiver === "gs" && !GS_METHODS.has(method)) {
        report(
          context,
          node,
          `a settings job calls gs.${method}, which is not on the rule's list of configuration APIs: ${DATA_HINT}`,
        );
      }
    },
    "Program:exit"(program) {
      for (const write of writes) {
        const problem = writeProblem(write, bindings, instanceTables);
        if (problem !== null) report(context, write.node, problem);
      }
      reportUnknownGlobals(context, program);
    },
  };
}

function dataJob(
  context: Rule.RuleContext,
  job: Extract<JobSettings, { kind: "data" }>,
): Rule.RuleListener {
  let opened = false;
  let queried = false;
  const sawText = (node: ESTree.Node) => {
    queried ||= stringValue(node) === job.query;
  };
  return {
    NewExpression(node) {
      opened ||= openedTable(node) === job.table;
    },
    Literal: sawText,
    TemplateLiteral: sawText,
    "Program:exit"(program) {
      if (!opened) {
        report(
          context,
          program,
          `the job declares affects ${job.table}, but its script never opens new GlideRecord('${job.table}'): the plan's count and the run would differ`,
        );
      }
      if (!queried) {
        report(
          context,
          program,
          `the job declares the query '${job.query}', but its script never uses it: the plan's count and the run would differ`,
        );
      }
    },
  };
}

export const PLATFORM_JOB_RULES: Readonly<Record<string, Rule.RuleModule>> = {
  "SN-MNT-020": {
    create: (context) => (recordOf(context).job?.kind === "settings" ? settingsJob(context) : {}),
  },
  "SN-MNT-021": {
    create: (context) => {
      const job = recordOf(context).job;
      return job?.kind === "data" ? dataJob(context, job) : {};
    },
  },
};
