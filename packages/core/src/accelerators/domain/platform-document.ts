import { actionStep } from "./install-actions";
import { table } from "./install-document-sections";
import type { InstallRecord, InstallStepRecord } from "./install-plan";
import type { ActionDisposition, PlatformPlan } from "./platform-plan";

// The plan and the report of a test or production install, for the platform admin who approves
// it (ADR-0038 section 5, ADR-0066 decisions 6 and 8). Pure.

const COMPONENT: Readonly<Record<string, string>> = {
  none: "nothing (already active)",
  activate: "**activate**",
  install: "**install**",
  blocked: "**blocked**",
};

const DISPOSITION: Readonly<Record<ActionDisposition, string>> = {
  perform: "**perform**, then check",
  "not-on-instance": "not on this kind of instance",
  held: "held: a data job on production needs its own approval",
  "not-done": "not done: development did not do it",
};

const OUTCOME: Readonly<Record<InstallStepRecord["outcome"], string>> = {
  done: "done",
  skipped: "skipped",
  stopped: "**stopped**",
};

const what = (plan: PlatformPlan) =>
  plan.mode === "platform" ? "components and platform actions" : "components only";

function components(plan: PlatformPlan): string[] {
  if (plan.components.length === 0) return ["The modules need no platform component."];
  return table(
    ["Component", "Here", "Development", "Action"],
    plan.components.map((c) => [
      `${c.kind} ${c.id}`,
      `${c.state}${c.version === null ? "" : ` ${c.version}`}`,
      c.development ?? "–",
      COMPONENT[c.action] ?? c.action,
    ]),
  );
}

function actions(plan: PlatformPlan): string[] {
  if (plan.mode === "components-only") return ["None: --components-only."];
  if (plan.actions.length === 0) return ["The modules declare no platform action."];
  return table(
    ["Action", "Here"],
    plan.actions.map((a) => [
      a.script === null ? actionStep(a) : `${actionStep(a)} (development ran script ${a.script})`,
      DISPOSITION[a.disposition],
    ]),
  );
}

const listed = (title: string, items: readonly string[]) =>
  items.length === 0 ? [] : ["", `**${title}:**`, "", ...items.map((i) => `- ${i}`)];

export function platformPlanDocument(plan: PlatformPlan): string {
  return [
    `# Install plan: ${plan.pack} ${plan.version} on ${plan.instance.name} (${plan.instance.kind})`,
    "",
    `- **Plan id:** \`${plan.planId}\``,
    `- **Parity with:** the install of ${plan.from.instance} completed ${plan.from.completedAt} (plan \`${plan.from.planId}\`)`,
    `- **Modules:** ${plan.modules.join(", ") || "none"}`,
    `- **Does:** ${what(plan)}, with the installer credential supplied for this run, then a read-only check against development`,
    "",
    "**It will not:** deliver metadata, load records or data, set settings, or create, complete, commit or move an update set. Customizations reach this instance through the client's update set promotion; data through the delivery team. Platform actions write only what they switch on, in an update set of their own set to *ignore*.",
    "",
    "## Components",
    "",
    ...components(plan),
    "",
    "## Platform actions",
    "",
    ...actions(plan),
    ...listed(
      "Modules left out",
      plan.skipped.map((s) => `${s.id}: ${s.reason}`),
    ),
    ...listed("Problems (nothing runs until they are resolved)", plan.problems),
    ...listed("Warnings", plan.warnings),
    "",
  ].join("\n");
}

export function platformReportDocument(
  plan: PlatformPlan,
  record: InstallRecord,
  stopped: InstallStepRecord | null,
  drift: readonly string[],
): string {
  const result =
    stopped === null
      ? drift.length === 0
        ? `at parity with ${plan.from.instance}`
        : `finished with ${drift.length} difference(s) from ${plan.from.instance}, listed below and not fixed`
      : `stopped at ${stopped.step}: run the same command with --confirm ${record.planId} to resume`;
  return [
    `# Install report: ${plan.pack} ${plan.version} on ${plan.instance.name} (${plan.instance.kind})`,
    "",
    `- **Approved plan:** \`${record.planId}\` (plan.md in this folder), started ${record.startedAt}`,
    `- **Result:** ${result}`,
    "",
    ...table(
      ["Step", "Outcome", "Detail", "Seconds"],
      record.steps.map((s) => [s.step, OUTCOME[s.outcome], s.detail, String(s.seconds)]),
    ),
    ...listed("Drift from development (reported, not fixed)", drift),
    "",
  ].join("\n");
}
