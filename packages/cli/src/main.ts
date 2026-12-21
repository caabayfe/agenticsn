// Composition root: the only place where adapters are wired to use cases.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { INSTRUCTIONS, PROMPTS, RESULT_NOTE } from "@snagentic/agent-packs";
import {
  documentationLookup,
  exitCodeFor,
  InstanceName,
  instancePaths,
  LOCAL_STATE_DIR,
  noticeAllowed,
  readSettings,
  runtimeOptionsRefusal,
  updateNotice,
  usernameResolvingProfiles,
  VERSION,
} from "@snagentic/core";
import { CsvDataTemplates } from "./adapters/accelerators/csv-data-templates";
import { GitPackWorkspace } from "./adapters/accelerators/git-pack-workspace";
import { MarkdownSheetReader } from "./adapters/accelerators/markdown-sheet-reader";
import { LazyPackSource, loadPackSource } from "./adapters/accelerators/pack-source-loader";
import { EnvironmentCredentialStore } from "./adapters/credentials/environment-credential-store";
import { KeychainCredentialStore } from "./adapters/credentials/keychain-credential-store";
import { KeychainIdentityStore } from "./adapters/credentials/keychain-identity-store";
import { LayeredCredentialStore } from "./adapters/credentials/layered-credential-store";
import { GhPullRequests } from "./adapters/delivery/gh-pull-requests";
import { GitDeliveryWorkspace } from "./adapters/delivery/git-delivery-workspace";
import { bunMarkdown } from "./adapters/documentation/bun-markdown";
import { FsDocumentationSources } from "./adapters/documentation/fs-documentation-sources";
import { FsMirrorRecords } from "./adapters/documentation/fs-mirror-records";
import { FsSiteOutput } from "./adapters/documentation/fs-site-output";
import { GitDocumentationHistory } from "./adapters/documentation/git-documentation-history";
import { mediaTools } from "./adapters/documentation/media-tools";
import { serveSite } from "./adapters/documentation/static-site-server";
import { decodeCapture } from "./adapters/fluent/capture-decoder";
import { fluentProbe } from "./adapters/fluent/fluent-probe";
import { loadFluentRuntime, loadInProcessRuntime } from "./adapters/fluent/fluent-runtime-loader";
import { SdkToolchain } from "./adapters/fluent/fluent-toolchain";
import { runFluentWorker } from "./adapters/fluent/fluent-worker-process";
import { FLUENT_WORKER_COMMAND } from "./adapters/fluent/worker-protocol";
import { WorkspaceAuthoring } from "./adapters/fluent/workspace-authoring";
import { WorkspaceFluentProjects } from "./adapters/fluent/workspace-fluent-projects";
import { createTextFile } from "./adapters/fs/create-text-file";
import { workspaceSpills } from "./adapters/fs/file-spill";
import { fsWorkspaceFiles } from "./adapters/fs/fs-workspace-files";
import { managedAgentFiles } from "./adapters/fs/managed-agent-files";
import { parseToml } from "./adapters/fs/toml-parser";
import { gitInspector } from "./adapters/git/git-inspector";
import { gitIntegrator } from "./adapters/git/git-integrator";
import { gitInventoryReader } from "./adapters/git/git-inventory-reader";
import { GitMirror } from "./adapters/git/git-mirror";
import { gitSharedMirror } from "./adapters/git/git-shared-mirror";
import { gitProbe } from "./adapters/git-probe";
import { EslintScriptChecker } from "./adapters/governance/eslint-script-checker";
import { GitMirrorState } from "./adapters/governance/git-mirror-state";
import { keychainProbe } from "./adapters/keychain-probe";
import { GitMirrorFiles } from "./adapters/knowledge/git-mirror-files";
import { SqliteKnowledgeStore } from "./adapters/knowledge/sqlite-knowledge-store";
import { networkProbe } from "./adapters/network-probe";
import { YamlProfileStore } from "./adapters/profiles/yaml-profile-store";
import { searchIndexProbe } from "./adapters/search-index-probe";
import { fetchTransport } from "./adapters/servicenow/fetch-transport";
import { SYSTEM_CLOCK } from "./adapters/servicenow/http-types";
import { InstanceConnections } from "./adapters/servicenow/instance-connections";
import { folderProbe } from "./adapters/settings/folder-probe";
import { JsonSettingsStore, settingsFile } from "./adapters/settings/json-settings-store";
import { FileWorkspaceLock } from "./adapters/state/file-workspace-lock";
import { JsonInstallJournal } from "./adapters/state/json-install-journal";
import { JsonPushJournalStore } from "./adapters/state/json-push-journal-store";
import { JsonlLiveQueryLog } from "./adapters/state/jsonl-live-query-log";
import { syncStateStore } from "./adapters/state/mirror-sync-state-store";
import { TerminalSecretReader } from "./adapters/terminal/terminal-secret-reader";
import { ExecutableBinary, installedPath } from "./adapters/upgrade/executable-binary";
import { GhAttestations } from "./adapters/upgrade/gh-attestations";
import { GitHubReleases } from "./adapters/upgrade/github-releases";
import { JsonUpdateCheckStore, updateCheckFile } from "./adapters/upgrade/json-update-check-store";
import { FsWorkspaceStore } from "./adapters/workspace/fs-workspace-store";
import { runCli } from "./cli/run-cli";
import { createMcpServer } from "./mcp/create-mcp-server";
import { developmentInstances } from "./registry/development-instances";
import { USE_CASES } from "./registry/registry";
import type { UseCaseContext } from "./registry/use-case";
import { serveConsole } from "./serve-console";
import { versionLine } from "./version-line";

