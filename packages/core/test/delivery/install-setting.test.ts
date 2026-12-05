import { describe, expect, it } from "bun:test";
import {
  installSettings,
  installSettingWriter,
  type Row,
  writeInstallSetting,
} from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

// A setting an accelerator install sets (ADR-0064): read live, and written in the update set of
// the module that names it, with the user's preferences put back.

const LIVE = new AbortController().signal;
const LABEL = "ITSM: major incident 0.20.0";

function instance(extra: Record<string, Row[]> = {}) {
  const fake = fakeInstance({
    sys_user: [{ sys_id: "u1", user_name: "admin" }],
    sys_scope: [{ sys_id: "s-mim", scope: "sn_major_inc_mgmt" }],
    sys_properties: [
      { sys_id: "p1", name: "glide.knowman.task_kb", value: "", sys_scope: "global" },
      { sys_id: "p2", name: "sn_major_inc_mgmt.group", value: "", sys_scope: "s-mim" },
    ],
    sys_user_group: [
      { sys_id: "g1", name: "MIM" },
      { sys_id: "g2", name: "Twice" },
      { sys_id: "g3", name: "Twice" },
      { sys_id: "g4", name: "Twice" },
    ],
    sys_user_preference: [
      { sys_id: "pref1", user: "u1", name: "sys_update_set", value: "mine" },
      { sys_id: "pref2", user: "u1", name: "apps.current_app", value: "x_app" },
    ],
    ...extra,
  });
  const session = { reader: fake.reader, writer: fake.reader.writer, signal: LIVE };
  return { tables: fake.tables, session, reader: fake.reader };
}

describe("reading the settings an install sets (ADR-0064)", () => {
  it("reads a property with its scope, and finds records by business key, two at most", async () => {
    const { reader } = instance();
    const settings = installSettings(reader);
    expect(await settings.property("sn_major_inc_mgmt.group", LIVE)).toEqual({
      sysId: "p2",
      value: "",
      scope: { name: "sn_major_inc_mgmt", id: "s-mim" },
    });
    expect(await settings.property("glide.knowman.task_kb", LIVE)).toMatchObject({
      scope: { name: "global", id: "global" },
    });
    expect(await settings.property("nothing", LIVE)).toBeNull();
    expect(await settings.find("sys_user_group", "name", "MIM", LIVE)).toEqual(["g1"]);
    expect(await settings.find("sys_user_group", "name", "Twice", LIVE)).toHaveLength(2);
    expect(await settings.find("sys_user_group", "name", "None", LIVE)).toEqual([]);
  });
});

describe("writing a setting an install sets (ADR-0064)", () => {
  const preference = (tables: Record<string, Row[]>, name: string) =>
    tables["sys_user_preference"]?.find((r) => r["name"] === name)?.["value"];

  it("writes a global property in the module's update set, and puts the preferences back", async () => {
    const { tables, session, reader } = instance();
    const property = await installSettings(reader).property("glide.knowman.task_kb", LIVE);
    if (property === null) throw new Error("no property");
    await writeInstallSetting(session, "admin", { label: LABEL, property, value: "kb1" });
    expect(tables["sys_properties"]?.find((r) => r["sys_id"] === "p1")?.["value"]).toBe("kb1");
    const set = tables["sys_update_set"]?.find((s) => s["name"] === `snagentic: ${LABEL}`);
    expect(set?.["state"]).toBe("in progress");
    const captured = tables["sys_update_xml"]?.filter((x) => x["name"] === "sys_properties_p1");
    expect(captured?.map((x) => x["update_set"])).toEqual([set?.["sys_id"]]);
    expect(preference(tables, "sys_update_set")).toBe("mine");
    expect(preference(tables, "apps.current_app")).toBe("x_app");
  });

  it("writes a scoped property in the module's child update set for that scope", async () => {
    const { tables, session, reader } = instance();
    const property = await installSettings(reader).property("sn_major_inc_mgmt.group", LIVE);
    if (property === null) throw new Error("no property");
    await writeInstallSetting(session, "admin", { label: LABEL, property, value: "g1" });
    const sets = tables["sys_update_set"] ?? [];
    const batch = sets.find((s) => s["application"] === "global");
    const child = sets.find((s) => s["application"] === "s-mim");
    expect(child?.["parent"]).toBe(batch?.["sys_id"]);
    const captured = tables["sys_update_xml"]?.filter((x) => x["name"] === "sys_properties_p2");
    expect(captured?.map((x) => x["update_set"])).toEqual([child?.["sys_id"]]);
    expect(preference(tables, "sys_update_set")).toBe("mine");
    expect(preference(tables, "apps.current_app")).toBe("x_app");
  });

  it("writes through the install's step, as the connection's user", async () => {
    const { tables, session, reader } = instance();
    const property = await installSettings(reader).property("glide.knowman.task_kb", LIVE);
    if (property === null) throw new Error("no property");
    const write = installSettingWriter({ reader: session.reader, writer: session.writer }, "admin");
    await write({ label: LABEL, property, value: "kb1" }, LIVE);
    expect(tables["sys_properties"]?.find((r) => r["sys_id"] === "p1")?.["value"]).toBe("kb1");
  });

  it("says when it could not put a preference back, after writing", async () => {
    const { tables, session, reader } = instance();
    const property = await installSettings(reader).property("glide.knowman.task_kb", LIVE);
    if (property === null) throw new Error("no property");
    const failing = {
      ...session,
      writer: {
        ...session.writer,
        update: async (
          table: string,
          sysId: string,
          values: Record<string, string>,
          signal: AbortSignal,
        ) => {
          if (table === "sys_user_preference" && values["value"] === "mine") {
            throw new Error("preference not restored");
          }
          return session.writer.update(table, sysId, values, signal);
        },
      },
    };
    await expect(
      writeInstallSetting(failing, "admin", { label: LABEL, property, value: "kb1" }),
    ).rejects.toThrow("preference not restored");
    expect(tables["sys_properties"]?.find((r) => r["sys_id"] === "p1")?.["value"]).toBe("kb1");
    expect(
      tables["sys_user_preference"]?.find((r) => r["name"] === "apps.current_app")?.["value"],
    ).toBe("x_app");
  });

  it("reuses the module's open update set when it is there", async () => {
    const open = {
      sys_id: "set1",
      name: `snagentic: ${LABEL}`,
      state: "in progress",
      application: "global",
      description: "",
    };
    const { tables, session, reader } = instance({ sys_update_set: [open] });
    const property = await installSettings(reader).property("glide.knowman.task_kb", LIVE);
    if (property === null) throw new Error("no property");
    await writeInstallSetting(session, "admin", { label: LABEL, property, value: "kb1" });
    expect(tables["sys_update_set"]?.map((s) => s["sys_id"])).toEqual(["set1"]);
  });
});
