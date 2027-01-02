import { describe, expect, it } from "bun:test";
import {
  type ColumnList,
  columnListSource,
  ensureFactsOf,
  formRecordText,
  type ListColumnFact,
  type ListColumnRecord,
  listColumnId,
  listColumnStatus,
  listRecordOf,
  placedColumns,
} from "@snagentic/core";

// ADR-0042 list_column: a list of ServiceNow's shows one column in the place of another, and
// keeps everything else, whoever put it there.

const SOW = "f5c0a49877413010dc2c885d9f5a999e";
const LIST = "31be35ff43985610271d1febb7b8f2ed";

const fact = (overrides: Partial<ListColumnFact> = {}): ListColumnFact => ({
  capability: "incident-core",
  kind: "list_column",
  table: "incident",
  view: "sow",
  column: "service_offering",
  inPlaceOf: "business_service",
  note: "agents see the application",
  ...overrides,
});

const own = (f: ListColumnFact = fact()) => listColumnId("itsm", f);

// A list with these columns; "=name" is a column of ours, by the fact that puts it there.
const list = (names: readonly string[], overrides: Partial<ColumnList> = {}): ColumnList => ({
  sysId: LIST,
  scope: { name: "sn_sow_inc", sysId: "49aff4bb733320103e366238edf6a70f" },
  table: "incident",
  view: "sow",
  viewId: SOW,
  columns: names.map((name, position) => ({
    sysId: name.startsWith("=") ? own(fact({ column: name.slice(1) })) : `id-${name}`,
    column: name.replace("=", ""),
    position,
    totals: [],
  })),
  ...overrides,
});

const SHIPPED = ["number", "priority", "business_service", "assigned_to"];
const AI = ["number", "sn_ai_sentiment.sentiment", "business_service", "assigned_to"];

const shown = (
  state: ColumnList,
  facts: readonly ListColumnFact[],
  dropped: readonly ListColumnRecord[] = [],
) => placedColumns("itsm", state, facts, dropped).map((c) => c.column);

const status = (state: ColumnList, f = fact()) => listColumnStatus(f, state, own(f));

const recordOf = ({ capability, kind: _, note: __, ...f }: ListColumnFact): ListColumnRecord => ({
  module: capability,
  sysId: LIST,
  ...f,
});

describe("one column in the place of another", () => {
  it("swaps it where it stands in the list ServiceNow ships", () => {
    expect(status(list(SHIPPED))).toBe("missing");
    expect(shown(list(SHIPPED), [fact()])).toEqual([
      "number",
      "priority",
      "service_offering",
      "assigned_to",
    ]);
  });

  it("keeps the columns of another application, and those the client added, moved or took out", () => {
    expect(shown(list(AI), [fact()])).toEqual([
      "number",
      "sn_ai_sentiment.sentiment",
      "service_offering",
      "assigned_to",
    ]);
    expect(shown(list(["business_service", "u_region", "number"]), [fact()])).toEqual([
      "service_offering",
      "u_region",
      "number",
    ]);
  });

  it("gives the new column an id of its own, the same wherever the pack is installed", () => {
    const [column] = placedColumns("itsm", list(["business_service"]), [fact()], []);
    expect(column).toEqual({ sysId: own(), column: "service_offering", position: 0, totals: [] });
    expect(own()).toMatch(/^[0-9a-f]{32}$/);
    expect(own(fact({ inPlaceOf: "cmdb_ci" }))).not.toBe(own());
  });

  it("changes nothing where the list already has the new column, whoever put it there", () => {
    const theirs = list(["number", "service_offering", "business_service"]);
    expect(status(theirs)).toBe("present");
    expect(shown(theirs, [fact()])).toEqual(["number", "service_offering", "business_service"]);
    const ours = list(["number", "=service_offering"]);
    expect(status(ours)).toBe("ours");
    expect(shown(ours, [fact()])).toEqual(["number", "service_offering"]);
  });

  it("changes nothing where the list no longer has the old column, or there is no list", () => {
    expect(status(list(["number", "priority"]))).toBe("no-place");
    expect(shown(list(["number", "priority"]), [fact()])).toEqual(["number", "priority"]);
    expect(status(list([], { sysId: null }))).toBe("absent");
  });

  it("swaps the columns of several modules in one list", () => {
    const other = fact({ capability: "change-core", column: "cmdb_ci", inPlaceOf: "priority" });
    expect(shown(list(SHIPPED), [fact(), other])).toEqual([
      "number",
      "cmdb_ci",
      "service_offering",
      "assigned_to",
    ]);
  });
});

