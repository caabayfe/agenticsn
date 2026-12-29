import type { InstalledStoreApp } from "../../kernel/app-updates";
import type { AffectedRecords } from "../pack/domain/manifest-types";
import type { AvailableApp } from "../pack/domain/preflight";
import type { OpenSet } from "./domain/earlier-sets";
import type { ExistingFound } from "./domain/existing-records";

// The store applications the instance's store offers, read live when an install is planned
// (spec 011, I3): the mirror's inventory holds only what is installed, and mirroring the whole
// store (thousands of rows) on every pull would cost the instance for a few scopes a pack needs.
export interface StoreCatalog {
  available(scopes: readonly string[], signal: AbortSignal): Promise<readonly AvailableApp[]>;
  // Every active store application as it is now, with the store's version (ADR-0088).
  installed(signal: AbortSignal): Promise<readonly InstalledStoreApp[]>;
}

// The records an encoded query matches, counted read-only up to a limit (ADR-0066, jobs by risk).
export interface AffectedCounter {
  count(
    affects: AffectedRecords,
    signal: AbortSignal,
  ): Promise<{ readonly count: number; readonly atLeast: boolean }>;
}

// The records a client's rows name, read by exact value of one field (ADR-0087).
export interface ExistingRecords {
  find(
    table: string,
    field: string,
    values: readonly string[],
    signal: AbortSignal,
  ): Promise<ExistingFound>;
}

// A system property as the instance holds it, for a setting the install sets (ADR-0064).
export interface SettingRow {
  readonly sysId: string;
  readonly value: string;
  readonly scope: { readonly name: string; readonly id: string };
}

// The ServiceNow settings an install sets, and the records they name, read live (ADR-0064).
export interface InstanceSettings {
  // The property by name; null when the instance has none.
  property(name: string, signal: AbortSignal): Promise<SettingRow | null>;
  // The sys_ids of the records of `table` whose `by` field is `value`: at most two, enough to
  // tell one from several.
  find(table: string, by: string, value: string, signal: AbortSignal): Promise<readonly string[]>;
}

// The instance's update sets in progress, read live (ADR-0018).
export interface OpenUpdateSets {
  open(signal: AbortSignal): Promise<readonly OpenSet[]>;
}
