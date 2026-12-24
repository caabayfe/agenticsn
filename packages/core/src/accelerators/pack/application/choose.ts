import { type Choice, type Selection, selectCapabilities } from "../domain/choice";
import type { Manifest } from "../domain/manifest-types";
import type { InstalledModules } from "../ports";

// The packs a choice asks the install reports about: this one, and those its modules require.
const packsOf = (manifest: Manifest) =>
  new Set([
    manifest.id,
    ...manifest.capabilities.flatMap((c) => (c.requires ?? []).map((r) => r.pack)),
  ]);

// The modules a choice comes to on an instance (ADR-0084). Only a choice by process asks what is
// installed; without an instance to ask about, nothing is.
export async function chooseModules(
  workspace: InstalledModules | undefined,
  manifest: Manifest,
  query: Selection & { readonly instance?: string | undefined; readonly demo?: boolean },
): Promise<Choice> {
  const installed = new Set<string>();
  const { instance, demo = false } = query;
  if (query.processes !== undefined && workspace !== undefined && instance !== undefined) {
    for (const pack of packsOf(manifest)) {
      for (const { module } of await workspace.installedModules(pack, instance)) {
        installed.add(`${pack}/${module}`);
      }
    }
  }
  return selectCapabilities(manifest, query, { installed, demo });
}
