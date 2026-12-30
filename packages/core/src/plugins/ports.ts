import type { Row } from "../kernel/row";

// The operational inventory as the last pull mirrored it, read without calling the instance.
export interface InventoryReader {
  // Rows of instances/<name>/operational/<file>.yaml on the instance's remote branch; null when
  // the inventory was never pulled.
  read(root: string, instance: string, file: string): Promise<readonly Row[] | null>;
}

// cut: its record says it still runs, and the instance no longer works on it.
export type ActivationStatus = "pending" | "running" | "successful" | "failed" | "canceled" | "cut";

export interface ActivationProgress {
  readonly progressId: string;
  readonly status: ActivationStatus;
  readonly percent: number;
  readonly message: string;
  readonly error: string;
}

// ServiceNow's CI/CD API for plugins (sn_cicd). Starting an activation changes the instance;
// it is never retried.
export interface PluginActivator {
  activate(pluginId: string, signal: AbortSignal): Promise<ActivationProgress>;
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
}

// ServiceNow's CI/CD API for store applications (sn_cicd/app_repo, spec 011, I3). Starting an
// install changes the instance; it is never retried, and asks for the application's demo data only
// when told to (ADR-0048).
export interface StoreAppInstaller {
  install(
    scope: string,
    version: string,
    demoData: boolean,
    signal: AbortSignal,
  ): Promise<ActivationProgress>;
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
}

// One application to bring to a version in a batch, with its own demo data only where it says so.
export interface BatchPackage {
  readonly sysId: string;
  readonly scope: string;
  readonly version: string;
  readonly demoData?: boolean;
}

// One application of a batch, as the instance reports it: its sys_id, its state in ServiceNow's
// words ("Installed", "Failed"), and what the instance says about it.
export interface BatchItem {
  readonly id: string;
  readonly state: string;
  readonly message: string;
}

// ServiceNow's CI/CD API for a batch of store applications (sn_cicd/app/batch, ADR-0088): one
// request installs or updates them all, and is never retried.
export interface StoreAppBatches {
  start(
    name: string,
    packages: readonly BatchPackage[],
    signal: AbortSignal,
  ): Promise<{ readonly progress: ActivationProgress; readonly resultsId: string }>;
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
  results(resultsId: string, signal: AbortSignal): Promise<readonly BatchItem[]>;
}
