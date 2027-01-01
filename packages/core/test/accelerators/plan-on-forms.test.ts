import { describe, expect, it } from "bun:test";
import {
  type BuiltUnit,
  type EnsureFact,
  ensureEntryId,
  type FormFieldFact,
  formFieldId,
  type LayoutReader,
  type ListFact,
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

// The instance's form: these fields are on it, whoever put them there.
function form(onView: readonly string[]) {
  const asked: EnsureFact[] = [];
  const reader: LayoutReader = {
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
  return { reader, asked };
}

const there = (built: readonly ReturnType<typeof section>[], installed = ["incident-hold"]) => ({
  pack: "itsm",
  installed,
  built,
});

describe("what a version puts on ServiceNow's forms", () => {
  it("is nothing when an earlier install put it all there, and no form is read for it", async () => {
    const facts = [field("escalation"), field("location")];
    const { reader, asked } = form([]);
    expect(await plannedOnForms(reader, facts, there([section(facts)]), signal)).toEqual({
      fields: 0,
      lists: 0,
    });
    expect(asked).toEqual([]);
  });

  it("is everything a module brings that is not installed yet, without reading a form", async () => {
    const { reader, asked } = form([]);
    const facts = [field("escalation"), LIST];
    expect(await plannedOnForms(reader, facts, there([], []), signal)).toEqual({
      fields: 1,
      lists: 1,
    });
    // In the source, but not on this instance.
    const written = there([section([field("escalation")], "new")], []);
    expect(await plannedOnForms(reader, facts, written, signal)).toEqual({ fields: 1, lists: 1 });
    expect(asked).toEqual([]);
  });

  it("looks at the form for the rest of an installed module: new, somebody else's or nowhere", async () => {
    const facts = [field("escalation"), field("location"), field("u_nowhere"), LIST];
    const { reader, asked } = form(["location"]);
    expect(await plannedOnForms(reader, facts, there([]), signal)).toEqual({ fields: 1, lists: 0 });
    expect(asked).toHaveLength(4);
  });

  it("counts them as new where nobody can look", async () => {
    const facts = [field("escalation")];
    expect(await plannedOnForms(undefined, facts, there([]), signal)).toEqual({
      fields: 1,
      lists: 0,
    });
  });
});
