import { describe, expect, it } from "bun:test";
import {
  chooseSettings,
  decideSetting,
  type ModuleSetting,
  type PlannedSetting,
  plannedState,
  settingLine,
  settingState,
} from "@snagentic/core";

// The ServiceNow settings an install sets (ADR-0064): each names one record by its business key,
// from the client's settings.csv or the module's default, and a value the instance chose is kept.
const SHIPPED_KB = "dfc19531bf2021003f07e2c1ac0739ab";
const GROUP: ModuleSetting = {
  property: "sn_major_inc_mgmt.major_incident_management_group",
  table: "sys_user_group",
  by: "name",
  default: "ITSM - Major Incident Management",
  shipped: [],
  note: "the group major incident candidates go to",
};
const TASK_KB: ModuleSetting = {
  property: "glide.knowman.task_kb",
  table: "kb_knowledge_base",
  by: "title",
  default: "IT Self-Help",
  shipped: [SHIPPED_KB],
  note: "the knowledge base knowledge from incidents goes to",
};
const { default: _, ...UNNAMED } = { ...GROUP, property: "x.approver_group" };
const MODULES = [
  { id: "major-incident", settings: [GROUP, UNNAMED] },
  { id: "plain" },
  { id: "incident-knowledge", settings: [TASK_KB] },
];
const csv = (rows: string[][], columns = ["property", "value"]) => ({ columns, rows });
const planned = (setting: ModuleSetting, source: PlannedSetting["source"] = "default") => ({
  ...setting,
  module: "m",
  record: setting.default ?? null,
  source,
});

describe("choosing the record each setting names (ADR-0064)", () => {
  it("takes the module's default, in install order, when the client names none", () => {
    const { settings, problems } = chooseSettings(MODULES, null);
    expect(problems).toEqual([]);
    expect(settings.map((s) => [s.module, s.property, s.record, s.source])).toEqual([
      ["major-incident", GROUP.property, "ITSM - Major Incident Management", "default"],
      ["major-incident", "x.approver_group", null, "none"],
      ["incident-knowledge", TASK_KB.property, "IT Self-Help", "default"],
    ]);
  });

  it("takes the client's row over the default", () => {
    const rows = csv([
      [GROUP.property, " Major Incident Managers "],
      ["x.approver_group", "CAB"],
    ]);
    const { settings } = chooseSettings(MODULES, rows);
    expect(settings.map((s) => [s.record, s.source])).toEqual([
      ["Major Incident Managers", "client"],
      ["CAB", "client"],
      ["IT Self-Help", "default"],
    ]);
  });

  it("refuses rows the installed modules do not name, named twice, empty or with a caret", () => {
    const rows = csv([
      ["glide.ui.autoclose.time", "7"],
      [GROUP.property, "A"],
      [GROUP.property, "B"],
      [TASK_KB.property, ""],
      ["x.approver_group", "CAB^ORname=x"],
    ]);
    expect(chooseSettings(MODULES, rows).problems).toEqual([
      "settings.csv row 1 (glide.ui.autoclose.time): no installed module names this setting",
      `settings.csv row 3 (${GROUP.property}): the setting is named again`,
      `settings.csv row 4 (${TASK_KB.property}): needs value, the record to name`,
      "settings.csv row 5 (x.approver_group): value cannot hold ^",
    ]);
  });

  it("refuses a settings.csv without its two columns", () => {
    expect(chooseSettings(MODULES, csv([["a"]], ["setting"])).problems).toEqual([
      "settings.csv: needs the columns property and value",
    ]);
  });
});

describe("the keep rule (ADR-0064, item 3)", () => {
  const ID = "4ee981b4fb937b5d5f9cce13a3b1fd16";

  it("reads a value as missing, empty, what ServiceNow ships, or the instance's own", () => {
    const kb = planned(TASK_KB);
    expect(settingState(kb, null)).toBe("missing");
    expect(settingState(kb, " ")).toBe("empty");
    expect(settingState(kb, SHIPPED_KB)).toBe("shipped");
    expect(settingState(kb, ID)).toBe("own");
  });

  it("plans a value of the instance's own that is the record the default names as named", () => {
    const kb = planned(TASK_KB);
    expect(plannedState(kb, ID, [ID])).toBe("named");
    expect(plannedState(kb, ID, ["0f0e0d0c0b0a09080706050403020100"])).toBe("own");
    expect(plannedState(kb, ID, [])).toBe("own");
    expect(plannedState({ ...kb, source: "client" }, ID, [ID])).toBe("own");
    expect(plannedState(kb, SHIPPED_KB, [ID])).toBe("shipped");
  });

  it("sets an empty setting, or one still holding ServiceNow's value", () => {
    expect(decideSetting(planned(GROUP), "", [ID])).toEqual({ kind: "set", sysId: ID });
    expect(decideSetting(planned(TASK_KB), SHIPPED_KB, [ID])).toEqual({ kind: "set", sysId: ID });
  });

  it("keeps a value the instance chose, unless the client's data names a record", () => {
    const own = "0000000000000000000000000000beef";
    expect(decideSetting(planned(GROUP), own, [ID])).toEqual({ kind: "kept" });
    expect(decideSetting(planned(GROUP, "client"), own, [ID])).toEqual({ kind: "set", sysId: ID });
  });

  it("says when the setting already names the record", () => {
    expect(decideSetting(planned(GROUP), ID, [ID])).toEqual({ kind: "already" });
    expect(decideSetting(planned(GROUP, "client"), ID, [ID])).toEqual({ kind: "already" });
  });

  it("writes nothing when no record, or several, have the name, or none is named", () => {
    expect(decideSetting(planned(GROUP), "", [])).toEqual({ kind: "not found" });
    expect(decideSetting(planned(GROUP), "", [ID, "x"])).toEqual({ kind: "ambiguous", count: 2 });
    expect(decideSetting({ ...planned(GROUP), record: null, source: "none" }, "", [])).toEqual({
      kind: "unnamed",
    });
    expect(decideSetting(planned(GROUP), null, [ID])).toEqual({ kind: "missing" });
  });

  it("reports each outcome by the record's business key, never its sys_id", () => {
    const group = planned(GROUP);
    const lines = [
      settingLine(group, { kind: "set", sysId: ID }),
      settingLine(group, { kind: "already" }),
      settingLine(group, { kind: "kept" }),
      settingLine({ ...group, record: null, source: "none" }, { kind: "unnamed" }),
      settingLine(group, { kind: "missing" }),
      settingLine(group, { kind: "not found" }),
      settingLine(group, { kind: "ambiguous", count: 2 }),
    ];
    const p = GROUP.property;
    const name = 'the sys_user_group name "ITSM - Major Incident Management"';
    expect(lines).toEqual([
      `${p}: set to ${name}`,
      `${p}: already names ${name}`,
      `${p}: kept the instance's own value (name a record in settings.csv to replace it)`,
      `warning: ${p}: no record named (add it to settings.csv): the group major incident candidates go to`,
      `warning: ${p}: the instance has no such property, so it was not set`,
      `warning: ${p}: no record is ${name}, so it was not set`,
      `warning: ${p}: 2 records are ${name}, so it was not set`,
    ]);
    expect(lines.join("\n")).not.toContain(ID);
  });
});
