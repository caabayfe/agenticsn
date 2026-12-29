import type { InstallQuery } from "../../plan/application/plan-install";
import { InstallBlockedError, InstallPlanChangedError } from "../../plan/domain/errors";
import { outsideLimits } from "../../plan/domain/install-limits";
import type { InstallPlan } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import {
  type AgreedLimits,
  type InstallLimit,
  installRequestOf,
} from "../../plan/domain/install-request";
import { InstallResumeChangedError, InstallResumeUnknownError } from "../domain/errors";
import { approvalChanges, installApproval } from "../domain/install-approval";

// Who approves a plan: a person, by its id (ADR-0038), or the limits a person set before there
// was a plan, when it stays inside them (ADR-0082).

export interface ApprovalQuery extends InstallQuery {
  readonly confirm?: string;
  // What the set-up may do without asking again, and who says so.
  readonly limits?: { readonly allow: readonly InstallLimit[]; readonly by: string };
}

export interface Approval {
  readonly plan: InstallPlan;
  // The install a stopped run left, when this one goes on with it.
  readonly resumed: InstallRecord | null;
  // What the plan does past the limits: a person approves it then.
  readonly outside: readonly string[];
  // The record to run with; null: the plan waits for a person.
  readonly start: InstallRecord | null;
}

const sameLimits = (a: readonly InstallLimit[], b: readonly InstallLimit[]) =>
  a.length === b.length && a.every((limit) => b.includes(limit));

// The same command goes on with the install it left stopped: by the id the person confirmed, or,
// under limits, by the same content and the same limits.
function resumes(journal: InstallRecord, plan: InstallPlan, query: ApprovalQuery): boolean {
  if (query.confirm !== undefined) return journal.planId === query.confirm;
  const { limits, approved } = journal;
  if (query.limits === undefined || limits === undefined || approved === undefined) return false;
  return (
    sameLimits(limits.allow, query.limits.allow) &&
    approvalChanges(approved, installApproval(plan)).length === 0
  );
}

// A resume runs the plan computed now, not the one approved: their ids differ once the stopped
// run changed the instance, which is expected, so it compares what the admin approved apart from
// the instance (spec 014, F7). Blocking problems still refuse it: whatever their cause, the plan
// it would run cannot be installed. Instance drift that leaves no problem (a plugin active now, a
// field there now) still resumes.
function checkResume(journal: InstallRecord, plan: InstallPlan) {
  if (journal.approved === undefined) throw new InstallResumeUnknownError(journal.planId);
  const changes = approvalChanges(journal.approved, installApproval(plan));
  if (changes.length > 0) throw new InstallResumeChangedError(changes);
}

// A resumed run plans again and finds the updates of what its new applications brought. They were
// approved with those applications, and a step of their own makes them (ADR-0088).
function withoutBrought(plan: InstallPlan, { apps }: InstallRecord): InstallPlan {
  const { updates, ...rest } = plan;
  if (updates === undefined || apps === undefined) return plan;
  const own = updates.filter((u) => apps.includes(u.scope));
  return own.length === 0 ? rest : { ...rest, updates: own };
}

const firstRecord = (
  plan: InstallPlan,
  query: ApprovalQuery,
  startedAt: string,
  limits: AgreedLimits | undefined,
): InstallRecord => ({
  planId: plan.planId,
  startedAt,
  steps: [],
  approved: installApproval(plan),
  request: installRequestOf(query),
  ...(plan.apps === undefined ? {} : { apps: plan.apps }),
  ...(limits === undefined ? {} : { limits }),
});

export function approveInstall(
  planned: InstallPlan,
  query: ApprovalQuery,
  journal: InstallRecord | null,
  now: () => Date,
): Approval {
  const resumed = journal !== null && resumes(journal, planned, query) ? journal : null;
  const plan = resumed === null ? planned : withoutBrought(planned, resumed);
  const at = now().toISOString();
  const limits: AgreedLimits | undefined =
    resumed === null ? query.limits && { ...query.limits, at } : resumed.limits;
  // A plan a person confirms by its own id was read: no limits are asked of it.
  const outside = limits === undefined ? [] : outsideLimits(plan, limits.allow);
  const waits =
    query.confirm === undefined && (query.limits === undefined || plan.problems.length > 0);
  if (waits || outside.length > 0) return { plan, resumed, outside, start: null };
  if (resumed === null && query.confirm !== undefined && query.confirm !== plan.planId) {
    throw new InstallPlanChangedError(query.confirm, plan.planId);
  }
  if (plan.problems.length > 0) throw new InstallBlockedError(plan.problems);
  if (resumed !== null) {
    checkResume(resumed, plan);
    return { plan, resumed, outside, start: resumed };
  }
  return { plan, resumed, outside, start: firstRecord(plan, query, at, limits) };
}
