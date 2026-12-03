import type { Manifest } from "../domain/manifest-types";
import { materialize } from "../domain/materialize";
import { noLongerShipped } from "../domain/upgrade";
import type { InstallPlanDependencies } from "./install-query";

// Files the pack's last add wrote that no module of this version ships, still in the workspace. A
// file another pack's last add wrote is that pack's (packs share a scope's project files, as itsm
// and ai share sn_std_tkt's): removing it would break that pack, so it is no leftover.
export async function plannedLeftovers(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  files: ReadonlyMap<string, string>,
): Promise<readonly string[]> {
  const all = manifest.capabilities.map((c) => c.id);
  const shipped = materialize({ selected: all, files, parse: (t) => deps.packs.parse(t) });
  const others = (await deps.packs.ids()).filter((id) => id !== manifest.id);
  const theirs = (await Promise.all(others.map((id) => deps.workspace.previous(id)))).flatMap(
    (p) => p.written,
  );
  const gone = noLongerShipped(await deps.workspace.previous(manifest.id), [
    ...shipped.files.map((f) => f.path),
    ...theirs,
  ]);
  return gone.length === 0 ? [] : [...(await deps.workspace.present(gone))].sort();
}
