import type { InventoryReader } from "../../../plugins/index";
import type { PackWorkspace } from "../../add/ports";
import { needsDataSource } from "../../data/domain/data-choice";
import { activeDomainNames } from "../../data/domain/data-domain";
import { checkPack, manifestOf, selectionOf } from "../../pack/application/check-pack";
import { chooseModules, installedFacts } from "../../pack/application/choose";
import { dataOrder } from "../../pack/domain/capability-graph";
import {
  type LeftOut,
  type Selection,
  selectCapabilities,
  waitingReasons,
} from "../../pack/domain/choice";
import { type DemoContent, demoContent } from "../../pack/domain/demo-modules";
import { licencesNeeded, licencesOf, packLicences } from "../../pack/domain/licences";
import type { Manifest, PackProcess } from "../../pack/domain/manifest-types";
import type { CapabilityReport, ComponentCheck } from "../../pack/domain/preflight";
import type { PackSource } from "../../pack/ports";
import type { InstallRecord } from "../../plan/domain/install-plan";
import type { InstallRequest } from "../../plan/domain/install-request";
import { stopAdvice } from "../../run/domain/install-stop";
import type { InstallJournal } from "../../run/ports";
import { type ChoiceRows, choiceRows } from "../domain/choice-rows";
import { sheetPath, summaryOf } from "../domain/sheet";

// A pack on an instance, for a person choosing what to install (ADR-0071): each module's state,
// what a selection still needs from them, and an install that has not finished. It reads the
// pack, the mirror and the workspace; it calls no instance.

export interface StatusQuery extends Selection {
  readonly pack: string;
  readonly instance: { readonly root: string; readonly name: string };
  // This snagentic's version.
  readonly snagentic: string;
  // The client's licences, once stated (ADR-0059).
  readonly licences?: readonly string[];
  // The modules a person leaves out of the processes they pick, for `choice`.
  readonly without?: readonly string[];
  // Whether a credential is stored for the instance: the caller asks the credential store.
  readonly signedIn: boolean;
}

export interface StatusDependencies {
  readonly packs: PackSource;
  readonly inventory: InventoryReader;
  readonly workspace: Pick<PackWorkspace, "installedModules">;
  readonly journal: Pick<InstallJournal, "read">;
}

export interface PackLicence {
  readonly id: string;
  // The subscription it stands for, or its id where the pack does not say.
  readonly label: string;
}

export interface ModuleStatus {
  readonly id: string;
  readonly label: string;
  readonly dependsOn: readonly string[];
  // As the install reports committed in this workspace show it, at any version.
  readonly installed: boolean;
  readonly report: string | null;
  // unknown: before the instance's first pull.
  readonly state: CapabilityReport["state"] | "unknown";
  readonly installable: boolean;
  // Its components that are not active on the instance.
  readonly components: readonly ComponentCheck[];
  readonly waitsOn: readonly string[];
  // The pack's process it belongs to (ADR-0072); null when it names none.
  readonly process: string | null;
  // The licences it needs: its components' and those of the modules it depends on, in the
  // order the status lists the licences.
  readonly licences: readonly string[];
  // The licence it is listed under: the last of those it needs. A pack lists a licence after
  // the ones it includes, so this is the one that covers the module. Null when it needs none.
  readonly licenceGroup: string | null;
  readonly demo: boolean;
  // What it provides: the opening of its sheet (ADR-0073); null where it has none.
  readonly summary: string | null;
}

// What the person is asked before an install of the selection is planned.
export type StatusNeed =
  | { readonly kind: "sign-in" }
  | { readonly kind: "licences"; readonly licences: readonly PackLicence[] }
  // With what the demo data brings, so the person knows before they choose (ADR-0048).
  | { readonly kind: "data-source"; readonly demo: DemoContent }
  | { readonly kind: "domain"; readonly domains: readonly string[] };

