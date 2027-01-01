import type { PackWorkspace, SourceVersion, VersionFacts, VersionRehearsal } from "@snagentic/core";

const NOTHING: VersionFacts = {
  built: [],
  deletions: [],
  returned: [],
  released: [],
  problems: [],
};

// The build of a version beside the workspace, in memory: it finds `facts`, and keeps what it
// was asked.
export function memoryRehearsal(facts: Partial<VersionFacts> = {}) {
  const asked: { version: SourceVersion; installed: readonly SourceVersion[] }[] = [];
  const rehearsal: VersionRehearsal = {
    compare: async (version, installed) => {
      asked.push({ version, installed });
      return { ...NOTHING, ...facts };
    },
  };
  return { rehearsal, asked };
}

// A workspace whose files are all as the pack's last add left them.
export const unedited: Pick<PackWorkspace, "edited" | "branch" | "copyWith" | "formRecord"> = {
  formRecord: async () => null,
  edited: async () => [],
  branch: (pack) => `accelerator/${pack}/dev`,
  // Nothing to build: the version touches no project.
  copyWith: async () => ({ root: "/copy", projects: [], close: async () => {} }),
};
