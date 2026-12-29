import { updatesOf } from "../../../kernel/app-updates";
import { StoreAppInstallFailedError, type StoreUpdateOutcome } from "../../../plugins/index";
import type { InstallPlan } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import { BROUGHT_STEP, UPDATE_STEP, updateKey } from "../../plan/domain/planned-updates";
import type { RefusedComponent } from "../../plan/domain/refused-components";
import { InstallStopError } from "../domain/install-stop";
import { type InstallRunDependencies, step } from "./install-step";

// A resumed run plans again: it makes only the updates the approved plan listed.
function requireApproved(plan: InstallPlan, record: InstallRecord) {
  const approved = record.approved?.updates ?? [];
  const others = (plan.updates ?? []).map(updateKey).filter((key) => !approved.includes(key));
  if (others.length === 0) return;
  throw new InstallStopError(
    "needs-approval",
    `the approved plan does not list these updates (--keep-apps leaves them): ${others.join(", ")}`,
  );
}

// The applications a module needs newer that the instance did not update: a licensed one leaves
// its modules out; any other stops the install, as every other component does.
function neededRefused(plan: InstallPlan, outcome: StoreUpdateOutcome): RefusedComponent[] {
  return plan.components.flatMap((c) => {
    const no = outcome.refused.find((r) => c.action === "upgrade" && r.scope === c.id);
    if (no === undefined) return [];
    if (c.entitlement !== "licensed") {
      throw new StoreAppInstallFailedError(c.id, outcome.progressId, no.reason);
    }
    return [{ kind: c.kind, id: c.id, reason: no.reason }];
  });
}

const detailOf = ({ updated, refused, seconds }: StoreUpdateOutcome) =>
  [
    `${updated} updated after ${seconds} s`,
    ...refused.map((r) => `not updated: ${r.scope}: ${r.reason}`),
  ].join("; ");

// Every store application the plan lists, to its latest version, before anything else changes
// (ADR-0088). Returns those a module needs that the instance refused. A step already done runs
// again only where a module still needs an application newer.
export async function updates(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<RefusedComponent[]> {
  const { updates: planned = [] } = plan;
  const done = record.current.steps.some((s) => s.step === UPDATE_STEP && s.outcome === "done");
  const needed = plan.components.some((c) => c.action === "upgrade");
  if (planned.length === 0 || (done && !needed)) return [];
  const refused: RefusedComponent[] = [];
  await step(deps, record, UPDATE_STEP, async () => {
    requireApproved(plan, record.current);
    const outcome = await deps.steps.updateApps(planned, signal);
    refused.push(...neededRefused(plan, outcome));
    return { outcome: "done", detail: detailOf(outcome) };
  });
  await deps.rest?.("component", signal);
  return refused;
}

// What came with the applications the run installed or updated, to its latest version: the
// applications that were not there when the plan was approved (ADR-0088). Says whether it ran.
export async function updateBrought(
  deps: InstallRunDependencies,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<boolean> {
  const { apps, steps } = record.current;
  if (apps === undefined) return false;
  if (steps.some((s) => s.step === BROUGHT_STEP && s.outcome === "done")) return false;
  await step(deps, record, BROUGHT_STEP, async () => {
    const there = new Set(apps);
    const fresh = (await deps.catalog.installed(signal)).filter((a) => !there.has(a.scope));
    const waiting = updatesOf(fresh);
    const did =
      waiting.length === 0
        ? "none to update"
        : detailOf(await deps.steps.updateApps(waiting, signal));
    const unnamed = fresh.filter((a) => a.latest === "").map((a) => a.scope);
    const unknown =
      unnamed.length === 0 ? "" : `; the store names no version yet for: ${unnamed.join(", ")}`;
    return { outcome: "done", detail: `${fresh.length} new application(s): ${did}${unknown}` };
  });
  await deps.rest?.("component", signal);
  return true;
}
