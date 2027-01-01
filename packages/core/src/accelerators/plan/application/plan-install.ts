import { sha256Hex } from "../../../kernel/sha256";
import { materialize } from "../../add/domain/materialize";
import type { DataDomain } from "../../data/domain/data-domain";
import { manifestOf } from "../../pack/application/check-pack";
import type { Selection } from "../../pack/domain/choice";
import { demoDataWarnings, demoSettings, loadsDemoData } from "../../pack/domain/demo-modules";
import type { Manifest } from "../../pack/domain/manifest-types";
import { moduleOf } from "../../pack/domain/pack-layout";
import type { PreflightReport } from "../../pack/domain/preflight";
import { leavesSteps, sheetPath } from "../../pack/domain/sheet-summary";
import { earlierSets, recordedSets } from "../domain/earlier-sets";
import { actionWarnings } from "../domain/install-actions";
import {
  blockingProblems,
  type InstallPlan,
  installPlanId,
  type PlannedComponent,
  type PlannedModule,
  plannedComponents,
  skippedModules,
} from "../domain/install-plan";
import { warningsOf } from "../domain/plan-warning";
import { plannedUpdates } from "../domain/planned-updates";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";
import { plannedAffected } from "./plan-affected";
import { plannedVersion } from "./plan-changes";
import { plannedData } from "./plan-data";
import { plannedFields } from "./plan-fields";
import { plannedRequirements } from "./plan-requires";
import { plannedSelection } from "./plan-selection";
import { plannedSettings } from "./plan-settings";

export type { InstallPlanDependencies, InstallQuery } from "./install-query";

// The label a module's update sets carry, before the pack's version.
const labelOf = (manifest: Manifest, id: string) =>
  manifest.capabilities.find((c) => c.id === id)?.label ?? `${manifest.id}/${id}`;

// The pack's update sets from older versions still in progress, by any module of the pack
// (ADR-0038, section 6): known by their names or by the reports of earlier installs.
async function plannedEarlierSets(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  signal: AbortSignal,
) {
  const reports = await deps.workspace.installReports(manifest.id);
  const naming = {
    pack: manifest.id,
    version: manifest.version,
    labels: manifest.capabilities.map((c) => labelOf(manifest, c.id)),
    recorded: reports.flatMap(recordedSets),
  };
  return earlierSets(naming, await deps.updateSets.open(signal));
}

// What the plan installs, as its first page names it: the processes picked, or the modules.
function planTitle(manifest: Manifest, { processes }: Selection, ids: readonly string[]): string {
  const picked = manifest.processes.filter((p) => processes?.includes(p.id));
  const names =
    picked.length > 0 ? picked.map((p) => p.label) : ids.map((id) => labelOf(manifest, id));
  const what = names.length > 0 && names.length < 4 ? names.join("; ") : `${ids.length} modules`;
  return `${what}, ${manifest.id} ${manifest.version}`;
}

// What each selected module writes on its own, and its update set's label.
function plannedModules(
  manifest: Manifest,
  selected: readonly string[],
  files: ReadonlyMap<string, string>,
  parse: (text: string) => unknown,
): { modules: PlannedModule[]; problems: string[] } {
  const problems: string[] = [];
  const modules = selected.map((id) => {
    const result = materialize({ selected: [id], files, parse });
    problems.push(...result.problems);
    const module = manifest.capabilities.find((c) => c.id === id);
    const { dependsOn = [], setup, actions, settings = [] } = module ?? {};
    const own = settings.filter((s) => s.own === true);
    return {
      id,
      name: labelOf(manifest, id),
      label: `${labelOf(manifest, id)} ${manifest.version}`,
      dependsOn: dependsOn.filter((d) => selected.includes(d)),
      files: result.files.map((f) => f.path),
      adoptions: result.adoptions,
      ensures: result.ensures,
      ...(own.length === 0 ? {} : { own: own.map((s) => ({ ...s, module: id })) }),
      ...(leavesSteps(files.get(sheetPath(id))) ? { clientSteps: true as const } : {}),
      ...(setup === undefined ? {} : { setup }),
      ...(actions === undefined ? {} : { actions }),
    };
  });
  return { modules, problems };
}

// A digest of the selected modules' files, so a change to the pack changes the plan id.
const contentOf = (files: ReadonlyMap<string, string>, selected: readonly string[]) =>
  sha256Hex(
    [...files]
      .filter(([path]) => {
        const module = moduleOf(path);
        return module !== null && selected.includes(module);
      })
      .map(([path, text]) => `${path}\n${sha256Hex(text)}`)
      .join("\n"),
  );

// The modules the plan installs, and those it skips: a module needing a component the install
// cannot install is skipped, with its dependents, and the rest installs (owner, 2026-10-24).
// The report it returns holds the kept modules only, so a skipped module's plugin is not
// activated.
function keptModules(report: PreflightReport, chosen: readonly string[]) {
  const skipped = skippedModules(plannedComponents(report), report);
  const selected = chosen.filter((id) => !skipped.some((s) => s.id === id));
  const kept = {
    ...report,
    capabilities: report.capabilities.filter((c) => selected.includes(c.id)),
  };
  return { skipped, selected, kept };
}

