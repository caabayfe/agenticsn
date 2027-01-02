import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ColumnList,
  columnListSource,
  type ListColumnFact,
  listColumnId,
  placedColumns,
} from "@snagentic/core";
import { loadInProcessRuntime } from "../../../src/adapters/fluent/fluent-runtime-loader";
import { SdkToolchain } from "../../../src/adapters/fluent/fluent-toolchain";
import { SDK_BUILD_TIMEOUT } from "../../support/sdk-contract";

// ADR-0042 list_column: the platform replaces a list with the update's columns, so the SDK must
// build the restated source into one update that names the list as the platform does, and holds
// every column. A view that is not named leaves the update on the default view.

const PROJECT = {
  path: "source/sn_itsm_gen_ai",
  scope: "sn_itsm_gen_ai",
  scopeId: "220c1cc4c3f36110fc97070e9140ddc7",
};
const LIST = "2e3105f743185610271d1febb7b8f234";
const VIEW = "f5c0a49877413010dc2c885d9f5a999e";

// Service Operations Workspace's list of incidents, as ServiceNow's AI application ships it.
const SHIPPED = [
  "number",
  "short_description",
  "caller_id",
  "sn_ai_sentiment.sentiment",
  "sn_ai_sentiment.sentiment_trend",
  "priority",
  "state",
  "business_service",
  "assignment_group",
  "assigned_to",
  "sys_updated_on",
  "sys_updated_by",
];

const FACT: ListColumnFact = {
  capability: "incident-core",
  kind: "list_column",
  table: "incident",
  view: "sow",
  column: "service_offering",
  inPlaceOf: "business_service",
  note: "agents see the application",
};

const list = (view: string, viewId: string): ColumnList & { readonly sysId: string } => ({
  sysId: LIST,
  scope: { name: PROJECT.scope, sysId: PROJECT.scopeId },
  table: "incident",
  view,
  viewId,
  columns: SHIPPED.map((column, position) => ({
    sysId: position.toString(16).padStart(32, "a"),
    column,
    position,
    totals: column === "priority" ? ["sum"] : [],
  })),
});

const SOURCE = "src/fluent/ensure-columns-incident-sow.now.ts";

const sourceOf = (state: ReturnType<typeof list>) =>
  columnListSource(state, placedColumns("itsm", state, [FACT], []));

function projectWith(state: ReturnType<typeof list>) {
  const root = mkdtempSync(join(tmpdir(), "snagentic-list-"));
  const dir = join(root, PROJECT.path);
  mkdirSync(join(dir, "src/fluent"), { recursive: true });
  const config = {
    scope: PROJECT.scope,
    scopeId: PROJECT.scopeId,
    name: "x",
    type: "configuration",
  };
  writeFileSync(join(dir, "now.config.json"), JSON.stringify(config));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "x", version: "0.0.1" }));
  writeFileSync(join(dir, SOURCE), sourceOf(state));
  return { root, dir };
}

async function unitsOf(root: string) {
  const outcome = await new SdkToolchain(root, loadInProcessRuntime).build(PROJECT);
  if (!outcome.ok) throw new Error(outcome.message);
  return outcome.units;
}

const built = (state: ReturnType<typeof list>) => unitsOf(projectWith(state).root);

describe("a list restated with one column swapped, as the SDK builds it", () => {
  it(
    "is one update named for its table and view, with every column in its place",
    async () => {
      const units = await built(list("sow", VIEW));
      expect(units.map((u) => u.updateName)).toEqual(["sys_ui_list_incident_sow"]);
      const [unit] = units;
      expect(unit?.head).toMatchObject({ table: "sys_ui_list", sysId: LIST });
      expect(unit?.head.fields).toMatchObject({
        name: "incident",
        view: VIEW,
        sys_domain: "global",
      });
      expect(unit?.head.referenceNames["view"]).toBe("sow");
      expect(unit?.children.map((c) => [c.fields["position"], c.fields["element"]])).toEqual(
        SHIPPED.map((column, i) => [String(i), i === 7 ? "service_offering" : column]),
      );
      expect(unit?.children[7]?.sysId).toBe(listColumnId("itsm", FACT));
      expect(unit?.children.filter((c) => c.fields["sum"] === "true")).toHaveLength(1);
    },
    SDK_BUILD_TIMEOUT,
  );

  // Saving a list's layout deletes it and makes another, every id new, while the project's keys.ts
  // still names the list by its first id: the SDK builds that one, and its columns go with it.
  it(
    "keeps every column of a list the client saved again after its keys were generated",
    async () => {
      const { root, dir } = projectWith(list("sow", VIEW));
      expect((await (await loadInProcessRuntime()).build(dir)).success).toBe(true);
      const shipped = list("sow", VIEW);
      const theirs = { sysId: "f".repeat(32), column: "active", position: 12, totals: [] };
      const saved = {
        ...shipped,
        sysId: "9c5b40a1932d9f1004d5b70b6aba10a5",
        columns: [...shipped.columns.map((c) => ({ ...c, sysId: `b${c.sysId.slice(1)}` })), theirs],
      };
      writeFileSync(join(dir, SOURCE), sourceOf(saved));
      const [unit, ...others] = await unitsOf(root);
      expect(others).toEqual([]);
      expect(unit?.updateName).toBe("sys_ui_list_incident_sow");
      expect(unit?.children.map((c) => c.fields["element"])).toEqual([
        ...SHIPPED.map((column) => (column === "business_service" ? "service_offering" : column)),
        "active",
      ]);
      const owners = new Set(unit?.children.map((c) => c.fields["list_id"]));
      expect([...owners]).toEqual([unit?.head.sysId ?? ""]);
    },
    SDK_BUILD_TIMEOUT,
  );

  it(
    "names the default view's list as the platform does",
    async () => {
      const [unit] = await built(list("Default view", "Default view"));
      expect(unit?.updateName).toBe("sys_ui_list_incident_null");
      expect(unit?.head.referenceNames["view"]).toBe("NULL");
    },
    SDK_BUILD_TIMEOUT,
  );
});