// Before anything else, the worker included: runtime options come only from the build (SEC3-05).
const refusal = runtimeOptionsRefusal(process.env);
if (refusal !== null) {
  process.stderr.write(`error[${refusal.code}]: ${refusal.message}\nhint: ${refusal.hint}\n`);
  process.exit(exitCodeFor(refusal));
}

// The Fluent SDK worker (ADR-0044): this binary started again by itself to run one build, before
// anything else is set up. It never reads a credential.
if (process.argv[2] === FLUENT_WORKER_COMMAND) await runFluentWorker(loadInProcessRuntime);

// The mirror documentation pages are verified against, read only (ADR-0036).
const docsMirror = (root: string) => (instance: string) => {
  const metadata = instancePaths(InstanceName.parse(instance)).metadata;
  return new FsMirrorRecords(join(root, metadata), () => new GitMirrorFiles(root, metadata).head());
};

// First Ctrl-C cancels the running operation cleanly; a second one exits immediately.
const cancellation = new AbortController();
process.on("SIGINT", () => {
  if (cancellation.signal.aborted) {
    process.exit(130);
  }
  cancellation.abort();
});

const workspaceOverride = process.env["SNAGENTIC_WORKSPACE"];
const workspacesDir = process.env["SNAGENTIC_WORKSPACES_DIR"];
// The packs of the workspace that holds a folder, read at their first use.
const settings = new JsonSettingsStore(settingsFile(process.env, homedir(), process.platform));
const savedPacks = async () => (await readSettings(settings)).folders.accelerators;
const packsIn = (start: string) => new LazyPackSource(() => loadPackSource(start, savedPacks));
const identities = new KeychainIdentityStore();
const releases = new GitHubReleases({ userAgent: `snagentic/${VERSION}` });
const context: UseCaseContext = {
  environmentProbes: [
    gitProbe(),
    keychainProbe(),
    searchIndexProbe(),
    fluentProbe(),
    networkProbe(),
  ],
  workspaces: new FsWorkspaceStore(),
  // ADR-0054: every profile carries the username this clone signs in as.
  profiles: usernameResolvingProfiles(new YamlProfileStore(), {
    environment: process.env,
    clone: identities,
  }),
  identities,
  settings: { store: settings, probe: folderProbe },
  credentials: new LayeredCredentialStore(
    new EnvironmentCredentialStore(process.env),
    new KeychainCredentialStore(),
  ),
  secrets: new TerminalSecretReader(),
  // One scheduler per instance, shared by every command and concurrent MCP call (ADR-0053).
  connections: new InstanceConnections({
    transport: fetchTransport(),
    environment: process.env,
    version: versionLine(),
  }),
  syncState: syncStateStore,
  sharedMirror: gitSharedMirror,
  mirrors: { open: (root, instance, mode) => GitMirror.open(root, instance, mode) },
  spills: workspaceSpills,
  integrator: gitIntegrator,
  inspector: gitInspector,
  inventory: gitInventoryReader,
  knowledge: (root, instance) => {
    const paths = instancePaths(instance);
    return {
      store: new SqliteKnowledgeStore(join(root, paths.localState, "knowledge.sqlite")),
      files: new GitMirrorFiles(root, paths.metadata),
    };
  },
  documentation: (root) => {
    const site = join(root, ".snagentic", "site");
    return {
      sources: new FsDocumentationSources(root),
      mirror: docsMirror(root),
      markdown: bunMarkdown,
      output: new FsSiteOutput(site),
      media: mediaTools(root, process.env, homedir()),
      serve: (port, signal, ready) => serveSite(site, port, signal, ready),
    };
  },
  governance: (root, instance, options = {}) => ({
    mirror: new GitMirrorState(
      root,
      instancePaths(instance).metadata,
      instancePaths(instance).remoteBranch,
      options,
    ),
    checker: new EslintScriptChecker(),
    // The instance's catalog as last pulled: the tables a settings job may write (ADR-0066).
    catalog: () => syncStateStore(root, instance).readCatalog(),
    fluent: new WorkspaceFluentProjects(root, loadFluentRuntime, options),
    documentation: documentationLookup({
      sources: new FsDocumentationSources(root),
      history: new GitDocumentationHistory(root),
      mirror: docsMirror(root),
      root,
      clock: () => new Date(),
    }),
  }),
  authoring: (root) => ({
    workspace: new WorkspaceAuthoring(root, loadFluentRuntime),
    toolchain: new SdkToolchain(root, loadFluentRuntime),
  }),
  fluentProjects: (root, options = {}) =>
    new WorkspaceFluentProjects(root, loadFluentRuntime, options),
  files: { create: createTextFile },
  decodeCapture,
  workspaceFiles: fsWorkspaceFiles,
  agentFiles: managedAgentFiles,
  parseToml,
  delivery: (root, instance) => new GitDeliveryWorkspace(root, instance),
  // Run from source, the packs in the repository; in the binary, the packs it embeds (the
  // minimal test pack lives in tests/fixtures and never ships).
  packWorkspace: (root, instance) => new GitPackWorkspace(root, instance),
  dataTemplates: new CsvDataTemplates(),
  packs: packsIn(workspaceOverride === undefined ? process.cwd() : resolve(workspaceOverride)),
  packsIn,
  sheets: new MarkdownSheetReader(),
  pullRequests: (root) => new GhPullRequests(root),
  pushJournal: (root, instance) =>
    new JsonPushJournalStore(join(root, instancePaths(instance).localState)),
  liveQueryLog: (root, instance) =>
    new JsonlLiveQueryLog(join(root, instancePaths(instance).localState)),
  installJournal: (root, instance) =>
    new JsonInstallJournal(join(root, instancePaths(instance).localState)),
  workspaceLock: (root, instance) =>
    new FileWorkspaceLock(
      join(root, instance === null ? LOCAL_STATE_DIR : instancePaths(instance).localState),
    ),
  clock: () => new Date(),
  sleep: SYSTEM_CLOCK.sleep,
  upgrade: {
    releases,
    binary: new ExecutableBinary(installedPath(process.execPath)),
    provenance: new GhAttestations(),
    platform: process.platform,
    arch: process.arch,
  },
  host: {
    cwd: process.cwd(),
    home: homedir(),
    version: versionLine(),
    ...(workspaceOverride === undefined ? {} : { workspaceOverride }),
    ...(workspacesDir === undefined ? {} : { workspacesDir }),
  },
};

