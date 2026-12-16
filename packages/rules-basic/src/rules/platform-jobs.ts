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

import {
  GS_METHODS,
  NAMESPACED_APIS,
  SAFE_GLOBALS,
  SETTINGS_APIS,
  SETTINGS_CALLS,
  SETTINGS_TABLES,
} from "./platform-job-settings";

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
