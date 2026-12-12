import { sha256Hex } from "../../kernel/sha256";
import { TableName } from "../../kernel/table-name";
import { JobNotFoundError, JobStillRunningError } from "../domain/errors";
import { type InstanceSession, restoring, userSysId } from "./push-steps";

// run-job (ADR-0066, as amended by the spikes on pdi15): a shipped scheduled script job, run once
// by ServiceNow's own scheduler. The job is saved to run once a few seconds ahead, as the
// installer user, so its writes land in the installer's current update set; the scheduler makes
// the trigger itself (a trigger added through the Table API is refused). Once the trigger is
// gone the job has run, and its fields are put back as shipped.

export interface ShippedJob {
  readonly sysId: string;
  readonly name: string;
  readonly active: string;
  readonly runType: string;
  readonly runStart: string;
  readonly runAs: string;
  // Approving the plan approves this code (ADR-0066, decision 3).
  readonly scriptHash: string;
}

export interface JobClock {
  readonly now: () => Date;
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export interface JobRunLimits {
  // How far ahead the run is scheduled: the scheduler picks up triggers every few seconds.
  readonly startInMs: number;
  readonly pollMs: number;
  // How long after its start the install waits for the job to finish.
  readonly maxWaitMs: number;
}

export const JOB_RUN_LIMITS: JobRunLimits = {
  startInMs: 15_000,
  pollMs: 5_000,
  maxWaitMs: 15 * 60_000,
};

const JOBS = TableName.parse("sysauto_script");
const TRIGGERS = TableName.parse("sys_trigger");
const FIELDS = ["sys_id", "name", "active", "run_type", "run_start", "run_as", "script"];

// The instance's date and time format, in UTC, as the Table API reads and writes it.
const glideTime = (date: Date) => date.toISOString().replace("T", " ").slice(0, 19);

// The job by its exact name: one, or the install stops (the module did not deliver it).
export async function shippedJob(session: InstanceSession, name: string): Promise<ShippedJob> {
  const rows = await session.reader.query(
    { table: JOBS, query: `name=${name}`, fields: FIELDS, limit: 2 },
    session.signal,
  );
  const [row] = rows;
  if (row === undefined || rows.length > 1) throw new JobNotFoundError(name, rows.length);
  return {
    sysId: row["sys_id"] ?? "",
    name,
    active: row["active"] ?? "",
    runType: row["run_type"] ?? "",
    runStart: row["run_start"] ?? "",
    runAs: row["run_as"] ?? "",
    scriptHash: sha256Hex(row["script"] ?? ""),
  };
}

async function waitForRun(
  session: InstanceSession,
  clock: JobClock,
  target: { readonly job: ShippedJob; readonly start: number },
  limits: JobRunLimits,
): Promise<void> {
  const deadline = target.start + limits.maxWaitMs;
  for (;;) {
    await clock.sleep(limits.pollMs, session.signal);
    const now = clock.now().getTime();
    if (now >= target.start) {
      const pending = await session.reader.query(
        {
          table: TRIGGERS,
          query: `document_key=${target.job.sysId}`,
          fields: ["sys_id"],
          limit: 1,
        },
        session.signal,
      );
      if (pending.length === 0) return;
    }
    if (now > deadline) {
      throw new JobStillRunningError(target.job.name, Math.round(limits.maxWaitMs / 60_000));
    }
  }
}

// Runs the job once as the signed-in installer and waits for it, within the limits; the job's fields are put
// back as shipped whatever happens.
export async function runJobOnce(
  session: InstanceSession,
  clock: JobClock,
  target: { readonly job: ShippedJob; readonly username: string },
  limits: JobRunLimits = JOB_RUN_LIMITS,
): Promise<{ readonly seconds: number }> {
  const { job } = target;
  const runAs = await userSysId(session, target.username);
  const began = clock.now().getTime();
  const start = began + limits.startInMs;
  await session.writer.update(
    JOBS,
    job.sysId,
    {
      active: "true",
      run_type: "once",
      run_start: glideTime(new Date(start)),
      run_as: runAs,
    },
    session.signal,
  );
  try {
    await waitForRun(session, clock, { job, start }, limits);
  } finally {
    const cleanup = restoring(session);
    await cleanup.writer.update(
      JOBS,
      job.sysId,
      { active: job.active, run_type: job.runType, run_start: job.runStart, run_as: job.runAs },
      cleanup.signal,
    );
  }
  return { seconds: Math.round((clock.now().getTime() - began) / 1000) };
}