process.exitCode = await runCli(
  process.argv.slice(2),
  USE_CASES,
  context,
  {
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  },
  {
    version: versionLine(),
    signal: cancellation.signal,
    readStdin: () => new Response(Bun.stdin.stream()).text(),
    serveConsole: (settings, forWorkspace) =>
      serveConsole(USE_CASES, forWorkspace, settings, {
        version: VERSION,
        signal: cancellation.signal,
        say: (text) => process.stdout.write(text),
      }),
    serveMcp: async (profile) => {
      const development = await developmentInstances(context);
      await createMcpServer(
        USE_CASES,
        context,
        versionLine(),
        development,
        {
          instructions: INSTRUCTIONS,
          resultNote: RESULT_NOTE,
          prompts: PROMPTS,
        },
        profile,
      ).connect(new StdioServerTransport());
    },
  },
);

// The update notice (ADR-0023): after a person's command, never for agents, at most one
// check a day, bounded so it never holds the terminal; any failure is silent.
const argv = process.argv.slice(2);
const formatAt = argv.indexOf("--format");
const surface = {
  command: argv[0],
  format: formatAt === -1 ? "text" : (argv[formatAt + 1] ?? "text"),
  interactive: process.stderr.isTTY === true,
  env: process.env,
};
if (noticeAllowed(surface)) {
  const store = new JsonUpdateCheckStore(updateCheckFile(process.env, homedir(), process.platform));
  const quick = new GitHubReleases({ userAgent: `snagentic/${VERSION}`, timeoutMs: 1500 });
  const line = await updateNotice({
    releases: quick,
    store,
    current: VERSION,
    now: () => new Date(),
    signal: cancellation.signal,
  }).catch(() => null);
  if (line !== null) {
    process.stderr.write(`\n${line}\n`);
  }
}
