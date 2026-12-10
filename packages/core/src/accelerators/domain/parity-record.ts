import { canonicalJson, type JsonValue } from "../../kernel/canonical-json";
import { actionStep, plannedActions } from "./install-actions";
import type { InstallPlan, InstallRecord } from "./install-plan";
import type { PlatformAction } from "./manifest-types";

// What a completed development install did, kept in git beside its report, so test and
// production can install exactly that and no more (ADR-0038 section 5, ADR-0066 decision 6). The
// install journal is cleared when a run completes and lives outside git, so it cannot be the
// record a pipeline checks against: this file is. Pure.

export const PARITY_FILE = "parity.json";

export interface ParityComponent {
  readonly kind: "plugin" | "app";
  readonly id: string;
  // The version development holds; null when the instance reported none.
  readonly version: string | null;
}

export interface ParityAction {
  readonly module: string;
  // The action with its parameters, as canonical JSON: test and production repeat only this.
  readonly key: string;
  // Development shows it done: performed, or found already done.
  readonly done: boolean;
  // A run-job's script, as the check named it (its hash's first 12 characters); null otherwise.
  readonly script: string | null;
}

export interface ParityRecord {
  readonly pack: string;
  readonly version: string;
  // The development instance and the plan its install ran.
  readonly instance: string;
  readonly planId: string;
  readonly completedAt: string;
  readonly selection: { readonly profile: string | null; readonly modules: readonly string[] };
  // The modules the install delivered, dependencies first.
  readonly modules: readonly string[];
  readonly components: readonly ParityComponent[];
  readonly actions: readonly ParityAction[];
}

// The action and its parameters, written the same way on every instance.
export function actionKey(action: PlatformAction): string {
  const value: Record<string, JsonValue> = { type: action.type, on: [...action.on] };
  if (action.after !== undefined) value["after"] = action.after;
  if (action.type === "skills") value["names"] = [...action.names];
  if (action.type === "assistant") value["deployment"] = action.deployment;
  if (action.type === "run-job") {
    value["job"] = action.job;
    value["kind"] = action.kind;
    value["note"] = action.note;
    if (action.affects !== undefined) {
      value["affects"] = { table: action.affects.table, query: action.affects.query };
    }
  }
  return canonicalJson(value);
}

const SCRIPT = /\bscript ([0-9a-f]{12})\b/;

// Each action of the completed install, with what its step shows.
function recordedActions(plan: InstallPlan, record: InstallRecord): ParityAction[] {
  return plannedActions(plan.modules).map((planned) => {
    const step = record.steps.findLast((s) => s.step === actionStep(planned));
    const done =
      step !== undefined &&
      (step.outcome === "done" ||
        (step.outcome === "skipped" && step.detail.startsWith("already done")));
    return {
      module: planned.module,
      key: actionKey(planned.action),
      done,
      script:
        planned.action.type === "run-job" ? (SCRIPT.exec(step?.detail ?? "")?.[1] ?? null) : null,
    };
  });
}

// The record of a development install that ran to the end, from the plan it followed (without
// the modules of components the instance refused) and its journal.
export function parityRecordOf(
  plan: InstallPlan,
  record: InstallRecord,
  completedAt: string,
): ParityRecord {
  const modules = plan.modules.map((m) => m.id);
  return {
    pack: plan.pack,
    version: plan.version,
    instance: plan.instance.name,
    planId: record.planId,
    completedAt,
    selection: {
      profile: plan.selection.profile ?? null,
      modules: [...(plan.selection.modules ?? [])],
    },
    modules,
    components: plan.components
      .filter((c) => c.action !== "blocked" && c.modules.some((m) => modules.includes(m)))
      .map((c) => ({ kind: c.kind, id: c.id, version: c.version })),
    actions: recordedActions(plan, record),
  };
}

const sameSelection = (
  record: ParityRecord,
  selection: { readonly profile?: string; readonly modules?: readonly string[] },
) =>
  record.selection.profile === (selection.profile ?? null) &&
  canonicalJson([...record.selection.modules]) === canonicalJson([...(selection.modules ?? [])]);

// The latest completed development install of this pack version and selection, or null.
export function parityFor(
  records: readonly ParityRecord[],
  wanted: {
    readonly pack: string;
    readonly version: string;
    readonly profile?: string;
    readonly modules?: readonly string[];
  },
): ParityRecord | null {
  const matching = records
    .filter((r) => r.pack === wanted.pack && r.version === wanted.version)
    .filter((r) => sameSelection(r, wanted))
    .sort((a, b) => a.completedAt.localeCompare(b.completedAt));
  return matching.at(-1) ?? null;
}
