import { describe, expect, it } from "bun:test";
import {
  type BuiltUnit,
  contentOf,
  type LedgerEntry,
  type Row,
  readUnits,
  unitDigest,
  type VersionDependencies,
  versionChanges,
  withEntries,
} from "@snagentic/core";
import { memoryToolchain, memoryWorkspace } from "../support/memory-authoring";
import { SI_UNIT, scriptInclude, unitSetup, VERSION } from "./unit-fixture";

// What an accelerator's new version does on the instance, read from a build of it beside the
// workspace (ADR-0095): what is new, what changes, what goes and what ServiceNow gets back.

const RULE_ID = "fb44f61c7063b8ebf489767e236ae1f0";
const RULE = `sys_script_${RULE_ID}`;
const PROJECT = "source/x_app";
const signal = new AbortController().signal;

const rule = (name: string): BuiltUnit => ({
  updateName: RULE,
  file: `${RULE}.xml`,
  head: {
    table: "sys_script",
    sysId: RULE_ID,
    action: "INSERT_OR_UPDATE",
    fields: { sys_id: RULE_ID, name, active: "true" },
    referenceNames: {},
  },
  children: [],
});

const onInstance = (fields: Partial<Row> = {}): Row => ({
  sys_id: RULE_ID,
  sys_package: "global",
  sys_scope: "global",
  sys_mod_count: "1",
  sys_updated_on: "2026-10-16 06:30:48",
  sys_update_name: RULE,
  name: "Copy the location to the ticket",
  active: "true",
  ...fields,
});

const SHIPPED = rule("Copy the location to the ticket");

// The record's versions, the newest first: what the install loaded, which holds only the fields
// its definition names, and a save by each of these people since.
function historyOf(
  payloads: ReturnType<typeof unitSetup>["payloads"],
  savedBy: readonly string[] = [],
) {
  const people = ["admin", ...savedBy];
  const loaded = {
    ...SHIPPED.head.fields,
    sys_mod_count: "1",
    sys_updated_on: "2026-10-16 06:30:48",
  };
  return people
    .map((person, i): Row => {
      const fields = i === 0 ? loaded : { ...loaded, sys_mod_count: String(i + 1) };
      payloads.set(`v${i}`, {
        unit: { ...SHIPPED, head: { ...SHIPPED.head, fields } },
        published: true,
      });
      return {
        sys_id: `v${i}`,
        name: RULE,
        payload: `v${i}`,
        source_table: "sys_update_set",
        sys_created_by: person,
        sys_recorded_at: `a${i}`,
      };
    })
    .reverse();
}

// The new version beside the workspace (`after`), and the instance.
function versions(options: {
  readonly after: readonly BuiltUnit[];
  readonly row?: Row | null;
  readonly ledger?: Partial<LedgerEntry>;
  // What the modules installed outside the plan still have.
  readonly installed?: readonly BuiltUnit[];
  // Another name the ledger holds, for a record the platform names by its keys.
  readonly keyed?: string;
  // Who saved the record since it was installed.
  readonly savedBy?: readonly string[];
}) {
  const context = unitSetup();
  const row = options.row === undefined ? onInstance() : options.row;
  context.tables["sys_script"] = row === null ? [] : [row];
  context.tables["sys_update_version"] = historyOf(context.payloads, options.savedBy);
  const helpers = scriptInclude("Helpers.");
  const entry = { build: unitDigest(SHIPPED), instance: VERSION, losses: [], ...options.ledger };
  const ledger = withEntries(
    new Map(),
    "dev",
    new Map([
      [SI_UNIT, { build: unitDigest(helpers), instance: VERSION, losses: [] }],
      [RULE, entry],
      ...(options.keyed === undefined ? [] : [[options.keyed, entry] as const]),
    ]),
  );
  const workspaceOf = (units: readonly BuiltUnit[]) => {
    const memory = memoryWorkspace();
    const project = memory.add("x_app", "a".repeat(32));
    memory.ledgers.set(project.path, ledger);
    const { chain } = memoryToolchain({ builds: new Map([[project.path, units]]) });
    return { workspace: memory.workspace, toolchain: chain };
  };
  const { installed } = options;
  return {
    reader: context.deps.reader,
    queries: context.fake.queries,
    tables: context.tables,
    signal,
    decodeCapture: context.deps.decodeCapture,
    after: workspaceOf([helpers, ...options.after]),
    ...(installed === undefined ? {} : { installed: async () => workspaceOf(installed) }),
  };
}

