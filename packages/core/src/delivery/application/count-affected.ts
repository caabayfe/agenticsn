import { TableName } from "../../kernel/table-name";
import type { KeysetPager } from "../../sync/index";

// The records a data job changes, counted read-only (ADR-0066, jobs by risk, point 3): a keyset
// listing of sys_ids only, with no row count asked for (ADR-0016), that stops at the limit, so
// a large table costs a few pages and the plan says "at least" that many.

export const AFFECTED_COUNT_LIMIT = 500;

export interface AffectedCount {
  readonly count: number;
  // The listing stopped at the limit: there may be more.
  readonly atLeast: boolean;
}

export async function countAffected(
  pager: KeysetPager,
  affects: { readonly table: string; readonly query: string },
  signal: AbortSignal,
  limit = AFFECTED_COUNT_LIMIT,
): Promise<AffectedCount> {
  const listing = {
    kind: "snapshot" as const,
    table: TableName.parse(affects.table),
    base: affects.query,
    fields: ["sys_id"],
  };
  let count = 0;
  for await (const _row of pager.rows(listing, signal)) {
    count += 1;
    if (count >= limit) return { count, atLeast: true };
  }
  return { count, atLeast: false };
}
