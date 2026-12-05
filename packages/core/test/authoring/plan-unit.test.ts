import { describe, expect, it } from "bun:test";
import { contentOf, type LedgerEntry, planUnit, unitDigest } from "@snagentic/core";
import { copy, listCopy, record, revocationList, scriptInclude, unit } from "./units";

const INSTANCE = {
  sys_id: "123833b4d97d48be8e9ec5ea16f27764",
  active: "true",
  api_name: "x_2222332_s11.E2EUtil",
  caller_access: "",
  client_callable: "false",
  description: "Helpers for the E2E probe.",
  name: "E2EUtil",
};
const VERSION = "1|2026-10-16 06:30:48";
const adopted = scriptInclude("Helpers for the E2E probe.");
const entry = (overrides: Partial<LedgerEntry> = {}): LedgerEntry => ({
  build: unitDigest(adopted),
  instance: VERSION,
  losses: [],
  ...overrides,
});

describe("planUnit (ADR-0033 item 4)", () => {
  it("loads an authored change when the instance has not moved since it agreed with source", () => {
    const edited = scriptInclude("Edited in source.");
    const decision = planUnit(edited, unitDigest(edited), copy(INSTANCE, [], VERSION), entry());
    expect(decision).toMatchObject({ kind: "load", losses: [] });
    expect(
      decision.kind === "load" && decision.differences.map((d) => d.kind === "field" && d.field),
    ).toEqual(["description"]);
  });

  it("refuses as drift when someone saved the unit on the instance since", () => {
    const edited = scriptInclude("Edited in source.");
    const moved = copy(
      { ...INSTANCE, description: "Edited on the instance." },
      [],
      "2|2026-10-16 09:00:00",
    );
    expect(planUnit(edited, unitDigest(edited), moved, entry())).toMatchObject({ kind: "drift" });
  });

  // A save that changes nothing moves the version too: a data load writing the values a record
  // already holds, or the platform restamping it (pdi15, 2026-11-27, cmn_schedule). The ledger
  // keeps the content the instance held when it agreed, so such a save is not drift (fix 6).
  it("loads an authored change when the instance was saved since without changing its content", () => {
    const edited = scriptInclude("Edited in source.");
    const agreed = entry({ content: contentOf(copy(INSTANCE, [], VERSION)) });
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(edited, unitDigest(edited), restamped, agreed)).toMatchObject({
      kind: "load",
    });
  });

  it("loads nothing for an adopted unit saved since without a change", () => {
    const agreed = entry({ content: contentOf(copy(INSTANCE, [], VERSION)) });
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(adopted, unitDigest(adopted), restamped, agreed)).toEqual({ kind: "record" });
  });

  it("still refuses as drift when the content changed since it agreed", () => {
    const edited = scriptInclude("Edited in source.");
    const agreed = entry({ content: contentOf(copy(INSTANCE, [], VERSION)) });
    const moved = copy(
      { ...INSTANCE, description: "Edited on the instance." },
      [],
      "2|2026-10-16 09:00:00",
    );
    expect(planUnit(edited, unitDigest(edited), moved, agreed)).toMatchObject({ kind: "drift" });
  });

  it("refuses a moved version as drift when the ledger keeps no content (an older entry)", () => {
    const edited = scriptInclude("Edited in source.");
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(edited, unitDigest(edited), restamped, entry())).toMatchObject({
      kind: "drift",
    });
  });

  // pdi15, 2026-11-28: adopt --refresh wrote four fields the pack's source does not set
  // (is_legacy_schedule, read_only, sys_domain, sys_domain_path), and the pack's source was then
  // restored. The plan reads fewer fields than the agreement held; a load never writes the others.
  it("loads after a restamp when the build reads fewer fields than the agreement held", () => {
    const edited = scriptInclude("Edited in source.");
    const refreshed = { ...INSTANCE, read_only: "false", sys_domain_path: "/" };
    const agreed = entry({ content: contentOf(copy(refreshed, [], VERSION)) });
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(edited, unitDigest(edited), restamped, agreed)).toMatchObject({
      kind: "load",
    });
  });

  it("refuses as drift when the build reads a field the agreement never held", () => {
    const edited = scriptInclude("Edited in source.");
    const { description: _, ...without } = INSTANCE;
    const agreed = entry({ content: contentOf(copy(without, [], VERSION)) });
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(edited, unitDigest(edited), restamped, agreed)).toMatchObject({
      kind: "drift",
    });
  });

  it("refuses as drift when a row of a list was removed on the instance: a load would add it back", () => {
    const list = revocationList(["number", "state", "outcome"]);
    const agreed = { build: "older", instance: VERSION, losses: [], content: "" };
    const before = { ...agreed, content: contentOf(listCopy(["number", "state"], VERSION)) };
    const removed = listCopy(["number"], "2|2026-10-16 09:00:00");
    expect(planUnit(list, unitDigest(list), removed, before)).toMatchObject({ kind: "drift" });
  });

  it("proves nothing with content it cannot read (an entry written before this format)", () => {
    const edited = scriptInclude("Edited in source.");
    const agreed = entry({ content: "0123456789abcdef" });
    const restamped = copy(INSTANCE, [], "2|2026-10-16 09:00:00");
    expect(planUnit(edited, unitDigest(edited), restamped, agreed)).toMatchObject({
      kind: "drift",
    });
  });

  it("loads nothing when the instance already holds the build, and records it when the ledger is behind", () => {
    const edited = scriptInclude("Edited in source.");
    const applied = copy(
      { ...INSTANCE, description: "Edited in source." },
      [],
      "9|2026-10-16 10:00:00",
    );
    expect(planUnit(edited, unitDigest(edited), applied, entry())).toEqual({ kind: "record" });
    const current = entry({ build: unitDigest(edited), instance: "9|2026-10-16 10:00:00" });
    expect(planUnit(edited, unitDigest(edited), applied, current)).toEqual({ kind: "none" });
  });

  it("loads nothing for an adopted unit both sides still agree on", () => {
    expect(planUnit(adopted, unitDigest(adopted), copy(INSTANCE, [], VERSION), entry())).toEqual({
      kind: "none",
    });
  });

  it("refuses a unit the instance holds and this branch never adopted", () => {
    const edited = scriptInclude("Edited in source.");
    expect(planUnit(edited, unitDigest(edited), copy(INSTANCE), undefined)).toMatchObject({
      kind: "not-adopted",
    });
  });

  it("creates a unit the instance does not hold", () => {
    expect(planUnit(adopted, unitDigest(adopted), null, undefined)).toEqual({ kind: "create" });
  });

  // ADR-0033 as amended (2026-10-22): a plugin activation can remove a record without a trace;
  // the plan says so, and approving it approves creating the record again.
  it("creates again a unit deleted on the instance since it agreed with source", () => {
    expect(planUnit(adopted, unitDigest(adopted), null, entry())).toEqual({ kind: "create" });
  });

  it("keeps known losses accepted at adoption out of the plan while source is unchanged", () => {
    const job = unit(
      "sysauto_script_x",
      record("sysauto_script", "a".repeat(32), { run_dayofweek: "1" }),
    );
    const instance = copy({ run_dayofweek: "" }, [], VERSION);
    const accepted = {
      build: unitDigest(job),
      instance: VERSION,
      losses: ["api-default" as const],
    };
    expect(planUnit(job, unitDigest(job), instance, accepted)).toEqual({ kind: "none" });
  });

  it("lists the known losses a load also sets", () => {
    const job = unit(
      "sysauto_script_x",
      record("sysauto_script", "a".repeat(32), { name: "Nightly", run_dayofweek: "1" }),
    );
    const instance = copy({ name: "Daily", run_dayofweek: "" }, [], VERSION);
    const before = { build: "older", instance: VERSION, losses: [] };
    expect(planUnit(job, unitDigest(job), instance, before)).toMatchObject({
      kind: "load",
      losses: ["api-default"],
    });
  });

  it("never loads a unit with rows in other domains", () => {
    const list = revocationList(["number", "state"]);
    const instance = { ...listCopy(["number"], VERSION), foreignRows: 2 };
    const before = { build: "older", instance: VERSION, losses: [] };
    expect(planUnit(list, unitDigest(list), instance, before)).toMatchObject({ kind: "unsafe" });
  });

  it("deletes a record a Now.del names, and skips one already gone", () => {
    const deletion = unit("sys_properties_x", {
      ...record("sys_properties", "a".repeat(32), {}),
      action: "DELETE",
    });
    expect(planUnit(deletion, unitDigest(deletion), copy({ name: "x" }), undefined)).toEqual({
      kind: "delete",
    });
    expect(planUnit(deletion, unitDigest(deletion), null, undefined)).toEqual({ kind: "none" });
  });

  it("deletes a record changed on the instance since it agreed, and says so (ADR-0063)", () => {
    const deletion = unit("sys_properties_x", {
      ...record("sys_properties", "a".repeat(32), {}),
      action: "DELETE",
    });
    const agreed = { build: "b", instance: VERSION, losses: [] };
    const changed = copy({ name: "x", value: "high" }, [], "9|later");
    expect(planUnit(deletion, unitDigest(deletion), changed, agreed)).toEqual({
      kind: "delete",
      changedOnInstance: true,
    });
    const unchanged = copy({ name: "x" }, [], VERSION);
    expect(planUnit(deletion, unitDigest(deletion), unchanged, agreed)).toEqual({ kind: "delete" });
  });

  it("decides a compiled unit (a flow) by the ledger alone", () => {
    const flow = unit("sys_hub_flow_x", record("sys_hub_flow", "a".repeat(32), { name: "Notify" }));
    const published = copy({ name: "Notify", status: "published" }, [], VERSION);
    const same = { build: unitDigest(flow), instance: VERSION, losses: [] };
    expect(planUnit(flow, unitDigest(flow), published, same)).toEqual({ kind: "none" });
    expect(planUnit(flow, unitDigest(flow), published, { ...same, build: "older" })).toMatchObject({
      kind: "load",
    });
  });
});

