import { stat } from "node:fs/promises";
import type { FolderProbe } from "@snagentic/core";
import { DirectoryPackSource } from "../accelerators/directory-pack-source";
import { FsWorkspaceStore } from "../workspace/fs-workspace-store";

export const folderProbe: FolderProbe = {
  isFolder: async (path) =>
    stat(path).then(
      (found) => found.isDirectory(),
      () => false,
    ),
  packsIn: (path) => new DirectoryPackSource([path]).ids(),
  isInsideGitRepository: (path) => new FsWorkspaceStore().isInsideGitRepository(path),
};
