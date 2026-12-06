import { Catalog, type CatalogData } from "../../metadata/domain/catalog";
import type { JobKind, MirrorState } from "../ports";

// Each application's declared privileges, read once per validation.
type Privileges = (scope: string) => Promise<readonly string[]>;

// What every unit's checks share: the privileges reader, the module's jobs (ADR-0066), and the
// instance's configuration tables, read once and only when a settings job is checked.
export interface Facts {
  readonly privilegesOf: Privileges;
  readonly jobs: ReadonlyMap<string, JobKind>;
  readonly configurationTables: () => Promise<readonly string[]>;
}

function privilegesOnce(mirror: MirrorState): Privileges {
  const read = new Map<string, Promise<readonly string[]>>();
  return (scope) => {
    if (scope === "global") return Promise.resolve([]);
    const known = read.get(scope) ?? mirror.privileges(scope);
    read.set(scope, known);
    return known;
  };
}

// The tables the instance's catalog, as last pulled, says are configuration: their chain
// reaches sys_metadata.
function configurationTablesOnce(
  catalog: (() => Promise<CatalogData | null>) | undefined,
  jobs: ReadonlyMap<string, JobKind>,
): () => Promise<readonly string[]> {
  const settings = [...jobs.values()].some((job) => job.kind === "settings");
  let read: Promise<readonly string[]> | undefined;
  return () => {
    if (!settings || catalog === undefined) return Promise.resolve([]);
    read ??= catalog().then((data) => (data === null ? [] : new Catalog(data).metadataClasses()));
    return read;
  };
}

export function factsOf(
  deps: {
    readonly mirror: MirrorState;
    readonly catalog?: () => Promise<CatalogData | null>;
  },
  jobs: ReadonlyMap<string, JobKind> = new Map(),
): Facts {
  return {
    privilegesOf: privilegesOnce(deps.mirror),
    jobs,
    configurationTables: configurationTablesOnce(deps.catalog, jobs),
  };
}
