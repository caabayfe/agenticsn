import { materialize } from "../../add/domain/materialize";
import { noLongerShipped } from "../../add/domain/upgrade";
import type { Manifest } from "../../pack/domain/manifest-types";
import type { InstallPlanDependencies } from "./install-query";

// What another pack holds in the workspace: what its adds wrote and kept, and what the modules
// its install reports show installed on the instance ship. Its last add may have covered fewer
// modules than are installed (pdi15, 2026-12-08: itsm's add of change-core and incident-task
// wrote no sn_std_tkt config, which its installed incident-quality ships).
async function heldBy(deps: InstallPlanDependencies, pack: string, instance: string) {
  const previous = await deps.workspace.previous(pack);
  const added = [...previous.written, ...previous.kept];
  // A pack never added to this workspace holds none of its files.
  if (added.length === 0) return [];
  const installed = (await deps.workspace.installedModules(pack, instance)).map((m) => m.module);
  const shipped =
    installed.length === 0
      ? []
      : materialize({
          selected: installed,
          files: await deps.packs.files(pack),
          parse: (t) => deps.packs.parse(t),
        }).files.map((f) => f.path);
  return [...added, ...shipped];
}

// Files the pack's last add wrote that no module of this version ships, still in the workspace. A
// file another pack holds is that pack's (packs share a scope's project files, as itsm and ai
// share sn_std_tkt's): removing it would break that pack, so it is no leftover.
export async function plannedLeftovers(
  deps: InstallPlanDependencies,
  manifest: Manifest,
  files: ReadonlyMap<string, string>,
  instance: string,
): Promise<readonly string[]> {
  const all = manifest.capabilities.map((c) => c.id);
  const shipped = materialize({ selected: all, files, parse: (t) => deps.packs.parse(t) });
  const others = (await deps.packs.ids()).filter((id) => id !== manifest.id);
  const theirs = (await Promise.all(others.map((id) => heldBy(deps, id, instance)))).flat();
  const gone = noLongerShipped(await deps.workspace.previous(manifest.id), [
    ...shipped.files.map((f) => f.path),
    ...theirs,
  ]);
  return gone.length === 0 ? [] : [...(await deps.workspace.present(gone))].sort();
}