// The components the plan installs, and the platform fields its modules read, checked knowing
// which components it activates and the domain its data goes into.
async function plannedPlatform(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  manifest: Manifest,
  selected: readonly string[],
  facts: { readonly report: PreflightReport; readonly domain: DataDomain },
) {
  const components = plannedComponents(facts.report);
  const activated = new Set(
    components.filter((c) => c.action !== "none" && c.action !== "blocked").map((c) => c.id),
  );
  const required = await plannedFields(deps, manifest, selected, query.instance.name, {
    activated,
    domain: facts.domain,
  });
  return { components, required };
}

// The components that install with their own demo data, and the warnings for those that cannot:
// --demo on a development instance, declared by a kept module (ADR-0048).
function withDemoData(
  manifest: Manifest,
  selected: readonly string[],
  components: readonly PlannedComponent[],
  query: InstallQuery,
) {
  const demo = query.source.kind === "demo" && query.instance.kind === "development";
  const declared = new Set(
    manifest.capabilities
      .filter((c) => selected.includes(c.id))
      .flatMap((c) => c.components.filter((r) => r.demoData === true).map((r) => r.id)),
  );
  return {
    settings: demoSettings(manifest, selected, demo),
    components: components.map((c) =>
      loadsDemoData(c, declared.has(c.id), demo) ? { ...c, demoData: true as const } : c,
    ),
    warnings: demoDataWarnings(
      components.map((c) => ({ id: c.id, state: c.state, declared: declared.has(c.id) })),
      demo,
    ),
  };
}

// Each part's warnings under the kind it stands for.
const planWarnings = (
  parts: Record<
    "licensed" | "report" | "required" | "demo",
    { readonly warnings: readonly string[] }
  >,
  modules: InstallPlan["modules"],
) => [
  ...warningsOf("licences", parts.licensed.warnings),
  ...warningsOf("untested-release", parts.report.warnings),
  ...warningsOf("missing-field", parts.required.warnings),
  ...warningsOf("demo-data", parts.demo.warnings),
  ...warningsOf("author-note", actionWarnings(modules)),
];

// The install plan (ADR-0038, item 2.1): reads the pack, the mirror and the store's offer for
// the applications it needs; writes nothing.
export async function planInstall(
  deps: InstallPlanDependencies,
  query: InstallQuery,
): Promise<InstallPlan> {
  const manifest = await manifestOf(deps.packs, query.pack);
  const files = await deps.packs.files(query.pack);
  const { selection, choice, licensed, leftOut, chosen, report, installed, ...picked } =
    await plannedSelection(deps, query, manifest);
  const { skipped, selected, kept } = keptModules(report, chosen);
  const built = plannedModules(manifest, selected, files, (t) => deps.packs.parse(t));
  const planned = await plannedData(deps, query, manifest, selected);
  const named = await plannedSettings(deps, query, manifest, built.modules);
  const { components, required } = await plannedPlatform(deps, query, manifest, selected, {
    report: kept,
    domain: planned.data.domain,
  });
  const demo = withDemoData(manifest, selected, components, query);
  const version = await plannedVersion(deps, query, manifest, built.modules);
  const problems = [
    ...picked.problems,
    ...blockingProblems(report, { kept: selected, skipped, asked: query.modules }),
    ...required.problems,
    ...built.problems,
    ...planned.problems,
    ...named.problems,
    ...version.problems,
  ];
  const plan = {
    pack: manifest.id,
    version: manifest.version,
    title: planTitle(manifest, selection, selected),
    instance: { name: query.instance.name, kind: query.instance.kind },
    selection,
    ...(query.licences === undefined ? {} : { licences: [...new Set(query.licences)].sort() }),
    modules: built.modules,
    ...(await plannedRequirements(deps.workspace, manifest, selected, query.instance.name)),
    skipped: [...leftOut, ...skipped],
    demoOnly: choice.leftOut,
    demoSettings: demo.settings,
    ...(named.settings.length === 0 ? {} : { settings: named.settings }),
    ...(await plannedAffected(deps, built.modules, query.instance, query.signal)),
    ...plannedUpdates(installed, components, query.keepApps === true),
    components: demo.components,
    fields: required.fields,
    earlierSets: await plannedEarlierSets(deps, manifest, query.signal),
    data: planned.data,
    changes: version.changes,
    dropped: version.dropped,
    problems,
    warnings: planWarnings({ licensed, report, required, demo }, built.modules),
    basis: {
      mirrorCommit: (await deps.workspace.mirrorCommit()) ?? "",
      content: contentOf(files, selected),
    },
  };
  return { ...plan, planId: installPlanId(plan) };
}
