import { SnagenticError } from "../../kernel/errors";
import type { PlatformActions } from "../action-ports";
import { actionStep } from "../domain/install-actions";
import type { InstallRecord } from "../domain/install-plan";
import { ActionNotAtParityError } from "../domain/platform-errors";
import type { PlatformPlan, PlatformPlannedAction } from "../domain/platform-plan";
import { type StepDependencies, step } from "./install-step";
import { perform } from "./perform-actions";

// The platform actions of a test or production install (ADR-0066, decisions 5 and 6): only those
// development's install did, each checked, applied where it still applies and checked again, as
// on development. A run-job runs only the script development ran; one whose job promotion has
// not brought yet waits for it.

const WHY_NOT: Readonly<Record<Exclude<PlatformPlannedAction["disposition"], "perform">, string>> =
  {
    "not-on-instance": "not on this kind of instance: its module does not run it here",
    held: "held: a data job on production needs --data-jobs and --change (ADR-0066), which this version of snagentic does not take",
    "not-done": "not done on development, so not done here",
  };

// The instance's actions, held to the script development ran for this one.
function atParity(actions: PlatformActions, planned: PlatformPlannedAction): PlatformActions {
  const name = actionStep(planned);
  return {
    ...actions,
    async check(action, signal) {
      if (action.type !== "run-job") return actions.check(action, signal);
      try {
        const checked = await actions.check(action, signal);
        const script = checked.detail ?? "";
        if (planned.script !== null && script !== `script ${planned.script}`) {
          throw new ActionNotAtParityError(name, planned.script, script);
        }
        return checked;
      } catch (error) {
        if (!(error instanceof SnagenticError) || error.code !== "job-not-found") throw error;
        return { state: "not-yet", detail: `waiting for promotion: ${error.message}` };
      }
    },
  };
}

export async function platformActionSteps(
  deps: StepDependencies & { readonly reports: readonly string[] },
  actions: PlatformActions,
  plan: PlatformPlan,
  record: { current: InstallRecord },
  context: { readonly left: ReadonlySet<string>; readonly signal: AbortSignal },
): Promise<void> {
  const finished = new Set(
    record.current.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step),
  );
  const pending = plan.actions.filter((a) => !finished.has(actionStep(a)));
  const { left, signal } = context;
  for (const a of pending.filter((p) => p.disposition !== "perform" || left.has(p.module))) {
    const detail = left.has(a.module)
      ? "its module is left out: the instance refused a component it needs"
      : WHY_NOT[a.disposition === "perform" ? "not-done" : a.disposition];
    await step(deps, record, actionStep(a), async () => ({ outcome: "skipped", detail }));
  }
  const performed = pending.filter((p) => p.disposition === "perform" && !left.has(p.module));
  if (performed.length === 0) return;
  await actions.apart(async () => {
    for (const a of performed) {
      const run = { actions: atParity(actions, a), reports: deps.reports, signal };
      await step(deps, record, actionStep(a), () => perform(run, a));
    }
  }, signal);
}

// Development showed each performed action done: this instance must show it done too. Read-only;
// a difference is drift, reported and never fixed (ADR-0066, decision 6).
export async function actionDrift(
  actions: PlatformActions,
  plan: PlatformPlan,
  record: InstallRecord,
  context: { readonly left: ReadonlySet<string>; readonly signal: AbortSignal },
): Promise<string[]> {
  const drift: string[] = [];
  for (const a of plan.actions) {
    if (a.disposition !== "perform" || context.left.has(a.module)) continue;
    const name = actionStep(a);
    if (a.action.type === "run-job") {
      const ran = record.steps.findLast((s) => s.step === name);
      const done =
        ran?.outcome === "done" ||
        (ran?.outcome === "skipped" && ran.detail.startsWith("already done"));
      if (!done) drift.push(`${name}: not run here (${ran?.detail ?? "no step"})`);
      continue;
    }
    const now = await actions.check(a.action, context.signal);
    if (now.state !== "done") drift.push(`${name}: ${now.state} here, done on development`);
  }
  return drift;
}
