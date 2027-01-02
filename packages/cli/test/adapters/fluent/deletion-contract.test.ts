import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deletionOf } from "@snagentic/core";
import { loadInProcessRuntime } from "../../../src/adapters/fluent/fluent-runtime-loader";
import { SdkToolchain } from "../../../src/adapters/fluent/fluent-toolchain";
import { SDK_BUILD_TIMEOUT } from "../../support/sdk-contract";

// ADR-0095: nobody writes a Now.del for a record an accelerator's new version no longer has, so
// snagentic writes what the SDK builds for one. The platform names some records by what stands
// around them: a column's deletion without its `element` and `table` attributes drops the column,
// and the update set holds it as sys_dictionary_null_null, which deletes nothing in production
// (pdi15, 2027-01-01).

const VIEW = "aaaabbbbccccddddeeeeffff00001111";
const GLOBAL = { path: "source/global", scope: "global", scopeId: "global" };

// One record of each table, by the keys the platform names it by.
const RECORDS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  sys_dictionary: { name: "cmn_cost_center", element: "u_x" },
  sys_documentation: { name: "cmn_cost_center", element: "u_x", language: "en" },
  sys_choice_set: { name: "incident", element: "u_x" },
  sys_ui_list: {
    name: "incident",
    view: "",
    parent: "NULL",
    relationship: "NULL",
    sys_domain: "global",
  },
  sys_ui_related_list: { name: "incident", view: "", sys_domain: "global" },
  sys_ui_section: { name: "incident", view: VIEW, caption: "x & y", sys_domain: "global" },
};

// The default view has no record: a Now.del names it.
const DEFAULT_VIEW = "Now.ref('sys_ui_view', 'Default view', { name: 'NULL' })";

const keysOf = (keys: Readonly<Record<string, string>>) =>
  Object.entries(keys)
    .map(([key, value]) => `${key}: ${value === "" ? DEFAULT_VIEW : JSON.stringify(value)}`)
    .join(", ");

async function builtBySdk(): Promise<readonly string[]> {
  const root = mkdtempSync(join(tmpdir(), "snagentic-deletions-"));
  const dir = join(root, GLOBAL.path);
  mkdirSync(join(dir, "src/fluent"), { recursive: true });
  const config = { scope: "global", scopeId: "global", name: "global", type: "configuration" };
  writeFileSync(join(dir, "now.config.json"), JSON.stringify(config));
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "g", version: "0.0.1" }));
  const lines = Object.entries(RECORDS).map(
    ([table, keys]) => `Now.del('${table}', { ${keysOf(keys)} })`,
  );
  writeFileSync(join(dir, "src/fluent/gone.now.ts"), `${lines.join("\n")}\n`);
  const outcome = await new SdkToolchain(root, loadInProcessRuntime).build(GLOBAL);
  if (!outcome.ok) throw new Error(outcome.message);
  return [...outcome.files.values()];
}

// The elements around a record's fields, without its sys_id: what differs by table.
const around = (xml: string): string[] =>
  [...xml.matchAll(/<(?:sys_[a-z_]+|record_update)(?:\s[^>]*)?>(?=\s*<)/g)].map(([tag]) =>
    tag.replace(/section_id="[^"]*"/, 'section_id=""'),
  );

describe("the deletion written for a record a new version no longer has", () => {
  it(
    "stands in the same elements as the SDK's own, for every table named by its keys",
    async () => {
      const files = await builtBySdk();
      const ours = Object.entries(RECORDS).map(([table, held]) => {
        const keys = Object.keys(held);
        const record = {
          updateName: `${table}_x`,
          table,
          scope: "global",
          scopeId: "global",
          keys,
        };
        return around(deletionOf(record, { sys_id: VIEW, ...held }).xml);
      });
      const text = (tags: readonly string[]) => tags.join("");
      expect(ours.map(text).sort()).toEqual(files.map(around).map(text).sort());
    },
    SDK_BUILD_TIMEOUT,
  );
});
