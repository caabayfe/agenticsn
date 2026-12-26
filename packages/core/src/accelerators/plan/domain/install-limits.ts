import { plannedActions } from "./install-actions";
import type { InstallPlan, PlannedComponent } from "./install-plan";
import type { AgreedLimits, InstallLimit } from "./install-request";
import type { PlanWarning } from "./plan-warning";

// What a person lets a set-up do without asking again (ADR-0082), and what in a plan goes past
// it. Nothing is allowed until it is named, and what no limit covers always asks. Pure.

const WORDS: Readonly<Record<InstallLimit, string>> = {
  plugins: "turn on the plugins the modules need",
  "store-apps": "install or upgrade the store applications they need",
  settings: "set ServiceNow settings that nobody has changed",
};

// The warnings that change nothing in the result. A kind missing here stops the set-up.
const HARMLESS: ReadonlySet<PlanWarning["kind"]> = new Set(["demo-data", "author-note"]);

type Allows = (limit: InstallLimit) => boolean;

function componentOutside(c: PlannedComponent, allows: Allows): string[] {
  const needed = `for ${c.modules.join(", ")}`;
  if (c.action === "activate" && !allows("plugins")) {
    return [`turns on the plugin ${c.id} ${needed}: it cannot be turned off again`];
  }
  if ((c.action === "install" || c.action === "upgrade") && !allows("store-apps")) {
    return [`${c.action}s the store application ${c.id} ${needed}`];
  }
  return [];
}

function settingsOutside(plan: InstallPlan, allows: Allows): string[] {
  return (plan.settings ?? []).flatMap((s) => {
    if (s.record === null) return [];
    // The client's data names the record: the install would replace what someone chose.
    if (s.current === "own" && s.source === "client") {
      return [`replaces the value the instance chose for ${s.property} (${s.module})`];
    }
    // A module's own property is missing until its module brings it (ADR-0085).
    const brought = s.current === "missing" && s.own === true;
    const writes = s.current === "empty" || s.current === "shipped" || brought;
    return writes && !allows("settings") ? [`sets ${s.property} for ${s.module}`] : [];
  });
}

// A job that changes records is no setting, and no limit covers it.
function actionsOutside(plan: InstallPlan, allows: Allows): string[] {
  return plannedActions(plan.modules).flatMap(({ module, action }) => {
    if (action.type === "run-job" && action.kind === "data") {
      return [`runs the job ${action.job} for ${module}, which changes records`];
    }
    if (allows("settings")) return [];
    const does =
      action.type === "skills"
        ? `turns on the skills ${action.names.join(", ")}`
        : action.type === "assistant"
          ? `turns on the assistant ${action.deployment}`
          : `runs the job ${action.job}, which changes settings,`;
    return [`${does} for ${module}`];
  });
}

// What the plan does, or leaves out, that the person did not allow; empty: it stays inside.
export function outsideLimits(plan: InstallPlan, allow: readonly InstallLimit[]): string[] {
  const allows: Allows = (limit) => allow.includes(limit);
  return [
    ...plan.components.flatMap((c) => componentOutside(c, allows)),
    ...settingsOutside(plan, allows),
    ...actionsOutside(plan, allows),
    ...plan.earlierSets.map((s) => `completes the update set ${s.name} of an earlier install`),
    ...plan.skipped.map((m) => `leaves out ${m.id}: ${m.reason}`),
    ...plan.warnings.filter((w) => !HARMLESS.has(w.kind)).map((w) => w.text),
  ];
}

const allowed = (limits: AgreedLimits) =>
  limits.allow.length === 0
    ? "nothing that needs asking"
    : limits.allow.map((l) => WORDS[l]).join("; ");

// The report's line on who approved: a person the plan, or a person the limits (ADR-0082).
export function approvalLines(limits: AgreedLimits | undefined): string[] {
  if (limits === undefined) return [];
  return [
    `- **Approved by its limits:** nobody read this plan before it ran. ${limits.by} set the limits at ${limits.at}, and the plan stayed inside them. Allowed: ${allowed(limits)} (ADR-0082)`,
  ];
}

// The plan's section on what it does past the limits, for the person who now approves it.
export function outsideSection(outside: readonly string[]): string[] {
  if (outside.length === 0) return [];
  return [
    "",
    "**Outside what the set-up was allowed to do (ADR-0082).** Nothing was changed. Approve the plan to go on:",
    "",
    ...outside.map((o) => `- ${o}`),
    "",
  ];
}
