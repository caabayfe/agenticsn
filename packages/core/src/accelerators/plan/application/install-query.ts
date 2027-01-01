import type { InventoryReader } from "../../../plugins/index";
import type { PackWorkspace } from "../../add/ports";
import type { DataSource } from "../../data/application/validate-data";
import type { DataTemplates } from "../../data/ports";
import type { LayoutReader } from "../../layouts/ports";
import type { Selection } from "../../pack/domain/choice";
import type { PackSource, SchemaReader } from "../../pack/ports";
import type {
  AffectedCounter,
  ExistingRecords,
  InstanceSettings,
  OpenUpdateSets,
  StoreCatalog,
  VersionRehearsal,
} from "../ports";

// What an install plan is asked for, and what it reads (ADR-0038, item 2.1).
export interface InstallQuery extends Selection {
  readonly pack: string;
  readonly instance: { readonly root: string; readonly name: string; readonly kind: string };
  readonly source: DataSource;
  readonly snagentic: string;
  readonly signal: AbortSignal;
  // --domain: the domain the data goes into, on an instance that separates data by domain.
  readonly domain?: string;
  // --licences: the client's licences; the plan keeps the modules they cover (ADR-0059).
  readonly licences?: readonly string[];
  // --keep-apps: update only the store applications a module needs newer (ADR-0088).
  readonly keepApps?: boolean;
}

export interface InstallPlanDependencies {
  readonly packs: PackSource;
  readonly inventory: InventoryReader;
  readonly workspace: PackWorkspace;
  // What the version adds, changes and deletes, from a build of it (ADR-0095).
  readonly rehearsal: VersionRehearsal;
  readonly templates: DataTemplates;
  // The mirror's tables, for the platform fields the modules read (plan gap G13).
  readonly schema: SchemaReader;
  // The instance's update sets in progress, read live: the pack's earlier ones are completed.
  readonly updateSets: OpenUpdateSets;
  // The store applications the instance lacks and its store offers, read live (spec 011, I3).
  readonly catalog: StoreCatalog;
  // The ServiceNow settings the modules name and the records they name, read live (ADR-0064);
  // absent where the caller reads none.
  readonly settings?: InstanceSettings;
  // Counts the records the data jobs would change (ADR-0066); absent where the caller counts none.
  readonly affected?: AffectedCounter;
  // The forms the modules add to (ADR-0095); absent where the caller reads none.
  readonly layouts?: LayoutReader;
  // Finds the records a client's rows name (ADR-0087); absent where the caller reads none.
  readonly existing?: ExistingRecords;
}
