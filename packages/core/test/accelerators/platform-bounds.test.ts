import { describe, expect, it } from "bun:test";
import {
  boundedPlatformApi,
  boundedPlatformWriter,
  PLATFORM_ACTIONS_SET,
  PLATFORM_ACTIONS_SET_NAME,
} from "@snagentic/core";

// On test and production, the installer connection sends only the bounded writes of ADR-0066
// decisions 6 and 7; anything else is refused before it is sent.
function recording() {
  const sent: string[] = [];
  const writer = boundedPlatformWriter({
    insert: async (table, values) => {
      sent.push(`insert ${table} ${JSON.stringify(values)}`);
      return { sys_id: "s1" };
    },
    update: async (table, sysId, values) => {
      sent.push(`update ${table} ${sysId} ${JSON.stringify(values)}`);
      return {};
    },
  });
  const api = boundedPlatformApi({
    callApi: async (method, path) => {
      sent.push(`${method} ${path}`);
      return {};
    },
  });
  return { sent, writer, api };
}

const signal = new AbortController().signal;
const ID = "0123456789abcdef0123456789abcdef";

describe("writes on test and production (ADR-0066 d6, d7)", () => {
  it("names the same update set as the platform actions' own", () => {
    expect(PLATFORM_ACTIONS_SET_NAME).toBe(PLATFORM_ACTIONS_SET);
  });

  it("sends the actions' own update set, the installer's preferences and a job's run-once fields", async () => {
    const { sent, writer } = recording();
    await writer.insert(
      "sys_update_set",
      { name: PLATFORM_ACTIONS_SET, application: "global", state: "in progress", description: "x" },
      signal,
    );
    await writer.update("sys_update_set", "s1", { state: "ignore" }, signal);
    await writer.insert(
      "sys_user_preference",
      { user: "u", name: "sys_update_set", value: "s1" },
      signal,
    );
    await writer.update("sys_user_preference", "p1", { value: "old" }, signal);
    await writer.update(
      "sysauto_script",
      "j1",
      { run_type: "once", run_as: "u", run_start: "t", active: "true" },
      signal,
    );
    expect(sent).toHaveLength(5);
  });

  it.each([
    ["metadata", "insert", "sys_script", { name: "x" }],
    ["a record", "insert", "incident", { short_description: "x" }],
    ["another update set", "insert", "sys_update_set", { name: "my fix", state: "in progress" }],
    ["completing an update set", "update", "sys_update_set", { state: "complete" }],
    ["a job's script", "update", "sysauto_script", { script: "gs.info(1)" }],
    ["a property", "update", "sys_properties", { value: "true" }],
    [
      "another preference",
      "insert",
      "sys_user_preference",
      { user: "u", name: "glide.ui.x", value: "1" },
    ],
  ] as const)("refuses %s", async (_what, operation, table, values) => {
    const { sent, writer } = recording();
    const write =
      operation === "insert"
        ? writer.insert(table, values, signal)
        : writer.update(table, "s1", values, signal);
    await expect(write).rejects.toMatchObject({ code: "platform-write-refused" });
    expect(sent).toEqual([]);
  });

  it("calls only the two Now Assist routes ADR-0066 names, not even a GET elsewhere", async () => {
    const { sent, api } = recording();
    await api.callApi(
      "POST",
      "/api/sn_nowassist_admin/now_assist_admin_console_api/util",
      "x",
      signal,
    );
    await api.callApi(
      "PUT",
      `/api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant/${ID}`,
      "x",
      signal,
    );
    await expect(api.callApi("GET", "/api/x_acc/run", "x", signal)).rejects.toMatchObject({
      code: "platform-write-refused",
    });
    await expect(
      api.callApi("POST", "/api/sn_cicd/sc/apply_changes", "x", signal),
    ).rejects.toMatchObject({ code: "platform-write-refused" });
    expect(sent).toHaveLength(2);
  });
});
