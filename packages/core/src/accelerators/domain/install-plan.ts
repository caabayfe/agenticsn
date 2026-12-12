import { canonicalJson } from "../../kernel/canonical-json";
import { sha256Hex } from "../../kernel/sha256";
import type { Selection } from "./capability-graph";
import type { DataDomain } from "./data-domain";
import type { OpenSet } from "./earlier-sets";
import type { EnsureFact } from "./ensure";
import type { MetRequirement } from "./install-requirements";
import type { PlannedSetting } from "./install-settings";
import type { PlatformAction, SetupJob } from "./manifest-types";
import type { Adoption } from "./materialize";
import type { PlannedDeletion } from "./module-deletions";
import type { ComponentCheck, PreflightReport } from "./preflight";
import type { FieldCheck } from "./required-fields";

// The install plan a platform admin approves by its id before anything changes (ADR-0038,
// items 2 and 3). Pure: built from the pack, the selection and the instance's mirrored facts.

// What the install does with one component, decided from its state on the instance.
export type ComponentAction =
  | "none"
  // An inactive plugin: activated through the platform's installer, waiting for it to finish.
  | "activate"
  // A store application the store offers: installed at the plan's version (spec 011, I3).
  | "install"
  // Nothing snagentic may do: the plan cannot run until it is resolved on the instance.
  | "blocked";

export interface PlannedComponent extends ComponentCheck {
  // The modules that need it.
  readonly modules: readonly string[];
  readonly action: ComponentAction;
  readonly reason: string;
  // Installed with its own demo data (--demo on development, ADR-0048).
  readonly demoData?: true;
}

export interface PlannedModule {
  readonly id: string;
  // Names the module's update sets ("snagentic: <label>", one child per scope).
  readonly label: string;
  // The selected modules it depends on: skipped with them when the instance refuses a component.
  readonly dependsOn: readonly string[];
  // Workspace paths of the Fluent source the module writes.
  readonly files: readonly string[];
  // Out-of-box records the module customizes: listed for the admin, flagged for upgrades.
  readonly adoptions: readonly Adoption[];
  // Layouts the module adds to, found by table and view when it is delivered (ADR-0042).
  readonly ensures: readonly EnsureFact[];
  // Records its source deletes (Now.del): the pack's own, deleted where the instance holds them.
  readonly deletions: readonly PlannedDeletion[];
  // The on-demand jobs the admin runs once after the install, from its module.yaml (ADR-0062).
  // Not in the plan id: module.yaml is part of the content it hashes.
  readonly setup?: readonly SetupJob[];
  // Its platform actions, in order (ADR-0066); in the plan id through module.yaml, as setup is.
  readonly actions?: readonly PlatformAction[];
}

export interface SkippedModule {
  readonly id: string;
  readonly reason: string;
}

export interface PlannedEntity {
  readonly entity: string;
  readonly module: string;
  readonly target: string | null;
  readonly rows: number;
  readonly anchors: boolean;
}

// The records a data job would change on the planned instance, counted read-only when the plan
// was made (ADR-0066, jobs by risk, point 3). Informative: records change, so it is not part of
// the plan's id.
export interface AffectedCount {
  readonly module: string;
  readonly job: string;
  readonly count: number;
  readonly atLeast: boolean;
}

// A platform field a module reads, as the mirror shows it (plan gap G13).
export type PlannedField = FieldCheck;

// ATF test execution, which the packs' tests need: turned on by every install on a development
// instance, never promoted (ADR-0047).
export const TEST_EXECUTION: Readonly<Record<string, string>> = {
  "sn_atf.runner.enabled": "true",
  "sn_atf.schedule.enabled": "true",
};

