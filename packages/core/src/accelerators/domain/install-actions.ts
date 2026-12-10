import { table } from "./install-document-sections";
import type { AffectedCount, InstallPlan } from "./install-plan";
import type { PlatformAction, SetupJob } from "./manifest-types";

// The plan's account of the modules' platform actions (ADR-0066): what each does, and where and
// when it runs on the planned instance. Pure.

type Modules = readonly {
  readonly id: string;
  readonly actions?: readonly PlatformAction[];
  readonly setup?: readonly SetupJob[];
}[];

export interface PlannedAction {
  readonly module: string;
  readonly action: PlatformAction;
}

// Each action of each module, modules in install order (dependencies first), actions in the
// order their module names them.
export const plannedActions = (modules: Modules): PlannedAction[] =>
  modules.flatMap((m) => (m.actions ?? []).map((action) => ({ module: m.id, action })));

function nameOf(action: PlatformAction): string {
  if (action.type === "skills") return `skills ${action.names.join(", ")}`;
  if (action.type === "assistant") return `assistant ${action.deployment}`;
  return `run-job ${action.job}`;
}

// The journal's name for the action's step: its module and what it acts on.
export const actionStep = (planned: PlannedAction) =>
  `platform action (${planned.module}): ${nameOf(planned.action)}`;

const records = (n: AffectedCount) =>
  `${n.atLeast ? "at least " : ""}${n.count} record${n.count === 1 && !n.atLeast ? "" : "s"}`;

function what(action: PlatformAction, counted?: AffectedCount): string {
  if (action.type === "skills") return `activate the skills ${action.names.join(", ")}`;
  if (action.type === "assistant") return `switch on the assistant ${action.deployment}`;
  if (action.affects === undefined) return `run the job **${action.job}** once: ${action.note}`;
  const how = counted === undefined ? "changes" : `would change ${records(counted)} of`;
  const affects = ` (${how} ${action.affects.table} where ${action.affects.query})`;
  return `run the job **${action.job}** once: ${action.note}${affects}`;
}

// Where and when the action runs on an instance of this kind (decisions 5 and 7, jobs by risk).
function when(action: PlatformAction, kind: string): string {
  if (kind === "development") return "after the modules";
  if (!action.on.some((k) => k === kind)) {
    return `not on ${kind}: the module runs it on ${action.on.join(" and ")}`;
  }
  const timing = action.after === "promotion" ? "after promotion" : "with the components";
  const dataJob = action.type === "run-job" && action.kind === "data";
  return kind === "production" && dataJob
    ? `${timing}, and only with --data-jobs and --change`
    : timing;
}

export function actionsSummary(plan: InstallPlan): string[] {
  const count = plannedActions(plan.modules).length;
  return count === 0
    ? []
    : [
        `- **Platform actions:** ${count}, performed on this instance after the modules, listed at the end of section 2`,
      ];
}

export function actionsSection(plan: InstallPlan): string[] {
  const planned = plannedActions(plan.modules);
  if (planned.length === 0) return [];
  return [
    "",
    "**Platform actions** (ADR-0066): what an update set cannot carry, performed on every instance. Each applies only to what is still as ServiceNow shipped it or not yet done; something an admin changed is left as it is. Their changes go into an update set of their own, set to *ignore*: promotion never repeats them.",
    "",
    ...table(
      ["#", "Module", "Action", "Kind", "On this instance"],
      planned.map(({ module, action }, i) => [
        String(i + 1),
        module,
        what(
          action,
          plan.affected?.find(
            (a) => a.module === module && action.type === "run-job" && a.job === action.job,
          ),
        ),
        action.type === "run-job" ? action.kind : "–",
        when(action, plan.instance.kind),
      ]),
    ),
  ];
}

// A module still naming setup jobs is told to move them (ADR-0066, decision 9).
export function actionWarnings(modules: Modules): string[] {
  return modules
    .filter((m) => (m.setup ?? []).length > 0)
    .map(
      (m) =>
        `module ${m.id}: setup jobs are superseded by platform actions (ADR-0066): move each one to actions as a run-job`,
    );
}