// That workspace, whose projects do not build.
const broken = (authoring: VersionDependencies["after"]) => ({
  ...authoring,
  toolchain: {
    ...authoring.toolchain,
    build: async () => ({ ok: false as const, message: "ts2304: no such name" }),
  },
});

const changesOf = (deps: VersionDependencies) =>
  versionChanges(deps, { instance: "dev", projects: [PROJECT] });

describe("what a new version changes", () => {
  it("tells new records from those it changes and those it leaves as they are", async () => {
    const added = scriptInclude("New.", "c".repeat(32));
    const { built } = await changesOf(versions({ after: [rule("Another name"), added] }));
    expect(built.map((b) => [b.unit.updateName, b.change])).toEqual([
      [SI_UNIT, "same"],
      [RULE, "changed"],
      [added.updateName, "new"],
    ]);
  });

  it("asks the instance nothing when every record it delivered is still in the version", async () => {
    const deps = versions({ after: [SHIPPED] });
    expect((await changesOf(deps)).deletions).toEqual([]);
    expect(deps.queries).toEqual([]);
  });
});

describe("a record of ours the new version no longer has", () => {
  it("is a deletion, by name, when nobody changed it", async () => {
    const { deletions, problems } = await changesOf(versions({ after: [] }));
    expect(problems).toEqual([]);
    expect(deletions).toEqual([
      {
        table: "sys_script",
        name: "Copy the location to the ticket",
        approved: { table: "sys_script", sysId: RULE_ID, version: VERSION },
      },
    ]);
  });

  it("stops and names it when somebody changed it", async () => {
    const row = onInstance({ active: "false", sys_mod_count: "2" });
    const { deletions, problems } = await changesOf(versions({ after: [], row }));
    expect(deletions).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.reason).toContain(
      '"Copy the location to the ticket" was changed on the instance since we installed it',
    );
    // Saving it by hand as it was is one more save by somebody else: it would stop again.
    expect(problems[0]?.reason).toContain("then delete the record on the instance, and plan again");
  });

  // What the record held when it was installed, as the ledger keeps it.
  const contentThen = async () => {
    const context = unitSetup();
    context.tables["sys_script"] = [onInstance()];
    const copy = (await readUnits(context.deps.reader, [SHIPPED], signal)).get(RULE);
    return copy == null ? "" : contentOf(copy);
  };

  it("goes when only the account that installed it saved it again, holding what we wrote", async () => {
    const content = await contentThen();
    const row = onInstance({ sys_mod_count: "4", sys_updated_by: "admin" });
    const savedBy = ["admin"];
    const saved = await changesOf(versions({ after: [], row, savedBy, ledger: { content } }));
    expect(saved.problems).toEqual([]);
    expect(saved.deletions.map((d) => d.approved)).toMatchObject([
      { sysId: RULE_ID, version: "4|2026-10-16 06:30:48" },
    ]);
    const edited = { ...row, active: "false" };
    const changed = await changesOf(
      versions({ after: [], row: edited, savedBy, ledger: { content } }),
    );
    expect(changed.problems).toHaveLength(1);
  });

  it("stops when somebody else saved it, even where our definition says nothing", async () => {
    const content = await contentThen();
    const row = onInstance({
      sys_mod_count: "4",
      sys_updated_by: "admin",
      filter_condition: "priority=1",
    });
    const savedBy = ["client.admin", "admin"];
    const { deletions, problems } = await changesOf(
      versions({ after: [], row, savedBy, ledger: { content } }),
    );
    expect(deletions).toEqual([]);
    expect(problems).toMatchObject([{ kind: "drift", updateName: RULE }]);
  });

  it("stops when the record's history does not show what we installed", async () => {
    const content = await contentThen();
    const row = onInstance({ sys_mod_count: "4", sys_updated_by: "admin" });
    const deps = versions({
      after: [],
      row,
      ledger: { content, instance: "2|2026-10-16 06:30:48" },
    });
    expect((await changesOf(deps)).problems).toHaveLength(1);
  });

  it("stops when what its history holds cannot be read", async () => {
    const row = onInstance({ sys_mod_count: "4", sys_updated_by: "admin" });
    const deps = versions({
      after: [],
      row,
      savedBy: ["admin"],
      ledger: { content: await contentThen() },
    });
    const reader: VersionDependencies["reader"] = {
      ...deps.reader,
      query: async (query, asked) => {
        // Who saved it, and not whose record it is, which is read first.
        if (query.fields.includes("sys_created_by")) throw new Error("403");
        return deps.reader.query(query, asked);
      },
    };
    expect((await changesOf({ ...deps, reader })).problems).toHaveLength(1);
  });

  it("is nothing when the instance no longer holds it", async () => {
    const { deletions, problems, returned } = await changesOf(versions({ after: [], row: null }));
    expect({ deletions, problems, returned }).toEqual({
      deletions: [],
      problems: [],
      returned: [],
    });
  });

  it("stays when a module installed outside the plan still has it: the record moved there", async () => {
    const { deletions, problems } = await changesOf(versions({ after: [], installed: [SHIPPED] }));
    expect({ deletions, problems }).toEqual({ deletions: [], problems: [] });
  });

  it("is never planned to go while the modules left out do not build", async () => {
    const deps = versions({ after: [], installed: [SHIPPED] });
    const installed = async () => ({ ...(await deps.installed?.()), ...broken(deps.after) });
    const { deletions, problems } = await changesOf({ ...deps, installed });
    expect(deletions).toEqual([]);
    expect(problems).toEqual([
      {
        project: PROJECT,
        updateName: "",
        kind: "build",
        reason: "with the installed modules this plan leaves out: ts2304: no such name",
      },
    ]);
  });

  it("is refused when it was the client's, adopted and then taken out of the source", async () => {
    const { deletions, problems } = await changesOf(
      versions({ after: [], ledger: { adopted: true } }),
    );
    expect(deletions).toEqual([]);
    expect(problems).toMatchObject([{ kind: "removed", updateName: RULE }]);
  });
});

