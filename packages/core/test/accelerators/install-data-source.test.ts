import { describe, expect, it } from "bun:test";
import { DataSourceRequiredError, installPlanDocument, planInstall } from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// --data or --demo names where an install's data comes from. A selection that loads no data has
// nothing to choose, so it installs with neither; one that has data still needs the choice.
const PACK = { id: "agents", version: "0.1.0", requires: { snagentic: ">=2.0.0" } };
const SOURCE = { "modules/agents/source/global/src/fluent/agents.now.ts": "// agents" };
const LOCATION = {
  entity: "location",
  table: "imp_location",
  key: ["name"],
  after: [],
  columns: { name: { required: true } },
};
const SETTING = {
  property: "glide.knowman.task_kb",
  table: "kb_knowledge_base",
  by: "title",
  default: "IT Self-Help",
  note: "the knowledge base knowledge from incidents goes to",
};

const fixture = (module: Record<string, unknown>): PackFixture => ({
  pack: PACK,
  modules: { agents: { label: "Agents", components: [], ...module } },
  files: SOURCE,
});

const query = (source: { readonly kind: "none" } | { readonly kind: "demo" }) => ({
  pack: "agents",
  instance: { root: "/w", name: "pdi15", kind: "development" },
  source,
  snagentic: "2.34.0",
  signal: new AbortController().signal,
});

function deps(pack: PackFixture) {
  return {
    packs: memoryPacks({ agents: packFiles(pack) }),
    inventory: { read: async () => [] },
    workspace: {
      mirrorCommit: async () => "m1",
      ...unedited,
      installReports: async () => [],
      installedModules: async () => [],
      includes: async () => true,
      present: async () => [],
      parse: (text: string) => JSON.parse(text),
      previous: async () => ({ written: [], kept: [] }),
      pendingSource: async () => [],
      commit: async () => "c",
      merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
    },
    rehearsal: memoryRehearsal().rehearsal,
    updateSets: { open: async () => [] },
    catalog: { available: async () => [], installed: async () => [] },
    templates: {
      tracked: async () => false,
      read: async () => null,
      parse: () => ({ columns: [], rows: [] }),
    },
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
  };
}

describe("the data source of an install", () => {
  it("installs a pack whose modules load no data without --data or --demo", async () => {
    const plan = await planInstall(deps(fixture({})), query({ kind: "none" }));
    expect(plan.problems).toEqual([]);
    expect(plan.modules.map((m) => m.id)).toEqual(["agents"]);
    expect(plan.data).toMatchObject({ source: "none", entities: [] });
    const document = installPlanDocument(plan);
    expect(document).not.toContain("--demo");
    expect(document).not.toContain("--data");
    expect(document).toContain("no data loaded");
  });

  it("still needs --data or --demo when a module loads data", async () => {
    const pack = fixture({ data: [LOCATION] });
    await expect(planInstall(deps(pack), query({ kind: "none" }))).rejects.toThrow(
      DataSourceRequiredError,
    );
  });

  it("still needs --data or --demo when the selection holds a demo module", async () => {
    const pack: PackFixture = {
      pack: PACK,
      modules: {
        agents: { label: "Agents", components: [] },
        showcase: { label: "Showcase", components: [], dependsOn: ["agents"], demo: true },
      },
      files: SOURCE,
    };
    await expect(planInstall(deps(pack), query({ kind: "none" }))).rejects.toThrow(
      DataSourceRequiredError,
    );
  });

  it("still needs --data or --demo when a module names settings a client file can choose", async () => {
    const pack = fixture({ settings: [SETTING] });
    await expect(planInstall(deps(pack), query({ kind: "none" }))).rejects.toThrow(
      DataSourceRequiredError,
    );
  });

  it("still needs --data or --demo when a component brings its own demo data", async () => {
    const pack = fixture({ components: [{ kind: "app", id: "sn_dex", demoData: true }] });
    await expect(planInstall(deps(pack), query({ kind: "none" }))).rejects.toThrow(
      DataSourceRequiredError,
    );
  });

  it("keeps --demo working for a dataless selection", async () => {
    const plan = await planInstall(deps(fixture({})), query({ kind: "demo" }));
    expect(plan.problems).toEqual([]);
    expect(plan.data.source).toBe("demo");
  });
});