export interface InstallPlan {
  readonly planId: string;
  readonly pack: string;
  readonly version: string;
  readonly instance: { readonly name: string; readonly kind: string };
  readonly selection: Selection;
  // The client's licences as --licences stated them, sorted; absent: not stated (ADR-0059).
  readonly licences?: readonly string[];
  // Module ids, dependencies first.
  readonly modules: readonly PlannedModule[];
  // Their requirements on other packs' modules, all met; absent when none (ADR-0068).
  readonly requirements?: readonly MetRequirement[];
  // Selected modules the install leaves out: they need a component it cannot install, or
  // depend on such a module (owner, 2026-10-24; spec 011, section 16).
  readonly skipped: readonly SkippedModule[];
  // Demo modules the selection holds, left out without --demo (ADR-0048).
  readonly demoOnly: readonly string[];
  // The kept demo modules' settings, set after the modules (ADR-0049); empty without --demo.
  readonly demoSettings: Readonly<Record<string, string>>;
  // The ServiceNow settings the modules name, set after the data (ADR-0064); absent when none.
  readonly settings?: readonly PlannedSetting[];
  // The records each data job would change, counted when planned; absent when none is counted.
  readonly affected?: readonly AffectedCount[];
  readonly components: readonly PlannedComponent[];
  // The platform fields the modules read, each with its state on the instance.
  readonly fields: readonly PlannedField[];
  // The pack's update sets from older versions still in progress, oldest first: the install
  // completes them before its first push (ADR-0038, section 6).
  readonly earlierSets: readonly OpenSet[];
  readonly data: {
    // none: the selection has no data, so the install named no source.
    readonly source: "demo" | "directory" | "none";
    readonly entities: readonly PlannedEntity[];
    // The domain every row goes into, where the instance separates data by domain (spec 011, 15).
    readonly domain: DataDomain;
    // The columns only domain separation uses (entity.column): mandatory or left out.
    readonly domainColumns: readonly string[];
  };
  // Files an earlier version wrote that this one no longer ships, still in the workspace: named,
  // never deleted; a problem until the user removes them (ADR-0026, M8).
  readonly leftovers: readonly string[];
  // Any problem stops the install before it changes anything.
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  // The facts the plan was built from: the instance's mirror commit when it was planned.
  readonly basis: { readonly mirrorCommit: string; readonly content: string };
}

function actionOf(check: ComponentCheck): { action: ComponentAction; reason: string } {
  if (check.state === "active") return { action: "none", reason: `active, ${check.version ?? ""}` };
  if (check.state === "too-old") {
    return {
      action: "blocked",
      reason: `${check.version} is older than ${check.minVersion}: upgrade it on the instance`,
    };
  }
  if (check.state === "available") {
    return {
      action: "install",
      reason: `in the store, not installed: installed by the install at ${check.version ?? ""}`,
    };
  }
  if (check.state === "missing") {
    return {
      action: "blocked",
      reason:
        check.entitlement === "licensed"
          ? "not on the instance: it needs an entitlement this instance lacks"
          : "not on the instance: the platform's installer cannot reach it",
    };
  }
  return check.kind === "plugin"
    ? { action: "activate", reason: "installed, inactive: activated by the install" }
    : {
        action: "blocked",
        reason: "an inactive store application: activate it in Application Manager (spike S-F)",
      };
}

// Each component once, with the modules that need it, in the order modules need them.
export function plannedComponents(report: PreflightReport): PlannedComponent[] {
  const byKey = new Map<string, PlannedComponent>();
  for (const module of report.capabilities) {
    for (const check of module.components) {
      const key = `${check.kind}:${check.id}`;
      const known = byKey.get(key);
      byKey.set(
        key,
        known === undefined
          ? { ...check, modules: [module.id], ...actionOf(check) }
          : { ...known, modules: [...known.modules, module.id] },
      );
    }
  }
  return [...byKey.values()];
}

// The selected modules the install cannot install as the instance is, and why: their own
// component, or a module they depend on that is skipped. Preflight's `installable` already
// follows dependencies.
export function skippedModules(
  components: readonly PlannedComponent[],
  report: PreflightReport,
): SkippedModule[] {
  const skipped: SkippedModule[] = [];
  for (const module of report.capabilities.filter((m) => !m.installable)) {
    const own = components.find((c) => c.action === "blocked" && c.modules.includes(module.id));
    const upstream = module.waitsOn.filter((d) => skipped.some((s) => s.id === d));
    const reason =
      own !== undefined
        ? `needs ${own.kind} ${own.id}: ${own.reason}`
        : `depends on ${upstream.join(", ")}, which ${upstream.length > 1 ? "are" : "is"} skipped`;
    skipped.push({ id: module.id, reason });
  }
  return skipped;
}

