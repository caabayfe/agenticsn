import type { SetupJob } from "../../pack/domain/manifest-types";
import { table } from "./install-document-sections";

// The setup jobs a platform admin runs once after an install (ADR-0062): on-demand scheduled jobs
// the modules ship, since no job or rule may apply their configuration by itself (owner,
// 2026-12-01). Pure.

export interface PlannedSetupJob extends SetupJob {
  // The installed modules that name it, in install order.
  readonly modules: readonly string[];
}

// Each job once, in the order of the modules that name it (dependencies first), so a job a later
// module depends on runs before that module's own.
export function setupJobs(
  modules: readonly { readonly id: string; readonly setup?: readonly SetupJob[] }[],
): PlannedSetupJob[] {
  const byJob = new Map<string, PlannedSetupJob>();
  for (const module of modules) {
    for (const step of module.setup ?? []) {
      const known = byJob.get(step.job);
      byJob.set(
        step.job,
        known === undefined
          ? { ...step, modules: [module.id] }
          : { ...known, modules: [...known.modules, module.id] },
      );
    }
  }
  return [...byJob.values()];
}

const WHERE =
  "(System Definition > Scheduled Jobs: open each job and click *Execute Now*, in this order)";

const jobTable = (jobs: readonly PlannedSetupJob[]) =>
  table(
    ["#", "Job", "Module", "What it sets up"],
    jobs.map((j, i) => [String(i + 1), j.job, j.modules.join(", "), j.note]),
  );

// The plan's summary line, so an admin who reads only the summary knows a step is left to them.
export function setupSummary(jobs: readonly PlannedSetupJob[]): string[] {
  return jobs.length === 0
    ? []
    : [
        `- **After the install:** ${jobs.length} setup job(s) to run once, listed at the end of section 2`,
      ];
}

export function setupSection(jobs: readonly PlannedSetupJob[]): string[] {
  if (jobs.length === 0) return [];
  return [
    "",
    `**After the install, run once** ${WHERE}. The modules ship these on-demand jobs instead of jobs or rules that apply their configuration by themselves: the install does not run them, and until each has run, its module is not fully set up.`,
    "",
    ...jobTable(jobs),
  ];
}

// What a finished install's report leaves to the admin.
export function setupNext(jobs: readonly PlannedSetupJob[]): string[] {
  if (jobs.length === 0) return [];
  return [
    `**Next: run once** ${WHERE}. Until each has run, its module is not fully set up.`,
    "",
    ...jobTable(jobs),
    "",
  ];
}
