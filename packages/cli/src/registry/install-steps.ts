import { join } from "node:path";
import {
  driftedUnits,
  type InstallSteps,
  type InstanceName,
  inBatch,
  LEDGER_FILE,
  planStop,
  uncapturedNames,
  updatesPlanId,
} from "@snagentic/core";
import type { z } from "zod";
import { acceleratorAdd, repeatedLine } from "./accelerator-add";
import { acceleratorLoad } from "./accelerator-load";
import { appsInstall } from "./apps-install";
import { appsUpdate } from "./apps-update";
import { runUseCase } from "./execute";
import { fluentKeys } from "./fluent-keys";
import { integrate } from "./integrate";
import { type PlanOutput, planPush } from "./plan-push";
import { pluginsActivate } from "./plugins-activate";
import { pull } from "./pull";
import { push } from "./push";
import { takeOver } from "./take-over";
import type { RunControl, UseCase, UseCaseContext } from "./use-case";

// Runs a use case with an input given as on its command line (defaults filled by its schema).
export type CallUseCase = <I extends z.ZodObject, O extends z.ZodObject>(
  useCase: UseCase<I, O>,
  input: z.input<I>,
  observations?: Pick<RunControl, "recheckUnits" | "approvedDeletions">,
) => Promise<z.output<O>>;

// What each use case does for an install, in the admin's words.
const DOING: Readonly<Record<string, string>> = {
  activate: "activating the plugin on the instance",
  update: "bringing the store applications to their latest version",
  pull: "pulling the instance into the mirror",
  integrate: "merging the mirror into the working branch",
  add: "copying the module's files into the workspace",
  "fluent-keys": "generating keys for the new records",
  "take-over": "taking over the out-of-box records it changes",
  "plan-push": "building the source and comparing it with the instance",
  push: "loading the changes into the module's update set",
  load: "loading the data",
};

// Use cases whose own progress only restates the line above.
const RESTATED = new Set(["plan-push", "push"]);

// Each use case runs through the same checks as any other call (ADR-0012 layer 3) and shows as
// a sub-step of the install's step; its own progress goes one level deeper.
export const callerFor =
  (context: UseCaseContext, run: RunControl): CallUseCase =>
  (useCase, input, observations) => {
    const named = [useCase.group, useCase.name].filter(Boolean).join(" ");
    run.progress({ message: DOING[useCase.name] ?? named, depth: 2 });
    const nested: RunControl = {
      signal: run.signal,
      ...observations,
      progress: (event) => {
        if (!RESTATED.has(useCase.name)) run.progress({ ...event, depth: 3 });
      },
    };
    return runUseCase(useCase, input, context, nested);
  };

// A collision with update sets this install named (an earlier run's, still open) is the
// install changing its own records: such a plan is made again with those collisions allowed.
const ownedBy = (own: readonly string[], set: string) => own.some((label) => inBatch(label, set));

// accelerator add for a step's modules. The approved plan chose them, and it holds demo modules
// only when it was made with --demo (ADR-0048): the add writes exactly them, so it is told to
// keep them.
const addModules =
  (call: CallUseCase, pack: string, instance: string): InstallSteps["add"] =>
  async (modules) => {
    const out = await call(acceleratorAdd, { pack, instance, modules: [...modules], demo: true });
    const repeated = out.repeated.map(repeatedLine);
    return { copied: out.copied, conflicts: [...out.conflicts, ...repeated] };
  };

// The platform components, then the pull that brings in what they installed.
function componentSteps(
  call: CallUseCase,
  instance: string,
): Pick<InstallSteps, "activatePlugin" | "installApp" | "updateApps" | "refresh"> {
  return {
    async activatePlugin(id) {
      const out = await call(pluginsActivate, { instance, id, confirm: true });
      return { seconds: out.seconds };
    },
    async installApp(scope, version, demoData) {
      const out = await call(appsInstall, { instance, scope, version, demoData, confirm: true });
      return { seconds: out.seconds };
    },
    async updateApps(updates) {
      const only = updates.map((u) => u.scope);
      const confirm = updatesPlanId(instance, updates);
      const { done } = await call(appsUpdate, { instance, only, confirm });
      return done ?? { updated: 0, refused: [], progressId: "", seconds: 0 };
    },
    async refresh() {
      await call(pull, { instance });
      await call(integrate, { instance });
    },
  };
}

// What the install reads of a plan: every reason it is not ready, a collision only when the
// install's own update sets do not explain it, and the deletions to report.
function planAnswer(out: z.output<typeof PlanOutput>, collisionsAllowed: boolean) {
  const problems = [
    ...out.problems.map((p) => `${p.updateName || p.project}: ${p.reason}`),
    ...out.gate.blocking.map((f) => `${f.ruleId} ${f.path}: ${f.message}`),
    ...out.collisions
      .filter(() => !collisionsAllowed)
      .map((c) => `${c.record} is held in another update set`),
  ];
  return {
    planId: out.planId,
    ready: out.ready,
    units: out.units.length,
    problems,
    stop: planStop({ ...out, held: out.collisions.length > 0 && !collisionsAllowed }),
    changedDeletions: changedDeletionsOf(out.units),
    withheld: (out.withheld ?? []).map((u) => `${u.table} ${u.name}`),
  };
}

