import { describe, expect, it } from "bun:test";
import {
  type BuiltUnit,
  type EnsureFact,
  ensureEntryId,
  type FormFieldFact,
  formFieldId,
  type LayoutReader,
  type ListColumnFact,
  type ListFact,
  listColumnId,
} from "@snagentic/core";
import { plannedOnForms } from "../../src/accelerators/plan/application/plan-on-forms";

// What a version puts on ServiceNow's forms that is not there yet (ADR-0095).

const signal = new AbortController().signal;
const SECTION = "a".repeat(32);

const field = (name: string, capability = "incident-hold"): FormFieldFact => ({
  capability,
  kind: "form_field",
  table: "incident",
  view: "sow",
  section: "",
  field: name,
  after: "",
  note: "why",
});
const LIST: ListFact = {
  capability: "incident-hold",
  kind: "related_list",
  table: "incident",
  view: "sow",
  list: "task_sla.task",
  note: "why",
};

const column = (view: string): ListColumnFact => ({
  capability: "incident-core",
  kind: "list_column",
  table: "incident",
  view,
  column: "service_offering",
  inPlaceOf: "business_service",
  note: "why",
});

// The section as an earlier install restated it, with these fields of ours.
const section = (facts: readonly FormFieldFact[], change: "new" | "same" = "same") => {
  const record = (table: string, sysId: string) =>
    ({ table, sysId, action: "INSERT_OR_UPDATE", fields: {}, referenceNames: {} }) as const;
  const unit: BuiltUnit = {
    updateName: `sys_ui_section_${SECTION}`,
    file: "section.xml",
    head: record("sys_ui_section", SECTION),
    children: facts.map((fact) => record("sys_ui_element", formFieldId("itsm", fact))),
  };
  return { unit, name: "incident", change };
};

const BARE = [["number", "number"]] as const;
const BOTH = [...BARE, ["business_service", "business_service"]] as const;

// The instance's form: these fields are on it, whoever put them there. And the columns its lists show.
function form(
  onView: readonly string[],
  shown?: readonly (readonly [column: string, sysId: string])[],
) {
  const asked: EnsureFact[] = [];
  const views: string[] = [];
  const reader: LayoutReader = {
    columnLists: async (targets) => {
      views.push(...targets.map((t) => t.view));
      return targets.map(({ table, view }) => ({
        sysId: view === "gone" ? null : SECTION,
        scope: { name: "global", sysId: "global" },
        table,
        view,
        viewId: SECTION,
        columns: (shown ?? (view === "bare" ? BARE : BOTH)).map(([column, sysId], position) => ({
          sysId,
          column,
          position,
          totals: [],
        })),
      }));
    },
    layouts: async (facts) => {
      asked.push(...facts);
      const entry = { sysId: ensureEntryId("itsm", LIST), relatedList: LIST.list, position: 0 };
      return facts.map(() => ({ container: "c", view: "sow", entries: [entry] }));
    },
    sections: async (facts) => {
      asked.push(...facts);
      return facts.map(({ table, view, section: caption, field: name }) => ({
        sysId: name === "u_nowhere" ? null : SECTION,
        scope: { name: "global", sysId: "global" },
        table,
        view,
        caption,
        title: "",
        header: "",
        elements: [],
        onView,
      }));
    },
  };
  return { reader, asked, views };
}

const there = (built: readonly ReturnType<typeof section>[], installed = ["incident-hold"]) => ({
  pack: "itsm",
  installed,
  built,
  swaps: [],
});

describe("what a version puts on ServiceNow's forms", () => {
  it("is nothing when an earlier install put it all there, and no form is read for it", async () => {
    const facts = [field("escalation"), field("location")];
    const { reader, asked } = form([]);
    expect(await plannedOnForms(reader, facts, there([section(facts)]), signal)).toEqual({
      fields: 0,
      lists: 0,
      columns: [],
    });
    expect(asked).toEqual([]);
  });

  it("is everything a module brings that is not installed yet, without reading a form", async () => {
    const { reader, asked } = form([]);
    const facts = [field("escalation"), LIST];
    expect(await plannedOnForms(reader, facts, there([], []), signal)).toEqual({
      fields: 1,
      lists: 1,
      columns: [],
    });
    // In the source, but not on this instance.
    const written = there([section([field("escalation")], "new")], []);
    expect(await plannedOnForms(reader, facts, written, signal)).toEqual({
      fields: 1,
      lists: 1,
      columns: [],
    });
    expect(asked).toEqual([]);
  });

  it("looks at the form for the rest of an installed module: new, somebody else's or nowhere", async () => {
    const facts = [field("escalation"), field("location"), field("u_nowhere"), LIST];
    const { reader, asked } = form(["location"]);
    expect(await plannedOnForms(reader, facts, there([]), signal)).toEqual({
      fields: 1,
      lists: 0,
      columns: [],
    });
    expect(asked).toHaveLength(4);
  });

  it("counts them as new where nobody can look", async () => {
    const facts = [field("escalation")];
    expect(await plannedOnForms(undefined, facts, there([]), signal)).toEqual({
      fields: 1,
      lists: 0,
      columns: [],
    });
  });

  it("says how each column it swaps stands, for a module that is not installed yet too", async () => {
    const facts = [column("sow"), column("bare"), column("gone"), field("escalation")];
    const { reader, asked, views } = form([]);
    const { columns, fields } = await plannedOnForms(reader, facts, there([], []), signal);
    expect(columns.map(({ fact, status }) => [fact.view, status])).toEqual([
      ["sow", "missing"],
      ["bare", "no-place"],
      ["gone", "absent"],
    ]);
    expect(fields).toBe(1);
    expect(views).toEqual(["sow", "bare", "gone"]);
    expect(asked).toEqual([]);
  });

  describe("for a column an earlier install swapped", () => {
    const swapped = column("sow");
    const own = listColumnId("itsm", swapped);
    const { unit } = section([]);
    const row = { table: "sys_ui_list_element", action: "INSERT_OR_UPDATE" } as const;
    const children = [{ ...row, sysId: own, fields: {}, referenceNames: {} }];
    const earlier = there([{ unit: { ...unit, children }, name: "incident", change: "same" }]);
    const planned = async (columns: readonly (readonly [column: string, sysId: string])[]) => {
      const { reader, views } = form([], columns);
      const found = await plannedOnForms(reader, [swapped], earlier, signal);
      expect(views).toEqual(["sow"]);
      return found.columns.map(({ status }) => status);
    };

    it("says it is there while the list shows it, also after the client saved the list again", async () => {
      expect(await planned([["service_offering", own]])).toEqual(["ours"]);
      expect(await planned([["service_offering", "b".repeat(32)]])).toEqual(["present"]);
    });

    it("says it changes the list again where the client put the other column back", async () => {
      expect(await planned([["business_service", "b".repeat(32)]])).toEqual(["missing"]);
    });

    it("says it leaves the list as it is where the client took both columns off", async () => {
      expect(await planned([["number", "b".repeat(32)]])).toEqual(["no-place"]);
    });

    it("says it is there where nobody can look", async () => {
      const found = await plannedOnForms(undefined, [swapped], earlier, signal);
      expect(found.columns).toEqual([{ fact: swapped, status: "ours" }]);
    });
  });
});
