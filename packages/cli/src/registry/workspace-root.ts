import { resolve } from "node:path";
import { applyRepositoryTuning, locateWorkspace, WorkspaceNotFoundError } from "@snagentic/core";
import type { RunControl, UseCaseContext } from "./use-case";

// The workspace a command works in: --workspace / SNAGENTIC_WORKSPACE, else found from cwd.
export async function workspaceRoot(context: UseCaseContext): Promise<string> {
  const { cwd, workspaceOverride } = context.host;
  const start = workspaceOverride === undefined ? cwd : resolve(cwd, workspaceOverride);
  return (await locateWorkspace(start, context.workspaces)).root;
}

// The same, or null outside a workspace. A workspace that cannot be read still fails.
export async function workspaceIfAny(context: UseCaseContext): Promise<string | null> {
  try {
    return await workspaceRoot(context);
  } catch (error) {
    if (error instanceof WorkspaceNotFoundError) {
      return null;
    }
    throw error;
  }
}

// The context of a command that works in another workspace than the folder snagentic was
// started in: the one --workspace names, or a console's run. That workspace's accelerator packs
// (`accelerators.paths`) come with it: they are read from its manifest, not from the folder.
export function inWorkspace(context: UseCaseContext, workspace: string): UseCaseContext {
  return {
    ...context,
    host: { ...context.host, workspaceOverride: workspace },
    packs: context.packsIn(resolve(context.host.cwd, workspace)),
  };
}

// Run by the commands that write a workspace's mirror (pull, integrate): the first commands a
// teammate's clone or a CI runner runs, so they set the large-repository git settings that only
// init sets otherwise (spec 014, PERF2-04). Repository config only, unset keys only.
export async function tuneClone(
  context: UseCaseContext,
  root: string,
  run: Pick<RunControl, "progress">,
): Promise<void> {
  const tuned = await applyRepositoryTuning(context.workspaces, root);
  if (tuned.length > 0) {
    run.progress({ message: `tuned this clone's git for a large repository: ${tuned.join(", ")}` });
  }
  if ((await context.workspaces.fileWatcher(root)) === "fails") {
    run.progress({
      message: "git's file watcher does not start here: going on without it (snagentic doctor)",
    });
  }
}
