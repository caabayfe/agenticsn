import type { InstallRunDependencies } from "./install-step";

// A step's push plans the whole workspace, so it would load every source change no push has
// delivered yet into this install's update set: on pdi15 (2026-12-08) the itsm step delivered the
// ai pack's three modules, whose add had merged and whose install had not pushed. The step stops
// first when a pending change is not this pack's, naming whose it is, so it reaches the instance
// through that pack's install or the developer's own push, in its own update set.
export async function foreignSource(
  deps: InstallRunDependencies,
  pack: string,
  files: readonly string[],
): Promise<string | null> {
  const pending = await deps.workspace.pendingSource();
  if (pending.length === 0) return null;
  const own = await deps.workspace.previous(pack);
  const ours = new Set([...files, ...own.written, ...own.kept]);
  const foreign = pending.filter((path) => !ours.has(path));
  if (foreign.length === 0) return null;
  const owners = await Promise.all(
    (await deps.packs.ids())
      .filter((id) => id !== pack)
      .map(async (id) => {
        const previous = await deps.workspace.previous(id);
        return { id, paths: new Set([...previous.written, ...previous.kept]) };
      }),
  );
  const ownerOf = (path: string) => owners.find((o) => o.paths.has(path))?.id ?? "not from a pack";
  const groups = new Map<string, string[]>();
  for (const path of foreign)
    groups.set(ownerOf(path), [...(groups.get(ownerOf(path)) ?? []), path]);
  const named = [...groups].map(([owner, paths]) => `${owner}: ${paths.join(", ")}`).join("; ");
  return `the workspace holds source no push delivered yet that is not this pack's, which this step's push would load into its update set (${named}): install that pack, or push your own changes with plan-push and push, then resume`;
}
