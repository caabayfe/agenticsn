import type { ScriptKind } from "../advice/index";
import type { FluentBuild, FluentProject } from "./domain/fluent-findings";

// A record as validate checks it: a built unit's head (ADR-0031), its fields (scripts
// included) and the source file each script is in.
export interface RecordVersion {
  readonly className: string;
  readonly scope: string;
  readonly fields: Readonly<Record<string, string>>;
  // Each script field's file, relative to the workspace.
  readonly files: Readonly<Record<string, string>>;
}

// The instance's mirror as validate sees it: read-only, written only by pull (ADR-0031 item 2).
export interface MirrorState {
  // The commit `ref` names, or null when it names none.
  resolve(ref: string): Promise<string | null>;
  // Mirror files the workspace changed (edited, added or deleted), compared with the instance's
  // copy the branch last integrated, or the one an integrate is merging. Workspace-relative.
  edited(): Promise<readonly string[]>;
  // The cross-scope privileges an application declares on the instance, as
  // "<target type>:<target name>" (for example "sys_db_object:sys_user").
  privileges(scope: string): Promise<readonly string[]>;
}

// What a rule pack needs to know about the record a script belongs to.
// A scheduled job a module's actions run, with the kind its module.yaml declares (ADR-0066):
// settings only configures; data changes the records of `table` that `query` selects.
export type JobKind =
  | { readonly kind: "settings" }
  | { readonly kind: "data"; readonly table: string; readonly query: string };

export interface ScriptContext {
  readonly className: string;
  readonly kind: ScriptKind;
  readonly scoped: boolean;
  readonly when: string;
  readonly type: string;
  readonly name: string;
  readonly scope: string;
  // What the record's application declares it may reach in other scopes; empty in global.
  readonly privileges: readonly string[];
  // The kind of job this script is, when a module's actions run it; null otherwise.
  readonly job: JobKind | null;
  // For a settings job: the tables the instance's catalog says are configuration (their chain
  // reaches sys_metadata). Empty otherwise, and when no catalog was pulled.
  readonly configurationTables: readonly string[];
}

export interface ScriptHit {
  readonly ruleId: string;
  readonly line: number;
  readonly message: string;
}

export type ScriptCheckResult =
  | { readonly parsed: true; readonly hits: readonly ScriptHit[] }
  | { readonly parsed: false; readonly line: number; readonly message: string };

// Runs a rule pack's script rules (packages/rules-basic) on one script.
export interface ScriptChecker {
  check(source: string, ruleIds: readonly string[], context: ScriptContext): ScriptCheckResult;
}

// The workspace's Fluent projects and the embedded SDK that builds them.
export interface FluentProjects {
  // Projects with a file that differs from `commit`: committed since, edited or added.
  changedSince(commit: string): Promise<readonly FluentProject[]>;
  // Projects holding any of these workspace-relative paths.
  holding(paths: readonly string[]): Promise<readonly FluentProject[]>;
  // Builds a copy of the project; the workspace is never written.
  build(project: FluentProject): Promise<FluentBuild>;
  // The project as `commit` held it, built; null when it did not exist then.
  buildAt(project: FluentProject, commit: string): Promise<FluentBuild | null>;
  // Writes a build's keys.ts into the project (and stages it, when the projects are the
  // index's); the only write to Fluent source snagentic makes.
  writeKeys(project: FluentProject, keys: string): Promise<void>;
  sdkVersion(): Promise<string>;
}

// A record a change touched, by its table and sys_id.
export interface RecordRef {
  readonly table: string;
  readonly sysId: string;
}

// A record a change edits, with the fields it changes. Without them (the change adds or
// deletes the record), every piece of evidence on the record is affected (ADR-0039).
export interface ChangedRecord extends RecordRef {
  readonly changed?: readonly string[];
}

// Who reads a claim: a Use page's employees, an Operate page's operators, both on a shared
// Understand section, the platform team on a Configure page.
export type ClaimReader = "employees" | "operators" | "everyone" | "platform";

// A block of a page that cites the evidence: its heading, its reader and its words.
export interface DocumentedClaim {
  readonly heading: string;
  readonly reader: ClaimReader;
  readonly text: string;
}

// A page that cites a record: the page (workspace-relative), its title, the evidence ids the
// change affects, and the claims they support.
export interface RecordCitation extends RecordRef {
  readonly page: string;
  readonly title: string;
  readonly evidence: readonly string[];
  readonly claims: readonly DocumentedClaim[];
}

// Evidence whose record changed in the mirror, or is gone, since the page was verified.
export interface StaleCitation {
  readonly page: string;
  readonly title: string;
  readonly evidence: string;
  readonly anchor: string;
  readonly status: "changed" | "missing";
  readonly claims: readonly DocumentedClaim[];
}

// The workspace's documentation as validate sees it (ADR-0036, spec 010 P4). Both are empty
// when the workspace has no documentation.
export interface DocumentedRecords {
  citing(
    records: readonly ChangedRecord[],
    signal: AbortSignal,
  ): Promise<readonly RecordCitation[]>;
  stale(signal: AbortSignal): Promise<readonly StaleCitation[]>;
  // Guides that don't show their capability as an animation (spec 010c).
  unanimated(signal: AbortSignal): Promise<readonly string[]>;
  // Pages pinned again to a new hash since the commit `base` names, with no release note added
  // since then linking them (ADR-0039, decision 6).
  unnoted?(
    base: string,
    signal: AbortSignal,
  ): Promise<readonly { page: string; title: string; evidence: readonly string[] }[]>;
}
