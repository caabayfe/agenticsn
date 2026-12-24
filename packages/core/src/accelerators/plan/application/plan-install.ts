import { sha256Hex } from "../../../kernel/sha256";
import { materialize } from "../../add/domain/materialize";
import { leftoverProblem } from "../../add/domain/upgrade";
import { requireDataSource } from "../../data/domain/data-choice";
import type { DataDomain } from "../../data/domain/data-domain";
import {
  checkPack,
  manifestOf,
  type StoreFacts,
  selectionOf,
} from "../../pack/application/check-pack";
import { selectCapabilities } from "../../pack/domain/capability-graph";
import {
  demoChoice,
  demoDataWarnings,
  demoSettings,
  loadsDemoData,
} from "../../pack/domain/demo-modules";
import { licenceChoice } from "../../pack/domain/licences";
import type { Manifest } from "../../pack/domain/manifest-types";
import { moduleOf } from "../../pack/domain/pack-layout";
import type { PreflightReport } from "../../pack/domain/preflight";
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
import { deletionsOf } from "../domain/module-deletions";
import { warningsOf } from "../domain/plan-warning";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";
import { plannedAffected } from "./plan-affected";
import { plannedData } from "./plan-data";
import { plannedFields } from "./plan-fields";
import { plannedLeftovers } from "./plan-leftovers";
import { plannedRequirements } from "./plan-requires";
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
    const { dependsOn = [], setup, actions } = manifest.capabilities.find((c) => c.id === id) ?? {};
    return {
      id,
      label: `${labelOf(manifest, id)} ${manifest.version}`,
      dependsOn: dependsOn.filter((d) => selected.includes(d)),
      files: result.files.map((f) => f.path),
      adoptions: result.adoptions,
      ensures: result.ensures,
      deletions: result.files.flatMap((f) => deletionsOf(f.text)),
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

// What the store offers for the selected modules' applications, asked only when one needs any,
// and whether the install may upgrade one: on a development instance only (ADR-0070).
async function offered(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  chosen: readonly string[],
  query: InstallQuery,
): Promise<StoreFacts> {
  const scopes = manifest.capabilities
    .filter((c) => chosen.includes(c.id))
    .flatMap((c) => c.components.filter((r) => r.kind === "app").map((r) => r.id));
  const unique = [...new Set(scopes)];
  const available = unique.length === 0 ? [] : await deps.catalog.available(unique, query.signal);
  return { available, upgrades: query.instance.kind === "development" };
}

// The modules the plan keeps after the demo choice (ADR-0048), and the preflight of those only,
// against the mirror and the store's offer for their applications.
async function plannedSelection(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  manifest: Manifest,
) {
  const selection = selectionOf(query);
  const { capabilities: all } = selectCapabilities(manifest, selection);
  requireDataSource(manifest, all, query.source.kind);
  const choice = demoChoice({
    manifest,
    selected: all,
    named: query.modules ?? [],
    demo: query.source.kind === "demo",
    development: query.instance.kind === "development",
  });
  const licensed = licenceChoice({ manifest, selected: choice.kept, stated: query.licences });
  const chosen = licensed.kept;
  const check = await checkPack(
    deps,
    { ...selection, pack: query.pack, instance: query.instance, snagentic: query.snagentic },
    await offered(deps, manifest, chosen, query),
  );
  const checked = check.report ?? { problems: [], warnings: [], capabilities: [] };
  const report = {
    ...checked,
    capabilities: checked.capabilities.filter((c) => chosen.includes(c.id)),
  };
  const problems = [
    ...check.unknown.map((u) => `the pack has no ${u.startsWith("profile ") ? u : `module ${u}`}`),
    ...(check.report === null
      ? [`pull ${query.instance.name} first: the mirror has no component inventory`]
      : []),
    ...choice.problems,
    ...licensed.problems,
  ];
  return { selection, choice, licensed, chosen, report, problems };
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
  const { selection, choice, licensed, chosen, report, ...picked } = await plannedSelection(
    deps,
    query,
    manifest,
  );
  const { skipped, selected, kept } = keptModules(report, chosen);
  const built = plannedModules(manifest, selected, files, (t) => deps.packs.parse(t));
  const planned = await plannedData(deps, query, manifest, selected);
  const named = await plannedSettings(deps, query, manifest, built.modules);
  const { components, required } = await plannedPlatform(deps, query, manifest, selected, {
    report: kept,
    domain: planned.data.domain,
  });
  const demo = withDemoData(manifest, selected, components, query);
  const leftovers = await plannedLeftovers(deps, manifest, files, query.instance.name);
  const leftover = leftoverProblem(leftovers);
  const problems = [
    ...picked.problems,
    ...blockingProblems(report, { kept: selected, skipped, asked: query.modules }),
    ...required.problems,
    ...built.problems,
    ...planned.problems,
    ...named.problems,
    ...(leftover === null ? [] : [leftover]),
  ];
  const plan = {
    pack: manifest.id,
    version: manifest.version,
    instance: { name: query.instance.name, kind: query.instance.kind },
    selection,
    ...(query.licences === undefined ? {} : { licences: [...new Set(query.licences)].sort() }),
    modules: built.modules,
    ...(await plannedRequirements(deps.workspace, manifest, selected, query.instance.name)),
    skipped: [...licensed.leftOut, ...skipped],
    demoOnly: choice.leftOut,
    demoSettings: demo.settings,
    ...(named.settings.length === 0 ? {} : { settings: named.settings }),
    ...(await plannedAffected(deps, built.modules, query.instance, query.signal)),
    components: demo.components,
    fields: required.fields,
    earlierSets: await plannedEarlierSets(deps, manifest, query.signal),
    data: planned.data,
    leftovers,
    problems,
    warnings: planWarnings({ licensed, report, required, demo }, built.modules),
    basis: {
      mirrorCommit: (await deps.workspace.mirrorCommit()) ?? "",
      content: contentOf(files, selected),
    },
  };
  return { ...plan, planId: installPlanId(plan) };
}
