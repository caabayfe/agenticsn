import {
  formRecordOf,
  formRecordPath,
  sectionOfFile,
} from "../../layouts/domain/ensure-form-record";
import type { InstallRunDependencies } from "./install-step";

// Whether a pending path is a pack's: a file its last add wrote or kept, one an earlier add wrote
// and a later one took away (its deletion is the pack's change), or a form section its
// installs restated (ensure-forms), which the pack's record of sections names. A stopped install
// commits those sections before its push; they are the pack's output, not someone else's
// (pdi15, 2026-12-09).
async function claimsOf(
  deps: InstallRunDependencies,
  instance: string,
  pack: string,
): Promise<(path: string) => boolean> {
  const previous = await deps.workspace.previous(pack);
  const files = new Set([...previous.written, ...previous.kept, ...(previous.dropped ?? [])]);
  const record = await deps.steps.readFile(formRecordPath(instance, pack));
  const sections = new Set(formRecordOf(record).map((r) => r.sysId));
  return (path) => files.has(path) || sections.has(sectionOfFile(path) ?? "");
}

// A step's push plans the whole workspace, so it would load every source change no push has
// delivered yet into this install's update set: on pdi15 (2026-12-08) the itsm step delivered the
// ai pack's three modules, whose add had merged and whose install had not pushed. The step stops
// first when a pending change is not this pack's, naming whose it is, so it reaches the instance
// through that pack's install or the developer's own push, in its own update set. A section two
// packs add to is this pack's: its install restates it whole from the instance.
export async function foreignSource(
  deps: InstallRunDependencies,
  changes: { readonly pack: string; readonly instance: string; readonly files: readonly string[] },
): Promise<string | null> {
  const { pack, instance } = changes;
  const pending = await deps.workspace.pendingSource();
  if (pending.length === 0) return null;
  const ours = await claimsOf(deps, instance, pack);
  const planned = new Set(changes.files);
  const foreign = pending.filter((path) => !planned.has(path) && !ours(path));
  if (foreign.length === 0) return null;
  const owners = await Promise.all(
    (await deps.packs.ids())
      .filter((id) => id !== pack)
      .map(async (id) => ({ id, claims: await claimsOf(deps, instance, id) })),
  );
  const ownerOf = (path: string) => owners.find((o) => o.claims(path))?.id ?? "not from a pack";
  const groups = new Map<string, string[]>();
  for (const path of foreign)
    groups.set(ownerOf(path), [...(groups.get(ownerOf(path)) ?? []), path]);
  const named = [...groups].map(([owner, paths]) => `${owner}: ${paths.join(", ")}`).join("; ");
  return `the workspace holds source no push delivered yet that is not this pack's, which this step's push would load into its update set (${named}): install that pack, or push your own changes with plan-push and push, then resume`;
}
