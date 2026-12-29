import { requirementsSection, table } from "./install-document-sections";
import { approvalLines } from "./install-limits";
import type { InstallPlan } from "./install-plan";
import type { InstallRecord, InstallStepRecord } from "./install-record";
import { installedResult, leftOutModules } from "./left-out";
import { UPDATE_STEP, updatedSection } from "./planned-updates";
import { setupJobs, setupNext } from "./setup-jobs";

// What an install did, as Markdown, beside the plan it ran (ADR-0038, item 3). Pure.

const OUTCOME: Readonly<Record<InstallStepRecord["outcome"], string>> = {
  done: "done",
  skipped: "skipped",
  stopped: "**stopped**",
};

// What an install did, step by step, for the plan the admin approved.
export function installReportDocument(
  plan: InstallPlan,
  record: InstallRecord,
  stopped: InstallStepRecord | null,
): string {
  const total = record.steps.reduce((n, s) => n + s.seconds, 0);
  const left = new Set(leftOutModules(record));
  const setup = stopped === null ? setupJobs(plan.modules.filter((m) => !left.has(m.id))) : [];
  const updated = record.steps.some((s) => s.step === UPDATE_STEP && s.outcome === "done");
  return [
    `# Install report: ${plan.pack} ${plan.version} on ${plan.instance.name}`,
    "",
    `- **Approved plan:** \`${record.planId}\` (plan.md in this folder), started ${record.startedAt}`,
    ...approvalLines(record.limits),
    `- **Result:** ${stopped === null ? installedResult(record) : `stopped at ${stopped.step}: run the same command with --confirm ${record.planId} to resume`}`,
    `- **Time:** ${Math.round(total)} s across ${record.steps.length} step(s)`,
    "",
    ...table(
      ["Step", "Outcome", "Detail", "Seconds"],
      record.steps.map((s) => [s.step, OUTCOME[s.outcome], s.detail, String(s.seconds)]),
    ),
    ...updatedSection(updated ? plan.updates : []),
    ...requirementsSection(plan),
    "",
    ...setupNext(setup),
  ].join("\n");
}
