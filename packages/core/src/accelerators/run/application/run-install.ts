import type { RowProblem } from "../../data/domain/row-problems";
import { formRecordPath } from "../../layouts/domain/ensure-form-record";
import { type InstallQuery, planInstall } from "../../plan/application/plan-install";
import { InstallBlockedError, InstallPlanChangedError } from "../../plan/domain/errors";
import { installPlanDocument, installReportDocument } from "../../plan/domain/install-document";
import type {
  InstallPlan,
  InstallRecord,
  InstallStepRecord,
  PlannedModule,
} from "../../plan/domain/install-plan";
import { installRequestOf } from "../../plan/domain/install-request";
import { modulesBefore, modulesFinished } from "../../plan/domain/install-requirements";
import { componentsLeft } from "../../plan/domain/install-time";
import {
  InstallResumeChangedError,
  InstallResumeUnknownError,
  InstallStepStoppedError,
} from "../domain/errors";
import { approvalChanges, installApproval } from "../domain/install-approval";
import { InstallStopError } from "../domain/install-stop";
import { checkEnsured, ensuredDetail } from "./check-ensured";
import { deliverAs } from "./deliver-module";
import { components } from "./install-components";
import { setSettings } from "./install-settings-step";
import { type InstallRunDependencies, step, UPGRADE_STEP, upgradeLabel } from "./install-step";
import { performActions } from "./perform-actions";
import { syncBeforePlan } from "./sync-before-plan";
import { turnOnDemoModules, turnOnTests } from "./test-execution";

const folderOf = (pack: string, instance: string, planId: string) =>
  `accelerators/installs/${instance}/${pack}-${planId}`;

export interface InstallResult {
  readonly plan: InstallPlan;
  // Where the plan (and, after a run, the report) were written in the workspace.
  readonly planPath: string;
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

// The modules the working branch already holds: re-installing them is an upgrade. Any of its
// files counts: a module that gained files since is still installed, with stale ones. A resumed
// run keeps to what its journal says was there: the workspace now holds this install's files too.
async function installedBefore(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: InstallRecord,
) {
  const known = modulesBefore(record.steps);
  if (known !== null) return plan.modules.filter((m) => known.includes(m.id));
  const present = new Set(await deps.workspace.present(plan.modules.flatMap((m) => m.files)));
  return plan.modules.filter((m) => m.files.some((f) => present.has(f)));
}

// What a step delivers for its modules: their records, and only the deletions the approved plan
// lists for them. The files of every module the plan installs are the pack's own source.
const stepChanges = (plan: InstallPlan, modules: readonly PlannedModule[]) => ({
  pack: plan.pack,
  instance: plan.instance.name,
  adoptions: modules.flatMap((m) => m.adoptions),
  ensures: modules.flatMap((m) => m.ensures),
  forms: {
    modules: modules.map((m) => m.id),
    record: formRecordPath(plan.instance.name, plan.pack),
  },
  deletions: modules.flatMap((m) => m.deletions),
  files: plan.modules.flatMap((m) => m.files),
});

// Each new module goes into its own update set, in dependency order. Modules already in the
// workspace (a re-install or an upgrade) are refreshed and delivered first, together, under one
// upgrade update set: a module's plan builds the whole workspace, so planning them one by one
// would put one module's changes in another's update set.
async function deliver(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
) {
  // A resumed run skips the steps it finished: their update sets are done.
  const finished = new Set(
    record.current.steps.filter((s) => s.outcome !== "stopped").map((s) => s.step),
  );
  const before = await installedBefore(deps, plan, record.current);
  const done = before.map((m) => m.id);
  const upgradeSet = upgradeLabel(plan);
  // Every update set this install names, in this run or an earlier one.
  const own = [...plan.modules.map((m) => m.label), upgradeSet];
  const upgrade = `${UPGRADE_STEP}${done.join(", ")}`;
  if (before.length > 0 && !finished.has(upgrade)) {
    const changes = stepChanges(plan, before);
    const place = { first: 1, last: before.length, total: plan.modules.length };
    await step(
      deps,
      record,
      upgrade,
      () => deliverAs(deps, done, changes, { label: upgradeSet, own }, signal),
      place,
    );
  }
  let worked = false;
  for (const module of plan.modules.filter((m) => !done.includes(m.id))) {
    done.push(module.id);
    if (finished.has(`module ${module.id}`)) continue;
    if (worked) await deps.rest?.("module", signal);
    worked = true;
    // Every module up to this one: a later add never drops an earlier module's files.
    const ids = [...done];
    const changes = stepChanges(plan, [module]);
    const place = { first: ids.length, last: ids.length, total: plan.modules.length };
    await step(
      deps,
      record,
      `module ${module.id}`,
      () => deliverAs(deps, ids, changes, { label: module.label, own }, signal),
      place,
    );
  }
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
    if (result.stopped) throw new InstallStopError("rows", rowsNotTaken(result.entities));
    return {
      outcome: "done",
      detail: `${count("inserted")} inserted, ${count("updated")} updated, ${count("ignored")} unchanged`,
    };
  });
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

