import type { InstalledModule, PackWorkspace } from "../../add/ports";
import type { Manifest } from "../../pack/domain/manifest-types";
import { RequiredModulesMissingError } from "../domain/errors";
import type { MetRequirement } from "../domain/install-requirements";

// The plan's check of the modules of other packs its modules require (ADR-0068, decision 2):
// each must show installed in the workspace's install reports for the instance, at any version.
// One level only: a required module's own requirements are not followed. It never installs
// another pack: a requirement not met refuses the plan, naming the install that meets it.
export async function plannedRequirements(
  workspace: Pick<PackWorkspace, "installedModules">,
  manifest: Manifest,
  selected: readonly string[],
  instance: string,
): Promise<{ requirements?: readonly MetRequirement[] }> {
  const installed = new Map<string, readonly InstalledModule[]>();
  const met: MetRequirement[] = [];
  const missing: Omit<MetRequirement, "report">[] = [];
  const modules = selected.flatMap((id) => manifest.capabilities.find((c) => c.id === id) ?? []);
  for (const module of modules) {
    for (const { pack, module: requires, why } of module.requires ?? []) {
      const there = installed.get(pack) ?? (await workspace.installedModules(pack, instance));
      installed.set(pack, there);
      const found = there.find((m) => m.module === requires);
      const requirement = { module: module.id, pack, requires, why };
      if (found === undefined) missing.push(requirement);
      else met.push({ ...requirement, report: found.report });
    }
  }
  if (missing.length > 0) throw new RequiredModulesMissingError(instance, missing);
  return met.length === 0 ? {} : { requirements: met };
}
