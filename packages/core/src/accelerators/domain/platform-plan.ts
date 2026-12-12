import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import { type PlannedAction, plannedActions } from "./install-actions";
import type { PlannedComponent, SkippedModule } from "./install-plan";
import type { PlatformAction } from "./manifest-types";
import { actionKey, type ParityRecord } from "./parity-record";

// The install of a test or production instance (ADR-0038 section 5, ADR-0066 decision 6): the
// platform components, and with --platform the modules' platform actions, at parity with a
// completed development install. Nothing else: no metadata, records, data or update set work,
// which promotion and the client's own process bring. Pure.

export type PlatformMode = "components-only" | "platform";

// A component as the plan finds it here, with the version development holds: an application is
// installed at that version, never the store's latest.
export type PlatformComponent = PlannedComponent & { readonly development: string | null };

// What the run does with one action here:
// - perform: it runs, at parity with development;
// - not-on-instance: its module does not run it on this kind of instance;
// - held: a data job on production, which needs its own approval (ADR-0066, jobs by risk);
// - not-done: development did not do it (kept, not possible yet, or not performed).
export type ActionDisposition = "perform" | "not-on-instance" | "held" | "not-done";

export interface PlatformPlannedAction extends PlannedAction {
  readonly disposition: ActionDisposition;
  // A run-job's script on development (its hash's first 12 characters): this one must match.
  readonly script: string | null;
}

export interface PlatformPlan {
  readonly planId: string;
  readonly pack: string;
  readonly version: string;
  readonly instance: { readonly name: string; readonly kind: string };
  readonly mode: PlatformMode;
  // The completed development install this one repeats.
  readonly from: {
    readonly instance: string;
    readonly planId: string;
    readonly completedAt: string;
  };
  readonly modules: readonly string[];
  // Each module's dependencies among them: a module left out leaves out its dependents.
  readonly dependsOn: Readonly<Record<string, readonly string[]>>;
  readonly skipped: readonly SkippedModule[];
  readonly components: readonly PlatformComponent[];
  readonly actions: readonly PlatformPlannedAction[];
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  readonly basis: { readonly mirrorCommit: string };
}

// Each component the kept modules need, with development's version; one development's install
// did not record is a problem: the plan cannot choose components of its own.
export function platformComponents(
  planned: readonly PlannedComponent[],
  record: ParityRecord,
): { components: PlatformComponent[]; problems: string[]; warnings: string[] } {
  const problems: string[] = [];
  const warnings: string[] = [];
  const components = planned.flatMap((c) => {
    const recorded = record.components.find((r) => r.kind === c.kind && r.id === c.id);
    if (recorded === undefined) {
      problems.push(
        `${c.kind} ${c.id} is not in development's install (${record.instance}, plan ${record.planId}): test and production install only what development did`,
      );
      return [];
    }
    if (c.action === "none" && recorded.version !== null && c.version !== recorded.version) {
      warnings.push(
        `${c.kind} ${c.id} is ${c.version ?? "unknown"} here and ${recorded.version} on ${record.instance}: the install does not change an installed version`,
      );
    }
    return [{ ...c, development: recorded.version }];
  });
  return { components, problems, warnings };
}

function dispositionOf(action: PlatformAction, kind: string): ActionDisposition {
  if (!action.on.some((k) => k === kind)) return "not-on-instance";
  const dataJob = action.type === "run-job" && action.kind === "data";
  return kind === "production" && dataJob ? "held" : "perform";
}

// Each action of the kept modules, with what the run does with it here; one development's
// install did not record, with these parameters, is a problem.
export function platformActions(
  modules: readonly { readonly id: string; readonly actions?: readonly PlatformAction[] }[],
  record: ParityRecord,
  kind: string,
): { actions: PlatformPlannedAction[]; problems: string[] } {
  const problems: string[] = [];
  const actions = plannedActions(modules).flatMap((planned) => {
    const key = actionKey(planned.action);
    const recorded = record.actions.find((a) => a.module === planned.module && a.key === key);
    if (recorded === undefined) {
      problems.push(
        `module ${planned.module}: the action ${key} is not in development's install (${record.instance}, plan ${record.planId}), with these parameters`,
      );
      return [];
    }
    const disposition = recorded.done ? dispositionOf(planned.action, kind) : "not-done";
    return [{ ...planned, disposition, script: recorded.script }];
  });
  return { actions, problems };
}

// The plan's id: what it does and the facts it was built from.
export function platformPlanId(plan: Omit<PlatformPlan, "planId">): string {
  return sha256Hex(
    canonicalJson({
      pack: plan.pack,
      version: plan.version,
      instance: plan.instance.name,
      kind: plan.instance.kind,
      mode: plan.mode,
      from: plan.from.planId,
      modules: [...plan.modules],
      components: plan.components.map((c) => [
        `${c.kind}:${c.id}`,
        c.action,
        c.state,
        c.development,
      ]),
      // A job's script hash is part of the id (ADR-0066 decision 7).
      actions: plan.actions.map((a) => [a.module, actionKey(a.action), a.disposition, a.script]),
      mirrorCommit: plan.basis.mirrorCommit,
    }),
  ).slice(0, 12);
}
