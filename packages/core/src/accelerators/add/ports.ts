import type { MaterializedFile } from "./domain/materialize";
import type { PreviousAdd } from "./domain/upgrade";

// The workspace side of `accelerator add` for one instance (ADR-0026, item 2): the pack's files,
// by workspace path, are committed to a pack branch with git plumbing, on the instance's mirror, then merged into
// the working branch, so later versions meet the user's edits as a three-way merge.
export interface PackWorkspace {
  // The instance's mirror commit, or null before its first pull.
  mirrorCommit(): Promise<string | null>;
  // Whether the working branch contains that commit (the mirror is integrated).
  includes(commit: string): Promise<boolean>;
  // A YAML document's text, parsed.
  parse(text: string): unknown;
  // The reports of the pack's earlier installs on this instance, as committed.
  installReports(pack: string): Promise<readonly string[]>;
  // The pack's modules the committed install reports show installed on the instance, at any
  // version, each with the report that shows it (ADR-0068, decision 4).
  installedModules(pack: string, instance: string): Promise<readonly InstalledModule[]>;
  // Which of these workspace paths the working branch holds (tracked in git).
  present(paths: readonly string[]): Promise<readonly string[]>;
  // What the pack's last add wrote and kept; both empty before its first add.
  previous(pack: string): Promise<PreviousAdd>;
  // Fluent source files (workspace paths, deleted ones included, generated keys left out) changed
  // since the last push to this instance, or since the last of each branch of pushes merged here:
  // what the next push of the workspace would deliver.
  pendingSource(): Promise<readonly string[]>;
  // Commits the files onto the mirror commit as the pack branch's next commit, with the `keep`
  // paths as the branch's last commit has them, and records both for `previous`; returns the
  // branch's commit, unchanged when its content would be the same.
  commit(
    pack: string,
    mirror: string,
    files: readonly MaterializedFile[],
    message: string,
    keep: readonly string[],
  ): Promise<string>;
  // Merges the pack branch into the working branch; the files left in conflict, if any. A merge
  // without conflicts that sets a property twice in a Fluent file is left uncommitted, as a
  // conflict is, with what it repeated.
  merge(pack: string): Promise<PackMerge>;
}

export interface InstalledModule {
  readonly module: string;
  // The workspace path of the install report that shows it installed.
  readonly report: string;
}

export interface PackMerge {
  readonly branch: string;
  readonly conflicts: readonly string[];
  readonly repeated: readonly RepeatedProperty[];
}

// A property a text merge set twice in one object: each side added it in a different place, so
// git saw no conflict, and the build would refuse the file (ts1117).
export interface RepeatedProperty {
  readonly path: string;
  readonly property: string;
  readonly lines: readonly number[];
}
