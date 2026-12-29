// A use case is the single definition of one operation (ADR-0003). The CLI command, the MCP
// tool and the JSON output are all generated from it; nothing is defined twice by hand.
import type {
  ApprovedDeletion,
  AuthoringWorkspace,
  CaptureDecoder,
  CredentialStore,
  DataTemplates,
  DeliveryWorkspace,
  DocumentationSources,
  EnvironmentProbe,
  FluentProjects,
  FluentToolchain,
  FolderProbe,
  IdentityStore,
  IncrementalMirror,
  InstalledBinary,
  InstallJournal,
  InstanceName,
  InventoryReader,
  KnowledgeStore,
  LiveQueryLog,
  ManagedAgentFiles,
  MarkdownRenderer,
  MediaTools,
  MirrorFiles,
  MirrorInspector,
  MirrorIntegrator,
  MirrorMode,
  MirrorRecords,
  PackSource,
  PackWorkspace,
  ProfileStore,
  ProvenanceVerifier,
  PullRequests,
  PushJournalStore,
  ReleaseSource,
  SettingsStore,
  SharedMirror,
  SheetReader,
  SiteOutput,
  SpillStore,
  SyncStateStore,
  ValidateDependencies,
  WorkspaceFiles,
  WorkspaceLock,
  WorkspaceStore,
} from "@snagentic/core";
import type { z } from "zod";
import type { UseCaseHelp } from "./use-case-help";
import type { WorkshopTools } from "./workshop-tools";

export const OUTPUT_FORMATS = ["agent", "json", "text"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];
type RenderFormat = Exclude<OutputFormat, "json">;

// Facts about the machine and process, resolved once by the composition root.
export interface HostEnvironment {
  readonly cwd: string;
  readonly home: string;
  readonly version: string;
  // --workspace or SNAGENTIC_WORKSPACE; otherwise the workspace is found from cwd.
  readonly workspaceOverride?: string;
  // SNAGENTIC_WORKSPACES_DIR: the folder that holds this person's workspaces. It wins over the
  // saved one (ADR-0076) and over ~/snagentic.
  readonly workspacesDir?: string;
}

// Asks the person at the terminal for a secret; never used for agents (MCP).
interface SecretReader {
  read(prompt: string): Promise<string>;
}

export type {
  ConnectionFactory,
  ReadConnection,
  WriteConnection,
  WritePorts,
} from "./connection-ports";

import type { ConnectionFactory } from "./connection-ports";

