import { TableName } from "../../kernel/table-name";
import type { KeysetPager } from "../../sync/index";
import type { ActivationProgress } from "../ports";

export interface ProgressDependencies {
  readonly pager: KeysetPager;
  readonly now: () => Date;
  // The instance's own answer.
  readonly progress: (progressId: string, signal: AbortSignal) => Promise<ActivationProgress>;
}

// The longest an install was seen standing still while it worked is 27 minutes (pdi15, 2026-12-29).
const STILL_MINUTES = 60;

const serverTime = (date: Date) => date.toISOString().slice(0, 19).replace("T", " ");

// Whether any unfinished work of the instance's installer moved lately. An install's own record can
// stand still while the records of its parts move, so all of them count.
async function moves({ pager, now }: ProgressDependencies, signal: AbortSignal) {
  const since = serverTime(new Date(now().getTime() - STILL_MINUTES * 60_000));
  const listing = {
    table: TableName.parse("sys_execution_tracker"),
    fields: ["sys_id"],
    kind: "snapshot" as const,
    base: `stateIN0,1^sys_updated_on>=${since}`,
  };
  for await (const _ of pager.rows(listing, signal)) return true;
  return false;
}

// What became of a change an earlier run lost. A server that stops leaves its installs "running"
// for ever (pdi15, 2026-12-29): one that says so while nothing moves was cut.
export async function readProgress(
  deps: ProgressDependencies,
  progressId: string,
  signal: AbortSignal,
): Promise<ActivationProgress> {
  const answer = await deps.progress(progressId, signal);
  if (answer.status !== "pending" && answer.status !== "running") return answer;
  return (await moves(deps, signal)) ? answer : { ...answer, status: "cut" };
}
