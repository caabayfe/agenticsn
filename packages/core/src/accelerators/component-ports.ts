import type { ActivationProgress } from "../plugins/index";
import type { AvailableApp } from "./domain/preflight";

// The ports of the platform components an install activates, installs or upgrades (ADR-0038,
// spec 011, ADR-0070).

// The store applications the instance's store offers, read live when an install is planned
// (spec 011, I3): the mirror's inventory holds only what is installed, and mirroring the whole
// store (thousands of rows) on every pull would cost the instance for a few scopes a pack needs.
export interface StoreCatalog {
  available(scopes: readonly string[], signal: AbortSignal): Promise<readonly AvailableApp[]>;
}

// The component changes of an install, each through the platform's installer.
export interface ComponentSteps {
  // Activates an installed, inactive plugin and waits for the platform's installer to finish.
  activatePlugin(id: string, signal: AbortSignal): Promise<{ readonly seconds: number }>;
  // Installs a store application at this version, with its own demo data when asked (ADR-0048),
  // and waits for the platform's installer.
  installApp(
    scope: string,
    version: string,
    demoData: boolean,
    signal: AbortSignal,
  ): Promise<{ readonly seconds: number }>;
  // Upgrades an installed store application to this version over the one it has, and waits for
  // the platform's installer (ADR-0070). An application already at this version or newer is left
  // as it is: a resumed upgrade asks for nothing.
  upgradeApp(
    scope: string,
    version: string,
    signal: AbortSignal,
  ): Promise<{ readonly seconds: number }>;
  // The instance's progress for a component change an earlier run lost (spec 011, I3 c).
  progress(progressId: string, signal: AbortSignal): Promise<ActivationProgress>;
}
