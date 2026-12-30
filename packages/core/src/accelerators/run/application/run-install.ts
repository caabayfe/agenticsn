import type { RowProblem, RowsLeft } from "../../data/domain/row-problems";
import { type InstallQuery, planInstall } from "../../plan/application/plan-install";
import { installPlanDocument } from "../../plan/domain/install-document";
import type { InstallPlan, SkippedModule } from "../../plan/domain/install-plan";
import type { InstallRecord, InstallStepRecord } from "../../plan/domain/install-record";
import { installReportDocument } from "../../plan/domain/install-report";
import { modulesFinished } from "../../plan/domain/install-requirements";
import { componentsLeft } from "../../plan/domain/install-time";
import { InstallLimitsConfirmedError, InstallStepStoppedError } from "../domain/errors";
import { InstallStopError } from "../domain/install-stop";
import { savedSinceLine } from "../domain/saved-since";
import { type ApprovalQuery, approveInstall } from "./approve-install";
import { checkEnsured, ensuredDetail } from "./check-ensured";
import { deliver } from "./deliver-modules";
import { components } from "./install-components";
import { setSettings } from "./install-settings-step";
import { type InstallRunDependencies, step } from "./install-step";
import { performActions } from "./perform-actions";
import { setAsideChanged } from "./set-aside";
import { syncBeforePlan } from "./sync-before-plan";
import { turnOnDemoModules, turnOnTests } from "./test-execution";

const folderOf = (pack: string, instance: string, planId: string) =>
  `accelerators/installs/${instance}/${pack}-${planId}`;

export interface InstallResult {
  readonly plan: InstallPlan;
  // Where the plan (and, after a run, the report) were written in the workspace.
  readonly planPath: string;
  // What the plan does past the limits it was asked with, so a person must approve it (ADR-0082).
  readonly outside: readonly string[];
  // The modules set aside, and why: the person decides on each (ADR-0082).
  readonly setAside: readonly SkippedModule[];
  readonly reportPath: string | null;
  readonly steps: readonly InstallStepRecord[];
  // The step that stopped the run, or null when it ran to the end (or only planned).
  readonly stopped: InstallStepRecord | null;
  readonly commit: string | null;
}

// The pack's earlier update sets are completed before anything is pushed, so they are promoted
// before this install's and the newest version of a record wins (ADR-0038, section 6).
async function completeEarlier(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
) {
  const name = "complete earlier update sets";
  if (plan.earlierSets.length === 0) return;
  if (record.current.steps.some((s) => s.step === name && s.outcome !== "stopped")) return;
  await step(deps, record, name, async () => {
    await deps.steps.completeUpdateSets(plan.earlierSets, signal);
    const names = plan.earlierSets.map((s) => s.name).join(", ");
    return { outcome: "done", detail: `${names}: promote them before this install's update sets` };
  });
}

async function load(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  query: InstallQuery,
  record: { current: InstallRecord },
  signal: AbortSignal,
) {
  const source = query.source;
  if (plan.data.entities.length === 0 || source.kind === "none") return;
  await step(deps, record, "data", async () => {
    const domain = plan.data.domain.separated ? plan.data.domain.name : null;
    const result = await deps.steps.load(
      plan.modules.map((m) => m.id),
      source,
      domain,
      signal,
    );
    const count = (k: "inserted" | "updated" | "ignored") =>
      result.entities.reduce((n, e) => n + e.counts[k], 0);
    if (!result.complete) throw new InstallStopError("rows", rowsNotTaken(result.entities));
    return {
      outcome: "done",
      detail: `${count("inserted")} inserted, ${count("updated")} updated, ${count("ignored")} unchanged${leftToAPerson(result.entities)}`,
    };
  });
}

// The rows the pack's loaders left to a person. The report is kept in the workspace, so it counts
// them; a load, which only adds, names them.
function leftToAPerson(entities: readonly { entity: string; left: readonly RowsLeft[] }[]) {
  const left = entities.flatMap((e) =>
    e.left.map((l) => `${e.entity}: ${l.rows.length} row(s), ${l.reason}`),
  );
  return left.length === 0
    ? ""
    : `; left to a person: ${left.join("; ")} (accelerator load names them)`;
}

// Each entity's rows not taken, by reason, with what to do about them.
function rowsNotTaken(entities: readonly { entity: string; problems: readonly RowProblem[] }[]) {
  return entities
    .flatMap((e) =>
      e.problems.map(
        (p) =>
          `${e.entity}: ${p.rows.length} row(s) not taken (${p.rows.join(", ")}): ${p.reason}; ${p.action}`,
      ),
    )
    .join("; ");
}

