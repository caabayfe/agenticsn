import { describe, expect, it } from "bun:test";
import {
  firstPage,
  type InstallPlan,
  type ListColumnStatus,
  type PlannedChanges,
} from "@snagentic/core";

// The first page of an install plan (ADR-0095): five lines for a person who decides and does not
// know the pack.

const NOTHING: PlannedChanges = {
  added: { work: 0, lists: 0, tests: 0 },
  updated: { work: 0, lists: 0, tests: 0 },
  theirs: [],
  deletions: [],
  released: [],
  returned: [],
  unset: [],
  onForms: { fields: 0, lists: 0, columns: [] },
};

const PLAN: InstallPlan = {
  planId: "0123456789abcdef",
  pack: "itsm",
  version: "1.1",
  title: "Incident, itsm 1.1",
  instance: { name: "acme-dev", kind: "development" },
  selection: {},
  components: [],
  data: { source: "none", entities: [], domain: { separated: false }, domainColumns: [] },
  fields: [],
  modules: [],
  earlierSets: [],
  demoSettings: {},
  problems: [],
  warnings: [],
  skipped: [],
  demoOnly: [],
  changes: NOTHING,
  dropped: { removed: [], waiting: [], modules: [] },
  basis: { mirrorCommit: "m1", content: "c1" },
};

const module = (id: string, more: Partial<InstallPlan["modules"][number]> = {}) => ({
  id,
  name: id,
  label: id,
  dependsOn: [],
  files: [],
  adoptions: [],
  ensures: [],
  ...more,
});

const page = (changes: Partial<PlannedChanges>, more: Partial<InstallPlan> = {}) => {
  const { lines } = firstPage({ ...PLAN, changes: { ...NOTHING, ...changes }, ...more });
  return Object.fromEntries(lines.map((line) => [line.part, line]));
};
const theirs = (table: string, count: number, off = 0, already = false) =>
  Array.from({ length: count }, (_, i) => ({
    module: "incident-core",
    table,
    sysId: String(i),
    name: `${table} ${i}`,
    off: i < off,
    already,
    note: "why",
  }));
const gone = (table: string, name: string) => ({ table, name, approved: { table, sysId: name } });

