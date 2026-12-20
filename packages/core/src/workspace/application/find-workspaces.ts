import { WorkspaceLayoutError } from "../domain/errors";
import { checkLayout } from "../domain/manifest";
import type { WorkspaceStore } from "../ports";

export interface FoundWorkspace {
  readonly root: string;
  // Why this snagentic cannot work in it (another layout); null when it can.
  readonly problem: string | null;
}

function problemOf(manifest: unknown): string | null {
  try {
    checkLayout(manifest);
    return null;
  } catch (error) {
    if (error instanceof WorkspaceLayoutError) {
      return error.message;
    }
    throw error;
  }
}

// The workspaces of one person: the folders of `folder` that hold a manifest (ADR-0071, item 7:
// no file lists them), and `also`, the workspace a command is in, when it is kept elsewhere.
// One that cannot be read is named with the reason, so the others are still listed.
export async function findWorkspaces(
  folder: string,
  store: WorkspaceStore,
  also: string | null = null,
): Promise<readonly FoundWorkspace[]> {
  const inside = await store.childrenOf(folder);
  const candidates = also === null || inside.includes(also) ? inside : [...inside, also];
  const found: FoundWorkspace[] = [];
  for (const directory of candidates.toSorted()) {
    const manifest = await store.readManifest(directory);
    if (manifest !== null) {
      found.push({ root: directory, problem: problemOf(manifest) });
    }
  }
  return found;
}
