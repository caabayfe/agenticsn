import type { Template } from "../../data/domain/templates";
import type { ModuleSetting } from "../../pack/domain/manifest-types";

// The ServiceNow settings an install sets (ADR-0064): each names one record, found by its
// business key, from the client's settings.csv or the module's default. Pure.

export const SETTINGS_FILE = "settings.csv";

// The setting as the plan or the install found it on the instance.
export type SettingState = "empty" | "shipped" | "own" | "missing";
// As the plan reports it: "named" is a value of the instance's own that already names the
// record the module's default names, or already is the plain value asked for, so the install has
// nothing to set.
export type PlannedState = SettingState | "named";

export interface PlannedSetting extends ModuleSetting {
  readonly module: string;
  // The `by` value of the record it names; null when neither the client nor the module names one.
  readonly record: string | null;
  readonly source: "client" | "default" | "none";
  // What the plan read on the instance; absent when it was not read.
  readonly current?: PlannedState;
}

type Module = { readonly id: string; readonly settings?: readonly ModuleSetting[] };

// The client's rows, by property, and what is wrong with them.
function clientRows(template: Template | null, known: ReadonlySet<string>) {
  const rows = new Map<string, string>();
  const problems: string[] = [];
  if (template === null) return { rows, problems };
  const property = template.columns.indexOf("property");
  const value = template.columns.indexOf("value");
  if (property < 0 || value < 0) {
    return { rows, problems: [`${SETTINGS_FILE}: needs the columns property and value`] };
  }
  template.rows.forEach((row, i) => {
    const name = (row[property] ?? "").trim();
    const record = (row[value] ?? "").trim();
    const label = `${SETTINGS_FILE} row ${i + 1} (${name})`;
    if (!known.has(name)) problems.push(`${label}: no installed module names this setting`);
    else if (rows.has(name)) problems.push(`${label}: the setting is named again`);
    else if (record === "") problems.push(`${label}: needs value, the record to name`);
    // An encoded query cannot hold a caret: the record would be looked up by something else.
    else if (record.includes("^")) problems.push(`${label}: value cannot hold ^`);
    else rows.set(name, record);
  });
  return { rows, problems };
}

// The settings of the modules the plan installs, in their order, each with the record it names.
// A module's own property is there only when the client's data names it: otherwise the module's
// source, or the instance's own value, already says it (ADR-0085).
export function chooseSettings(
  modules: readonly Module[],
  template: Template | null,
): { readonly settings: readonly PlannedSetting[]; readonly problems: readonly string[] } {
  const declared = modules.flatMap((m) => (m.settings ?? []).map((s) => ({ ...s, module: m.id })));
  const { rows, problems } = clientRows(template, new Set(declared.map((s) => s.property)));
  const asked = declared.filter((s) => s.own !== true || rows.has(s.property));
  const settings = asked.map((s): PlannedSetting => {
    const client = rows.get(s.property);
    if (client !== undefined) return { ...s, record: client, source: "client" };
    if (s.default !== undefined) return { ...s, record: s.default, source: "default" };
    return { ...s, record: null, source: "none" };
  });
  return { settings, problems };
}

// The setting's value as the instance holds it, in the keep rule's terms.
export function settingState(setting: PlannedSetting, value: string | null): SettingState {
  if (value === null) return "missing";
  if (value.trim() === "") return "empty";
  return setting.shipped.includes(value.trim()) ? "shipped" : "own";
}

// The setting as the plan reports it: a value of the instance's own that is the one record the
// setting names is "named", as the install will find it ("already names").
export function plannedState(
  setting: PlannedSetting,
  value: string | null,
  found: readonly string[],
): PlannedState {
  const state = settingState(setting, value);
  if (state !== "own") return state;
  // A plain value needs no lookup, so the plan knows it is there whoever asked for it.
  if (holdsValue(setting)) return setting.record === value?.trim() ? "named" : state;
  const same = found.length === 1 && found[0] === value?.trim();
  return setting.source !== "client" && same ? "named" : state;
}

// Whether the plan needs the record the setting names to say what the install will do.
export const needsRecord = (setting: PlannedSetting, value: string | null): boolean =>
  setting.record !== null && setting.source !== "client" && settingState(setting, value) === "own";

