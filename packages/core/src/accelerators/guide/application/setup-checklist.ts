import { OperationCancelledError, SnagenticError } from "../../../kernel/errors";
import type { InventoryReader } from "../../../plugins/index";
import type { PackWorkspace } from "../../add/ports";
import { checkPack, manifestOf } from "../../pack/application/check-pack";
import type { Capability, Manifest, ModuleSetting } from "../../pack/domain/manifest-types";
import { sheetPath } from "../../pack/domain/sheet-summary";
import type { PackSource } from "../../pack/ports";
import { setupJobs } from "../../plan/domain/setup-jobs";
import type { InstanceSettings } from "../../plan/ports";
import {
  jobStep,
  moduleStep,
  partOf,
  type SettingFact,
  settingFact,
} from "../domain/setup-checklist";
import { type SheetBlock, withDiagrams } from "../domain/sheet";
import { sectionsOf } from "../domain/sheet-sections";
import type { SheetReader } from "../ports";

// What is left to do on an instance for the modules it has (ADR-0081): what snagentic can check
// by itself, and what the pack leaves to a person. It changes nothing.

export interface ChecklistQuery {
  readonly pack: string;
  readonly instance: { readonly root: string; readonly name: string };
  readonly snagentic: string;
  // The steps the person said are done.
  readonly done: readonly string[];
  readonly signal: AbortSignal;
}

export interface ChecklistDependencies {
  readonly packs: PackSource;
  readonly inventory: InventoryReader;
  readonly workspace: Pick<PackWorkspace, "installedModules">;
  readonly sheets: SheetReader;
  // Opens the instance's settings; it throws where the instance cannot be read.
  readonly settings: () => Promise<Pick<InstanceSettings, "property">>;
}

interface CheckedSetting {
  readonly property: string;
  readonly module: string;
  readonly note: string;
  readonly fact: SettingFact;
}

interface CheckedComponent {
  readonly kind: "plugin" | "app";
  readonly id: string;
  readonly active: boolean;
  readonly modules: readonly string[];
}

interface PersonStep {
  readonly id: string;
  readonly done: boolean;
}

export interface SetupChecklist {
  readonly pack: { readonly id: string; readonly version: string };
  // The pack's modules the committed reports show installed, in its order.
  readonly modules: readonly { readonly id: string; readonly label: string }[];
  readonly settings: readonly CheckedSetting[];
  // Why the settings could not be read on the instance; null when they were, or none is declared.
  readonly unread: {
    readonly code: string;
    readonly message: string;
    readonly hint: string;
  } | null;
  // As the instance was last pulled; null before its first pull.
  readonly components: readonly CheckedComponent[] | null;
  readonly jobs: readonly (PersonStep & {
    readonly job: string;
    readonly note: string;
    readonly modules: readonly string[];
  })[];
  // What each module's sheet leaves to the client.
  readonly steps: readonly (PersonStep & {
    readonly module: string;
    readonly blocks: readonly SheetBlock[];
  })[];
  // The modules whose sheet tells a story to try.
  readonly tries: readonly string[];
}

type Declared = ModuleSetting & { readonly module: string };

async function checkedSettings(
  deps: ChecklistDependencies,
  declared: readonly Declared[],
  signal: AbortSignal,
): Promise<Pick<SetupChecklist, "settings" | "unread">> {
  const said = ({ property, module, note }: Declared, fact: SettingFact): CheckedSetting => ({
    property,
    module,
    note,
    fact,
  });
  if (declared.length === 0) return { settings: [], unread: null };
  try {
    const reader = await deps.settings();
    const settings: CheckedSetting[] = [];
    for (const setting of declared) {
      const row = await reader.property(setting.property, signal);
      settings.push(said(setting, settingFact(setting, row?.value ?? null)));
    }
    return { settings, unread: null };
  } catch (error) {
    // An instance that is asleep, or no sign-in: the rest of the list still helps.
    if (!(error instanceof SnagenticError) || error instanceof OperationCancelledError) throw error;
    const { code, message, hint } = error;
    return { settings: declared.map((s) => said(s, "unread")), unread: { code, message, hint } };
  }
}

async function components(
  deps: ChecklistDependencies,
  query: ChecklistQuery,
  ids: readonly string[],
): Promise<readonly CheckedComponent[] | null> {
  if (ids.length === 0) return [];
  const { report } = await checkPack(deps, {
    pack: query.pack,
    instance: query.instance,
    snagentic: query.snagentic,
    modules: ids,
  });
  if (report === null) return null;
  const found = new Map<string, CheckedComponent>();
  for (const module of report.capabilities.filter((c) => ids.includes(c.id))) {
    for (const { kind, id, state } of module.components) {
      const modules = [...(found.get(id)?.modules ?? []), module.id];
      found.set(id, { kind, id, active: state === "active", modules });
    }
  }
  return [...found.values()];
}

async function fromSheets(
  deps: ChecklistDependencies,
  query: ChecklistQuery,
  manifest: Manifest,
  modules: readonly Capability[],
): Promise<Pick<SetupChecklist, "steps" | "tries">> {
  const files = await deps.packs.files(manifest.id);
  const sheets = modules.map(({ id }) => {
    const blocks = withDiagrams(deps.sheets.blocks(files.get(sheetPath(id)) ?? ""));
    const sections = sectionsOf(blocks, "module");
    return {
      module: id,
      steps: partOf(blocks, sections, "steps"),
      story: partOf(blocks, sections, "story"),
    };
  });
  return {
    steps: sheets
      .filter((s) => s.steps.length > 0)
      .map(({ module, steps }) => {
        const id = moduleStep(module);
        return { id, done: query.done.includes(id), module, blocks: steps };
      }),
    tries: sheets.filter((s) => s.story.length > 0).map((s) => s.module),
  };
}

export async function setupChecklist(
  deps: ChecklistDependencies,
  query: ChecklistQuery,
): Promise<SetupChecklist> {
  const manifest = await manifestOf(deps.packs, query.pack);
  const installed = new Set(
    (await deps.workspace.installedModules(query.pack, query.instance.name)).map((m) => m.module),
  );
  const modules = manifest.capabilities.filter((c) => installed.has(c.id));
  const ids = modules.map((m) => m.id);
  // A module's own property comes with its value, so it is never left to do (ADR-0085).
  const declared = modules.flatMap((m) =>
    (m.settings ?? []).filter((s) => s.own !== true).map((s) => ({ ...s, module: m.id })),
  );
  return {
    pack: { id: manifest.id, version: manifest.version },
    modules: modules.map(({ id, label }) => ({ id, label })),
    ...(await checkedSettings(deps, declared, query.signal)),
    components: await components(deps, query, ids),
    jobs: setupJobs(modules).map((job) => {
      const id = jobStep(job.job);
      return { ...job, id, done: query.done.includes(id) };
    }),
    ...(await fromSheets(deps, query, manifest, modules)),
  };
}
