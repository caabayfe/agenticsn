import { type Pace, REST_SECONDS, WAIT_SECONDS, type Worked } from "../../plan/domain/install-pace";
import type { InstallStepRecord } from "../../plan/domain/install-record";
import { type HowFar, installMeter } from "../../plan/domain/install-time";
import { passes } from "../domain/install-stop";
import type { InstallProgress, InstallRunDependencies } from "./install-step";
import { type InstallResult, installPack } from "./run-install";

// An install a person can leave alone (ADR-0079): at a gentle pace it rests between its modules,
// and when the instance stops answering it waits and goes on by itself. Going on is the resume
// a person would ask for: the same plan id, every check of installPack made again.

export interface Patience {
  readonly pace: Pace;
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
  // One small read: whether the instance answers.
  readonly answers: (signal: AbortSignal) => Promise<boolean>;
}

type Query = Parameters<typeof installPack>[1];
type Dependencies = Omit<InstallRunDependencies, "progress" | "rest"> & {
  readonly progress?: (event: InstallProgress, far: HowFar) => void;
};

// An instance that goes away again and again is left alone.
const TIMES = 10;

// Sleeps; false when the run was cancelled meanwhile.
async function slept(patience: Patience, seconds: number, signal: AbortSignal): Promise<boolean> {
  try {
    await patience.sleep(seconds * 1000, signal);
    return !signal.aborted;
  } catch (error) {
    if (signal.aborted) return false;
    throw error;
  }
}

async function answersAgain(
  patience: Patience,
  say: (event: InstallProgress) => void,
  signal: AbortSignal,
): Promise<boolean> {
  for (let waited = 0; waited < WAIT_SECONDS.upTo; waited += WAIT_SECONDS.every) {
    say({ kind: "waiting", minutes: Math.round(waited / 60) });
    if (!(await slept(patience, WAIT_SECONDS.every, signal))) return false;
    if (await patience.answers(signal)) return true;
  }
  return false;
}

// Goes on with the install; null when the instance went away again before any step ran.
async function goOn(
  run: () => Promise<InstallResult>,
  patience: Patience,
  signal: AbortSignal,
): Promise<InstallResult | null> {
  try {
    return await run();
  } catch (error) {
    if (signal.aborted || !(await patience.answers(signal))) return null;
    throw error;
  }
}

const waitsOut = (stopped: InstallStepRecord | null, signal: AbortSignal): boolean =>
  stopped !== null && passes(stopped) && !signal.aborted;

export async function installPatiently(
  deps: Dependencies,
  query: Query,
  patience: Patience,
): Promise<InstallResult> {
  const { signal } = query;
  const meter = installMeter(patience.pace);
  const say = (event: InstallProgress) => deps.progress?.(event, meter(event));
  // A rest cut short by a cancel ends quietly: the next step stops, and the report says where.
  const rest = async (after: Worked) => {
    say({ kind: "rest", seconds: REST_SECONDS[after] });
    await slept(patience, REST_SECONDS[after], signal);
  };
  const { progress: _, ...others } = deps;
  const gentle = patience.pace === "gentle";
  const run = () => installPack({ ...others, progress: say, ...(gentle ? { rest } : {}) }, query);
  let result = await run();
  // Going on takes the install up where it stopped: it does not read the instance again first.
  query = { ...query, sync: false };
  if (!gentle) return result;
  for (let time = 0; time < TIMES && waitsOut(result.stopped, signal); time += 1) {
    if (!(await answersAgain(patience, say, signal))) return result;
    result = (await goOn(run, patience, signal)) ?? result;
  }
  return result;
}
