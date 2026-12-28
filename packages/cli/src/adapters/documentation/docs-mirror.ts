import { join } from "node:path";
import { InstanceName, instancePaths } from "@snagentic/core";
import { GitMirrorFiles } from "../knowledge/git-mirror-files";
import { FsMirrorRecords } from "./fs-mirror-records";

// The mirror documentation pages are verified against, read only (ADR-0036).
export const docsMirror = (root: string) => (instance: string) => {
  const metadata = instancePaths(InstanceName.parse(instance)).metadata;
  return new FsMirrorRecords(join(root, metadata), () => new GitMirrorFiles(root, metadata).head());
};