describe("the first page of an install plan", () => {
  it("says what is installed and where, in five lines and always the same ones", () => {
    const { title, lines } = firstPage(PLAN);
    expect(title).toBe("Incident, itsm 1.1 on acme-dev (development)");
    expect(lines.map((l) => `${l.title} ${l.text}`)).toEqual([
      "We add nothing",
      "We change nothing of ServiceNow's",
      "We delete nothing",
      "Can't be undone: nothing",
      "You do afterwards: nothing",
    ]);
  });

  it("counts what we add by what it is for", () => {
    expect(page({ added: { work: 332, lists: 790, tests: 255 } })["add"]?.text).toBe(
      "1,377 records of ours: 332 that do the work, 790 that load your lists and 255 tests",
    );
    expect(page({ added: { work: 1, lists: 0, tests: 1 } })["add"]?.text).toBe(
      "2 records of ours: 1 that do the work and 1 test",
    );
  });

  it("tells records already there from new ones", () => {
    const updated = { work: 12, lists: 0, tests: 3 };
    expect(page({ updated })["add"]?.text).toBe(
      "nothing new; up to 15 of ours already there, changed",
    );
    expect(page({ added: { work: 2, lists: 0, tests: 0 }, updated })["add"]?.text).toBe(
      "2 records of ours: 2 that do the work. Besides, up to 15 of ours already there, changed",
    );
  });

  it("groups ServiceNow's records it changes in a person's words, and says which it switches off", () => {
    const changed = [
      ...theirs("sys_ux_list", 2),
      ...theirs("sys_choice", 5),
      ...theirs("std_ticket_config_action", 2, 2),
      ...theirs("sysevent_email_action", 7),
      ...theirs("sysevent_in_email_action", 2),
      ...theirs("contract_sla", 12, 11),
    ];
    expect(page({ theirs: changed })["change"]?.text).toBe(
      "30 of ServiceNow's records: 12 time targets (11 of them switched off), 9 emails and email replies, 2 portal buttons (switched off) and 7 others. The list says why for each one",
    );
  });

  // pdi15, 2027-01-01: an install that changed nothing said "We change 62 of ServiceNow's records".
  it("counts only what this version changes anew, and says that the rest stays changed", () => {
    const before = theirs("contract_sla", 62, 0, true);
    expect(page({ theirs: before })["change"]?.text).toBe(
      "nothing new of ServiceNow's. The 62 records we had already changed stay as they are",
    );
    expect(
      page({ theirs: [...before.slice(61), ...theirs("sys_script", 1)] })["change"]?.text,
    ).toBe(
      "1 of ServiceNow's records: 1 rule. The list says why for each one. The record we had already changed stays as it is",
    );
  });

  it("says how many fields and lists it puts on ServiceNow's forms, the new ones only", () => {
    expect(page({ onForms: { fields: 6, lists: 1, columns: [] } })["change"]?.text).toBe(
      "nothing of ServiceNow's, but we put 6 fields and 1 related list on its forms",
    );
    const onForms = { fields: 1, lists: 0, columns: [] };
    const changed = { theirs: theirs("sys_script", 2), onForms };
    expect(page(changed)["change"]?.text).toBe(
      "2 of ServiceNow's records: 2 rules. The list says why for each one. We put 1 field on its forms",
    );
  });

  it("says how many columns of ServiceNow's lists it changes, only those that do change", () => {
    const column = (status: ListColumnStatus) => ({
      fact: {
        capability: "incident-core",
        kind: "list_column" as const,
        table: "incident",
        view: "sow",
        column: "service_offering",
        inPlaceOf: "business_service",
        note: "why",
      },
      status,
    });
    const columns = (["missing", "missing", "ours", "no-place"] as const).map(column);
    expect(page({ onForms: { fields: 6, lists: 0, columns } })["change"]?.text).toBe(
      "nothing of ServiceNow's, but we put 6 fields on its forms. We change 2 columns in its lists",
    );
    expect(page({ onForms: { fields: 0, lists: 0, columns } })["change"]?.text).toBe(
      "nothing of ServiceNow's, but we change 2 columns in its lists",
    );
  });

  it("names each record of ours that goes, and why", () => {
    const line = page({ deletions: [gone("sys_script", "Copy the location to the ticket")] });
    expect(line["delete"]).toMatchObject({
      text: "1 of ours, which version 1.1 no longer has",
      items: ['the rule "Copy the location to the ticket"'],
    });
  });

  // pdi15, 2027-01-01: the page named a field's label and an access rule's role by their tables.
  it("calls what goes with a field and an access rule by what it is", () => {
    const deletions = [
      gone("sys_documentation", "Backup group"),
      gone("sys_security_acl_role", "incident.u_backup.admin"),
    ];
    expect(page({ deletions })["delete"]?.items).toEqual([
      'the field label "Backup group"',
      'the role on an access rule "incident.u_backup.admin"',
    ]);
  });

  it("counts them by kind when they are too many to read, and points to the list", () => {
    const deletions = Array.from({ length: 9 }, (_, i) => gone("sys_script", `Rule ${i}`));
    const line = page({ deletions })["delete"];
    expect(line?.items).toBeUndefined();
    expect(line?.text).toBe(
      "9 of ours, which version 1.1 no longer has: 9 rules. The list names each one",
    );
  });

  it("says which of ServiceNow's records go back to ServiceNow's version", () => {
    const returned = [{ table: "sys_script", name: "Close children", restored: true }];
    expect(page({ returned })["change"]?.text).toBe(
      "nothing of ServiceNow's, but the rule \"Close children\" goes back to ServiceNow's version",
    );
  });

  it("says what cannot be undone: apps switched on, and the data of a field that goes", () => {
    const component = {
      kind: "plugin",
      id: "com.snc.incident.mim",
      reason: "major incidents",
      modules: [],
      state: "inactive",
      version: null,
      minVersion: null,
      entitlement: "free",
    } as const;
    const needed = { ...component, id: "com.snc.sla" };
    const components: InstallPlan["components"] = [
      { ...component, action: "activate" },
      { ...needed, action: "none" },
    ];
    const deletions = [gone("sys_dictionary", "u_old")];
    expect(page({ deletions }, { components })["no-undo"]?.text).toBe(
      'the 1 ServiceNow app we switch on or update: com.snc.incident.mim; the data in the field "u_old"',
    );
    const ready = { components: components.slice(1) };
    expect(page({}, ready)["no-undo"]?.text).toBe(
      "nothing. The instance already has the 1 ServiceNow app it needs",
    );
  });

  it("names a table that goes once, and not each of its fields", () => {
    const column = (table: string, field: string, name: string) => ({
      ...gone("sys_dictionary", name),
      column: { table, field },
    });
    const deletions = [
      gone("sys_db_object", "Import: articles"),
      column("u_acc_imp_article", "", "u_acc_imp_article"),
      column("u_acc_imp_article", "u_name", "Name"),
      column("incident", "u_old", "Old reason"),
    ];
    const lines = page({ deletions });
    expect(lines["no-undo"]?.text).toBe(
      'the data in the table "Import: articles" and the field "Old reason"',
    );
    expect(lines["delete"]?.items).toEqual([
      'the table "Import: articles"',
      'the table\'s own entry "u_acc_imp_article"',
      'the field "Name"',
      'the field "Old reason"',
    ]);
  });

  it("counts the fields that lose their data when they are too many to read", () => {
    const deletions = Array.from({ length: 9 }, (_, i) => gone("sys_dictionary", `Field ${i}`));
    expect(page({ deletions })["no-undo"]?.text).toBe("the data in 9 fields");
  });

  it("calls the parts of a form and a list by what they are", () => {
    const deletions = [
      gone("sys_ui_view", "Night shift"),
      gone("sys_ui_section", "Hand-over"),
      gone("sys_ui_list", "incident"),
      gone("sys_choice_set", "u_reason"),
    ];
    expect(page({ deletions })["delete"]?.items).toEqual([
      'the view "Night shift"',
      'the form section "Hand-over"',
      'the list layout "incident"',
      'the choice list "u_reason"',
    ]);
  });

  it("lists what is left to a person, each with the module that says how", () => {
    const own = {
      property: "acc.mail_gateway",
      note: "the name of your mail gateway",
      shipped: [],
      own: true,
    } as const;
    const modules = [
      module("incident-email", { own: [{ ...own, module: "incident-email" }] }),
      module("on-call", { afterwards: "Say who is on call in each team" }),
      module("silent"),
    ];
    const line = page({ unset: ["acc.mail_gateway", "acc.unknown"] }, { modules })["afterwards"];
    expect(line?.text).toBe("2 things");
    expect(line?.steps).toEqual([
      { text: "Give the name of your mail gateway", module: "incident-email" },
      { text: "Say who is on call in each team", module: "on-call" },
    ]);
  });

  it("says what is not known when the version could not be built, never that nothing goes", () => {
    const { lines } = firstPage({ ...PLAN, changes: null });
    expect(lines.slice(0, 3).every((l) => l.text.startsWith("not known"))).toBe(true);
  });
});