// What the install does with one setting, once it has read the instance (ADR-0064, item 3).
export type SettingOutcome =
  | { readonly kind: "set"; readonly sysId: string }
  | { readonly kind: "already" }
  | { readonly kind: "kept" }
  | { readonly kind: "unnamed" }
  | { readonly kind: "missing" }
  | { readonly kind: "not found" }
  | { readonly kind: "ambiguous"; readonly count: number };

// The keep rule: a setting is written while it is empty or holds what ServiceNow ships, or when
// the client's data names its record; a value the instance chose is kept.
export function decideSetting(
  setting: PlannedSetting,
  value: string | null,
  found: readonly string[],
): SettingOutcome {
  const state = settingState(setting, value);
  if (state === "missing") return { kind: "missing" };
  if (setting.record === null) return { kind: "unnamed" };
  if (state === "own" && setting.source !== "client") {
    return found.length === 1 && found[0] === value?.trim()
      ? { kind: "already" }
      : { kind: "kept" };
  }
  if (found.length === 0) return { kind: "not found" };
  if (found.length > 1) return { kind: "ambiguous", count: found.length };
  const [sysId = ""] = found;
  return sysId === value?.trim() ? { kind: "already" } : { kind: "set", sysId };
}

// A setting that holds a plain value, not a record's sys_id (ADR-0067).
export const holdsValue = (s: { readonly table?: string; readonly by?: string }): boolean =>
  s.table === undefined || s.by === undefined;

const named = (s: PlannedSetting) =>
  holdsValue(s) ? `"${s.record ?? ""}"` : `the ${s.table} ${s.by} "${s.record ?? ""}"`;

// Whether the plan, from what it read, expected the install to write the setting; undefined when
// it read nothing.
function plannedWrite(s: PlannedSetting): boolean | undefined {
  if (s.current === undefined) return undefined;
  // The module's own step brings the property, so a first install finds it there (ADR-0085).
  if (s.current === "missing") return s.own === true;
  if (s.current === "empty" || s.current === "shipped") return s.record !== null;
  return s.current === "own" && s.source === "client";
}

// When the install found another value than the plan read, the line says so: between the two, a
// module's step can put ServiceNow's version of the property back (ADR-0061), so plan and report
// would otherwise disagree with no reason given (#361).
function sincePlan(setting: PlannedSetting, outcome: SettingOutcome): string {
  const expected = plannedWrite(setting);
  const wrote = outcome.kind === "set";
  if (expected === undefined || expected === wrote) return "";
  if (outcome.kind !== "set" && outcome.kind !== "already" && outcome.kind !== "kept") return "";
  const read =
    setting.current === "named"
      ? `it as already ${holdsValue(setting) ? "holding" : "naming"} it`
      : setting.current === "own"
        ? "the instance's own value"
        : `it ${setting.current === "empty" ? "empty" : "as ServiceNow ships it"}`;
  const why = wrote ? ", as when a module puts ServiceNow's version back" : "";
  return ` (the plan read ${read}: the value changed after the plan${why})`;
}

// One line of the report per setting, naming the record by its business key, never its sys_id.
export function settingLine(setting: PlannedSetting, outcome: SettingOutcome): string {
  return outcomeLine(setting, outcome) + sincePlan(setting, outcome);
}

function outcomeLine(setting: PlannedSetting, outcome: SettingOutcome): string {
  const p = setting.property;
  switch (outcome.kind) {
    case "set":
      return `${p}: set to ${named(setting)}`;
    case "already":
      return `${p}: already ${holdsValue(setting) ? "holds" : "names"} ${named(setting)}`;
    case "kept":
      return `${p}: kept the instance's own value (name a record in ${SETTINGS_FILE} to replace it)`;
    case "unnamed":
      return `warning: ${p}: no record named (add it to ${SETTINGS_FILE}): ${setting.note}`;
    case "missing":
      return `warning: ${p}: the instance has no such property, so it was not set`;
    case "not found":
      return `warning: ${p}: no record is ${named(setting)}, so it was not set`;
    case "ambiguous":
      return `warning: ${p}: ${outcome.count} records are ${named(setting)}, so it was not set`;
  }
}
