// What the page reads from the console, as the types of the use cases it runs (ADR-0071,
// decision 3). Types only: nothing of the product is in the page's bundle.
import type {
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
} from "@snagentic/cli";

export type { InstallInput, OnboardInput, RunEvent, SettingsInput, TaskOutputs, WorkshopSaveInput };
// What this computer remembers for the person (ADR-0076).
export type Settings = SettingsOutput;
// What connecting an instance came to (`onboard`, ADR-0056): its steps, and where it stopped.
export type Onboarded = OnboardOutput;
export type Instance = InstanceListOutput["instances"][number];
// Every workspace of the person, with its instances and where each one is (`workspaces`).
export type Places = WorkspacesOutput;
export type Place = Places["workspaces"][number];
export type PlacedInstance = Place["instances"][number];
export type Pack = PackListOutput["packs"][number];
// A pack the workspace holds that is not valid, with what is wrong with it.
export type InvalidPack = PackListOutput["invalid"][number];
export type Status = StatusOutput;
// What is left to do after an install (ADR-0081).
export type Checklist = ChecklistOutput;
// An accelerator's client workshop (ADR-0091): what to show and ask, a client's answers, and the
// files they make.
export type WorkshopGuide = WorkshopOutput;
export type ClientWorkshop = ClientWorkshopOutput;
export type WorkshopFiles = WorkshopFilesOutput;
// A client's lists (ADR-0092): what a file would change, what their instance has, what was added.
export type MatchedLists = WorkshopImportOutput;
export type ComparedLists = WorkshopCompareOutput;
export type LoadedLists = WorkshopLoadOutput;
// A pack's or a module's sheet (ADR-0073), as blocks.
export type Sheet = SheetOutput;
export type SheetBlock = Sheet["blocks"][number];
export type SheetSpan = Extract<SheetBlock, { kind: "paragraph" }>["spans"][number];
// A flow a sheet draws (ADR-0074), as its steps and lines.
export type Diagram = Extract<SheetBlock, { kind: "diagram" }>;
// What a choice by process comes to, as the core worked it out (ADR-0084).
export type Choice = NonNullable<Status["choice"]>;
export type Module = Status["modules"][number];
export type Need = Status["needs"][number];
export type Unfinished = NonNullable<Status["unfinished"]>;
export type Plan = InstallOutput;
export type Progress = Extract<RunEvent, { type: "progress" }>;
export type Failure = Extract<RunEvent, { type: "error" }>;

// Each thing the page asks the console to run, and the output it reads back; and by its own name
// each command whose output the page shows as a table.
export interface Asked extends TaskOutputs {
  readonly instances: InstanceListOutput;
  readonly packs: PackListOutput;
  // The pack on the instance, with nothing selected.
  readonly board: Status;
  // The same with what the form holds so far: what it comes to and still needs.
  readonly choice: Status;
  readonly signIn: Record<string, unknown>;
  // The instance's metadata, fetched into the mirror.
  readonly pull: Record<string, unknown>;
  // What was fetched, brought into the workspace.
  readonly merge: Record<string, unknown>;
  readonly plan: Plan;
  readonly install: Plan;
  readonly sheet: Sheet;
  // The same, read beside a module's install.
  readonly how: Sheet;
  // A new instance, from nothing to a workspace that holds its configuration.
  readonly connect: Onboarded;
  readonly places: Places;
  readonly settings: Settings;
  readonly saveSettings: Settings;
  // The licences an install was told, kept in passing.
  readonly keepLicences: Settings;
  readonly checklist: Checklist;
  // The steps of the checklist a person ticked.
  readonly saveDone: Settings;
  // The workshop, with a client's answers when one is named.
  readonly workshop: WorkshopGuide;
  // The same, for the files made for an install: read beside the install's form.
  readonly madeFiles: WorkshopGuide;
  readonly saveWorkshop: ClientWorkshop;
  readonly finishWorkshop: WorkshopFiles;
  // A client's lists as an Excel file, and rows read from one, before and as they are taken.
  readonly exportLists: WorkshopExportOutput;
  readonly readLists: MatchedLists;
  readonly takeLists: MatchedLists;
  readonly compareLists: ComparedLists;
  readonly loadLists: LoadedLists;
  // Any command, from the form its options make.
  readonly task: Record<string, unknown>;
}

// What the page itself asks for, commands from a form being all one: `task`.
export type RunName = Exclude<keyof Asked, keyof TaskOutputs>;

// A task names its own.
export const USE_CASE: Readonly<Record<Exclude<RunName, "task">, string>> = {
  instances: "instance list",
  packs: "accelerator list",
  board: "accelerator status",
  choice: "accelerator status",
  signIn: "auth login",
  pull: "pull",
  merge: "integrate",
  plan: "accelerator install",
  install: "accelerator install",
  sheet: "accelerator describe",
  how: "accelerator describe",
  connect: "onboard",
  places: "workspaces",
  settings: "settings show",
  saveSettings: "settings save",
  keepLicences: "settings save",
  checklist: "accelerator checklist",
  saveDone: "settings save",
  workshop: "workshop show",
  madeFiles: "workshop show",
  saveWorkshop: "workshop save",
  finishWorkshop: "workshop finish",
  exportLists: "workshop export",
  readLists: "workshop import",
  takeLists: "workshop import",
  compareLists: "workshop compare",
  loadLists: "workshop load",
};

// A run's output as the output of the use case that was asked. The console checked it against
// that use case's schema before it sent it (executeUseCase), so the page does not check again.
export const outputOf = <K extends keyof Asked>(_asked: K, output: Record<string, unknown>) =>
  output as Asked[K];
