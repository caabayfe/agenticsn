import type { AffectedRecords, PlatformAction } from "./domain/manifest-types";

// The ports of the platform actions an install performs (ADR-0066).

// An action's state on the instance (ADR-0066, decision 2): still as shipped or not yet done, so it
// applies; done; changed by someone, so kept; or not possible yet, and why.
export type ActionCheck =
  // A run-job's detail names its script's hash: a job runs again only when its script changed.
  | { readonly state: "applies"; readonly detail?: string }
  | { readonly state: "done" | "kept" | "not-yet"; readonly detail: string };

// The records an encoded query matches, counted read-only up to a limit (ADR-0066, jobs by risk).
export interface AffectedCounter {
  count(
    affects: AffectedRecords,
    signal: AbortSignal,
  ): Promise<{ readonly count: number; readonly atLeast: boolean }>;
}

// The platform actions an install performs on the instance (ADR-0066).
export interface PlatformActions {
  // Read-only.
  check(action: PlatformAction, signal: AbortSignal): Promise<ActionCheck>;
  apply(action: PlatformAction, signal: AbortSignal): Promise<void>;
  // Runs `work` with snagentic's platform actions update set, set to ignore, as the installer's
  // current one, and puts the installer's current application and update set back afterwards.
  apart(work: () => Promise<void>, signal: AbortSignal): Promise<void>;
  // Counts a data job's records, before and after it runs, for the report.
  readonly affected?: AffectedCounter;
}
