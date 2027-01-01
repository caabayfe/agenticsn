import { describe, expect, it } from "bun:test";
import {
  type BuiltUnit,
  contentOf,
  type LedgerEntry,
  type Row,
  readUnits,
  unitDigest,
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

// The workspace as installed (`before`), the new version beside it (`after`), and the instance.
function versions(options: {
  readonly after: readonly BuiltUnit[];
  readonly row?: Row | null;
  readonly ledger?: Partial<LedgerEntry>;
  // What the modules installed outside the plan still have.
  readonly installed?: readonly BuiltUnit[];
}) {
  const context = unitSetup();
  const row = options.row === undefined ? onInstance() : options.row;
  context.tables["sys_script"] = row === null ? [] : [row];
  const helpers = scriptInclude("Helpers.");
  const entry = { build: unitDigest(SHIPPED), instance: VERSION, losses: [], ...options.ledger };
  const ledger = withEntries(
    new Map(),
    "dev",
    new Map([
      [SI_UNIT, { build: unitDigest(helpers), instance: VERSION, losses: [] }],
      [RULE, entry],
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
    signal,
    before: workspaceOf([helpers, SHIPPED]),
    after: workspaceOf([helpers, ...options.after]),
    ...(installed === undefined ? {} : { installed: async () => workspaceOf(installed) }),
  };
}

const changesOf = (deps: ReturnType<typeof versions>) =>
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
  });

  it("goes when it was saved again with what it held, or put back as it was", async () => {
    const context = unitSetup();
    context.tables["sys_script"] = [onInstance()];
    const copy = (await readUnits(context.deps.reader, [SHIPPED], signal)).get(RULE);
    const content = copy == null ? "" : contentOf(copy);
    const row = onInstance({ sys_mod_count: "4" });
    const saved = await changesOf(versions({ after: [], row, ledger: { content } }));
    expect(saved.deletions.map((d) => d.approved)).toMatchObject([
      { sysId: RULE_ID, version: "4|2026-10-16 06:30:48" },
    ]);
    const edited = onInstance({ sys_mod_count: "4", active: "false" });
    const changed = await changesOf(versions({ after: [], row: edited, ledger: { content } }));
    expect(changed.problems).toHaveLength(1);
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
    const { deletions, returned } = await changesOf(versions({ after: [], row }));
    expect(deletions).toEqual([]);
    expect(returned).toEqual([
      { table: "sys_script", name: "Copy the location to the ticket", restored: false },
    ]);
  });
});

describe("a version that does not build", () => {
  it("is a problem, with what the build said", async () => {
    const deps = versions({ after: [] });
    const broken = { build: async () => ({ ok: false as const, message: "ts2304: no such name" }) };
    const after = { ...deps.after, toolchain: { ...deps.after.toolchain, ...broken } };
    const { problems } = await versionChanges(
      { ...deps, after },
      { instance: "dev", projects: [PROJECT] },
    );
    expect(problems).toMatchObject([{ kind: "build", reason: "ts2304: no such name" }]);
  });
});