describe("contentOf", () => {
  it("leaves out the stamps a save changes, and keeps every other field", () => {
    const one = copy({ ...INSTANCE, sys_mod_count: "1", sys_updated_on: "a" }, [], "1|a");
    const two = copy({ ...INSTANCE, sys_mod_count: "7", sys_updated_on: "b" }, [], "7|b");
    expect(contentOf(one)).toBe(contentOf(two));
    expect(contentOf(copy({ ...INSTANCE, active: "false" }))).not.toBe(contentOf(one));
  });

  it("does not depend on the order the instance lists a composite's rows in", () => {
    const a = { sys_id: "1", element: "number", position: "0", sys_mod_count: "1" };
    const b = { sys_id: "2", element: "state", position: "1", sys_mod_count: "4" };
    expect(contentOf(copy(INSTANCE, [a, b]))).toBe(
      contentOf(copy(INSTANCE, [b, { ...a, sys_mod_count: "9" }])),
    );
    expect(contentOf(copy(INSTANCE, [a]))).not.toBe(contentOf(copy(INSTANCE, [a, b])));
  });
});

describe("planUnit on a compiled unit saved since", () => {
  it("keeps deciding it by its version: its content is not compared", () => {
    const flow = unit("sys_hub_flow_x", record("sys_hub_flow", "a".repeat(32), { name: "Notify" }));
    const held = copy({ name: "Notify", status: "published" }, [], VERSION);
    const agreed = { build: "older", instance: VERSION, losses: [], content: contentOf(held) };
    const restamped = { ...held, version: "2|2026-10-16 09:00:00" };
    expect(planUnit(flow, unitDigest(flow), restamped, agreed)).toMatchObject({ kind: "drift" });
  });
});