// The plan's id: its content and the facts it was built from, so any change makes a new plan.
export function installPlanId(plan: Omit<InstallPlan, "planId">): string {
  const material = canonicalJson({
    pack: plan.pack,
    version: plan.version,
    instance: plan.instance.name,
    selection: {
      profile: plan.selection.profile ?? null,
      modules: [...(plan.selection.modules ?? [])],
    },
    modules: plan.modules.map((m) => ({ id: m.id, label: m.label, files: [...m.files] })),
    ...(plan.licences === undefined ? {} : { licences: [...plan.licences] }),
    // Absent when empty, so plans that skip nothing keep the ids they had.
    ...(plan.skipped.length === 0 ? {} : { skipped: plan.skipped.map((m) => m.id) }),
    // Absent when empty, so plans without demo modules keep the ids they had.
    ...(plan.demoOnly.length === 0 ? {} : { demoOnly: [...plan.demoOnly] }),
    ...(Object.keys(plan.demoSettings).length === 0 ? {} : { demoSettings: plan.demoSettings }),
    // Absent when no module names a setting, so those plans keep the ids they had.
    ...(plan.settings === undefined
      ? {}
      : { settings: plan.settings.map((s) => [s.property, s.record, s.source]) }),
    components: plan.components.map((c) => ({
      key: `${c.kind}:${c.id}`,
      state: c.state,
      version: c.version,
      action: c.action,
      ...(c.demoData === true ? { demoData: true } : {}),
    })),
    fields: plan.fields.map((f) => `${f.module} ${f.table}.${f.field} ${f.state}`),
    // Absent when empty, so plans without earlier sets keep the ids they had.
    ...(plan.earlierSets.length === 0 ? {} : { earlierSets: plan.earlierSets.map((s) => s.name) }),
    data: {
      source: plan.data.source,
      entities: plan.data.entities.map((e) => ({ entity: e.entity, rows: e.rows })),
      // Absent without domain separation, so those plans keep the ids they had.
      ...(plan.data.domain.separated ? { domain: plan.data.domain.sysId } : {}),
    },
    basis: { mirrorCommit: plan.basis.mirrorCommit, content: plan.basis.content },
  });
  return sha256Hex(material).slice(0, 16);
}

// What stops the plan: the pack's own problems, and a selection the install would skip whole.
// A component it cannot install skips the modules needing it instead (skippedModules).
export function blockingProblems(
  report: PreflightReport,
  selection: { readonly kept: number; readonly skipped: number },
): string[] {
  const empty =
    selection.kept === 0 && selection.skipped > 0
      ? [
          "nothing to install: every selected module needs a component the install cannot install (see the skipped modules)",
        ]
      : [];
  return [...report.problems, ...empty];
}

// One step of an install, as the journal and the report record it.
export interface InstallStepRecord {
  readonly step: string;
  readonly outcome: "done" | "skipped" | "stopped";
  readonly detail: string;
  readonly seconds: number;
  // A component change whose outcome the run lost: the instance's progress for it, read by the
  // next run before it asks for anything (spec 011, I3 c).
  readonly progressId?: string;
}

// An install in progress, kept until it finishes so a re-run with the same plan id resumes it.
export interface InstallRecord {
  readonly planId: string;
  readonly startedAt: string;
  readonly steps: readonly InstallStepRecord[];
  // What identifies the approved plan apart from the instance: a resume refuses when it changed.
  // Absent from journals written by 2.19 and earlier (spec 014, F7).
  readonly approved?: InstallApproval;
}

// The approved plan's pack, version and modules, and a hash of its instance-independent content.
export interface InstallApproval {
  readonly pack: string;
  readonly version: string;
  readonly modules: readonly string[];
  readonly content: string;
}
