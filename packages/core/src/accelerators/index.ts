// Public API of the accelerators context (ADR-0026).

export { type AddQuery, type AddResult, addPack } from "./add/application/add-pack";
export { PackNotAddableError } from "./add/domain/errors";
export {
  type Adoption,
  type Materialized,
  type MaterializedFile,
  type MaterializeInput,
  materialize,
} from "./add/domain/materialize";
export {
  type Carried,
  carried,
  type DroppedFiles,
  droppedFiles,
  type PreviousAdd,
  withoutDelivery,
} from "./add/domain/upgrade";
export type {
  InstalledModule,
  PackMerge,
  PackWorkspace,
  RepeatedProperty,
  SourceCopy,
  SourceVersion,
} from "./add/ports";
export { type EntityLoad, type LoadResult, loadData } from "./data/application/load-data";
export { type DataQuery, type DataSource, validateData } from "./data/application/validate-data";
export {
  activeDomainNames,
  type DataDomain,
  domainEntity,
  domainRow,
  resolveDataDomain,
} from "./data/domain/data-domain";
export {
  DataDomainError,
  DataSourceRequiredError,
  LoadConfirmationRequiredError,
  TemplatesInvalidError,
  TrackedDataError,
} from "./data/domain/errors";
export { type RowFailure, type RowProblem, rowProblems } from "./data/domain/row-problems";
export {
  type EntityReport,
  stagingRow,
  type Template,
  type TemplateReport,
  validateTemplates,
} from "./data/domain/templates";
export type {
  DataTemplates,
  ImportSetWriter,
  ImportStatus,
  InstanceRecords,
} from "./data/ports";
export { describePack, type Sheet, type SheetQuery } from "./guide/application/describe-pack";
export {
  type ModuleStatus,
  type PackChoice,
  type PackStatus,
  packStatus,
  type StatusDependencies,
  type StatusNeed,
  type StatusQuery,
  type UnfinishedInstall,
} from "./guide/application/pack-status";
export {
  type ChecklistDependencies,
  type ChecklistQuery,
  type SetupChecklist,
  setupChecklist,
} from "./guide/application/setup-checklist";
export type { ChoiceRows } from "./guide/domain/choice-rows";
export type {
  SheetBlock,
  SheetSpan,
  WrittenBlock,
} from "./guide/domain/sheet";
export type { DiagramLine, DiagramStep, SheetDiagram } from "./guide/domain/sheet-diagram";
export type { SheetPart, SheetSection } from "./guide/domain/sheet-sections";
export type { SheetReader } from "./guide/ports";
export { readLayouts } from "./layouts/application/read-layouts";
export { readSections } from "./layouts/application/read-sections";
export {
  type EnsureFact,
  ensureEntryId,
  ensureFactsOf,
  ensureFilePath,
  ensureSource,
  type FactStatus,
  factStatus,
  isFormFieldFact,
  isListFact,
  type ListFact,
  type ListState,
  withoutDropped,
} from "./layouts/domain/ensure";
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
} from "./layouts/domain/ensure-form";
export {
  droppedElements,
  type FormSectionRecord,
  formRecordOf,
  formRecordPath,
  formRecordText,
} from "./layouts/domain/ensure-form-record";
export type { LayoutReader } from "./layouts/ports";
export { checkFields } from "./pack/application/check-fields";
export {
  checkPack,
  type InvalidPack,
  listPacks,
  manifestOf,
  type PackCheck,
  type PackQuery,
  type PackSummary,
  type PackSurvey,
  surveyPacks,
} from "./pack/application/check-pack";
export { mirrorSchema } from "./pack/application/mirror-schema";
export { packFindings } from "./pack/application/pack-gate";
export { type DeclaredJob, knownJobs, packJobs } from "./pack/application/pack-jobs";
export { dataOrder } from "./pack/domain/capability-graph";
export {
  type Choice,
  type ChoiceFacts,
  type Selection,
  selectCapabilities,
  type WaitingModule,
} from "./pack/domain/choice";
export {
  INVALID_PACK_HINT,
  InvalidPackError,
  ModuleNotFoundError,
  PackNotFoundError,
} from "./pack/domain/errors";
export type { PackLicence } from "./pack/domain/licences";
export { type ManifestOutcome, parseManifest } from "./pack/domain/manifest";
export type {
  AffectedRecords,
  Capability,
  Component,
  DataColumn,
  DataEntity,
  Manifest,
  ModuleRequirement,
  ModuleSetting,
  PackProcess,
  PlatformAction,
  RequiredField,
  SetupJob,
} from "./pack/domain/manifest-types";
export {
  demoPath,
  isPackOnly,
  moduleOf,
  PACK_MANIFEST,
  packDocument,
  workspacePathOf,
} from "./pack/domain/pack-layout";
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
} from "./pack/domain/preflight";
export { differsOnlyInSdk } from "./pack/domain/project-manifest";
export {
  type FieldCheck,
  type FieldState,
  fieldIssues,
  requiredFields,
} from "./pack/domain/required-fields";
export { sheetPath, summaryOf } from "./pack/domain/sheet-summary";
export type { PackSource, SchemaReader } from "./pack/ports";
export {
  type InstallPlanDependencies,
  type InstallQuery,
  planInstall,
} from "./plan/application/plan-install";
export { versionRehearsal } from "./plan/application/rehearse-version";
export {
  deliveredDetail,
  earlierSets,
  type OpenSet,
  type PackNaming,
  recordedSets,
} from "./plan/domain/earlier-sets";
export {
  InstallBlockedError,
  InstallPlanChangedError,
  RequiredModulesMissingError,
} from "./plan/domain/errors";
export { FIRST_PAGE_PARTS, type FirstPage, firstPage } from "./plan/domain/first-page";
export { installPlanDocument } from "./plan/domain/install-document";
export { PACES, type Pace, paceFor } from "./plan/domain/install-pace";
export {
  type ComponentAction,
  type InstallPlan,
  installPlanId,
  type PlannedComponent,
  type PlannedEntity,
  type PlannedField,
  type PlannedModule,
  plannedComponents,
} from "./plan/domain/install-plan";
export type {
  InstallApproval,
  InstallRecord,
  InstallStepRecord,
} from "./plan/domain/install-record";
export { installReportDocument } from "./plan/domain/install-report";
export {
  INSTALL_LIMITS,
  type InstallLimit,
  type InstallRequest,
  installRequestOf,
} from "./plan/domain/install-request";
export { type MetRequirement, modulesInstalledBy } from "./plan/domain/install-requirements";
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
} from "./plan/domain/install-settings";
export { settingRows } from "./plan/domain/install-settings-section";
export {
  estimateInstall,
  type HowFar,
  type InstallTime,
  installMeter,
} from "./plan/domain/install-time";
export {
  type BuiltRecord,
  type PlannedChanges,
  type PlannedDeletion,
  plannedChanges,
} from "./plan/domain/planned-changes";
export { type PlannedSetupJob, setupJobs } from "./plan/domain/setup-jobs";
export type {
  AffectedCounter,
  ExistingRecords,
  InstanceSettings,
  SettingRow,
  StoreCatalog,
  VersionFacts,
  VersionRehearsal,
} from "./plan/ports";
export { ensureLayouts } from "./run/application/ensure-layouts";
export { installPatiently, type Patience } from "./run/application/install-patiently";
export {
  type InstallPlace,
  type InstallProgress,
  type InstallResult,
  type InstallRunDependencies,
  installPack,
} from "./run/application/run-install";
export { type PushedCapture, uncapturedNames } from "./run/application/uncaptured";
export {
  InstallLimitsConfirmedError,
  InstallResumeChangedError,
  InstallResumeUnknownError,
  InstallSyncConfirmedError,
} from "./run/domain/errors";
export { installApproval } from "./run/domain/install-approval";
export {
  InstallStopError,
  planStop,
  STOP_KINDS,
  type StopAdvice,
  type StopKind,
  stopAdvice,
} from "./run/domain/install-stop";
export type { SavedRecord } from "./run/domain/saved-since";
export type { ActionCheck, InstallJournal, InstallSteps, PlatformActions } from "./run/ports";
export * from "./workshop/index";
