import { canonicalJson } from "../../../kernel/canonical-json";
import { sha256Hex } from "../../../kernel/sha256";
import { type InstallPlan, selectionContent } from "../../plan/domain/install-plan";
import type { InstallApproval, InstallRecord } from "../../plan/domain/install-record";
import { type PlannedRemovals, removalKeys, removalsOf } from "../../plan/domain/planned-changes";
import { updateKey } from "../../plan/domain/planned-updates";

// What the admin approved, apart from the instance (spec 014, F7). The plan id also hashes the
// instance's state (mirror commit, component states, fields, open update sets), which a stopped
// run changes itself; this leaves those out, so a resume can tell the pack changing from the
// instance moving on.
export function installApproval(plan: InstallPlan): InstallApproval {
  const content = canonicalJson({
    selection: selectionContent(plan.selection),
    modules: plan.modules.map((m) => ({
      id: m.id,
      label: m.label,
      dependsOn: [...m.dependsOn],
      files: [...m.files],
    })),
    demoOnly: [...plan.demoOnly],
    demoSettings: plan.demoSettings,
    data: {
      source: plan.data.source,
      entities: plan.data.entities.map((e) => ({ entity: e.entity, rows: e.rows })),
    },
    // The selected modules' source files, by path and hash.
    source: plan.basis.content,
  });
  const removals = removalsOf(plan.changes);
  return {
    pack: plan.pack,
    version: plan.version,
    modules: plan.modules.map((m) => m.id),
    content: sha256Hex(content),
    ...(plan.updates === undefined ? {} : { updates: plan.updates.map(updateKey) }),
    ...(removalKeys(removals).length === 0 ? {} : { removals }),
  };
}

const NONE: PlannedRemovals = { deletions: [], released: [] };

// What the person approved for the records the version no longer has.
export const approvedRemovals = (record: InstallRecord): PlannedRemovals =>
  record.approved?.removals ?? NONE;

// What changed between the approved plan and the one a resume would run, in words; empty when
// the resume runs the approved plan.
export function approvalChanges(approved: InstallApproval, now: InstallApproval): string[] {
  const changes: string[] = [];
  if (approved.pack !== now.pack) changes.push(`pack ${approved.pack} is now ${now.pack}`);
  if (approved.version !== now.version)
    changes.push(`version ${approved.version} is now ${now.version}`);
  const before = approved.modules.join(", ");
  const after = now.modules.join(", ");
  if (before !== after) changes.push(`modules ${before} are now ${after || "none"}`);
  // What an earlier run did is gone from the plan; anything else it lists was never approved.
  const listed = new Set(removalKeys(approved.removals ?? NONE));
  const more = removalKeys(now.removals ?? NONE).filter((key) => !listed.has(key));
  if (more.length > 0)
    changes.push(`it would delete or give back ${more.length} record(s) nobody approved`);
  if (changes.length === 0 && approved.content !== now.content)
    changes.push("the modules' content (source, data or settings) changed");
  return changes;
}