// The ports use cases need, wired by the composition root (main.ts).
export interface UseCaseContext {
  readonly environmentProbes: readonly EnvironmentProbe[];
  readonly workspaces: WorkspaceStore;
  readonly profiles: ProfileStore;
  // What this computer remembers for the person, outside every workspace (ADR-0076).
  readonly settings: { readonly store: SettingsStore; readonly probe: FolderProbe };
  readonly credentials: CredentialStore;
  // This clone's identity per instance (ADR-0054); profiles already carry the resolved username.
  readonly identities: IdentityStore;
  readonly secrets: SecretReader;
  readonly connections: ConnectionFactory;
  // Per-instance local sync state (.snagentic/<name>/) and the git mirror of a workspace.
  readonly syncState: (root: string, instance: InstanceName) => SyncStateStore;
  // The team's copy of the mirror branch on a git remote (ADR-0052).
  readonly sharedMirror: SharedMirror;
  readonly mirrors: {
    open(root: string, instance: InstanceName, mode: MirrorMode): Promise<IncrementalMirror>;
  };
  // The files a pull groups child rows in (.snagentic/<name>/spill/, PERF-07).
  readonly spills: (root: string, instance: InstanceName) => SpillStore;
  readonly integrator: MirrorIntegrator;
  readonly inspector: MirrorInspector;
  readonly inventory: InventoryReader;
  // An instance's knowledge index and its files in the workspace.
  readonly knowledge: (
    root: string,
    instance: InstanceName,
  ) => {
    readonly store: KnowledgeStore;
    readonly files: MirrorFiles;
  };
  // What validate checks: the Fluent projects and their build, the instance's mirror (edits
  // to it are refused), and the rule pack. Staged: as the index holds them, for the pre-commit
  // hook.
  readonly governance: (
    root: string,
    instance: InstanceName,
    options?: { readonly staged?: boolean },
  ) => ValidateDependencies;
  // An instance's mirror branch and working tree, for plan and push.
  readonly delivery: (root: string, instance: InstanceName) => DeliveryWorkspace;
  // The accelerator packs snagentic ships (ADR-0026), under those of the workspace it was
  // started in (ADR-0038, item 7).
  readonly packs: PackSource;
  // The same for the workspace that holds another folder: `inWorkspace` is its one caller.
  readonly packsIn: (start: string) => PackSource;
  // Reads a pack's or a module's sheet as blocks (ADR-0073).
  readonly sheets: SheetReader;
  // Data templates in a directory (accelerator validate-data, load).
  readonly dataTemplates: DataTemplates;
  readonly workshop: WorkshopTools;
  // The pack branches of one instance in a workspace (accelerator add).
  readonly packWorkspace: (root: string, instance: InstanceName) => PackWorkspace;
  // The workspace's Fluent projects and the embedded SDK that converts and builds them
  // (ADR-0031).
  readonly authoring: (root: string) => {
    readonly workspace: AuthoringWorkspace;
    readonly toolchain: FluentToolchain;
  };
  // Fluent projects under source/, built to check them and write their keys; staged: as the
  // index holds them, for the pre-commit hook.
  readonly fluentProjects: (
    root: string,
    options?: { readonly staged?: boolean },
  ) => FluentProjects;
  // The git platform, for the branch's pull request (ADR-0022).
  readonly pullRequests: (root: string) => PullRequests;
  // Where push journals its progress (.snagentic/<name>/push-journal.json).
  readonly pushJournal: (root: string, instance: InstanceName) => PushJournalStore;
  // Where live queries are recorded (.snagentic/<name>/live-queries.jsonl; spec 016, D4).
  readonly liveQueryLog: (root: string, instance: InstanceName) => LiveQueryLog;
  readonly decodeCapture: CaptureDecoder;
  readonly installJournal: (root: string, instance: InstanceName) => InstallJournal;
  // The instance's workspace lock (.snagentic/<name>/workspace.lock), or with null the
  // workspace's own (.snagentic/workspace.lock), taken by executeUseCase.
  readonly workspaceLock: (root: string, instance: InstanceName | null) => WorkspaceLock;
  // Text files inside the workspace (the agent pack).
  readonly workspaceFiles: WorkspaceFiles;
  readonly agentFiles: (root: string) => ManagedAgentFiles;
  readonly parseToml: (text: string) => unknown;
  // New files a use case writes for the person, such as an export; never overwrites.
  readonly files: { create(path: string, content: string): Promise<"created" | "exists"> };
  readonly clock: () => Date;
  // Keeps this computer from sleeping while a long run goes on (ADR-0079).
  readonly keepAwake: KeepAwake;
  readonly awakeTime: AwakeTime;
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  readonly host: HostEnvironment;
  // The workspace's documentation, the mirrors it is checked against and its built site
  // (ADR-0034).
  readonly documentation: (root: string) => {
    readonly sources: DocumentationSources;
    readonly mirror: (instance: string) => MirrorRecords;
    readonly markdown: MarkdownRenderer;
    readonly output: SiteOutput;
    readonly media: MediaTools;
    // Serves the built site on 127.0.0.1 until the signal is cancelled.
    serve(port: number, signal: AbortSignal, ready: (url: string) => void): Promise<void>;
  };
  // The running binary, the project's releases and their provenance, for `upgrade` (ADR-0023,
  // ADR-0043).
  readonly upgrade: {
    readonly releases: ReleaseSource;
    readonly binary: InstalledBinary;
    readonly provenance: ProvenanceVerifier;
    readonly platform: string;
    readonly arch: string;
  };
}

// Starts keeping the computer awake, until released. Not held: it cannot here, and says so.
export type KeepAwake = () => { readonly held: boolean; release(): void };
// Counts the milliseconds this computer is awake from now on, until stopped.
export type AwakeTime = () => { elapsed(): number; stop(): void };

