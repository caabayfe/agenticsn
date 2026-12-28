import { describe, expect, it } from "bun:test";
import { SETTINGS_TABLES } from "../src/index";
import { lint, lintMessages } from "./lint";

const SETTINGS = { jobKind: "settings" };
const DATA = { jobKind: "data", affectsTable: "problem", affectsQuery: "active=true^approval=" };

describe("a settings job writes configuration only (SN-MNT-020, ADR-0066)", () => {
  const settings = (source: string) => lint("SN-MNT-020", source, SETTINGS);

  it("allows writes to the configuration tables it names, and ServiceNow's settings APIs", () => {
    const source = [
      "var p = new GlideRecord('sys_properties');",
      "if (p.get('name', 'x.y')) { p.setValue('value', 'true'); p.update(); }",
      "gs.setProperty('x.z', 'false');",
      "new NowAssistConfig().enable();",
      "new sn_ais.InfrastructureApi().configure();",
      "new sn_pad.PDAutomationProvider().publish('p');",
      "var s = new GlideRecordSecure('sn_nowassist_skill_config_status'); s.insert();",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows ServiceNow's AI Search status read, as the AI Search request asks it first", () => {
    const source = [
      "if (!new sn_ais.StatusApi().isAisEnabled()) new sn_ais.InfrastructureApi().requestAis();",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows Now Assist's settings API as a global script reaches it, through its namespace", () => {
    const source = [
      "var config = new sn_nowassist_admin.NowAssistConfig();",
      "if (!config.isNowAssistEnabled()) config.enableNowAssist();",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows Now Assist in Virtual Agent's portal list and AI Search's assistant upgrade, as its guided setup calls them", () => {
    const source = [
      "new global.NowAssistInVAAdminConsoleUtil().updateAgentChatConfigPortalsList('c', 'p1,p2');",
      "new NowAssistInVAAdminConsoleUtil().updateAgentChatConfigPortalsList('c', 'p1');",
      "new sn_ais_assist.AISNowAssistAPI().upgradeAISApp('s', false, false);",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows AI Agent Studio's trigger switch, as its activate button calls it", () => {
    const source = [
      "var id = sn_aia.TriggerConfigOverrideDao.createRecord('68fd79f49f4f1210579fa9e9d90a1c2c');",
      "gs.info('override ' + id);",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows switching on an agent use case's override row, as AI Agent Studio does on the row itself", () => {
    const source = [
      "var o = new GlideRecord('sn_aia_usecase_config_override');",
      "if (o.get('usecase_configuration', 'u') && o.getValue('active') !== '1') { o.setValue('active', true); o.update(); }",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows putting a skill on an assistant's list, as AI Agent Studio's panel switch does", () => {
    const source = [
      "var row = new GlideRecord('sys_cs_context_profile_skill');",
      "row.initialize(); row.setValue('context_profile', 'p'); row.setValue('skill_id', 's'); row.insert();",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows only the trigger switch from AI Agent Studio's application", () => {
    expect(settings("sn_aia.WorkerDAO.activateAIWorker('w');")).toEqual([1]);
  });

  it("allows the employee portal's notification switch, as its admin console's update button calls it", () => {
    const source = [
      "var service = new sn_ex_ai_portal.NotificationSwitchService();",
      "if (service.getCurrentExperience() === '') service.switchToExperience('50ada8e9ff5e7210f4a0ffffffffff23');",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("allows only the notification switch from the employee portal's application", () => {
    expect(settings("new sn_ex_ai_portal.ActivityHubUtil().getTickets();")).toEqual([1]);
  });

  it("allows the SLA engine's definition cache flush, which writes no record (an install's load skips the shipped rule that flushes it)", () => {
    expect(settings("SLACacheManager.flushDefinitionTables();")).toEqual([]);
  });

  it("reports any other use of the SLA cache manager", () => {
    expect(
      settings(
        "var p = new GlideRecord('problem'); new SLACacheManager().hasDefinitionForRecord(p);",
      ),
    ).toEqual([1]);
    expect(settings("SLACacheManager.flushBreakdownDefinitions();")).toEqual([1]);
    expect(settings("var flush = SLACacheManager.flushDefinitionTables;")).toEqual([1]);
  });

  it("allows through global only the settings APIs and the program's own includes", () => {
    expect(settings("new global.SomeOtherUtil().run();")).toEqual([1]);
  });

  it("allows reading any table, and the script's own functions", () => {
    const source = [
      "function count(table) { var a = new GlideAggregate(table); a.addAggregate('COUNT'); a.query(); return a; }",
      "var i = new GlideRecord('incident'); i.addQuery('active', true); i.query();",
      "gs.info('open: ' + JSON.stringify(count('incident')));",
    ].join("\n");
    expect(settings(source)).toEqual([]);
  });

  it("reports a write to a table that is not configuration", () => {
    expect(
      settings("var gr = new GlideRecord('incident');\ngr.initialize();\ngr.insert();"),
    ).toEqual([3]);
    expect(
      settings("var gr = new GlideRecord('problem'); gr.query(); gr.deleteMultiple();"),
    ).toEqual([1]);
  });

  it("reports a write whose table it cannot read, or whose receiver it cannot trace", () => {
    expect(
      settings("var t = 'sys_properties';\nvar gr = new GlideRecord(t);\ngr.update();"),
    ).toEqual([3]);
    expect(settings("function save(r) {\n  r.update();\n}")).toEqual([2]);
  });

  it("reports a name bound to a configuration table and to another table", () => {
    const source = [
      "var gr = new GlideRecord('sys_properties');",
      "gr = new GlideRecord('incident');",
      "gr.updateMultiple();",
    ].join("\n");
    expect(settings(source)).toEqual([3]);
  });

  it("reports a global the rule does not know, and gs methods off its list", () => {
    expect(settings("new ACCSetup().run();")).toEqual([1]);
    expect(settings("gs.eventQueue('x.y', null);")).toEqual([1]);
    expect(settings("new sn_ais.Other().run();")).toEqual([1]);
  });

  it("names the table in its message", () => {
    expect(
      lintMessages("SN-MNT-020", "var gr = new GlideRecord('incident'); gr.insert();", SETTINGS)[0]
        ?.message,
    ).toContain("'incident'");
  });

  it("leaves data jobs and scripts that are not jobs alone", () => {
    const source = "var gr = new GlideRecord('incident'); gr.insert(); new ACCSetup().run();";
    expect(lint("SN-MNT-020", source, DATA)).toEqual([]);
    expect(lint("SN-MNT-020", source, {})).toEqual([]);
  });

  it("also accepts the configuration tables the instance names (ADR-0066, at install)", () => {
    const source = "var u = new GlideRecord('sys_ui_policy');\nu.insert();";
    expect(settings(source)).toEqual([2]);
    expect(
      lint("SN-MNT-020", source, { ...SETTINGS, configurationTables: ["sys_ui_policy"] }),
    ).toEqual([]);
  });

  it("reads a job with the pack's own script includes it reaches, as validate joins them", () => {
    const source = [
      "var ACCLog = Class.create();",
      "ACCLog.prototype = { initialize: function () {}, info: function (m) { if (!gs.isInteractive()) gs.logWarning(m, 'ACC'); new GSLog('acc', 'ACC').logInfo(GlideStringUtil.escapeHTML(m)); }, type: 'ACCLog' };",
      "new global.ACCLog().info('on');",
      "new sn_atf.TestSuiteProcessor().refreshTestSuite('s', false);",
    ].join("\n");
    expect(settings(source)).toEqual([]);
    expect(settings("new global.ACCMissing().run();")).toEqual([1]);
  });

  it("names configuration tables only", () => {
    expect(SETTINGS_TABLES.has("sys_properties")).toBe(true);
    expect(SETTINGS_TABLES.has("incident")).toBe(false);
  });
});

describe("a data job uses the table and query it declares (SN-MNT-021, ADR-0066)", () => {
  const data = (source: string) => lint("SN-MNT-021", source, DATA);

  it("passes a job that opens the table and uses the query", () => {
    const source =
      "var p = new GlideRecord('problem');\np.addEncodedQuery('active=true^approval=');\np.query();";
    expect(data(source)).toEqual([]);
  });

  it("reports a job that opens another table, or uses another query", () => {
    expect(
      data("var p = new GlideRecord('incident');\np.addEncodedQuery('active=true^approval=');"),
    ).toEqual([1]);
    expect(data("var p = new GlideRecord('problem');\np.addQuery('active', true);")).toEqual([1]);
  });

  it("leaves settings jobs and scripts that are not jobs alone", () => {
    expect(lint("SN-MNT-021", "gs.info('x');", SETTINGS)).toEqual([]);
    expect(lint("SN-MNT-021", "gs.info('x');", {})).toEqual([]);
  });
});
