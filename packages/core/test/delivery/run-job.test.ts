import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import {
  JobNotFoundError,
  JobStillRunningError,
  PLATFORM_ACTIONS_SET,
  type Row,
  runJobOnce,
  shippedJob,
  writeApart,
} from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

// run-job (ADR-0066, as amended by the spikes): the job is scheduled to run once, a few seconds
// ahead, as the installer user, so ServiceNow's own scheduler runs it and its writes land in the
// installer's current update set; then its fields are put back as shipped.

const LIVE = new AbortController().signal;
const SCRIPT = "(function(){ gs.info('hello'); })();";
const JOB = {
  sys_id: "job1",
  name: "ACC action: Now Assist and its panel",
  active: "true",
  run_type: "on_demand",
  run_start: "2026-01-01 00:00:00",
  run_as: "admin1",
  script: SCRIPT,
};

function instance(extra: Record<string, Row[]> = {}) {
  const fake = fakeInstance({
    sys_user: [{ sys_id: "u1", user_name: "installer" }],
    sys_user_preference: [{ sys_id: "p1", user: "u1", name: "sys_update_set", value: "mine" }],
    sysauto_script: [{ ...JOB }],
    ...extra,
  });
  const session = { reader: fake.reader, writer: fake.reader.writer, signal: LIVE };
  return { tables: fake.tables, session };
}

// A clock that moves on with every sleep, and runs `onSleep` each time.
function clock(onSleep: (n: number) => void = () => {}) {
  let ms = Date.parse("2026-12-06T00:00:00Z");
  let n = 0;
  return {
    now: () => new Date(ms),
    sleep: async (wait: number) => {
      ms += wait;
      n += 1;
      onSleep(n);
    },
  };
}

const LIMITS = { startInMs: 15_000, pollMs: 5_000, maxWaitMs: 60_000 };

describe("finding a shipped job by name", () => {
  it("reads the job's fields and a hash of its script", async () => {
    const { session } = instance();
    expect(await shippedJob(session, JOB.name)).toEqual({
      sysId: "job1",
      name: JOB.name,
      active: "true",
      runType: "on_demand",
      runStart: "2026-01-01 00:00:00",
      runAs: "admin1",
      scriptHash: createHash("sha256").update(SCRIPT).digest("hex"),
    });
  });

  it("refuses a job the instance does not have, or has twice", async () => {
    const { session } = instance();
    await expect(shippedJob(session, "ACC action: nothing")).rejects.toBeInstanceOf(
      JobNotFoundError,
    );
    const twice = instance({ sysauto_script: [{ ...JOB }, { ...JOB, sys_id: "job2" }] });
    await expect(shippedJob(twice.session, JOB.name)).rejects.toThrow(
      "2 scheduled script jobs are named ACC action: Now Assist and its panel",
    );
  });
});

describe("running a shipped job once", () => {
  it("schedules it once, as the installer, waits for the scheduler, and puts it back", async () => {
    const { tables, session } = instance({
      // The trigger ServiceNow's scheduler made when the job was saved: gone once it ran.
      sys_trigger: [{ sys_id: "t1", document_key: "job1" }],
    });
    const seen: Row[] = [];
    const ticking = clock((n) => {
      seen.push({ ...(tables["sysauto_script"]?.[0] ?? {}) });
      if (n === 4) tables["sys_trigger"] = [];
    });
    const job = await shippedJob(session, JOB.name);
    const run = await runJobOnce(session, ticking, { job, username: "installer" }, LIMITS);
    expect(run.seconds).toBe(20);
    expect(seen[0]).toMatchObject({
      active: "true",
      run_type: "once",
      run_start: "2026-12-06 00:00:15",
      run_as: "u1",
    });
    expect(tables["sysauto_script"]?.[0]).toMatchObject({
      active: "true",
      run_type: "on_demand",
      run_start: "2026-01-01 00:00:00",
      run_as: "admin1",
    });
  });

  it("stops after its time limit, saying the job may still run, and still puts it back", async () => {
    const { tables, session } = instance({ sys_trigger: [{ sys_id: "t1", document_key: "job1" }] });
    const job = await shippedJob(session, JOB.name);
    const run = runJobOnce(session, clock(), { job, username: "installer" }, LIMITS);
    await expect(run).rejects.toBeInstanceOf(JobStillRunningError);
    expect(tables["sysauto_script"]?.[0]?.["run_type"]).toBe("on_demand");
  });

  it("captures the job's changes in snagentic's platform actions set, set to ignore", async () => {
    const { tables, session } = instance();
    const job = await shippedJob(session, JOB.name);
    await writeApart(session, "installer", PLATFORM_ACTIONS_SET, async () => {
      await runJobOnce(session, clock(), { job, username: "installer" }, LIMITS);
    });
    const set = tables["sys_update_set"]?.find((s) => s["name"] === PLATFORM_ACTIONS_SET);
    expect(set?.["state"]).toBe("ignore");
    const captured = tables["sys_update_xml"]?.filter((x) => x["name"] === "sysauto_script_job1");
    expect(captured?.every((x) => x["update_set"] === set?.["sys_id"])).toBe(true);
    const preference = tables["sys_user_preference"]?.find((p) => p["name"] === "sys_update_set");
    expect(preference?.["value"]).toBe("mine");
  });
});