describe("a column a later version no longer swaps", () => {
  it("gives its place back to the one it replaced", () => {
    const ours = list(["number", "=service_offering", "u_region"]);
    expect(shown(ours, [], [recordOf(fact())])).toEqual(["number", "business_service", "u_region"]);
  });

  it("only goes where the client put the old one back", () => {
    const ours = list(["business_service", "=service_offering", "number"]);
    expect(shown(ours, [], [recordOf(fact())])).toEqual(["business_service", "number"]);
  });

  it("stays when it is somebody else's", () => {
    const theirs = list(["number", "service_offering"]);
    expect(shown(theirs, [], [recordOf(fact())])).toEqual(["number", "service_offering"]);
  });

  it("makes way for the column the next version puts there", () => {
    const next = fact({ column: "cmdb_ci" });
    expect(shown(list(["number", "=service_offering"]), [next], [recordOf(fact())])).toEqual([
      "number",
      "cmdb_ci",
    ]);
  });
});

describe("the list in the module's build", () => {
  it("is restated whole, with its view by id and name, and each column's totals", () => {
    const state = list(["number", "u_cost"]);
    const columns = state.columns.map((c) =>
      c.column === "u_cost" ? { ...c, totals: ["sum"] } : c,
    );
    const text = columnListSource({ ...state, sysId: LIST }, columns);
    expect(text).toContain(
      `data: { name: 'incident', view: Now.ref('sys_ui_view', '${SOW}', { name: 'sow' }), sys_domain: 'global' },`,
    );
    expect(text).toContain(`const list = Record({\n    $id: '${LIST}',`);
    expect(text).toContain("data: { list_id: list, element: 'number', position: 0 },");
    expect(text).toContain("data: { list_id: list, element: 'u_cost', position: 1, sum: true },");
  });

  it("names the default view as ServiceNow does", () => {
    const state = list(["number"], { view: "Default view", viewId: "Default view" });
    expect(columnListSource({ ...state, sysId: LIST }, state.columns)).toContain(
      "view: 'Default view',",
    );
  });
});

describe("a list_column entry of ensure.yaml", () => {
  const entry = {
    kind: "list_column",
    table: "incident",
    view: "sow",
    column: "service_offering",
    in_place_of: "business_service",
    note: "agents see the application",
  };
  const parsed = (item: unknown) => {
    const problems: string[] = [];
    return { facts: ensureFactsOf("incident-core", "ensure.yaml", [item], problems), problems };
  };

  it("is read with its two columns; without a view it is the default one", () => {
    expect(parsed(entry)).toEqual({ facts: [fact()], problems: [] });
    expect(parsed({ ...entry, view: undefined }).facts).toEqual([fact({ view: "Default view" })]);
  });

  it("is refused without one of them, or with the same one twice", () => {
    expect(parsed({ ...entry, in_place_of: "" })).toEqual({
      facts: [],
      problems: [
        "ensure.yaml: entry 1 needs table, column, in_place_of and note (view is optional)",
      ],
    });
    expect(parsed({ ...entry, in_place_of: "service_offering" }).problems).toEqual([
      "ensure.yaml: entry 1 puts service_offering in its own place",
    ]);
  });

  it("is one of the three kinds an unknown one is told about", () => {
    expect(parsed({ ...entry, kind: "list_colum" }).problems).toEqual([
      "ensure.yaml: entry 1 kind can only be related_list, form_field or list_column",
    ]);
  });
});

describe("the record of the lists a module changed", () => {
  it("keeps its place beside the form sections, sorted, and is absent when empty", () => {
    const sections = [
      { module: "incident-hold", sysId: LIST, table: "incident", view: "sow", caption: "" },
    ];
    const other = recordOf(fact({ column: "cmdb_ci" }));
    const text = formRecordText(sections, [recordOf(fact()), other, other]);
    expect(JSON.parse(text)).toEqual({ sections, lists: [other, recordOf(fact())] });
    expect(listRecordOf(text)).toEqual([other, recordOf(fact())]);
    expect(JSON.parse(formRecordText(sections, []))).toEqual({ sections });
  });

  it("counts as none when it cannot be read", () => {
    expect(listRecordOf(null)).toEqual([]);
    expect(listRecordOf("{")).toEqual([]);
    expect(listRecordOf(JSON.stringify({ lists: [{ module: "x" }] }))).toEqual([]);
  });
});
