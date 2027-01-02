import {
  type CredentialStore,
  EMPTY_LEDGER,
  type EnvironmentProbe,
  type IdentityStore,
  type InstanceProfile,
  type ProfileStore,
  SnagenticError,
  type WorkspaceStore,
} from "@snagentic/core";
import { z } from "zod";
import { unedited } from "../../../core/test/support/memory-rehearsal";
import { workspaceSpills } from "../../src/adapters/fs/file-spill";
import type { CliIo } from "../../src/cli/run-cli";
import {
  type ConnectionFactory,
  defineUseCase,
  type UseCase,
  type UseCaseContext,
  type WriteConnection,
} from "../../src/registry/use-case";

export function fakeProbe(name: string, status: "ok" | "fail" | "unavailable"): EnvironmentProbe {
  return {
    name,
    run: async () => ({
      name,
      status,
      detail: `${name} detail`,
      hint: status === "ok" ? null : `fix ${name}`,
    }),
  };
}

// A workspace store with no workspaces; tests that need real folders use FsWorkspaceStore.
const NO_WORKSPACES: WorkspaceStore = {
  ancestorsOf: (directory) => [directory],
  readManifest: async () => null,
  childrenOf: async () => [],
  isInsideGitRepository: async () => false,
  isEmptyOrMissing: async () => true,
  create: async () => {},
  repositoryTuning: async () => null,
  fileWatcher: async () => "off",
  tuneRepository: async () => {},
};

const NO_PROFILES: ProfileStore = {
  list: async () => [],
  read: async () => null,
  write: async () => {},
  remove: async () => {},
};

// A stored password, bound to whichever profile asks (as if the person logged in to it).
export const TRUSTED_PASSWORD: CredentialStore = {
  read: async (profile) => ({
    secret: "pw",
    source: "keychain",
    trusted: { url: profile.url, kind: profile.kind },
  }),
  write: async () => {},
  remove: async () => false,
};

// Like the keychain item of ADR-0054: one identity per clone (workspace root) and instance.
export function memoryIdentities(): IdentityStore & { readonly saved: Map<string, string> } {
  const saved = new Map<string, string>();
  const key = (root: string, profile: InstanceProfile) => `${root}|${profile.name}`;
  return {
    saved,
    read: async (root, profile) => saved.get(key(root, profile)) ?? null,
    write: async (root, profile, username) => {
      saved.set(key(root, profile), username);
    },
    remove: async (root, profile) => saved.delete(key(root, profile)),
  };
}

const NO_IDENTITIES: IdentityStore = {
  read: async () => null,
  write: async () => {
    throw new Error("tests that set an identity provide their own identity store");
  },
  remove: async () => false,
};

const NO_CREDENTIALS: CredentialStore = {
  read: async () => null,
  write: async () => {},
  remove: async () => false,
};

const NO_PACKS: UseCaseContext["packs"] = {
  ids: async () => [],
  files: async () => new Map(),
  parse: () => null,
};

