import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { type ExistingRecords, installPlanDocument, planInstall } from "@snagentic/core";
import { memoryPacks, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The plan says which of the client's rows find a record that is already on the instance, before
// anything is approved (ADR-0087).
const anchor = (entity: string, key: string) =>
  createHash("sha256").update(`anchor/itsm/foundation/${entity}/${key}`).digest("hex").slice(0, 32);

const entity = (name: string, target: string, more: Record<string, unknown> = {}) => ({
  entity: name,
  table: `u_acc_imp_${name}`,
  target,
  key: ["name"],
  ownOnly: true,
  columns: { name: { required: true, field: "name" } },
  ...more,
});

const USER = entity("user", "sys_user", {
  key: ["user_name"],
  columns: { user_name: { required: true, field: "user_name" } },
});

type Rows = Record<string, readonly string[]>;

function deps(entities: readonly unknown[], rows: Rows, existing?: ExistingRecords) {
  const pack = {
    pack: { id: "itsm", version: "0.27.0", requires: { snagentic: ">=2.0.0" } },
    modules: { foundation: { label: "ITSM: foundation", components: [], data: entities } },
    files: { "modules/foundation/source/global/src/fluent/f.now.ts": "// foundation" },
  };
  const template = (file: string) => {
    const name = file.replace(".csv", "");
    const values = rows[name];
    if (values === undefined) return null;
    const column = name === "user" ? "user_name" : "name";
    return { columns: [column], rows: values.map((v) => [v]) };
  };
  return {
    packs: memoryPacks({ itsm: packFiles(pack) }),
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
      read: async (_directory: string, file: string) => template(file),
      parse: () => ({ columns: ["name"], rows: [["Demo team"]] }),
    },
    schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
    ...(existing === undefined ? {} : { existing }),
  };
}

const query = (source: { kind: "directory"; directory: string } | { kind: "demo" }) => ({
  pack: "itsm",
  instance: { root: "/w", name: "dev1", kind: "development" },
  source,
  snagentic: "2.40.0",
  signal: new AbortController().signal,
});
const CLIENT = query({ kind: "directory", directory: "/data" });

// The instance's records by table, and what was asked of it.
function instance(records: Record<string, { value: string; sysId: string }[]>) {
  const asked: string[] = [];
  const existing: ExistingRecords = {
    find: async (table, field, values) => {
      asked.push(`${table}.${field}: ${values.join(", ")}`);
      const wanted = new Set(values.map((v) => v.toLowerCase()));
      const found = (records[table] ?? []).filter((r) => wanted.has(r.value.toLowerCase()));
      return { found, unread: values.filter((v) => v.includes("^")) };
    },
  };
  return { existing, asked };
}

describe("what the plan says is already on the instance", () => {
  it("counts the client's records apart from those an earlier load created", async () => {
    const { existing, asked } = instance({
      sys_user_group: [
        { value: "Network Team", sysId: "a1" },
        { value: "Service Desk", sysId: anchor("group", "Service Desk") },
      ],
    });
    const rows = { group: ["Network Team", "Service Desk", "Major Incident Team"] };
    const plan = await planInstall(
      deps([entity("group", "sys_user_group")], rows, existing),
      CLIENT,
    );
    expect(plan.data.existing).toEqual([
      { entity: "group", rows: 3, kept: 1, loaded: 1, several: [], unread: [] },
    ]);
    expect(asked).toEqual(["sys_user_group.name: Network Team, Service Desk, Major Incident Team"]);
    const document = installPlanDocument(plan);
    expect(document).toContain("| Entity | Rows | New | Yours, kept as they are | Loaded before |");
    expect(document).toContain("| group | 3 | 1 | 1 | 1 |");
  });

  it("finds a record whatever the case of its name, as the instance does", async () => {
    const { existing } = instance({ sys_user_group: [{ value: "NETWORK TEAM", sysId: "a1" }] });
    const plan = await planInstall(
      deps([entity("group", "sys_user_group")], { group: ["Network Team"] }, existing),
      CLIENT,
    );
    expect(plan.data.existing?.[0]).toMatchObject({ kept: 1, loaded: 0 });
  });

  it("points to a row whose name several records have by its number, never by the name", async () => {
    const { existing } = instance({
      sys_user: [
        { value: "ana.ruiz", sysId: "u1" },
        { value: "ana.ruiz", sysId: "u2" },
      ],
    });
    const plan = await planInstall(
      deps([USER], { user: ["leo.marti", "ana.ruiz"] }, existing),
      CLIENT,
    );
    expect(plan.data.existing?.[0]).toMatchObject({ kept: 1, several: [2] });
    const document = installPlanDocument(plan);
    expect(document).toContain("user, row 2: several records have this name");
    expect(document).not.toContain("ana.ruiz");
  });

  it("says which rows it could not look up", async () => {
    const { existing } = instance({});
    const plan = await planInstall(
      deps([entity("group", "sys_user_group")], { group: ["A^B", "Desk"] }, existing),
      CLIENT,
    );
    expect(plan.data.existing?.[0]).toMatchObject({ unread: [1] });
    expect(installPlanDocument(plan)).toContain("group, row 1: not looked up");
  });

  it("asks only for the entities the pack marks, with rows, and for the client's data", async () => {
    const plain = entity("choice", "sys_choice", { ownOnly: undefined });
    // A second pass on another entity's records: the first pass already says what is there.
    const again = entity("group_owner", "sys_user_group", { ownOnly: "group" });
    const entities = [entity("group", "sys_user_group"), USER, plain, again];
    const rows = { group: ["Desk"], user: [], choice: ["x"], group_owner: ["Desk"] };
    const client = instance({});
    await planInstall(deps(entities, rows, client.existing), CLIENT);
    expect(client.asked).toEqual(["sys_user_group.name: Desk"]);
    const demo = instance({});
    const plan = await planInstall(deps(entities, rows, demo.existing), query({ kind: "demo" }));
    expect(demo.asked).toEqual([]);
    expect(plan.data.existing).toBeUndefined();
  });

  it("keeps the plan's id when a record appears between the plan and the install", async () => {
    const plan = (records: Parameters<typeof instance>[0]) =>
      planInstall(
        deps([entity("group", "sys_user_group")], { group: ["Desk"] }, instance(records).existing),
        CLIENT,
      );
    const before = await plan({});
    const after = await plan({ sys_user_group: [{ value: "Desk", sysId: "a1" }] });
    expect(after.planId).toBe(before.planId);
  });

  it("says nothing where the caller reads no records", async () => {
    const plan = await planInstall(
      deps([entity("group", "sys_user_group")], { group: ["Desk"] }),
      CLIENT,
    );
    expect(plan.data.existing).toBeUndefined();
    expect(installPlanDocument(plan)).not.toContain("Yours, kept as they are");
  });
});
