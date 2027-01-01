import type { InstallPlanDependencies } from "./install-query";

const projectOf = (path: string) => path.split("/").slice(0, 2).join("/");

// The files the pack's earlier adds took away from projects that are still there. An install that
// stopped before its push leaves on the instance what they put there, and no file left in their
// project may name it. `written`: paths the version brings back.
export async function takenBefore(
  deps: Pick<InstallPlanDependencies, "workspace">,
  pack: string,
  written: readonly string[],
): Promise<readonly string[]> {
  const gone = (await deps.workspace.previous(pack)).dropped ?? [];
  if (gone.length === 0) return [];
  const config = (path: string) => `${projectOf(path)}/now.config.json`;
  const there = new Set(await deps.workspace.present([...new Set(gone.map(config)), ...gone]));
  const back = new Set([...written, ...there]);
  return gone.filter((path) => there.has(config(path)) && !back.has(path));
}

// Those no push delivered yet: their projects' keys may still name what the files declared.
export async function takenNotDelivered(
  deps: Pick<InstallPlanDependencies, "workspace">,
  pack: string,
): Promise<readonly string[]> {
  const pending = new Set(await deps.workspace.pendingSource());
  return (await takenBefore(deps, pack, [])).filter((path) => pending.has(path));
}
