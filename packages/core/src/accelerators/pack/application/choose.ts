import { type Choice, type Selection, selectCapabilities } from "../domain/choice";
import type { Manifest } from "../domain/manifest-types";
import type { InstalledModules } from "../ports";

// The packs a choice asks the install reports about: this one, and those its modules require.
const packsOf = (manifest: Manifest) =>
  new Set([
    manifest.id,
    ...manifest.capabilities.flatMap((c) => (c.requires ?? []).map((r) => r.pack)),
  ]);

// The modules an instance has, this pack's and those its modules may require, as pack/module.
export async function installedFacts(
  workspace: InstalledModules,
  manifest: Manifest,
  instance: string,
): Promise<ReadonlySet<string>> {
  const installed = new Set<string>();
  for (const pack of packsOf(manifest)) {
    for (const { module } of await workspace.installedModules(pack, instance)) {
      installed.add(`${pack}/${module}`);
    }
  }
  return installed;
}

// The modules a choice comes to on an instance (ADR-0084). Only a choice by process asks what is
// installed; without an instance to ask about, nothing is.
export async function chooseModules(
  workspace: InstalledModules | undefined,
  manifest: Manifest,
  query: Selection & { readonly instance?: string | undefined; readonly demo?: boolean },
): Promise<Choice> {
  const { instance, demo = false } = query;
  const known = query.processes !== undefined && workspace !== undefined && instance !== undefined;
  const installed = known ? await installedFacts(workspace, manifest, instance) : new Set<string>();
  return selectCapabilities(manifest, query, { installed, demo });
}
