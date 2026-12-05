import { TableName } from "../../kernel/table-name";
import { GLOBAL } from "../domain/batch";
import type { InstanceSession } from "./push-steps";
import { withPreferences } from "./switched-preferences";

// Settings a development instance needs and no update set may carry to test or production, such
// as ATF test execution (ADR-0047): written in an update set of their own, set to "ignore" once
// they are, with the user's current application and update set put back.

export const DEVELOPMENT_SETTINGS_SET = "snagentic: ATF test execution (development only)";
// The demo modules' settings that --demo turns on (ADR-0049).
export const DEMO_SETTINGS_SET = "snagentic: demo settings (development only)";
// What an install's platform actions change on an instance (ADR-0066).
export const PLATFORM_ACTIONS_SET = "snagentic: platform actions (never promote)";

const DESCRIPTIONS: Readonly<Record<string, string>> = {
  [DEVELOPMENT_SETTINGS_SET]:
    "Development-only settings snagentic turned on (ADR-0047). Set to ignore: never promote it.",
  [DEMO_SETTINGS_SET]:
    "Demo modules snagentic turned on with --demo (ADR-0049). Set to ignore: never promote it.",
  [PLATFORM_ACTIONS_SET]:
    "Platform actions snagentic performed on this instance (ADR-0066). Set to ignore: never promote it; every instance performs its own.",
};

export interface AppliedSettings {
  // The properties set, and those the instance does not have (their plugin is not active).
  readonly changed: readonly string[];
  readonly missing: readonly string[];
}

async function propertiesOf(session: InstanceSession, names: readonly string[]) {
  return session.reader.query(
    {
      table: TableName.parse("sys_properties"),
      query: `nameIN${names.join(",")}`,
      fields: ["sys_id", "name", "value"],
      limit: names.length,
    },
    session.signal,
  );
}

// Runs `write` with an update set of its own, named `name`, as the user's current one, in global;
// the set is set to ignore afterwards, whatever happens, and the user's preferences put back.
export async function writeApart(
  session: InstanceSession,
  username: string,
  name: string,
  write: () => Promise<void>,
): Promise<void> {
  let setId = "";
  await withPreferences(
    session,
    username,
    async (prefer) => {
      const set = await session.writer.insert(
        "sys_update_set",
        {
          name,
          application: GLOBAL,
          state: "in progress",
          description: DESCRIPTIONS[name] ?? "",
        },
        session.signal,
      );
      setId = set["sys_id"] ?? "";
      await prefer("apps.current_app", GLOBAL);
      await prefer("sys_update_set", setId);
      await write();
    },
    // Never promoted: set to ignore once written, or once the write failed.
    async (cleanup) => {
      if (setId === "") return;
      await cleanup.writer.update("sys_update_set", setId, { state: "ignore" }, cleanup.signal);
    },
  );
}

export async function applyDevelopmentSettings(
  session: InstanceSession,
  username: string,
  values: Readonly<Record<string, string>>,
  set: string = DEVELOPMENT_SETTINGS_SET,
): Promise<AppliedSettings> {
  const names = Object.keys(values).sort();
  const rows = await propertiesOf(session, names);
  const found = new Set(rows.map((row) => row["name"] ?? ""));
  const off = rows.filter((row) => row["value"] !== values[row["name"] ?? ""]);
  const missing = names.filter((name) => !found.has(name));
  if (off.length > 0) {
    await writeApart(session, username, set, async () => {
      for (const row of off) {
        const value = values[row["name"] ?? ""] ?? "";
        await session.writer.update(
          "sys_properties",
          row["sys_id"] ?? "",
          { value },
          session.signal,
        );
      }
    });
  }
  return { changed: off.map((row) => row["name"] ?? "").sort(), missing };
}
