import { factStatuses } from "../../layouts/application/fact-statuses";
import { type EnsureFact, isListFact } from "../../layouts/domain/ensure";
import type { LayoutReader } from "../../layouts/ports";

// The install's last check (ADR-0042, section 4): every fact of the plan's modules read again
// after the install, live like at delivery, since the mirror only shows what the last pull
// caught. A fact that no longer holds (a plugin activated since replaced the layout) is
// reported, and the next install adds it again; a fact whose layout or section the instance
// lacks was skipped, and is named as such.

interface EnsuredCheck {
  readonly held: number;
  readonly lost: readonly string[];
  readonly skipped: readonly string[];
}

function where(fact: EnsureFact): string {
  const at = `${fact.table} ${fact.view}`;
  if (isListFact(fact)) return `${at}: related list ${fact.list} (${fact.capability})`;
  const section = fact.section === "" ? "" : ` "${fact.section}"`;
  return `${at}${section}: field ${fact.field} (${fact.capability})`;
}

export async function checkEnsured(
  deps: { readonly steps: LayoutReader },
  pack: string,
  facts: readonly EnsureFact[],
  signal: AbortSignal,
): Promise<EnsuredCheck> {
  const statuses = await factStatuses(deps.steps, pack, facts, signal);
  return {
    held: statuses.filter((s) => s.status === "ours" || s.status === "present").length,
    lost: statuses.filter((s) => s.status === "missing").map((s) => where(s.fact)),
    skipped: statuses.filter((s) => s.status === "absent").map((s) => where(s.fact)),
  };
}

// The check as the install report says it.
export function ensuredDetail(check: EnsuredCheck): string {
  const total = check.held + check.lost.length + check.skipped.length;
  const parts = [`${check.held} of ${total} hold`];
  if (check.lost.length > 0) {
    parts.push(
      `no longer on the instance: ${check.lost.join("; ")} (install again to add them back)`,
    );
  }
  if (check.skipped.length > 0) {
    parts.push(`skipped, not on this instance: ${check.skipped.join("; ")}`);
  }
  return parts.join("; ");
}
