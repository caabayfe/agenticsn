import { describe, expect, it } from "bun:test";
import { type JobKind, type ScriptContext, validate } from "@snagentic/core";
import { fakeChecker, governanceOf, unitOf } from "../support/fake-governance";

// validate and the jobs a module's actions run (ADR-0066, jobs by risk): each job's script is
// checked with the kind module.yaml declares for it.

const APP = "source/x_acme_app";
const job = (name: string) =>
  unitOf("sysauto_script", { description: "Runs once", name, script: "gs.info('x');" });
const SETTINGS: JobKind = { kind: "settings" };
const DATA: JobKind = { kind: "data", table: "problem", query: "active=true" };

async function contexts(
  units: ReturnType<typeof job>[],
  jobs?: ReadonlyMap<string, JobKind>,
): Promise<{ ruleIds: readonly string[]; context: ScriptContext }[]> {
  const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
  await validate(
    governanceOf({ [APP]: { now: units, base: [] } }, { checker: fakeChecker(seen) }),
    {
      base: "HEAD",
      ...(jobs === undefined ? {} : { jobs }),
    },
  );
  return seen;
}

describe("validate and a module's jobs", () => {
  it("passes each job the kind its module declares, with the job rules", async () => {
    const seen = await contexts(
      [job("ACC action: switch on"), job("ACC backfill: approvals")],
      new Map<string, JobKind>([
        ["ACC action: switch on", SETTINGS],
        ["ACC backfill: approvals", DATA],
      ]),
    );
    expect(seen.map((s) => s.context.job)).toEqual([SETTINGS, DATA]);
    expect(seen[0]?.ruleIds).toEqual(expect.arrayContaining(["SN-MNT-020", "SN-MNT-021"]));
  });

  it("passes no kind to a job no module names, or when no module is given", async () => {
    const named = new Map([["ACC action: switch on", SETTINGS]]);
    expect((await contexts([job("ACC nightly")], named)).map((s) => s.context.job)).toEqual([null]);
    expect((await contexts([job("ACC action: switch on")])).map((s) => s.context.job)).toEqual([
      null,
    ]);
  });

  it("passes no kind to another class's record of the same name", async () => {
    const include = unitOf("sys_script_include", {
      description: "Helper",
      name: "ACC action: switch on",
      script: "x",
    });
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    await validate(
      governanceOf({ [APP]: { now: [include], base: [] } }, { checker: fakeChecker(seen) }),
      { base: "HEAD", jobs: new Map([["ACC action: switch on", SETTINGS]]) },
    );
    expect(seen[0]?.context.job).toBeNull();
    expect(seen[0]?.ruleIds).not.toContain("SN-MNT-020");
  });

  it("passes a settings job the tables the instance's catalog says are configuration", async () => {
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    let read = 0;
    const catalog = async () => {
      read += 1;
      return {
        parents: {
          sys_metadata: null,
          sys_ui_policy: "sys_metadata",
          incident: "task",
          task: null,
        },
        scopes: {},
        typedFields: {},
      };
    };
    await validate(
      governanceOf(
        {
          [APP]: { now: [job("ACC action: switch on"), job("ACC backfill: approvals")], base: [] },
        },
        { checker: fakeChecker(seen), catalog },
      ),
      {
        base: "HEAD",
        jobs: new Map<string, JobKind>([
          ["ACC action: switch on", SETTINGS],
          ["ACC backfill: approvals", DATA],
        ]),
      },
    );
    expect(seen.map((s) => s.context.configurationTables)).toEqual([
      ["sys_metadata", "sys_ui_policy"],
      [],
    ]);
    expect(read).toBe(1);
  });

  it("reads no catalog when no settings job is checked", async () => {
    let read = 0;
    const catalog = async () => {
      read += 1;
      return null;
    };
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    await validate(
      governanceOf(
        { [APP]: { now: [job("ACC nightly")], base: [] } },
        { checker: fakeChecker(seen), catalog },
      ),
      { base: "HEAD" },
    );
    expect(read).toBe(0);
    expect(seen[0]?.context.configurationTables).toEqual([]);
  });
});
