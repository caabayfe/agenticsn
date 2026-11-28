import type { LedgerEntry } from "./ledger";
import type { LossId } from "./losses";
import type { InstanceCopy } from "./unit";
import { unitSpec } from "./unit-specs";
import { contentOf } from "./unit-version";

// The ledger entry for a unit the instance agrees with: its build, the copy's version and, for a
// unit whose content plan compares, the copy's content (ADR-0033, amendment of 2026-11-28).
export function agreedEntry(
  table: string,
  build: string,
  copy: InstanceCopy,
  losses: readonly LossId[],
): LedgerEntry {
  const entry = { build, instance: copy.version, losses };
  return unitSpec(table).comparable ? { ...entry, content: contentOf(copy) } : entry;
}
