import type { PlatformAction } from "../../pack/domain/manifest-types";
import { type PlannedAction, plannedActions } from "../../plan/domain/install-actions";
import type { InstallPlan } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import type { ActionCheck, PlatformActions } from "../ports";
import { type InstallRunDependencies, step } from "./install-step";

// The modules' platform actions, performed after the modules, their data and their settings
// (ADR-0066, decision 5): each checked, applied only where it still applies, and checked again.
// They all run in snagentic's own update set, set to ignore, so promotion never repeats them
// (decision 1). Development instances for now; test and production follow with the parity rule.

const SKIPPED: Readonly<Record<Exclude<ActionCheck["state"], "applies">, string>> = {
  done: "already done",
  kept: "kept as the instance has it",
  "not-yet": "not possible yet",
};

function nameOf(action: PlatformAction): string {
  if (action.type === "skills") return `skills ${action.names.join(", ")}`;
  if (action.type === "assistant") return `assistant ${action.deployment}`;
  return `run-job ${action.job}`;
}

// The journal's name for the action's step: its module and what it acts on.
export const actionStep = (planned: PlannedAction) =>
  `platform action (${planned.module}): ${nameOf(planned.action)}`;

interface Performing {
  readonly actions: PlatformActions;
  // The pack's earlier install reports on this instance: a job they show run with the same
  // script is not run again (ADR-0066, decision 3).
  readonly reports: readonly string[];
  readonly signal: AbortSignal;
}

// A job whose run shows in an earlier report, with the same script.
const ranBefore = (reports: readonly string[], name: string, script: string) =>
  reports.some((report) =>
    report
      .split("\n")
      .some((line) => line.startsWith(`| ${name} | done |`) && line.includes(script)),
  );

type Count = { readonly count: number; readonly atLeast: boolean } | null;

// A data job's records, counted before and after it runs (ADR-0066, jobs by risk, point 3).
async function affectedOf(actions: PlatformActions, action: PlatformAction, signal: AbortSignal) {
  if (action.type !== "run-job" || action.affects === undefined) return null;
  return (await actions.affected?.count(action.affects, signal)) ?? null;
}

const shown = (n: { readonly count: number; readonly atLeast: boolean }) =>
  `${n.atLeast ? "at least " : ""}${n.count}`;

function changes(before: Count, after: Count): string {
  if (before === null || after === null) return "";
  return `; its query matched ${shown(before)} records before and ${shown(after)} after`;
}

async function perform(
  run: Performing,
  planned: PlannedAction,
): Promise<{ outcome: "done" | "skipped"; detail: string }> {
  const { actions, signal } = run;
  const { action } = planned;
  const before = await actions.check(action, signal);
  if (before.state !== "applies") {
    return { outcome: "skipped", detail: `${SKIPPED[before.state]}: ${before.detail}` };
  }
  const script = before.detail ?? "";
  if (action.type === "run-job" && ranBefore(run.reports, actionStep(planned), script)) {
    return { outcome: "skipped", detail: `already done: ran in an earlier install (${script})` };
  }
  const counted = await affectedOf(actions, action, signal);
  await actions.apply(action, signal);
  // A job's effect is its own: its run finishing is what the install can verify.
  if (action.type === "run-job") {
    const after = await affectedOf(actions, action, signal);
    return { outcome: "done", detail: `ran once (${script})${changes(counted, after)}` };
  }
  const after = await actions.check(action, signal);
  if (after.state !== "done") {
    throw new Error(`the instance does not show the action done after it ran (${after.state})`);
  }
  return { outcome: "done", detail: after.detail };
}

export async function performActions(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<void> {
  const planned = plannedActions(plan.modules);
  if (plan.instance.kind !== "development" || planned.length === 0) return;
  const finished = new Set(
    record.current.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step),
  );
  const actions = deps.actions;
  if (actions === undefined) {
    if (finished.has("platform actions")) return;
    await step(deps, record, "platform actions", async () => ({
      outcome: "skipped",
      detail: `${planned.length} listed in the plan, not performed by this version of snagentic: run them as before`,
    }));
    return;
  }
  const pending = planned.filter((p) => !finished.has(actionStep(p)));
  if (pending.length === 0) return;
  const run = { actions, reports: await deps.workspace.installReports(plan.pack), signal };
  await actions.apart(async () => {
    for (const p of pending) {
      await step(deps, record, actionStep(p), () => perform(run, p));
    }
  }, signal);
}
