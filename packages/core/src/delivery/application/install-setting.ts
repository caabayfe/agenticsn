import { TableName } from "../../kernel/table-name";
import { GLOBAL } from "../domain/batch";
import { type InstanceSession, openBatch, openChild } from "./push-steps";
import { withPreferences } from "./switched-preferences";

type InstanceReader = InstanceSession["reader"];

// The ServiceNow settings an accelerator install sets (ADR-0064): a system property that names
// one record, read live, and written in the update set of the module that names it.

export interface InstallSettingRow {
  readonly sysId: string;
  readonly value: string;
  readonly scope: { readonly name: string; readonly id: string };
}

async function rows(
  reader: InstanceReader,
  table: string,
  query: string,
  fields: readonly string[],
  limit: number,
  signal: AbortSignal,
) {
  return reader.query({ table: TableName.parse(table), query, fields, limit }, signal);
}

// Reads a property by its name (unique and indexed), and its scope by sys_id; finds a record by
// its business key, asking for two at most: enough to tell one from several.
export function installSettings(reader: InstanceReader) {
  return {
    async property(name: string, signal: AbortSignal): Promise<InstallSettingRow | null> {
      const [row] = await rows(
        reader,
        "sys_properties",
        `name=${name}`,
        ["sys_id", "value", "sys_scope"],
        1,
        signal,
      );
      if (row === undefined) return null;
      const id = row["sys_scope"] || GLOBAL;
      const [scope] =
        id === GLOBAL ? [] : await rows(reader, "sys_scope", `sys_id=${id}`, ["scope"], 1, signal);
      return {
        sysId: row["sys_id"] ?? "",
        value: row["value"] ?? "",
        scope: { name: scope?.["scope"] || GLOBAL, id },
      };
    },
    async find(table: string, by: string, value: string, signal: AbortSignal) {
      const found = await rows(reader, table, `${by}=${value}`, ["sys_id"], 2, signal);
      return found.map((row) => row["sys_id"] ?? "");
    },
  };
}

// Writes the setting in the label's update sets, as push would have captured it: the batch for a
// global property, the batch's child for its scope otherwise. The preferences switched are put
// back.
export async function writeInstallSetting(
  session: InstanceSession,
  username: string,
  target: {
    readonly label: string;
    readonly property: InstallSettingRow;
    readonly value: string;
  },
): Promise<void> {
  const { label, property, value } = target;
  await withPreferences(session, username, async (prefer) => {
    await prefer("apps.current_app", GLOBAL);
    const batch = await openBatch(session, label);
    if (property.scope.id === GLOBAL) {
      await prefer("sys_update_set", batch.sysId);
    } else {
      await prefer("apps.current_app", property.scope.id);
      const child = await openChild(session, label, property.scope, batch.sysId);
      // A scoped write switches the user's global update set too: it is taken to be put back.
      await prefer("sys_update_set", batch.sysId);
      await prefer(`updateSetForScope${property.scope.id}`, child.sysId);
    }
    await session.writer.update("sys_properties", property.sysId, { value }, session.signal);
  });
}

// The install's writeSetting step on one connection, writing as `username`.
export const installSettingWriter =
  (connection: Omit<InstanceSession, "signal">, username: string) =>
  (target: Parameters<typeof writeInstallSetting>[2], signal: AbortSignal) =>
    writeInstallSetting({ ...connection, signal }, username, target);