// pdi2, 2026-10-18 (spec 009 L3-1): the platform's DictionaryUpdateLoader refuses an update whose
// max_length is empty ("Length change not allowed. Invalid new length (-1)"), while fluent/load
// answers success. A column the load created without maxLength could never change again.
describe("planUnit on a column whose source gives no max length", () => {
  const column = (fields: Record<string, string>) =>
    unit(
      "sys_dictionary_x_app_request_urgent",
      record("sys_dictionary", "d".repeat(32), {
        name: "x_app_request",
        element: "urgent",
        internal_type: "boolean",
        column_label: "Urgent request",
        ...fields,
      }),
    );
  const held = (fields: Record<string, string>) =>
    copy(
      {
        sys_id: "d".repeat(32),
        name: "x_app_request",
        element: "urgent",
        internal_type: "boolean",
        column_label: "Urgent",
        ...fields,
      },
      [],
      VERSION,
    );
  const known = (_built: ReturnType<typeof column>) =>
    entry({ build: "before", instance: VERSION });

  it("refuses the change, naming the maxLength the platform needs", () => {
    const built = column({ max_length: "" });
    const decision = planUnit(built, unitDigest(built), held({ max_length: "" }), known(built));
    expect(decision).toMatchObject({ kind: "unsafe" });
    expect(decision.kind === "unsafe" && decision.reason).toContain("maxLength: 40");
  });

  it("names the instance's own length when it holds one, and 32 for a reference", () => {
    const built = column({ max_length: "" });
    const decision = planUnit(built, unitDigest(built), held({ max_length: "80" }), known(built));
    expect(decision.kind === "unsafe" && decision.reason).toContain("maxLength: 80");
    const reference = column({ max_length: "", internal_type: "reference" });
    const asReference = planUnit(
      reference,
      unitDigest(reference),
      held({ max_length: "", internal_type: "reference" }),
      known(reference),
    );
    expect(asReference.kind === "unsafe" && asReference.reason).toContain("maxLength: 32");
  });

  it("loads the change once the source gives a length", () => {
    const built = column({ max_length: "40" });
    const decision = planUnit(built, unitDigest(built), held({ max_length: "" }), known(built));
    expect(decision).toMatchObject({ kind: "load" });
  });

  it("creates a column with no length: the platform accepts it on insert", () => {
    const built = column({ max_length: "" });
    expect(planUnit(built, unitDigest(built), null, undefined)).toEqual({ kind: "create" });
  });
});

// pdi2, 2026-10-18 (spec 009 L8 A2): Record({ table: 'sys_choice' }) on incident.category builds a
// lone choice named sys_choice_incident_category, the update name of the field's whole choice
// list. An update of that name replaces the list where it is committed: the field's other
// choices would go.
describe("planUnit on a lone choice that carries its list's update name", () => {
  const lone = unit(
    "sys_choice_incident_category",
    record("sys_choice", "c".repeat(32), {
      name: "incident",
      element: "category",
      value: "snfx_training",
      label: "Training",
      language: "en",
    }),
  );

  it("refuses it, naming the choice set to adopt", () => {
    const decision = planUnit(lone, unitDigest(lone), null, undefined);
    expect(decision).toMatchObject({ kind: "unsafe" });
    expect(decision.kind === "unsafe" && decision.reason).toContain(
      "adopt the choice set of incident.category",
    );
  });

  it("plans a choice set, which carries every choice of the list", () => {
    const set = unit(
      "sys_choice_incident_category",
      record("sys_choice_set", "d".repeat(32), { name: "incident", element: "category" }),
      [lone.head],
    );
    expect(planUnit(set, unitDigest(set), null, undefined)).toEqual({ kind: "create" });
  });
});
