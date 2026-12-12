import type { Capability, InstanceKind, PlatformAction } from "./manifest-types";

// A module's `actions` (ADR-0066): what the install performs on every instance that an update set
// cannot carry, from a closed catalogue of three types. Pure: the manifest comes parsed.

type Fields = Readonly<Record<string, unknown>>;
type ActionType = PlatformAction["type"];

const TYPES: readonly ActionType[] = ["skills", "assistant", "run-job"];
const KINDS: readonly InstanceKind[] = ["development", "test", "production"];
// A job runs on production only when its module says so (ADR-0066, decision 7).
const JOB_DEFAULT: readonly InstanceKind[] = ["development", "test"];
const KEYS: Readonly<Record<ActionType, readonly string[]>> = {
  skills: ["names", "on", "after"],
  assistant: ["deployment", "on", "after"],
  "run-job": ["job", "kind", "affects", "note", "on", "after"],
};
const TABLE = /^[a-z0-9_]+$/;
const CLOSED = "must be one of skills, assistant or run-job: the catalogue is closed (ADR-0066)";

const fieldsOf = (value: unknown): Fields | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : null;
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
const texts = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
const isType = (key: string | undefined): key is ActionType => TYPES.some((type) => type === key);
const isKind = (value: string): value is InstanceKind => KINDS.some((kind) => kind === value);

function skillsProblem(entry: Fields): string | null {
  const names = texts(entry["names"]);
  if (names.length === 0) return "needs names, the shipped skills to activate";
  const twice = names.find((name, i) => names.indexOf(name) !== i);
  if (twice !== undefined) return `names ${twice} twice`;
  // Each is found by name with an encoded query, which a caret would split.
  return names.some((name) => name.includes("^")) ? "names cannot hold ^" : null;
}

function affectsProblem(kind: string, affects: Fields | null): string | null {
  if (kind === "settings") {
    return affects === null
      ? null
      : "is a settings job: it changes no records, so it takes no affects";
  }
  if (affects === null) {
    return "is a data job: it needs affects, the table and the encoded query of the records it changes";
  }
  return TABLE.test(text(affects["table"])) && text(affects["query"]) !== ""
    ? null
    : "affects needs table, a table name, and query, an encoded query";
}

function jobProblem(entry: Fields): string | null {
  const job = text(entry["job"]);
  const kind = text(entry["kind"]);
  if (job === "") return "needs job, the name of the scheduled job it runs once";
  if (text(entry["note"]) === "") return "needs note, what running the job does";
  if (kind !== "settings" && kind !== "data") {
    return "needs kind: settings (it only configures) or data (it changes records)";
  }
  // The job is found by name with an encoded query, which a comma or a caret would split.
  if (/[,^]/.test(job)) return "job cannot hold a comma or ^";
  return affectsProblem(kind, fieldsOf(entry["affects"]));
}

const BODY: Readonly<Record<ActionType, (entry: Fields) => string | null>> = {
  skills: skillsProblem,
  assistant: (entry) => {
    const deployment = text(entry["deployment"]);
    if (deployment === "") return "needs deployment, the Now Assist deployment to switch on";
    return deployment.includes("^") ? "deployment cannot hold ^" : null;
  },
  "run-job": jobProblem,
};

function whereProblem(entry: Fields): string | null {
  const on = entry["on"];
  if (on !== undefined) {
    const kinds = Array.isArray(on) ? on.map(text) : [];
    if (kinds.length === 0 || !kinds.every(isKind))
      return "on lists development, test or production";
    if (!kinds.includes("development")) {
      return "on must include development: test and production repeat what a development install recorded";
    }
  }
  const after = entry["after"];
  return after === undefined || after === "promotion" ? null : "after can only be promotion";
}

function problemOf(type: ActionType, entry: Fields): string | null {
  const unknown = Object.keys(entry).find((key) => !KEYS[type].includes(key));
  if (unknown !== undefined) return `does not take ${unknown}`;
  return BODY[type](entry) ?? whereProblem(entry);
}

// A well-formed entry as an action, its defaults filled in.
function actionOf(type: ActionType, entry: Fields): PlatformAction {
  const declared = texts(entry["on"]).filter(isKind);
  const on = declared.length > 0 ? declared : type === "run-job" ? JOB_DEFAULT : KINDS;
  const base = { on, ...(entry["after"] === "promotion" ? { after: "promotion" as const } : {}) };
  if (type === "skills") return { ...base, type, names: texts(entry["names"]) };
  if (type === "assistant") return { ...base, type, deployment: text(entry["deployment"]) };
  const affects = fieldsOf(entry["affects"]);
  return {
    ...base,
    type,
    job: text(entry["job"]),
    kind: entry["kind"] === "data" ? "data" : "settings",
    ...(affects === null
      ? {}
      : { affects: { table: text(affects["table"]), query: text(affects["query"]) } }),
    note: text(entry["note"]),
  };
}

// A module's actions, each well formed, in the order it names them; absent when it names none.
export function actionsOf(
  fields: Fields,
  say: (problem: string) => void,
): { actions?: readonly PlatformAction[] } {
  const declared = fields["actions"];
  if (declared === undefined || declared === null) return {};
  if (!Array.isArray(declared)) {
    say("actions is a list, each entry one of skills, assistant or run-job (ADR-0066)");
    return {};
  }
  const actions: PlatformAction[] = [];
  declared.forEach((value, i) => {
    const keys = Object.keys(fieldsOf(value) ?? {});
    const type = keys.length === 1 ? keys[0] : undefined;
    if (!isType(type)) {
      say(`action ${i + 1} ${CLOSED}`);
      return;
    }
    const entry = fieldsOf(fieldsOf(value)?.[type]) ?? {};
    const problem = problemOf(type, entry);
    if (problem === null) actions.push(actionOf(type, entry));
    else say(`action ${i + 1} (${type}) ${problem}`);
  });
  return actions.length === 0 ? {} : { actions };
}

// A job two modules name: one module runs each job, so its journal entry has one owner.
export function repeatedJobs(capabilities: readonly Capability[]): string[] {
  const first = new Map<string, string>();
  const problems: string[] = [];
  for (const module of capabilities) {
    for (const action of module.actions ?? []) {
      if (action.type !== "run-job") continue;
      const owner = first.get(action.job);
      if (owner === undefined) first.set(action.job, module.id);
      else {
        problems.push(
          `run-job ${action.job} is named by modules ${owner} and ${module.id}: one module runs each job, the others depend on it`,
        );
      }
    }
  }
  return problems;
}
