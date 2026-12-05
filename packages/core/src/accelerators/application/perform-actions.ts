import { type PlannedAction, plannedActions } from "../domain/install-actions";
import type { InstallPlan, InstallRecord } from "../domain/install-plan";
import type { PlatformAction } from "../domain/manifest-types";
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

async function perform(
  actions: PlatformActions,
  action: PlatformAction,
  signal: AbortSignal,
): Promise<{ outcome: "done" | "skipped"; detail: string }> {
  const before = await actions.check(action, signal);
  if (before.state !== "applies") {
    return { outcome: "skipped", detail: `${SKIPPED[before.state]}: ${before.detail}` };
  }
  await actions.apply(action, signal);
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
  await actions.apart(async () => {
    for (const p of pending) {
      await step(deps, record, actionStep(p), () => perform(actions, p.action, signal));
    }
  }, signal);
}
