import { table } from "./install-document-sections";
import type { InstallPlan } from "./install-plan";
import {
  holdsValue,
  type PlannedSetting,
  type PlannedState,
  SETTINGS_FILE,
} from "./install-settings";

// The plan's account of the ServiceNow settings the install sets (ADR-0064). Pure.

const CURRENT: Readonly<Record<PlannedState, string>> = {
  empty: "empty: set",
  named: "already names it: nothing to set",
  shipped: "ServiceNow's shipped value: set",
  own: "the instance's own value: kept",
  missing: "**no such property**: not set",
};

const SOURCE: Readonly<Record<PlannedSetting["source"], string>> = {
  client: `the client's ${SETTINGS_FILE}`,
  default: "the module's default",
  none: "nothing",
};

function names(s: PlannedSetting): string {
  if (s.record === null) return `nothing: name it in ${SETTINGS_FILE}`;
  return holdsValue(s) ? `the value "${s.record}"` : `${s.table} ${s.by} "${s.record}"`;
}

// What the install will do with the setting, as the plan read it.
function onInstance(s: PlannedSetting): string {
  if (s.current === undefined) return "not read";
  if (s.current === "own" && s.source === "client") return "the instance's own value: replaced";
  if (s.current === "missing" && s.own === true) return "not there yet, the module ships it: set";
  // A plain value is held, a record is named (ADR-0067), as the report says.
  if (s.current === "named" && holdsValue(s)) return "already holds it: nothing to set";
  return CURRENT[s.current];
}

// Each setting as the plan and the text output show it: the record it names, from where, and
// what the install will do with the value the instance holds.
export function settingRows(plan: Pick<InstallPlan, "settings">) {
  return (plan.settings ?? []).map((s) => ({
    property: s.property,
    module: s.module,
    names: names(s),
    from: SOURCE[s.source],
    onInstance: onInstance(s),
  }));
}

export function settingsSummary(plan: InstallPlan): string[] {
  const count = plan.settings?.length ?? 0;
  return count === 0
    ? []
    : [
        `- **ServiceNow settings:** ${count} set after the data, in the modules' own update sets, listed at the end of section 2`,
      ];
}

export function settingsSection(plan: InstallPlan): string[] {
  const settings = plan.settings ?? [];
  if (settings.length === 0) return [];
  return [
    "",
    `**ServiceNow settings the modules name** (ADR-0064). After the data loads, the install sets each to the record it names or the value given, inside its module's update set, so it is promoted with the module. A value the instance chose is kept unless the client's \`${SETTINGS_FILE}\` names a record. On a test or production instance that is not a clone of this one, the record may have another sys_id: check each setting after promotion.`,
    "",
    ...table(
      ["Setting", "Module", "Names", "From", "On the instance"],
      settingRows(plan).map((s) => [`\`${s.property}\``, s.module, s.names, s.from, s.onInstance]),
    ),
  ];
}
