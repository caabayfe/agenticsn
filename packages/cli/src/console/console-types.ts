// What the console's page reads, as types (ADR-0071, decision 3). The page imports these and
// nothing else of the product, so a use case whose schema changes fails the page's type check.
import type { z } from "zod";
import type { acceleratorChecklist } from "../registry/accelerator-checklist";
import type { acceleratorDescribe } from "../registry/accelerator-describe";
import type { acceleratorInstall } from "../registry/accelerator-install";
import type { acceleratorList } from "../registry/accelerator-list";
import type { acceleratorStatus } from "../registry/accelerator-status";
import type { doctor } from "../registry/doctor";
import type { find } from "../registry/find";
import type { instanceList } from "../registry/instance-list";
import type { onboard } from "../registry/onboard";
import type { pluginsList } from "../registry/plugins-list";
import type { settingsSave } from "../registry/settings-save";
import type { settingsShow } from "../registry/settings-show";
import type { updateSetsExport } from "../registry/update-sets-export";
import type { updateSetsList } from "../registry/update-sets-list";
import type { updateSetsShow } from "../registry/update-sets-show";
import type { workshopCompare } from "../registry/workshop-compare";
import type { workshopExport } from "../registry/workshop-export";
import type { workshopFinish } from "../registry/workshop-finish";
import type { workshopImport } from "../registry/workshop-import";
import type { workshopLoad } from "../registry/workshop-load";
import type { workshopSave } from "../registry/workshop-save";
import type { workshopShow } from "../registry/workshop-show";
import type { workspaces } from "../registry/workspaces";

export type { RunEvent } from "./runs";

export type ChecklistOutput = z.output<typeof acceleratorChecklist.output>;
export type InstallInput = z.input<typeof acceleratorInstall.input>;
export type InstallOutput = z.output<typeof acceleratorInstall.output>;
export type PackListOutput = z.output<typeof acceleratorList.output>;
export type SheetOutput = z.output<typeof acceleratorDescribe.output>;
export type StatusInput = z.input<typeof acceleratorStatus.input>;
export type StatusOutput = z.output<typeof acceleratorStatus.output>;
export type InstanceListOutput = z.output<typeof instanceList.output>;
export type OnboardInput = z.input<typeof onboard.input>;
export type OnboardOutput = z.output<typeof onboard.output>;
export type SettingsInput = z.input<typeof settingsSave.input>;
export type SettingsOutput = z.output<typeof settingsShow.output>;
export type WorkshopOutput = z.output<typeof workshopShow.output>;
export type WorkshopSaveInput = z.input<typeof workshopSave.input>;
export type ClientWorkshopOutput = z.output<typeof workshopSave.output>;
export type WorkshopFilesOutput = z.output<typeof workshopFinish.output>;
export type WorkshopExportOutput = z.output<typeof workshopExport.output>;
export type WorkshopImportOutput = z.output<typeof workshopImport.output>;
export type WorkshopCompareOutput = z.output<typeof workshopCompare.output>;
export type WorkshopLoadOutput = z.output<typeof workshopLoad.output>;
export type WorkspacesOutput = z.output<typeof workspaces.output>;

// The commands the page shows as a table, by name; any other is shown as the terminal prints it.
export interface TaskOutputs {
  readonly "update-sets list": z.output<typeof updateSetsList.output>;
  readonly "update-sets show": z.output<typeof updateSetsShow.output>;
  readonly "update-sets export": z.output<typeof updateSetsExport.output>;
  readonly "plugins list": z.output<typeof pluginsList.output>;
  readonly find: z.output<typeof find.output>;
  readonly doctor: z.output<typeof doctor.output>;
}