export type { InstallPlace, InstallProgress, InstallRunDependencies } from "./install-step";

// Plans, and once the plan is approved, runs it (ADR-0038, item 2; ADR-0082). A run that stopped
// is resumed by the same command: its journal holds the plan it was approved for.
export async function installPack(
  deps: InstallRunDependencies,
  query: ApprovalQuery & {
    // --sync: pull and integrate before planning (ADR-0071).
    readonly sync?: boolean;
  },
): Promise<InstallResult> {
  if (query.limits !== undefined && query.confirm !== undefined) {
    throw new InstallLimitsConfirmedError();
  }
  await syncBeforePlan(deps, query);
  const { plan, resumed, outside, start } = approveInstall(
    await planInstall(deps, query),
    query,
    await deps.journal.read(),
    deps.now,
  );
  // A resumed run keeps the approved plan's folder and records the plan it resumed from.
  const folder = folderOf(plan.pack, plan.instance.name, resumed?.planId ?? plan.planId);
  const planPath = `${folder}/${resumed === null ? "plan" : `resume-${plan.planId}`}.md`;
  await deps.steps.writeFile(planPath, installPlanDocument(plan, outside));
  if (start === null) {
    return {
      plan,
      planPath,
      outside,
      setAside: [],
      reportPath: null,
      steps: [],
      stopped: null,
      commit: null,
    };
  }
  return run(deps, plan, query, { folder, planPath }, start);
}

// The mirror takes in what the install did, and the layouts it promised are looked for.
async function readBack(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
) {
  await step(deps, record, "pull and integrate", async () => {
    await deps.steps.refresh(signal);
    const saved = savedSinceLine(await deps.steps.savedSince(signal));
    const parts = ["the mirror shows the installed modules", saved];
    return { outcome: "done", detail: parts.filter(Boolean).join("; ") };
  });
  const ensures = plan.modules.flatMap((m) => m.ensures);
  if (ensures.length > 0) {
    await step(deps, record, "check the layouts and forms", async () => ({
      outcome: "done",
      detail: ensuredDetail(await checkEnsured(deps, plan.pack, ensures, signal)),
    }));
  }
}

async function run(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  query: InstallQuery & { readonly signal: AbortSignal },
  where: { readonly folder: string; readonly planPath: string },
  start: InstallRecord,
): Promise<InstallResult> {
  const record = { current: start };
  const finished = new Set(start.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step));
  const there = modulesFinished(finished);
  deps.progress?.({
    kind: "begin",
    planId: start.planId,
    title: `${plan.pack} ${plan.version} on ${plan.instance.name}`,
    modules: plan.modules.length,
    finished: plan.modules.filter((m) => there.includes(m.id)).length,
    components: componentsLeft(plan, finished),
  });
  let stopped: InstallStepRecord | null = null;
  // The approved plan, less the modules of components the instance refused while it ran.
  let kept = plan;
  let aside: InstallResult["setAside"] = [];
  try {
    kept = await components(deps, plan, record, query.signal);
    ({ plan: kept, aside } = await setAsideChanged(deps, kept, record, query.signal));
    await turnOnTests(deps, kept, record, query.signal);
    await completeEarlier(deps, kept, record, query.signal);
    await deliver(deps, kept, record, query.signal);
    await turnOnDemoModules(deps, kept, record, query.signal);
    await load(deps, kept, query, record, query.signal);
    await setSettings(deps, kept, record, query.signal);
    await performActions(deps, kept, record, query.signal);
    await readBack(deps, kept, record, query.signal);
  } catch (error) {
    if (!(error instanceof InstallStepStoppedError)) throw error;
    stopped = record.current.steps.at(-1) ?? null;
  }
  const { folder, planPath } = where;
  const reportPath = `${folder}/report.md`;
  await deps.steps.writeFile(reportPath, installReportDocument(plan, record.current, stopped));
  const message = `snagentic accelerator install ${plan.pack} ${plan.version} on ${plan.instance.name}: ${stopped === null ? "done" : `stopped at ${stopped.step}`}`;
  const commit = await deps.steps.commit([planPath, reportPath], message).catch((error) => {
    // A stop can leave git unable to commit (a merge a person must finish): the stop is what they
    // must hear of. The report is in its folder, and is committed when the install goes on.
    if (stopped === null) throw error;
    return null;
  });
  if (stopped === null) await deps.journal.clear();
  return {
    plan,
    planPath,
    outside: [],
    setAside: aside,
    reportPath,
    steps: record.current.steps,
    stopped,
    commit,
  };
}
