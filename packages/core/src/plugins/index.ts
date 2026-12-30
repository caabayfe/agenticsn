// Public API of the plugins context.

export {
  type AppUpdate,
  type InstalledStoreApp,
  isMajor,
  ownInstallsWarnings,
  updatesOf,
  updatesPlanId,
} from "../kernel/app-updates";
export {
  type ActivationDependencies,
  type ActivationLimits,
  type ActivationOutcome,
  activatePlugin,
  DEFAULT_LIMITS,
} from "./application/activate-plugin";
export {
  installStoreApp,
  type StoreInstallDependencies,
  type StoreInstallOutcome,
  type StoreInstallRequest,
  type StoreOffer,
  storeOffers,
} from "./application/install-store-app";
export {
  listPlugins,
  type Plugin,
  type PluginFilter,
  type PluginInventory,
  type StoreApp,
} from "./application/list-plugins";
export { type ProgressDependencies, readProgress } from "./application/read-progress";
export {
  installedStoreApps,
  type StoreUpdateDependencies,
  type StoreUpdateOutcome,
  updateStoreApps,
} from "./application/update-store-apps";
export {
  ActivationStateUnknownError,
  ComponentChangeFailedError,
  ComponentChangeRunningError,
  ConfirmationRequiredError,
  PluginActivationFailedError,
  PluginNotFoundError,
  StoreAppInstallFailedError,
  StoreAppInstallStateUnknownError,
  StoreAppNotOfferedError,
  StoreAppOutdatedError,
  StoreAppUpdateFailedError,
  StoreAppUpdateStateUnknownError,
  StoreAppUpdatesChangedError,
  StoreVersionsUnreadableError,
  UnknownOutcomeError,
} from "./domain/errors";
export type {
  ActivationProgress,
  ActivationStatus,
  BatchItem,
  InventoryReader,
  PluginActivator,
  StoreAppBatches,
  StoreAppInstaller,
} from "./ports";