export const FAKE_CONTEXT: UseCaseContext = {
  parseToml: Bun.TOML.parse,
  spills: workspaceSpills,
  packs: NO_PACKS,
  packsIn: () => NO_PACKS,
  sheets: { blocks: () => [] },
  dataTemplates: {
    tracked: async () => false,
    read: async () => null,
    parse: () => ({ columns: [], rows: [] }),
  },
  workshop: {
    copiedCells: () => [],
    workbooks: { read: () => [], write: () => new Uint8Array() },
    binary: { read: async () => null, create: async () => "created" },
    clients: {
      clients: async () => [],
      file: (folder, pack, client) => `${folder}/${client}/${pack}-workshop.json`,
      read: async () => null,
      write: async () => {},
      make: async (folder, client, name) => `${folder}/${client}/${name}`,
      folders: async () => [],
      isInsideGitRepository: async () => false,
    },
  },
  // No packs in the fake context, so nothing reaches the pack workspace.
  packWorkspace: () => ({
    ...unedited,
    installReports: async () => [],
    installedModules: async () => [],
    mirrorCommit: async () => null,
    includes: async () => false,
    present: async () => [],
    parse: () => null,
    previous: async () => ({ written: [], kept: [] }),
    pendingSource: async () => [],
    commit: async () => "",
    merge: async (pack) => ({ branch: `accelerator/${pack}`, conflicts: [], repeated: [] }),
  }),
  authoring: () => ({
    workspace: {
      projects: async () => [],
      project: async () => null,
      scaffold: async ({ name, sysId }) => ({
        path: `source/${name}`,
        scope: name,
        scopeId: sysId,
      }),
      readLedger: async () => EMPTY_LEDGER,
      writeLedger: async () => {},
      writeFiles: async () => {},
      ledgerCommit: async () => null,
      mergeFiles: async () => [],
    },
    toolchain: {
      build: async () => ({ ok: false, message: "no SDK in the fake context" }),
      draftTransform: async () => ({ ok: false, message: "no SDK in the fake context" }),
    },
  }),
  fluentProjects: () => ({
    changedSince: async () => [],
    holding: async () => [],
    build: async () => ({ built: true, keys: null, deletes: [], units: [], scripts: new Map() }),
    buildAt: async () => null,
    sdkVersion: async () => "4.13.6",
    writeKeys: async () => {},
  }),
  environmentProbes: [fakeProbe("git", "ok"), fakeProbe("keychain", "unavailable")],
  workspaces: NO_WORKSPACES,
  profiles: NO_PROFILES,
  settings: {
    store: { file: "/settings.json", read: async () => null, write: async () => {} },
    probe: {
      isFolder: async () => false,
      packsIn: async () => [],
      isInsideGitRepository: async () => false,
    },
  },
  credentials: NO_CREDENTIALS,
  identities: NO_IDENTITIES,
  secrets: { read: async () => "" },
  connections: {
    open: () => {
      throw new Error("tests that need an instance provide their own connections");
    },
    openForWrite: () => {
      throw new Error("tests that need an instance provide their own connections");
    },
  },
  syncState: () => {
    throw new Error("tests that pull provide their own sync state");
  },
  sharedMirror: {
    fetch: async () => {
      throw new Error("tests with a shared mirror provide their own");
    },
    lastFetched: async () => null,
    localTip: async () => null,
    contains: async () => false,
    moveTo: async () => {},
    publish: async () => "rejected",
  },
  mirrors: {
    open: async () => {
      throw new Error("tests that pull provide their own mirror");
    },
  },
  integrator: {
    integrate: async () => ({ commit: null, changedFiles: 0, discarded: [], pulled: [] }),
    delivered: async () => [],
  },
  files: { create: async () => "created" },
  inventory: { read: async () => null },
  knowledge: () => {
    throw new Error("no knowledge index in this test");
  },
  workspaceFiles: {
    read: async () => null,
    write: async () => {},
    remove: async () => {},
    list: async () => [],
  },
  agentFiles: () => ({
    read: async () => null,
    write: async () => {},
    remove: async () => {},
    list: async () => [],
    guard: async () => {},
  }),
  delivery: () => {
    throw new Error("no delivery in this test");
  },
  // No push ever ran: status reads this; writing a journal is a push's job.
  pushJournal: () => ({
    read: async () => null,
    write: async () => {
      throw new Error("no push in this test");
    },
    clear: async () => {},
  }),
  liveQueryLog: () => {
    throw new Error("no live query in this test");
  },
  decodeCapture: () => null,
  installJournal: () => {
    throw new Error("no install in this test");
  },
  // Every write command takes it; tests that check the lock use a real one.
  workspaceLock: () => ({
    acquire: async () => ({ acquired: true }),
    release: async () => {},
  }),
  pullRequests: () => {
    throw new Error("no git platform in this test");
  },
  upgrade: {
    releases: {
      latest: async () => {
        throw new Error("no releases in this test");
      },
      list: async () => [],
      download: async () => {
        throw new Error("no releases in this test");
      },
    },
    binary: {
      path: null,
      replace: async () => {},
      run: async () => ({ exitCode: 0, stdout: "", stderr: "" }),
    },
    provenance: { verify: async () => ({ status: "verified" }) },
    platform: "darwin",
    arch: "arm64",
  },
  governance: () => {
    throw new Error("no governance in this test");
  },
  documentation: () => {
    throw new Error("no documentation in this test");
  },
  sleep: async () => {},
  keepAwake: () => ({ held: true, release: () => {} }),
  awakeTime: () => ({ elapsed: () => 0, stop: () => {} }),
  inspector: {
    inspect: async () => ({ remoteCommit: null, unintegratedPulls: 0, localChanges: [] }),
    pending: async () => ({ remoteCommit: null, unintegratedPulls: 0, integratedOnce: false }),
  },
  clock: () => new Date("2026-10-05T12:00:00Z"),
  host: { cwd: "/work", home: "/home/me", version: "snagentic test" },
};