// Plans, and with the plan's id confirmed, runs it (ADR-0038, item 2). A run that stopped is
// resumed by the same command: its journal holds the plan id the admin approved.
export async function installPack(
  deps: InstallRunDependencies,
  query: InstallQuery & {
    readonly confirm?: string;
    // --sync: pull and integrate before planning (ADR-0071).
    readonly sync?: boolean;
    readonly signal: AbortSignal;
  },
): Promise<InstallResult> {
  await syncBeforePlan(deps, query);
  const plan = await planInstall(deps, query);
  const journal = await deps.journal.read();
  const resuming = journal !== null && journal.planId === query.confirm;
  // A resumed run keeps the approved plan's folder and records the plan it resumed from.
  const folder = folderOf(plan.pack, plan.instance.name, resuming ? journal.planId : plan.planId);
  const planPath = `${folder}/${resuming ? `resume-${plan.planId}` : "plan"}.md`;
  await deps.steps.writeFile(planPath, installPlanDocument(plan));
  const base = { plan, planPath, reportPath: null, steps: [], stopped: null, commit: null };
  if (query.confirm === undefined) return base;
  if (!resuming && query.confirm !== plan.planId)
    throw new InstallPlanChangedError(query.confirm, plan.planId);
  if (plan.problems.length > 0) throw new InstallBlockedError(plan.problems);
  if (resuming) checkResume(journal, plan);
  const start = resuming
    ? journal
    : {
        planId: plan.planId,
        startedAt: deps.now().toISOString(),
        steps: [],
        approved: installApproval(plan),
        request: installRequestOf(query),
      };
  return run(deps, plan, query, { folder, planPath }, start);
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
  try {
    kept = await components(deps, plan, record, query.signal);
    await turnOnTests(deps, kept, record, query.signal);
    await completeEarlier(deps, kept, record, query.signal);
    await deliver(deps, kept, record, query.signal);
    await turnOnDemoModules(deps, kept, record, query.signal);
    await load(deps, kept, query, record, query.signal);
    await setSettings(deps, kept, record, query.signal);
    await performActions(deps, kept, record, query.signal);
    await step(deps, record, "pull and integrate", async () => {
      await deps.steps.refresh(query.signal);
      return { outcome: "done", detail: "the mirror shows the installed modules" };
    });
    const ensures = kept.modules.flatMap((m) => m.ensures);
    if (ensures.length > 0) {
      await step(deps, record, "check the layouts and forms", async () => ({
        outcome: "done",
        detail: ensuredDetail(await checkEnsured(deps, plan.pack, ensures, query.signal)),
      }));
    }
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
  return { plan, planPath, reportPath, steps: record.current.steps, stopped, commit };
}
