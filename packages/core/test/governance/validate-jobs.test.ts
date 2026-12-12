import { describe, expect, it } from "bun:test";
import { type JobKind, type ScriptContext, validate } from "@snagentic/core";
import { fakeChecker, governanceOf, unitOf } from "../support/fake-governance";

// validate and the jobs a module's actions run (ADR-0066, jobs by risk): each job's script is
// checked with the kind module.yaml declares for it.

const APP = "source/x_acme_app";
const job = (name: string) =>
  unitOf("sysauto_script", { description: "Runs once", name, script: "gs.info('x');" });
const SETTINGS: JobKind = { kind: "settings" };
const JOB_NAME = "ACC action: switch on";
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
    // Each job's own script, then each job with its includes, under the job rules.
    expect(seen.map((s) => s.context.job)).toEqual([SETTINGS, DATA, SETTINGS, DATA]);
    expect(seen.filter((s) => s.ruleIds.includes("SN-MNT-020")).map((s) => s.context.job)).toEqual([
      SETTINGS,
      DATA,
    ]);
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
    const tables = ["sys_metadata", "sys_ui_policy"];
    expect(seen.map((s) => s.context.configurationTables)).toEqual([tables, [], tables, []]);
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

  it("checks a job with the pack script includes it reaches, at each file's own line", async () => {
    // The fake checker reports each /*rule*/ marker at its line in the joined program.
    const helper = "var ACCHelper = Class.create();\nnew ACCLog(); /*SN-MNT-020*/";
    const log = "var ACCLog = Class.create();\n\nx(); /*SN-MNT-020*/";
    const other = "var ACCOther = Class.create(); /*SN-MNT-020*/";
    const include = (name: string, script: string) =>
      unitOf("sys_script_include", { description: "Helper", name, script });
    const runner = unitOf("sysauto_script", {
      description: "Runs once",
      name: JOB_NAME,
      script: "new global.ACCHelper().run(); /*SN-MNT-020*/",
    });
    const seen: { ruleIds: readonly string[]; context: ScriptContext }[] = [];
    const deps = governanceOf(
      {
        [APP]: {
          now: [
            runner,
            include("ACCHelper", helper),
            include("ACCLog", log),
            include("ACCOther", other),
          ],
          base: [],
          scripts: new Map([
            ["src/server/ACCHelper.js", helper],
            ["src/server/ACCLog.js", log],
          ]),
        },
      },
      { checker: fakeChecker(seen) },
    );
    const result = await validate(deps, {
      base: "HEAD",
      jobs: new Map<string, JobKind>([[JOB_NAME, SETTINGS]]),
    });
    const job = result.findings.filter((f) => f.ruleId === "SN-MNT-020");
    expect(job.map((f) => [f.path, f.line])).toEqual([
      [`${APP}/src/server/ACCHelper.js`, 2],
      [`${APP}/src/server/ACCLog.js`, 3],
      [`${APP}/${runner.updateName}`, 1],
    ]);
    const program = seen.find((s) => s.ruleIds.length === 2);
    expect(program?.ruleIds).toEqual(["SN-MNT-020", "SN-MNT-021"]);
    expect(program?.context).toMatchObject({ className: "sysauto_script", job: SETTINGS });
    const own = seen.filter((s) => s.context.className === "sysauto_script" && s !== program);
    expect(own.every((s) => !s.ruleIds.includes("SN-MNT-020"))).toBe(true);
  });

  it("checks a job named by a module even when the change left it as it was", async () => {
    const runner = unitOf("sysauto_script", {
      description: "Runs once",
      name: JOB_NAME,
      script: "x(); /*SN-MNT-020*/",
    });
    const deps = governanceOf(
      { [APP]: { now: [runner], base: [runner] } },
      { checker: fakeChecker() },
    );
    const result = await validate(deps, {
      base: "HEAD",
      include: [APP],
      jobs: new Map<string, JobKind>([[JOB_NAME, SETTINGS]]),
    });
    expect(result.findings.map((f) => f.ruleId)).toEqual(["SN-MNT-020"]);
  });
});
