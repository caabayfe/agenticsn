import { holdsValue, type PlannedSetting } from "../domain/install-settings";
import type { InstanceSettings } from "../ports";

// What a setting would hold (ADR-0064, ADR-0067): the sys_ids of the records its name finds, or
// the plain value itself, which needs no lookup. Empty when it names nothing.
export async function namedValues(
  reader: InstanceSettings,
  setting: PlannedSetting,
  signal: AbortSignal,
): Promise<readonly string[]> {
  if (setting.record === null) return [];
  if (holdsValue(setting) || setting.table === undefined || setting.by === undefined) {
    return [setting.record];
  }
  return reader.find(setting.table, setting.by, setting.record, signal);
}
