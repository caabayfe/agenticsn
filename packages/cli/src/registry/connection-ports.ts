// The connections use cases open to an instance (ADR-0012, ADR-0053): what every connection reads,
// and what only a development instance's connection can change.
import type {
  DevelopmentProfile,
  FluentInstaller,
  ImportSetWriter,
  InstanceApi,
  InstanceProfile,
  InstanceReader,
  InstanceWriter,
  PluginActivator,
  SdkAccess,
  ServerCostReader,
  StoreAppInstaller,
  TableStatistics,
} from "@snagentic/core";

// What a connection reads, for every kind of instance.
export type ReadConnection = InstanceReader &
  TableStatistics &
  ServerCostReader & {
    // The embedded SDK's reads through this connection (ADR-0032); absent where it has none.
    readonly sdkAccess?: (signal: AbortSignal) => SdkAccess;
  };

// What only a development instance's connection has (ADR-0012 layer 3).
export interface WritePorts {
  readonly plugins: PluginActivator;
  readonly apps: StoreAppInstaller;
  readonly writer: InstanceWriter;
  // fluent/load and flow publishing (ADR-0031); absent from connections that cannot push.
  readonly fluent?: FluentInstaller;
  // Accelerator data loads (ADR-0026); absent from connections that cannot load.
  readonly imports?: ImportSetWriter;
  // The instance's scripted REST APIs, for platform actions (ADR-0066); absent from connections
  // that cannot call them.
  readonly api?: InstanceApi;
}

export type WriteConnection = ReadConnection & WritePorts;

// The installer credential of a test or production install (ADR-0038 section 5): supplied for
// one run, held in memory only, never stored.
export interface InstallerCredential {
  readonly username: string;
  readonly password: string;
}

// Where that credential comes from, for one run: never stored, read for no other use case.
export interface InstallerCredentialSource {
  read(profile: InstanceProfile, username: string | undefined): Promise<InstallerCredential | null>;
  // The environment variables a pipeline sets instead.
  variables(profile: InstanceProfile): readonly string[];
}

// What the installer credential reaches on a test or production instance, and nothing more: the
// platform's installer, and writes and API calls bounded to the platform actions' own
// (ADR-0066 decisions 6 and 7), each checked before it is sent.
export interface InstallerConnection {
  readonly reader: InstanceReader;
  readonly plugins: PluginActivator;
  readonly apps: StoreAppInstaller;
  readonly writer: InstanceWriter;
  readonly api: InstanceApi;
}

// Opens a connection to an instance: a run with its own statistics and request budget, on the
// instance's one request scheduler (ADR-0053). Write
// ports come only from openForWrite, which takes a profile proved to be a development one, and
// executeUseCase withholds it from use cases not declared as changing an instance.
export interface ConnectionFactory {
  open(profile: InstanceProfile, secret: string): ReadConnection;
  openForWrite(profile: DevelopmentProfile, secret: string): WriteConnection;
  // Only for the one use case declared as the test and production installer; executeUseCase
  // withholds it from every other.
  openInstaller?(profile: InstanceProfile, credential: InstallerCredential): InstallerConnection;
}
