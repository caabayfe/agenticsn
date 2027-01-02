import { describe, expect, it } from "bun:test";
import { ensureEntryId, ensureLayouts, type ListFact, readLayouts } from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";
import { fakeSteps } from "../support/install-fakes";

// ADR-0042: a fact's layout is read live, by table and view, in the global domain.

const signal = new AbortController().signal;
const fact = (view: string, table = "incident"): ListFact => ({
  capability: "incident-relations",
  kind: "related_list",
  table,
  view,
  list: "incident_task.incident",
  note: "Incident Tasks",
});

const instance = () =>
  fakeInstance({
    sys_ui_view: [{ sys_id: "v".repeat(32), name: "sow" }],
    sys_ui_related_list: [
      { sys_id: "a".repeat(32), name: "incident", view: "Default view", sys_domain: "global" },
      { sys_id: "b".repeat(32), name: "incident", view: "v".repeat(32), sys_domain: "global" },
      { sys_id: "c".repeat(32), name: "incident", view: "Default view", sys_domain: "acme" },
    ],
    sys_ui_related_list_entry: [
      { sys_id: "e1", list_id: "a".repeat(32), related_list: "task_sla.task", position: "0" },
      { sys_id: "e2", list_id: "a".repeat(32), related_list: "task_ci.task", position: "1" },
      { sys_id: "e3", list_id: "c".repeat(32), related_list: "other.task", position: "0" },
    ],
  });

describe("reading the layouts the facts name (ADR-0042)", () => {
  it("rechecks only missing entries whose container exists, not present or absent facts", async () => {
    const facts = [fact("Default view"), fact("sow"), fact("missing")];
    const { steps } = fakeSteps();
    const result = await ensureLayouts(
      {
        steps: {
          ...steps,
          layouts: async () => [
            { container: "a".repeat(32), view: "Default view", entries: [] },
            {
              container: "b".repeat(32),
              view: "sow",
              entries: [{ sysId: "f".repeat(32), relatedList: facts[1]?.list ?? "", position: 0 }],
            },
            { container: null, view: "missing", entries: [] },
          ],
        },
      },
      "itsm",
      facts,
      { modules: [], record: "sections.json" },
      signal,
    );
    expect(result.recheckUnits).toEqual([
      `sys_ui_related_list_entry_${ensureEntryId("itsm", facts[0] ?? fact("Default view"))}`,
    ]);
  });
  it("takes out the generated file of a delivered module that adds no list any more, and commits it (ADR-0095)", async () => {
    const path = "source/global/src/fluent/ensure-incident-relations.now.ts";
    const other = "source/global/src/fluent/ensure-problem-core.now.ts";
    const { steps, files } = fakeSteps({ workspace: { [path]: "// lists", [other]: "// lists" } });
    const delivery = { modules: ["incident-relations", "incident-core"], record: "sections.json" };
    await ensureLayouts({ steps }, "itsm", [], delivery, signal);
    expect([...files.keys()]).toEqual([other]);
  });

  it("takes a list the module dropped out of its file, where somebody else adds the ones it keeps (ADR-0095)", async () => {
    const path = "source/global/src/fluent/ensure-incident-relations.now.ts";
    const kept = fact("Default view");
    const dropped = { ...kept, list: "problem.first_reported_by_task" };
    const entry = (f: ListFact) => `Record({\n    $id: '${ensureEntryId("itsm", f)}',\n})\n`;
    const workspace = { [path]: `// Generated\n${entry(kept)}\n${entry(dropped)}` };
    const { steps, files } = fakeSteps({ workspace });
    const entries = [{ sysId: "f".repeat(32), relatedList: kept.list, position: 0 }];
    const layouts = async () => [{ container: "a".repeat(32), view: "Default view", entries }];
    const delivery = { modules: ["incident-relations"], record: "sections.json" };
    const { written } = await ensureLayouts(
      { steps: { ...steps, layouts } },
      "itsm",
      [kept],
      delivery,
      signal,
    );
    expect(files.get(path)).toBe(`// Generated\n${entry(kept)}`);
    expect(written).toEqual([path]);

    // Nothing of the module's is left in it: the file goes.
    files.set(path, `// Generated\n${entry(dropped)}`);
    await ensureLayouts({ steps: { ...steps, layouts } }, "itsm", [kept], delivery, signal);
    expect(files.has(path)).toBe(false);
  });

  it("finds the default view's container in the global domain, with its entries", async () => {
    const [state] = await readLayouts(instance().reader, [fact("Default view")], signal);
    expect(state).toEqual({
      container: "a".repeat(32),
      view: "Default view",
      entries: [
        { sysId: "e1", relatedList: "task_sla.task", position: 0 },
        { sysId: "e2", relatedList: "task_ci.task", position: 1 },
      ],
    });
  });

  it("finds another view by its name, and says when a view or a layout is not there", async () => {
    const states = await readLayouts(
      instance().reader,
      [fact("sow"), fact("missing view"), fact("Default view", "problem")],
      signal,
    );
    expect(states.map((s) => [s.container, s.view])).toEqual([
      ["b".repeat(32), "v".repeat(32)],
      [null, "missing view"],
      [null, "Default view"],
    ]);
  });
});