describe("a record of ours that ServiceNow keeps a copy of, dated at its last upgrade", () => {
  // ServiceNow writes one when it deletes a column it has no earlier version of (pdi15, 2027-01-01).
  const copied = (createdOn: string) => {
    const deps = versions({ after: [] });
    const fields = { ...SHIPPED.head.fields, sys_created_on: createdOn };
    return {
      ...deps,
      decodeCapture: (name: string, payload: string) =>
        payload === "copy"
          ? { unit: { ...SHIPPED, head: { ...SHIPPED.head, fields } }, published: true }
          : (deps.decodeCapture?.(name, payload) ?? null),
      copy: {
        sys_id: "copy",
        name: RULE,
        payload: "copy",
        source_table: "sys_upgrade_history",
        sys_created_on: "2026-09-30 10:33:32",
        sys_recorded_at: "0",
      },
    };
  };

  it("is a deletion: the record was created after that upgrade", async () => {
    const { copy, tables, ...deps } = copied("2026-10-16 06:30:48");
    tables["sys_update_version"]?.push(copy);
    const { deletions, returned } = await changesOf(deps);
    expect(deletions.map((d) => d.name)).toEqual(["Copy the location to the ticket"]);
    expect(returned).toEqual([]);
  });

  it("is ServiceNow's when the record is older than the upgrade", async () => {
    const { copy, tables, ...deps } = copied("2011-03-02 09:00:00");
    tables["sys_update_version"]?.push(copy);
    const { deletions, returned } = await changesOf(deps);
    expect(deletions).toEqual([]);
    expect(returned.map((r) => r.name)).toEqual(["Copy the location to the ticket"]);
  });
});

