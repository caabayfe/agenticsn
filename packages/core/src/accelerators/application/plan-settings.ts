import type { PlannedModule } from "../domain/install-plan";
import {
  chooseSettings,
  needsRecord,
  type PlannedSetting,
  plannedState,
  SETTINGS_FILE,
} from "../domain/install-settings";
import type { Manifest } from "../domain/manifest-types";
import type { InstallPlanDependencies, InstallQuery } from "./install-query";

// The ServiceNow settings the plan's modules name (ADR-0064): the record each names, from the
// client's settings.csv or the module's default, and each setting as the instance holds it now.

// The application scopes a module has source in: its update set has a child for each.
const scopesOf = (module: PlannedModule) =>
  new Set(module.files.filter((f) => f.startsWith("source/")).map((f) => f.split("/")[1] ?? ""));

export async function plannedSettings(
  deps: InstallPlanDependencies,
  query: InstallQuery,
  manifest: Manifest,
  modules: readonly PlannedModule[],
): Promise<{ readonly settings: readonly PlannedSetting[]; readonly problems: readonly string[] }> {
  const ordered = modules.flatMap((m) => manifest.capabilities.filter((c) => c.id === m.id));
  if (!ordered.some((m) => (m.settings?.length ?? 0) > 0)) {
    return { settings: [], problems: [] };
  }
  const template =
    query.source.kind === "directory"
      ? await deps.templates.read(query.source.directory, SETTINGS_FILE)
      : null;
  const chosen = chooseSettings(ordered, template);
  if (deps.settings === undefined) {
    return {
      settings: chosen.settings,
      problems: [...chosen.problems, "the install cannot read the instance's settings"],
    };
  }
  const reader = deps.settings;
  const problems = [...chosen.problems];
  const settings: PlannedSetting[] = [];
  for (const setting of chosen.settings) {
    const row = await reader.property(setting.property, query.signal);
    const module = modules.find((m) => m.id === setting.module);
    if (row !== null && module !== undefined && !scopesOf(module).has(row.scope.name)) {
      problems.push(
        `module ${setting.module}: setting ${setting.property} is in scope ${row.scope.name}, where the module has no source, so its update set cannot hold it`,
      );
    }
    const value = row?.value ?? null;
    // Only a value of the instance's own needs the record, to tell "kept" from "already names".
    const found =
      setting.record !== null && needsRecord(setting, value)
        ? await reader.find(setting.table, setting.by, setting.record, query.signal)
        : [];
    settings.push({ ...setting, current: plannedState(setting, value, found) });
  }
  return { settings, problems };
}
