// Public API of the accelerators context (ADR-0026).

export { type AddQuery, type AddResult, addPack } from "./application/add-pack";
export { checkFields } from "./application/check-fields";
export {
  checkPack,
  listPacks,
  manifestOf,
  type PackCheck,
  type PackQuery,
  type PackSummary,
} from "./application/check-pack";
export { ensureLayouts, readLayouts } from "./application/ensure-layouts";
export { type EntityLoad, type LoadResult, loadData } from "./application/load-data";
export { mirrorSchema } from "./application/mirror-schema";
export { packFindings } from "./application/pack-gate";
export { type DeclaredJob, knownJobs, packJobs } from "./application/pack-jobs";
export {
  type InstallPlanDependencies,
  type InstallQuery,
  planInstall,
} from "./application/plan-install";
export {
  type PlatformPlanDependencies,
  type PlatformQuery,
  planPlatform,
} from "./application/plan-platform";
export {
  type BoundedApi,
  type BoundedWriter,
  boundedPlatformApi,
  boundedPlatformWriter,
} from "./application/platform-bounds";
export { readSections } from "./application/read-sections";
export {
  type InstallPlace,
  type InstallProgress,
  type InstallResult,
  type InstallRunDependencies,
  installPack,
} from "./application/run-install";
export {
  installPlatform,
  type PlatformResult,
  type PlatformRunDependencies,
} from "./application/run-platform";
export { type PushedCapture, uncapturedNames } from "./application/uncaptured";
export { type DataQuery, type DataSource, validateData } from "./application/validate-data";
export { dataOrder, type Selection, selectCapabilities } from "./domain/capability-graph";
export {
  type DataDomain,
  domainEntity,
  domainRow,
  resolveDataDomain,
} from "./domain/data-domain";
export {
  deliveredDetail,
  earlierSets,
  type OpenSet,
  type PackNaming,
  recordedSets,
} from "./domain/earlier-sets";
export {
  type EnsureFact,
  ensureEntryId,
  ensureFactsOf,
  ensureSource,
  type FactStatus,
  factStatus,
  isFormFieldFact,
  isListFact,
  type ListFact,
  type ListState,
} from "./domain/ensure";
export {
  type FormFieldFact,
  type FormFieldStatus,
  formFieldFactOf,
  formFieldId,
  formFieldStatus,
  placedElements,
  type SectionElement,
  type SectionState,
  sectionSource,
} from "./domain/ensure-form";
export {
  droppedElements,
  type FormSectionRecord,
  formRecordOf,
  formRecordText,
} from "./domain/ensure-form-record";
export {
  DataDomainError,
  DataSourceRequiredError,
  InstallBlockedError,
  InstallPlanChangedError,
  InstallResumeChangedError,
  InstallResumeUnknownError,
  InvalidPackError,
  LoadConfirmationRequiredError,
  PackNotAddableError,
  PackNotFoundError,
  RequiredModulesMissingError,
  TemplatesInvalidError,
  TrackedDataError,
} from "./domain/errors";
export { installApproval } from "./domain/install-approval";
export { installPlanDocument, installReportDocument } from "./domain/install-document";
export {
  type ComponentAction,
  type InstallApproval,
  type InstallPlan,
  type InstallRecord,
  type InstallStepRecord,
  installPlanId,
  type PlannedComponent,
  type PlannedEntity,
  type PlannedField,
  type PlannedModule,
  plannedComponents,
} from "./domain/install-plan";
export { type MetRequirement, modulesInstalledBy } from "./domain/install-requirements";
export {
  chooseSettings,
  decideSetting,
  type PlannedSetting,
  plannedState,
  SETTINGS_FILE,
  type SettingOutcome,
  type SettingState,
  settingLine,
  settingState,
} from "./domain/install-settings";
export { settingRows } from "./domain/install-settings-section";
export { type ManifestOutcome, parseManifest } from "./domain/manifest";
export type {
  AffectedRecords,
  Capability,
  Component,
  DataColumn,
  DataEntity,
  Manifest,
  ModuleRequirement,
  ModuleSetting,
  PlatformAction,
  RequiredField,
  SetupJob,
} from "./domain/manifest-types";
export {
  type Adoption,
  type Materialized,
  type MaterializedFile,
  type MaterializeInput,
  materialize,
} from "./domain/materialize";
export {
  demoPath,
  isPackOnly,
  moduleOf,
  PACK_MANIFEST,
  packDocument,
  workspacePathOf,
} from "./domain/pack-layout";
export {
  actionKey,
  PARITY_FILE,
  type ParityAction,
  type ParityComponent,
  type ParityRecord,
  parityRecordOf,
} from "./domain/parity-record";
export { platformPlanDocument } from "./domain/platform-document";
export {
  ActionNotAtParityError,
  InstallerCredentialRequiredError,
  ParityRecordMissingError,
  ParitySourceNotDevelopmentError,
  PlatformInstallOnDevelopmentError,
  PlatformWriteRefusedError,
} from "./domain/platform-errors";
export type {
  ActionDisposition,
  PlatformMode,
  PlatformPlan,
  PlatformPlannedAction,
} from "./domain/platform-plan";
export { PLATFORM_ACTIONS_SET_NAME } from "./domain/platform-writes";
export {
  type AvailableApp,
  type CapabilityReport,
  type CapabilityState,
  type ComponentCheck,
  type ComponentState,
  type InstalledComponent,
  olderThan,
  type PreflightReport,
  preflight,
} from "./domain/preflight";
export {
  type FieldCheck,
  type FieldState,
  fieldIssues,
  requiredFields,
} from "./domain/required-fields";
export { type RowFailure, type RowProblem, rowProblems } from "./domain/row-problems";
export { type PlannedSetupJob, setupJobs } from "./domain/setup-jobs";
export {
  type EntityReport,
  stagingRow,
  type Template,
  type TemplateReport,
  validateTemplates,
} from "./domain/templates";
export { type Carried, carried, leftoverProblem, type PreviousAdd } from "./domain/upgrade";
export type { ParityRecords, PlatformInstaller } from "./platform-ports";
export type {
  ActionCheck,
  AffectedCounter,
  DataTemplates,
  ImportSetWriter,
  ImportStatus,
  InstalledModule,
  InstallJournal,
  InstallSteps,
  InstanceSettings,
  PackMerge,
  PackSource,
  PackWorkspace,
  PlatformActions,
  RepeatedProperty,
  SchemaReader,
  SettingRow,
  StoreCatalog,
} from "./ports";
