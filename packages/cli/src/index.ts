// Public API of @snagentic/cli.
export { type CliIo, type CliOptions, runCli } from "./cli/run-cli";
export type {
  ChecklistOutput,
  ClientWorkshopOutput,
  InstallInput,
  InstallOutput,
  InstanceListOutput,
  OnboardInput,
  OnboardOutput,
  PackListOutput,
  RunEvent,
  SettingsInput,
  SettingsOutput,
  SheetOutput,
  StatusInput,
  StatusOutput,
  TaskOutputs,
  WorkshopCompareOutput,
  WorkshopExportOutput,
  WorkshopFilesOutput,
  WorkshopImportOutput,
  WorkshopLoadOutput,
  WorkshopOutput,
  WorkshopSaveInput,
  WorkspacesOutput,
} from "./console/console-types";
export { createMcpServer } from "./mcp/create-mcp-server";
export { USE_CASES } from "./registry/registry";
export type { UseCase, UseCaseContext } from "./registry/use-case";
export { versionLine } from "./version-line";