export interface UnfinishedInstall {
  readonly planId: string;
  readonly startedAt: string;
  // Null for a journal written before installs recorded what was approved.
  readonly pack: string | null;
  readonly modules: readonly string[];
  // Steps that finished.
  readonly done: number;
  readonly last: {
    readonly step: string;
    readonly outcome: "done" | "skipped" | "stopped";
    readonly detail: string;
  } | null;
  // What a stop means, in plain words (ADR-0079); null where its last step did not stop.
  readonly says: string | null;
  // What it was asked, to continue it with; null for a journal written before installs kept it.
  readonly request: InstallRequest | null;
}

// A choice by process, with what one form asks before installing it (ADR-0082).
export interface PackChoice extends ChoiceRows {
  // The modules it installs with everything they depend on, those already there too.
  readonly selected: readonly string[];
  readonly needs: readonly StatusNeed[];
}

export interface PackStatus {
  readonly pack: { readonly id: string; readonly version: string };
  // What the pack provides: the opening of its own sheet (ADR-0073); null where it has none.
  readonly summary: string | null;
  // The pack's processes, in the order it lists them (ADR-0072).
  readonly processes: readonly PackProcess[];
  // Every licence its modules need: the pack's own in its order, then components that name none.
  readonly licences: readonly PackLicence[];
  readonly profiles: Readonly<Record<string, readonly string[]>>;
  // Whether the mirror holds the instance's component inventory.
  readonly pulled: boolean;
  readonly modules: readonly ModuleStatus[];
  // The selection's modules with what they depend on, dependencies first; none without one.
  readonly selected: readonly string[];
  readonly unknown: readonly string[];
  // Modules the selection leaves out until what they need is there, each with why (ADR-0084).
  readonly waiting: readonly LeftOut[];
  readonly needs: readonly StatusNeed[];
  readonly unfinished: UnfinishedInstall | null;
  // What a choice by process comes to, process by process; null where none was made.
  readonly choice: PackChoice | null;
}

const licence = (manifest: Manifest, id: string): PackLicence => ({
  id,
  label: manifest.licences[id] ?? id,
});

function moduleStatus(
  manifest: Manifest,
  module: Manifest["capabilities"][number],
  checked: CapabilityReport | undefined,
  report: string | undefined,
): Omit<ModuleStatus, "summary"> {
  const licences = licencesNeeded(manifest, module.id);
  return {
    id: module.id,
    label: module.label,
    dependsOn: module.dependsOn,
    installed: report !== undefined,
    report: report ?? null,
    state: checked?.state ?? "unknown",
    installable: checked?.installable ?? false,
    components: (checked?.components ?? []).filter((c) => c.state !== "active"),
    waitsOn: checked?.waitsOn ?? [],
    process: module.process ?? null,
    licences,
    licenceGroup: licences.at(-1) ?? null,
    demo: module.demo === true,
  };
}

// The domains the selection's data can go into, where the instance separates data by domain.
async function domainChoices(
  deps: StatusDependencies,
  query: StatusQuery,
  manifest: Manifest,
  selected: readonly string[],
): Promise<readonly string[]> {
  if (dataOrder(manifest, selected).length === 0) return [];
  const { root, name } = query.instance;
  return activeDomainNames((await deps.inventory.read(root, name, "domains")) ?? []);
}

async function needsOf(
  deps: StatusDependencies,
  query: StatusQuery,
  chosen: {
    readonly manifest: Manifest;
    readonly selected: readonly string[];
    readonly components: readonly ComponentCheck[];
  },
): Promise<StatusNeed[]> {
  const { manifest, selected } = chosen;
  const needs: StatusNeed[] = query.signedIn ? [] : [{ kind: "sign-in" }];
  const modules = manifest.capabilities.filter((c) => selected.includes(c.id));
  const own = new Set(modules.flatMap(licencesOf));
  const licences = packLicences(manifest).filter((l) => own.has(l));
  if (query.licences === undefined && licences.length > 0) {
    needs.push({ kind: "licences", licences: licences.map((id) => licence(manifest, id)) });
  }
  if (needsDataSource(manifest, selected)) {
    needs.push({ kind: "data-source", demo: demoContent(manifest, selected, chosen.components) });
  }
  const domains = await domainChoices(deps, query, manifest, selected);
  if (domains.length > 0) needs.push({ kind: "domain", domains });
  return needs;
}

