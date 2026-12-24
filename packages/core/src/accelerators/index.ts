// Public API of the accelerators context (ADR-0026).

export { type AddQuery, type AddResult, addPack } from "./application/add-pack";
export { checkFields } from "./application/check-fields";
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
} from "./application/check-pack";
export { describePack, type Sheet, type SheetQuery } from "./application/describe-pack";
export { ensureLayouts, readLayouts } from "./application/ensure-layouts";
export { installPatiently, type Patience } from "./application/install-patiently";
export { type EntityLoad, type LoadResult, loadData } from "./application/load-data";
export { mirrorSchema } from "./application/mirror-schema";
export { packFindings } from "./application/pack-gate";
export { type DeclaredJob, knownJobs, packJobs } from "./application/pack-jobs";
export {
  type ModuleStatus,
  type PackLicence,
  type PackStatus,
  packStatus,
  type StatusDependencies,
  type StatusNeed,
  type StatusQuery,
  type UnfinishedInstall,
} from "./application/pack-status";
export {
  type InstallPlanDependencies,
  type InstallQuery,
  planInstall,
} from "./application/plan-install";
export { readSections } from "./application/read-sections";
export {
  type InstallPlace,
  type InstallProgress,
  type InstallResult,
  type InstallRunDependencies,
  installPack,
} from "./application/run-install";
export {
  type ChecklistDependencies,
  type ChecklistQuery,
  type SetupChecklist,
  setupChecklist,
} from "./application/setup-checklist";
export { type PushedCapture, uncapturedNames } from "./application/uncaptured";
export { type DataQuery, type DataSource, validateData } from "./application/validate-data";
export { dataOrder, type Selection, selectCapabilities } from "./domain/capability-graph";
export {
  activeDomainNames,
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
  INVALID_PACK_HINT,
  InstallBlockedError,
  InstallPlanChangedError,
  InstallResumeChangedError,
  InstallResumeUnknownError,
  InstallSyncConfirmedError,
  InvalidPackError,
  LoadConfirmationRequiredError,
  ModuleNotFoundError,
  PackNotAddableError,
  PackNotFoundError,
  RequiredModulesMissingError,
  TemplatesInvalidError,
  TrackedDataError,
} from "./domain/errors";
export { installApproval } from "./domain/install-approval";
export { installPlanDocument, installReportDocument } from "./domain/install-document";
export { PACES, type Pace, paceFor } from "./domain/install-pace";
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
export { type InstallRequest, installRequestOf } from "./domain/install-request";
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
export {
  InstallStopError,
  planStop,
  STOP_KINDS,
  type StopAdvice,
  type StopKind,
  stopAdvice,
} from "./domain/install-stop";
export {
  estimateInstall,
  type HowFar,
  type InstallTime,
  installMeter,
} from "./domain/install-time";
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
  PackProcess,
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
export { differsOnlyInSdk } from "./domain/project-manifest";
export {
  type FieldCheck,
  type FieldState,
  fieldIssues,
  requiredFields,
} from "./domain/required-fields";
export { type RowFailure, type RowProblem, rowProblems } from "./domain/row-problems";
export { type PlannedSetupJob, setupJobs } from "./domain/setup-jobs";
export {
  type SheetBlock,
  type SheetSpan,
  sheetPath,
  summaryOf,
  type WrittenBlock,
} from "./domain/sheet";
export type { DiagramLine, DiagramStep, SheetDiagram } from "./domain/sheet-diagram";
export type { SheetPart, SheetSection } from "./domain/sheet-sections";
export {
  type EntityReport,
  stagingRow,
  type Template,
  type TemplateReport,
  validateTemplates,
} from "./domain/templates";
export { type Carried, carried, leftoverProblem, type PreviousAdd } from "./domain/upgrade";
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
  SheetReader,
  StoreCatalog,
} from "./ports";
