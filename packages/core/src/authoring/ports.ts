import type { BuiltUnit } from "../metadata/domain/unit";
import type { KeptValue } from "./domain/kept-values";
import type { Ledger } from "./domain/ledger";

// The workspace's Fluent projects (ADR-0031): source/<scope>/, one per scope.
export interface SourceProject {
  // Workspace-relative: source/<scope>.
  readonly path: string;
  readonly scope: string;
  readonly scopeId: string;
}

export interface AuthoringWorkspace {
  // Every project under source/, sorted by path.
  projects(): Promise<readonly SourceProject[]>;
  project(scope: string): Promise<SourceProject | null>;
  // Creates source/<scope>/ as a `configuration` project for the embedded SDK.
  scaffold(scope: { readonly name: string; readonly sysId: string }): Promise<SourceProject>;
  readLedger(project: SourceProject): Promise<Ledger>;
  writeLedger(project: SourceProject, ledger: Ledger): Promise<void>;
  // Writes project-relative files into the project.
  writeFiles(project: SourceProject, files: ReadonlyMap<string, string>): Promise<void>;
  // The commit that last changed the project's ledger, or null when it never was; refuses when
  // the ledger has changes not yet committed.
  ledgerCommit(project: SourceProject): Promise<string | null>;
  // Three-way merges `theirs` (files as of `base`, changed) into the working tree, as git
  // merges: the project-relative files left with conflict markers.
  mergeFiles(
    project: SourceProject,
    base: string,
    theirs: ReadonlyMap<string, string>,
  ): Promise<readonly string[]>;
}

// How the embedded SDK reaches the instance: snagentic's client, checked and scheduled
// (ADR-0032).
export interface SdkAccess {
  readonly host: string;
  readonly exchange: (request: {
    readonly method: "GET" | "POST";
    readonly url: string;
    readonly body?: string;
  }) => Promise<{ readonly status: number; readonly contentType: string; readonly text: string }>;
}

export interface TransformTarget {
  readonly table: string;
  readonly sysId: string;
}

// A transform made in a copy of a project: nothing reaches the workspace.
export interface SourceDraft {
  // The project's units built before and after the transform.
  readonly before: readonly BuiltUnit[];
  readonly after: readonly BuiltUnit[];
  // Project-relative source files the transform wrote, with their new content.
  readonly files: ReadonlyMap<string, string>;
}

export type DraftOutcome =
  | { readonly ok: true; readonly draft: SourceDraft }
  // `refused`: the conversion fixes' refusals, each with what to do (conversion-fixes.ts).
  | { readonly ok: false; readonly message: string; readonly refused?: readonly string[] };

// A project's build: its units, and each built file's XML by file name (relative to the build
// output), which is what a load sends.
export type BuildOutcome =
  | {
      readonly ok: true;
      readonly units: readonly BuiltUnit[];
      readonly files: ReadonlyMap<string, string>;
    }
  | { readonly ok: false; readonly message: string };

export interface FluentToolchain {
  // Builds a copy of the project as the working tree holds it; the workspace is never written.
  build(project: SourceProject): Promise<BuildOutcome>;
  // In a copy of the project as the working tree holds it, or as `commit` held it: build,
  // transform the records from the instance, build again. `keep` names, from the builds before
  // and after the transform, the redacted values to set back as source held them before the
  // files are read (ADR-0063 item 2); one it cannot place refuses the draft.
  draftTransform(
    project: SourceProject,
    records: readonly TransformTarget[],
    access: SdkAccess,
    commit?: string,
    keep?: (before: readonly BuiltUnit[], after: readonly BuiltUnit[]) => readonly KeptValue[],
  ): Promise<DraftOutcome>;
}