describe("a field of ours the new version no longer has", () => {
  it("is a deletion that says which table it is on", async () => {
    const field = "sys_dictionary_incident_u_old";
    const deps = versions({ after: [], row: null, ledger: {}, keyed: field });
    deps.tables["sys_dictionary"] = [
      onInstance({ sys_update_name: field, name: "incident", element: "u_old", sys_name: "Old" }),
    ];
    const { deletions, problems } = await changesOf(deps);
    expect(problems).toEqual([]);
    expect(deletions).toMatchObject([
      { table: "sys_dictionary", name: "Old", column: { table: "incident", field: "u_old" } },
    ]);
  });
});

describe("a list layout of ours the new version no longer has", () => {
  const layout = (updateName: string, view: string) => {
    const deps = versions({ after: [], row: null, keyed: updateName });
    const row = { sys_update_name: updateName, name: "incident", view, sys_domain: "global" };
    deps.tables["sys_ui_list"] = [onInstance(row)];
    return changesOf(deps);
  };

  it("is a deletion in the default view", async () => {
    const { deletions, problems } = await layout("sys_ui_list_incident_null", "");
    expect(problems).toEqual([]);
    expect(deletions).toMatchObject([{ table: "sys_ui_list", name: "incident" }]);
  });

  // The instance takes the view for its name, makes an empty view called that, and records the
  // deletion under it, which deletes nothing where it is promoted to (pdi15, 2027-01-01).
  it("stops and names it in any other view", async () => {
    const { deletions, problems } = await layout("sys_ui_list_incident_night", "d".repeat(32));
    expect(deletions).toEqual([]);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.reason).toContain('"incident"');
    expect(problems[0]?.reason).toContain("delete it on the instance");
  });
});

describe("a record a Now.del names", () => {
  const byId: BuiltUnit = {
    ...SHIPPED,
    head: { ...SHIPPED.head, action: "DELETE", fields: { sys_id: RULE_ID } },
  };

  it("is a deletion by name while the instance holds it", async () => {
    const { deletions, built } = await changesOf(versions({ after: [byId] }));
    expect(built.map((b) => b.unit.updateName)).toEqual([SI_UNIT]);
    expect(deletions).toEqual([
      {
        table: "sys_script",
        name: "Copy the location to the ticket",
        approved: { table: "sys_script", sysId: RULE_ID, version: VERSION },
      },
    ]);
  });

  it("is nothing once it is gone", async () => {
    expect((await changesOf(versions({ after: [byId], row: null }))).deletions).toEqual([]);
  });
});

describe("a record of ServiceNow's the version no longer changes", () => {
  it("goes back to ServiceNow, and is never a deletion", async () => {
    const row = onInstance({ sys_package: "b".repeat(32) });
    const { deletions, returned, released } = await changesOf(versions({ after: [], row }));
    expect(deletions).toEqual([]);
    expect(returned).toEqual([
      { table: "sys_script", name: "Copy the location to the ticket", restored: false },
    ]);
    expect(released).toEqual([RULE]);
  });

  it("stays ours when a module installed outside the plan still changes it", async () => {
    const row = onInstance({ sys_package: "b".repeat(32) });
    const changes = await changesOf(versions({ after: [], row, installed: [SHIPPED] }));
    expect(changes).toMatchObject({ returned: [], released: [], deletions: [] });
  });
});

describe("a version that does not build", () => {
  it("is a problem when the workspace lost its project, and never an empty plan", async () => {
    const deps = versions({ after: [SHIPPED] });
    const projects = [PROJECT, "source/global"];
    const changes = await versionChanges(deps, { instance: "dev", projects });
    expect(changes.problems).toEqual([
      {
        project: "source/global",
        updateName: "",
        kind: "build",
        reason: "the workspace has no Fluent project there: its now.config.json is missing",
      },
    ]);
  });

  it("is a problem, with what the build said", async () => {
    const deps = versions({ after: [] });
    const after = broken(deps.after);
    const { problems } = await versionChanges(
      { ...deps, after },
      { instance: "dev", projects: [PROJECT] },
    );
    expect(problems).toMatchObject([{ kind: "build", reason: "ts2304: no such name" }]);
  });
});