export class FakeStaleError extends SnagenticError {
  constructor() {
    super("stale-mirror", "precondition", "mirror is stale", "run: snagentic pull");
  }
}

// A use case unknown to the generators, to prove they need no per-use-case code.
export function echoUseCase(overrides: Partial<UseCase> = {}): UseCase {
  const base = defineUseCase({
    name: "echo-text",
    description: "Echo text back.",
    input: z.object({
      message: z.string().describe("text to echo"),
      times: z.number().int().min(1).default(1),
      shout: z.boolean().default(false),
      style: z.enum(["plain", "quoted"]).default("plain"),
      label: z.string().optional(),
    }),
    output: z.object({ echoed: z.string() }),
    flags: { readOnly: true, destructive: false, requiresDevelopmentInstance: false },
    mcp: true,
    async handle(input) {
      if (input.message === "stale") {
        throw new FakeStaleError();
      }
      if (input.message === "crash") {
        throw new Error("internal detail");
      }
      const text = input.shout ? input.message.toUpperCase() : input.message;
      const styled = input.style === "quoted" ? `"${text}"` : text;
      return { echoed: Array.from({ length: input.times }, () => styled).join(" ") };
    },
    render(output) {
      return `echo: ${output.echoed}`;
    },
    exitCode() {
      return 0;
    },
  });
  return { ...base, ...overrides };
}

export interface CapturedIo extends CliIo {
  readonly out: () => string;
  readonly err: () => string;
}

export function captureIo(): CapturedIo {
  let out = "";
  let err = "";
  return {
    stdout: (text) => {
      out += text;
    },
    stderr: (text) => {
      err += text;
    },
    out: () => out,
    err: () => err,
  };
}

// Reports two progress steps, then finishes.
export function progressUseCase(): UseCase {
  return echoUseCase({
    name: "progress-steps",
    handle: async (_input, _context, run) => {
      run.progress({ message: "reading catalog", completed: 1, total: 2 });
      run.progress({ message: "writing records", completed: 2, total: 2 });
      return { echoed: "done" };
    },
  });
}

export function nestedProgressUseCase(): UseCase {
  return echoUseCase({
    name: "nested-steps",
    handle: async (_input, _context, run) => {
      run.progress({ message: "module a", depth: 1 });
      run.progress({ message: "pushing", depth: 2 });
      run.progress({ message: "module a: refused", depth: 1, outcome: "stopped" });
      return { echoed: "done" };
    },
  });
}

// Waits until its run is cancelled, then stops the way an aborted fetch does.
export function waitForCancelUseCase(
  started: () => void = () => {},
  aborted: () => void = () => {},
): UseCase {
  return echoUseCase({
    name: "wait-for-cancel",
    handle: (_input, _context, run) =>
      new Promise((_resolve, reject) => {
        const stop = () => {
          aborted();
          reject(new DOMException("The operation was aborted.", "AbortError"));
        };
        run.signal.addEventListener("abort", stop, { once: true });
        started();
      }),
  });
}

// A connection factory that hands out one fake connection, for reads and writes alike.
export function connectionsTo(connection: WriteConnection): ConnectionFactory {
  return { open: () => connection, openForWrite: () => connection };
}
