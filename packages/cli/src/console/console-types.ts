// What the console's page reads, as types (ADR-0071, decision 3). The page imports these and
// nothing else of the product, so a use case whose schema changes fails the page's type check.
import type { z } from "zod";
import type { acceleratorDescribe } from "../registry/accelerator-describe";
import type { acceleratorInstall } from "../registry/accelerator-install";
import type { acceleratorList } from "../registry/accelerator-list";
import type { acceleratorStatus } from "../registry/accelerator-status";
import type { instanceList } from "../registry/instance-list";
import type { onboard } from "../registry/onboard";
import type { settingsSave } from "../registry/settings-save";
import type { settingsShow } from "../registry/settings-show";
import type { workspaces } from "../registry/workspaces";

export type { RunEvent } from "./runs";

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
export type WorkspacesOutput = z.output<typeof workspaces.output>;