export interface ProgressEvent {
  readonly message: string;
  readonly completed?: number;
  readonly total?: number;
  // How deep in a longer run this is: a step's sub-steps are indented under it.
  readonly depth?: number;
  // How far the whole run is, where it knows: an install's modules, and about how long is left.
  readonly overall?: {
    readonly done: number;
    readonly total: number;
    readonly secondsLeft: number;
  };
  // A step that finished, as opposed to one starting.
  readonly outcome?: "done" | "skipped" | "stopped";
}

// Per-run controls. Cancelling the signal must stop all further work, including requests
// to an instance (ADR-0016).
export interface RunControl {
  // Internal install observations; never a CLI or MCP override.
  readonly recheckUnits?: readonly string[];
  // The deletions an install's approved plan lists for the step: the plan deletes no other
  // (ADR-0038). Absent for plan-push and push, whose own plan the user approves.
  readonly approvedDeletions?: readonly ApprovedDeletion[];
  readonly signal: AbortSignal;
  progress(event: ProgressEvent): void;
}

// What a use case that is not read-only holds while it runs, so two commands never interleave
// their writes (REL-03):
// - { instance: <input field> }: the lock of the instance that field names. Per instance, so
//   commands on two instances still run at once; everything an instance's commands write (its
//   mirror, journals, profile, credentials, the instance) belongs to that one instance.
// - "workspace": the workspace's own lock, for a command that writes the workspace but no
//   instance's state (the agent pack, documentation, Fluent keys, the binary's pack upgrade).
// - "none": only for a command with nothing to lock itself (init creates the workspace).
export type LockScope = { readonly instance: string } | "workspace" | "none";

interface UseCaseFlags {
  readonly readOnly: boolean;
  readonly destructive: boolean;
  readonly requiresDevelopmentInstance: boolean;
  // Unset: the instance its `instance` input names, else the workspace (workspace-lock.ts).
  readonly lock?: LockScope;
}

export interface UseCase<
  Input extends z.ZodObject = z.ZodObject,
  Output extends z.ZodObject = z.ZodObject,
> {
  // kebab-case. With a group, the CLI command is `<group> <name>` and the MCP tool
  // `<group>_<name>`; "-" becomes "_" in MCP names.
  readonly name: string;
  readonly group?: string;
  // Written for a model: what the operation is for and when to use it.
  readonly description: string;
  readonly help?: UseCaseHelp;
  readonly input: Input;
  readonly output: Output;
  readonly flags: UseCaseFlags;
  // Whether the operation earns a place in the MCP tool budget (ADR-0002).
  readonly mcp: boolean;
  readonly mcpProfiles?: readonly ("investigate" | "develop")[];
  // The MCP tool's name when it differs from <group>_<name>, as ADR-0002 and the plan name it.
  readonly mcpName?: string;
  // False for an MCP-only use case that gathers several CLI commands into one tool.
  readonly cli?: boolean;
  // Input fields the CLI takes as positional arguments, in order.
  readonly arguments?: readonly string[];
  handle(
    input: z.output<Input>,
    context: UseCaseContext,
    run: RunControl,
  ): Promise<z.output<Output>>;
  render(output: z.output<Output>, format: RenderFormat): string;
  exitCode(output: z.output<Output>): number;
}

const USE_CASE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export function defineUseCase<Input extends z.ZodObject, Output extends z.ZodObject>(
  useCase: UseCase<Input, Output>,
): UseCase<Input, Output> {
  for (const part of [useCase.name, ...(useCase.group === undefined ? [] : [useCase.group])]) {
    if (!USE_CASE_NAME.test(part)) {
      throw new Error(`use case name must be kebab-case: ${JSON.stringify(part)}`);
    }
  }
  return useCase;
}

export function qualifiedName(useCase: UseCase): string {
  return useCase.group === undefined ? useCase.name : `${useCase.group} ${useCase.name}`;
}

export function mcpToolName(useCase: UseCase): string {
  return useCase.mcpName ?? qualifiedName(useCase).replaceAll(/[- ]/g, "_");
}

export function isOutputFormat(value: unknown): value is OutputFormat {
  return OUTPUT_FORMATS.some((format) => format === value);
}
