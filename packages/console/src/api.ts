// What the page reads from the console, as the types of the use cases it runs (ADR-0071,
// decision 3). Types only: nothing of the product is in the page's bundle.
import type {
  InstallInput,
  InstallOutput,
  InstanceListOutput,
  OnboardInput,
  OnboardOutput,
  PackListOutput,
  RunEvent,
  SheetOutput,
  StatusOutput,
  WorkspacesOutput,
} from "@snagentic/cli";

export type { InstallInput, OnboardInput, RunEvent };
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
// A pack's or a module's sheet (ADR-0073), as blocks.
export type Sheet = SheetOutput;
export type SheetBlock = Sheet["blocks"][number];
export type SheetSpan = Extract<SheetBlock, { kind: "paragraph" }>["spans"][number];
// A flow a sheet draws (ADR-0074), as its steps and lines.
export type Diagram = Extract<SheetBlock, { kind: "diagram" }>;
export type Module = Status["modules"][number];
export type Need = Status["needs"][number];
export type Unfinished = NonNullable<Status["unfinished"]>;
export type Plan = InstallOutput;
export type Progress = Extract<RunEvent, { type: "progress" }>;
export type Failure = Extract<RunEvent, { type: "error" }>;

// Each thing the page asks the console to run, and the output it reads back.
export interface Asked {
  readonly instances: InstanceListOutput;
  readonly packs: PackListOutput;
  // The pack on the instance, with nothing selected.
  readonly board: Status;
  // The same for the ticked modules: what their install still needs.
  readonly needs: Status;
  readonly signIn: Record<string, unknown>;
  // The instance's metadata, fetched into the mirror.
  readonly pull: Record<string, unknown>;
  readonly plan: Plan;
  readonly install: Plan;
  readonly sheet: Sheet;
  // The same, read beside a module's install.
  readonly how: Sheet;
  // A new instance, from nothing to a workspace that holds its configuration.
  readonly connect: Onboarded;
  readonly places: Places;
}

export const USE_CASE: Readonly<Record<keyof Asked, string>> = {
  instances: "instance list",
  packs: "accelerator list",
  board: "accelerator status",
  needs: "accelerator status",
  signIn: "auth login",
  pull: "pull",
  plan: "accelerator install",
  install: "accelerator install",
  sheet: "accelerator describe",
  how: "accelerator describe",
  connect: "onboard",
  places: "workspaces",
};

// A run's output as the output of the use case that was asked. The console checked it against
// that use case's schema before it sent it (executeUseCase), so the page does not check again.
export const outputOf = <K extends keyof Asked>(_asked: K, output: Record<string, unknown>) =>
  output as Asked[K];
