import type { ActivationProgress } from "../plugins/index";
import type { PlatformActions } from "./action-ports";
import type { ParityRecord } from "./domain/parity-record";

// The ports of the install of a test or production instance (ADR-0038 section 5, ADR-0066
// decision 6).

// The completed development installs a workspace records in git (parity.json beside each report).
export interface ParityRecords {
  read(pack: string, instance: string): Promise<readonly ParityRecord[]>;
}

// What the installer credential can do on a test or production instance, and nothing more: open
// only for this install, with a credential supplied for the run and never stored.
export interface PlatformInstaller {
  // Activates an installed, inactive plugin and waits for the platform's installer to finish.
  activatePlugin(id: string, signal: AbortSignal): Promise<{ readonly seconds: number }>;
  // Installs a store application at this version, without demo data, and waits for it.
  installApp(
    scope: string,
    version: string,
    signal: AbortSignal,
  ): Promise<{ readonly seconds: number }>;
  // The CI/CD progress of a change whose outcome an earlier run lost.
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
  // The platform actions, through writes bounded to those listed in platform-writes.ts.
  readonly actions: PlatformActions;
}
