import { namedValues } from "../../plan/application/setting-lookup";
import type { InstallPlan } from "../../plan/domain/install-plan";
import type { InstallRecord } from "../../plan/domain/install-record";
import { modulesBefore } from "../../plan/domain/install-requirements";
import {
  decideSetting,
  type PlannedSetting,
  settingLine,
} from "../../plan/domain/install-settings";
import type { InstanceSettings } from "../../plan/ports";
import { type InstallRunDependencies, step, upgradeLabel } from "./install-step";

// The ServiceNow settings the modules name, set after the data loads, since the records they
// name are often data (ADR-0064). Development instances only; each write goes into the update
// set its module was delivered in, so it is promoted with the module.

const NAME = "set the ServiceNow settings";

// The label of the update set the module went into in this run: the modules already installed
// before the install share the upgrade's.
function labelOf(plan: InstallPlan, record: InstallRecord, module: string): string {
  if (modulesBefore(record.steps)?.includes(module) === true) return upgradeLabel(plan);
  return plan.modules.find((m) => m.id === module)?.label ?? module;
}

async function setOne(
  deps: InstallRunDependencies,
  reader: InstanceSettings,
  target: { readonly setting: PlannedSetting; readonly label: string },
  signal: AbortSignal,
): Promise<string> {
  const { setting, label } = target;
  const row = await reader.property(setting.property, signal);
  const found = row === null ? [] : await namedValues(reader, setting, signal);
  const outcome = decideSetting(setting, row?.value ?? null, found);
  if (outcome.kind === "set" && row !== null) {
    await deps.steps.writeSetting({ label, property: row, value: outcome.sysId }, signal);
    const after = await reader.property(setting.property, signal);
    if (after?.value !== outcome.sysId) {
      throw new Error(`${setting.property}: the instance does not hold the value written`);
    }
  }
  return settingLine(setting, outcome);
}

export async function setSettings(
  deps: InstallRunDependencies,
  plan: InstallPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<void> {
  // The settings of the modules this run kept: a module left out for a refused component is not
  // there to be set up.
  const kept = new Set(plan.modules.map((m) => m.id));
  const settings = (plan.settings ?? []).filter((s) => kept.has(s.module));
  if (plan.instance.kind !== "development" || settings.length === 0) return;
  if (record.current.steps.some((s) => s.step === NAME && s.outcome !== "stopped")) return;
  await step(deps, record, NAME, async () => {
    const reader = deps.settings;
    if (reader === undefined) throw new Error("the install cannot read the instance's settings");
    const lines: string[] = [];
    for (const setting of settings) {
      const label = labelOf(plan, record.current, setting.module);
      lines.push(await setOne(deps, reader, { setting, label }, signal));
    }
    return { outcome: "done", detail: lines.join("; ") };
  });
}
