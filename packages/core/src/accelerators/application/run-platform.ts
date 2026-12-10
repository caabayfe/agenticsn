import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import {
  InstallBlockedError,
  InstallPlanChangedError,
  InstallResumeChangedError,
  InstallStepStoppedError,
} from "../domain/errors";
import type { InstallApproval, InstallRecord, InstallStepRecord } from "../domain/install-plan";
import { platformPlanDocument, platformReportDocument } from "../domain/platform-document";
import { InstallerCredentialRequiredError } from "../domain/platform-errors";
import type { PlatformPlan } from "../domain/platform-plan";
import type { PlatformInstaller } from "../platform-ports";
import type { InstallJournal } from "../ports";
import { checkPack } from "./check-pack";
import type { InstallProgress } from "./install-step";
import { step } from "./install-step";
import { type PlatformPlanDependencies, type PlatformQuery, planPlatform } from "./plan-platform";
import { actionDrift, platformActionSteps } from "./platform-actions-step";
import { leftOut, platformComponents } from "./platform-components";

// The install of a test or production instance (ADR-0038 section 5, ADR-0066 decision 6):
// planned read-only; with --confirm, components and (with --platform) actions through the
// installer credential, then a read-only check of the result against development's.

export interface PlatformRunDependencies extends PlatformPlanDependencies {
  readonly journal: InstallJournal;
  readonly now: () => Date;
  readonly progress?: (event: InstallProgress) => void;
  readonly files: {
    writeFile(path: string, text: string): Promise<void>;
    commit(paths: readonly string[], message: string): Promise<string>;
  };
  // A read-only pull of the instance into its mirror.
  readonly refresh: (signal: AbortSignal) => Promise<void>;
  // The pack's earlier install reports on this instance.
  readonly reports: (pack: string) => Promise<readonly string[]>;
  // Absent until the installer's credential is supplied, for this run only.
  readonly installer?: PlatformInstaller;
}

export interface PlatformResult {
  readonly plan: PlatformPlan;
  readonly planPath: string;
  readonly reportPath: string | null;
  readonly steps: readonly InstallStepRecord[];
  readonly stopped: InstallStepRecord | null;
  // Differences from development the check after found; never fixed.
  readonly drift: readonly string[];
  readonly commit: string | null;
}

// What the admin approved, apart from the instance's state, which the run itself changes.
const approvalOf = (plan: PlatformPlan): InstallApproval => ({
  pack: plan.pack,
  version: plan.version,
  modules: [...plan.modules],
  content: sha256Hex(
    canonicalJson({
      mode: plan.mode,
      from: plan.from.planId,
      components: plan.components.map((c) => `${c.kind}:${c.id}@${c.development ?? ""}`),
      actions: plan.actions.map((a) => `${a.module}:${a.disposition}`),
    }),
  ),
});

export async function installPlatform(
  deps: PlatformRunDependencies,
  query: PlatformQuery & { readonly confirm?: string },
): Promise<PlatformResult> {
  const plan = await planPlatform(deps, query);
  const journal = await deps.journal.read();
  const resuming = journal !== null && journal.planId === query.confirm;
  const folder = `accelerators/installs/${plan.instance.name}/${plan.pack}-${resuming ? journal.planId : plan.planId}`;
  const planPath = `${folder}/${resuming ? `resume-${plan.planId}` : "plan"}.md`;
  await deps.files.writeFile(planPath, platformPlanDocument(plan));
  const base = {
    plan,
    planPath,
    reportPath: null,
    steps: [],
    stopped: null,
    drift: [],
    commit: null,
  };
  if (query.confirm === undefined) return base;
  if (!resuming && query.confirm !== plan.planId) {
    throw new InstallPlanChangedError(query.confirm, plan.planId);
  }
  if (plan.problems.length > 0) throw new InstallBlockedError(plan.problems);
  if (resuming && journal.approved?.content !== approvalOf(plan).content) {
    throw new InstallResumeChangedError([
      "the components or actions changed since it was approved",
    ]);
  }
  const installer = deps.installer;
  if (installer === undefined) throw new InstallerCredentialRequiredError(plan.instance.name, []);
  const start = resuming
    ? journal
    : {
        planId: plan.planId,
        startedAt: deps.now().toISOString(),
        steps: [],
        approved: approvalOf(plan),
      };
  return run(deps, installer, plan, query, { folder, planPath, start });
}

async function run(
  deps: PlatformRunDependencies,
  installer: PlatformInstaller,
  plan: PlatformPlan,
  query: PlatformQuery,
  where: { readonly folder: string; readonly planPath: string; readonly start: InstallRecord },
): Promise<PlatformResult> {
  const record = { current: where.start };
  const signal = query.signal;
  let stopped: InstallStepRecord | null = null;
  let drift: string[] = [];
  try {
    const refused = await platformComponents(deps, installer, plan, record, signal);
    const left = leftOut(plan, refused);
    const reports = await deps.reports(plan.pack);
    await platformActionSteps({ ...deps, reports }, installer.actions, plan, record, {
      left,
      signal,
    });
    drift = [
      ...(await componentDrift(deps, plan, query, left)),
      ...(await actionDrift(installer.actions, plan, record.current, { left, signal })),
    ];
    await step(deps, record, "check parity with development", async () => ({
      outcome: "done",
      detail:
        drift.length === 0
          ? `at parity with ${plan.from.instance}`
          : `${drift.length} difference(s) from ${plan.from.instance}, reported, not fixed`,
    }));
  } catch (error) {
    if (!(error instanceof InstallStepStoppedError)) throw error;
    stopped = record.current.steps.at(-1) ?? null;
  }
  const reportPath = `${where.folder}/report.md`;
  await deps.files.writeFile(
    reportPath,
    platformReportDocument(plan, record.current, stopped, drift),
  );
  const outcome = stopped === null ? "done" : `stopped at ${stopped.step}`;
  const commit = await deps.files.commit(
    [where.planPath, reportPath],
    `snagentic accelerator install-platform ${plan.pack} ${plan.version} on ${plan.instance.name}: ${outcome}`,
  );
  if (stopped === null) await deps.journal.clear();
  return {
    plan,
    planPath: where.planPath,
    reportPath,
    steps: record.current.steps,
    stopped,
    drift,
    commit,
  };
}

// Each kept component, read from the mirror after the pull: active, at development's version.
async function componentDrift(
  deps: PlatformRunDependencies,
  plan: PlatformPlan,
  query: PlatformQuery,
  left: ReadonlySet<string>,
): Promise<string[]> {
  const modules = plan.modules.filter((m) => !left.has(m));
  if (modules.length === 0) return [];
  const check = await checkPack(deps, {
    pack: plan.pack,
    modules,
    instance: query.instance,
    snagentic: query.snagentic,
  });
  const found = (check.report?.capabilities ?? []).flatMap((c) => c.components);
  return plan.components
    .filter((c) => c.modules.some((m) => modules.includes(m)))
    .flatMap((c) => {
      const now = found.find((f) => f.kind === c.kind && f.id === c.id);
      if (now?.state !== "active") return [`${c.kind} ${c.id}: ${now?.state ?? "missing"} here`];
      const wanted = c.development;
      return wanted !== null && now.version !== wanted
        ? [
            `${c.kind} ${c.id}: ${now.version ?? "unknown"} here, ${wanted} on ${plan.from.instance}`,
          ]
        : [];
    });
}