function unfinishedOf(record: InstallRecord | null): UnfinishedInstall | null {
  if (record === null) return null;
  const last = record.steps.at(-1);
  return {
    planId: record.planId,
    startedAt: record.startedAt,
    pack: record.approved?.pack ?? null,
    modules: record.approved?.modules ?? [],
    done: record.steps.filter((s) => s.outcome !== "stopped").length,
    last:
      last === undefined ? null : { step: last.step, outcome: last.outcome, detail: last.detail },
    says: last?.outcome === "stopped" ? stopAdvice(last).says : null,
    request: record.request ?? null,
  };
}

// What the person picked so far, for the page that shows it as they pick (ADR-0084).
async function choiceOf(
  deps: StatusDependencies,
  query: StatusQuery,
  manifest: Manifest,
  checked: readonly CapabilityReport[],
): Promise<PackChoice | null> {
  const { processes, without = [], licences = [] } = query;
  if (processes === undefined) return null;
  const installable = new Set(checked.filter((c) => c.installable).map((c) => c.id));
  const installed = await installedFacts(deps.workspace, manifest, query.instance.name);
  const rows = choiceRows(manifest, { processes, without, licences }, { installed, installable });
  const chosen = selectCapabilities(manifest, { modules: rows.modules }, { installed });
  const selected = chosen.capabilities;
  const components = checked.flatMap((c) => c.components);
  return {
    ...rows,
    selected,
    needs: await needsOf(deps, query, { manifest, selected, components }),
  };
}

export async function packStatus(
  deps: StatusDependencies,
  query: StatusQuery,
): Promise<PackStatus> {
  const manifest = await manifestOf(deps.packs, query.pack);
  const all = manifest.capabilities.map((c) => c.id);
  // Every module's state, whatever is selected: the board shows the whole pack.
  const check = await checkPack(deps, {
    pack: query.pack,
    instance: query.instance,
    snagentic: query.snagentic,
    modules: all,
  });
  const checked = new Map((check.report?.capabilities ?? []).map((c) => [c.id, c]));
  const installed = new Map(
    (await deps.workspace.installedModules(query.pack, query.instance.name)).map((m) => [
      m.module,
      m.report,
    ]),
  );
  const asked = selectionOf(query);
  const selection =
    Object.keys(asked).length > 0
      ? await chooseModules(deps.workspace, manifest, { ...asked, instance: query.instance.name })
      : { capabilities: [], unknown: [], waiting: [] };
  const files = await deps.packs.files(query.pack);
  return {
    pack: { id: manifest.id, version: manifest.version },
    summary: summaryOf(files.get(sheetPath())),
    processes: manifest.processes,
    licences: packLicences(manifest).map((id) => licence(manifest, id)),
    profiles: manifest.profiles,
    pulled: check.report !== null,
    modules: manifest.capabilities.map((m) => ({
      ...moduleStatus(manifest, m, checked.get(m.id), installed.get(m.id)),
      summary: summaryOf(files.get(sheetPath(m.id))),
    })),
    selected: selection.capabilities,
    unknown: selection.unknown,
    waiting: waitingReasons(manifest, selection.waiting),
    needs: await needsOf(deps, query, {
      manifest,
      selected: selection.capabilities,
      components: [...checked.values()].flatMap((c) => c.components),
    }),
    unfinished: unfinishedOf(await deps.journal.read()),
    choice: await choiceOf(deps, query, manifest, [...checked.values()]),
  };
}
