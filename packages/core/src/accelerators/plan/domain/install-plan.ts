import type { AppUpdate } from "../../../kernel/app-updates";
import { canonicalJson } from "../../../kernel/canonical-json";
import { sha256Hex } from "../../../kernel/sha256";
import type { Adoption } from "../../add/domain/materialize";
import type { DroppedFiles } from "../../add/domain/upgrade";
import type { DataDomain } from "../../data/domain/data-domain";
import type { EnsureFact } from "../../layouts/domain/ensure";
import type { Selection } from "../../pack/domain/choice";
import type { ModuleSetting, PlatformAction, SetupJob } from "../../pack/domain/manifest-types";
import type { ComponentCheck, PreflightReport } from "../../pack/domain/preflight";
import type { FieldCheck } from "../../pack/domain/required-fields";
import { actionOf, type ComponentAction } from "./component-actions";
import type { OpenSet } from "./earlier-sets";
import type { ExistingCount } from "./existing-records";
import type { MetRequirement } from "./install-requirements";
import type { PlannedSetting } from "./install-settings";
import type { PlanWarning } from "./plan-warning";
import { type PlannedChanges, removalKeys, removalsOf } from "./planned-changes";
import { updateKey } from "./planned-updates";

// The install plan a platform admin approves by its id before anything changes (ADR-0038,
// items 2 and 3). Pure: built from the pack, the selection and the instance's mirrored facts.

export type { ComponentAction } from "./component-actions";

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
  // What a person calls it.
  readonly name: string;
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
  // The settings it ships itself, for the client to decide (ADR-0085); absent when none.
  readonly own?: readonly (ModuleSetting & { readonly module: string })[];
  // What it leaves to the client, in one sentence; absent when nothing.
  readonly afterwards?: string;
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
  // What it installs, in words.
  readonly title: string;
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
  // The store applications brought to their latest version first; absent when none (ADR-0088).
  readonly updates?: readonly AppUpdate[];
  // They are only those the modules need newer: --keep-apps.
  readonly keepApps?: true;
  // The scopes of the store applications there now, when the install adds some: the others are new,
  // and are brought to their latest version once they are there.
  readonly apps?: readonly string[];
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
    // The client's rows that find a record already there; absent when none was read (ADR-0087).
    readonly existing?: readonly ExistingCount[];
  };
  // What the version adds, changes and deletes on the instance (ADR-0095); null where it could not
  // be built, which a problem says.
  readonly changes: PlannedChanges | null;
  // Files an earlier version wrote that this one dropped, still in the workspace.
  readonly dropped: DroppedFiles;
  // Any problem stops the install before it changes anything.
  readonly problems: readonly string[];
  readonly warnings: readonly PlanWarning[];
  // The facts the plan was built from: the instance's mirror commit when it was planned.
  readonly basis: { readonly mirrorCommit: string; readonly content: string };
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

// What was asked, as the hashes of a plan and of its approval hold it.
export const selectionContent = (selection: Selection) => ({
  // Always null since profiles went (ADR-0084): kept, so other plans keep the ids they had.
  profile: null,
  modules: [...(selection.modules ?? [])],
  // Absent when no process was picked, so those plans keep the ids they had.
  ...(selection.processes === undefined ? {} : { processes: [...selection.processes] }),
});

// The plan's id: its content and the facts it was built from, so any change makes a new plan.
export function installPlanId(plan: Omit<InstallPlan, "planId">): string {
  const removals = removalKeys(removalsOf(plan.changes));
  const material = canonicalJson({
    pack: plan.pack,
    version: plan.version,
    instance: plan.instance.name,
    selection: selectionContent(plan.selection),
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
    // Absent when none, so those plans keep the ids they had.
    ...(plan.updates === undefined ? {} : { updates: plan.updates.map(updateKey) }),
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
    // Absent when none, so those plans keep the ids they had.
    ...(removals.length === 0 ? {} : { removals }),
    basis: { mirrorCommit: plan.basis.mirrorCommit, content: plan.basis.content },
  });
  return sha256Hex(material).slice(0, 16);
}

// A plan that leaves out every module the person named would still install what those need: work
// on the instance nobody asked for by itself (ADR-0078).
function noneAsked(asked: readonly string[], kept: readonly string[]): string[] {
  if (asked.length === 0 || kept.length === 0 || asked.some((id) => kept.includes(id))) return [];
  const [only] = asked;
  const what =
    asked.length === 1
      ? `${only} would not be installed, only modules it needs`
      : `none of the ${asked.length} modules asked for would be installed, only modules they need`;
  return [`${what}: see the skipped modules`];
}

// What stops the plan: the pack's own problems, and a selection the install would skip whole, or
// all of what was asked for. A component it cannot install skips the modules needing it instead
// (skippedModules).
export function blockingProblems(
  report: PreflightReport,
  selection: {
    readonly kept: readonly string[];
    readonly skipped: readonly unknown[];
    // The modules named one by one; none for a profile.
    readonly asked?: readonly string[] | undefined;
  },
): string[] {
  const empty =
    selection.kept.length === 0 && selection.skipped.length > 0
      ? [
          "nothing to install: every selected module needs a component the install cannot install (see the skipped modules)",
        ]
      : [];
  return [...report.problems, ...empty, ...noneAsked(selection.asked ?? [], selection.kept)];
}