// plan_push and push for one module's update set.
function deliverySteps(
  call: CallUseCase,
  instance: string,
): Pick<InstallSteps, "planPush" | "push"> {
  const allowed = new Set<string>();
  // What the install observed for each label's step, carried into its plan and its push alike.
  const observed = new Map<string, Pick<RunControl, "recheckUnits" | "approvedDeletions">>();
  return {
    async planPush(label, _signal, own, scope) {
      observed.set(label, {
        recheckUnits: scope.recheckUnits ?? [],
        approvedDeletions: scope.deletions,
      });
      let out = await call(planPush, { instance, label }, observed.get(label));
      const ours = out.collisions.every((c) =>
        c.heldBy.every((h) => ownedBy(own, h.updateSetName)),
      );
      if (out.collisions.length > 0 && ours) {
        allowed.add(label);
        out = await call(planPush, { instance, label, allowCollisions: true }, observed.get(label));
      }
      return planAnswer(out, allowed.has(label));
    },
    async push(planId, label) {
      const allowCollisions = allowed.has(label);
      const out = await call(
        push,
        {
          instance,
          plan: planId,
          confirm: true,
          label,
          allowCollisions,
        },
        observed.get(label),
      );
      return {
        units: out.units.length,
        notApplied: out.notApplied,
        notCaptured: out.notCaptured,
        uncaptured: uncapturedNames(out.units),
        updateSets: out.updateSets.map((u) => u.name),
        mismatched: out.units
          .filter((u) => !u.applied && u.refused === null)
          .map((u) => `${u.table} ${u.name}: ${u.mismatches.join("; ")}`),
        refused: out.refused,
      };
    },
  };
}

// The workspace's project for a scope, scaffolded when missing, with the files it made.
async function projectFor(
  context: UseCaseContext,
  root: string,
  scope: { readonly name: string; readonly sysId: string },
) {
  const { workspace } = context.authoring(root);
  const existing = await workspace.project(scope.name);
  if (existing !== null) return { path: existing.path, written: [] };
  const made = await workspace.scaffold(scope);
  const files = ["now.config.json", "package.json", ".gitignore"];
  return { path: made.path, written: files.map((f) => `${made.path}/${f}`) };
}

// The records a plan deletes although someone changed them on the instance (ADR-0063).
function changedDeletionsOf(
  units: readonly { table: string; name: string; changedOnInstance?: true | undefined }[],
): string[] {
  return units.filter((u) => u.changedOnInstance).map((u) => `${u.table} ${u.name}`);
}

// The records this workspace's ledgers hold whose stamp in the mirror moved since.
async function savedSince(context: UseCaseContext, root: string, instance: InstanceName) {
  const { workspace } = context.authoring(root);
  const projects = await workspace.projects();
  const ledgers = await Promise.all(projects.map((p) => workspace.readLedger(p)));
  const names = new Set(ledgers.flatMap((ledger) => [...(ledger.get(instance)?.keys() ?? [])]));
  const records = await context.integrator.delivered(root, instance, names);
  const moved = new Set(driftedUnits(records, ledgers, instance));
  return records.filter((r) => moved.has(r.updateName)).map(({ table, name }) => ({ table, name }));
}

// An install's steps as the use cases that already do them (ADR-0038, item 2): no logic here,
// only each use case's input and the part of its output the install needs. Completing update
// sets and reading layouts and sections have no use case of their own: the install wires them
// on its connection.
export function installSteps(
  context: UseCaseContext,
  where: { readonly root: string; readonly instance: InstanceName; readonly pack: string },
  call: CallUseCase,
): Omit<
  InstallSteps,
  | "changedThere"
  | "completeUpdateSets"
  | "developmentSettings"
  | "layouts"
  | "progress"
  | "sections"
  | "writeSetting"
> {
  const instance = String(where.instance);
  const delivery = () => context.delivery(where.root, where.instance);
  return {
    ...componentSteps(call, instance),
    savedSince: () => savedSince(context, where.root, where.instance),
    add: addModules(call, where.pack, instance),
    async keys(paths) {
      if (paths.length === 0) return;
      const out = await call(fluentKeys, { paths: [...paths] });
      const files = out.written.map((w) => `${w.path}/src/fluent/generated/keys.ts`);
      if (files.length === 0) return;
      await delivery().commitFiles(
        files,
        "chore(snagentic): keys for the accelerator's new records",
      );
    },
    async takeOver(records) {
      const out = await call(takeOver, {
        instance,
        records: records.map((r) => `${r.table}:${r.sysId}`),
        restated: records.filter((r) => r.restated).map((r) => `${r.table}:${r.sysId}`),
      });
      const ledgers = [...new Set(out.taken.map((r) => `${r.project}/${LEDGER_FILE}`))];
      if (ledgers.length > 0) {
        await delivery().commitFiles(ledgers, "chore(snagentic): take over out-of-box layouts");
      }
      return {
        taken: out.taken.length,
        customized: out.customized.map((r) => `${r.table} ${r.sysId}`),
        absent: out.absent.map((r) => `${r.table} ${r.sysId}`),
      };
    },
    ...deliverySteps(call, instance),
    load: (modules, source, domain) =>
      call(acceleratorLoad, {
        pack: where.pack,
        instance,
        modules: [...modules],
        confirm: true,
        ...(source.kind === "demo" ? { demo: true } : { data: source.directory }),
        ...(domain === null ? {} : { domain }),
      }),
    project: (scope) => projectFor(context, where.root, scope),
    async writeFile(path, text) {
      await context.workspaceFiles.write(join(where.root, path), text);
    },
    readFile: (path) => context.workspaceFiles.read(join(where.root, path)),
    removeFile: (path) => context.workspaceFiles.remove(join(where.root, path)),
    listFiles: (directory) => context.workspaceFiles.list(join(where.root, directory)),
    commit: (paths, message) => delivery().commitFiles(paths, message),
  };
}
