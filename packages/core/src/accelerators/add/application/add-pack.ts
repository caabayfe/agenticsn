import type { InventoryReader } from "../../../plugins/index";
import { checkPack, manifestOf, type PackCheck } from "../../pack/application/check-pack";
import { type LeftOut, type Selection, unknownProblems } from "../../pack/domain/choice";
import { type DemoChoice, demoChoice } from "../../pack/domain/demo-modules";
import type { PackSource } from "../../pack/ports";
import { MirrorNotMergedError, PackNotAddableError } from "../domain/errors";
import { type Adoption, materialize } from "../domain/materialize";
import { carried } from "../domain/upgrade";
import type { PackWorkspace, RepeatedProperty } from "../ports";

export interface AddQuery extends Selection {
  readonly pack: string;
  readonly instance: { readonly root: string; readonly name: string };
  readonly snagentic: string;
  // Whether the pack's demo modules are added too (--demo, ADR-0048).
  readonly demo: boolean;
  // Files this version dropped that an install takes away (ADR-0095); absent for an add by hand,
  // which keeps them.
  readonly drop?: readonly string[];
}

export interface AddResult {
  readonly pack: string;
  readonly instance: string;
  readonly version: string;
  readonly selected: readonly string[];
  // Demo modules the selection holds, left out without --demo (ADR-0048).
  readonly demoOnly: readonly string[];
  // Modules of a process that follows, left out until what they need is there (ADR-0084).
  readonly waiting: readonly LeftOut[];
  readonly branch: string;
  readonly commit: string;
  // Workspace paths of the Fluent source files written.
  readonly copied: readonly string[];
  // Out-of-box records the selection customizes: adopt each, then edit it as its note says.
  readonly adoptions: readonly Adoption[];
  // Files the last add wrote that this version no longer ships: kept, never deleted (M8).
  readonly removed: readonly string[];
  // Files the merge left in conflict with the user's edits: resolve them, then commit.
  readonly conflicts: readonly string[];
  // Properties the merge set twice, left uncommitted the same way: keep one, then commit.
  readonly repeated: readonly RepeatedProperty[];
}

// What stops the add: what the pack lacks, a demo module named without --demo, and each module
// the add keeps that is not ready. A demo module it leaves out stops nothing.
function notAddable(check: PackCheck, choice: DemoChoice): string[] {
  const kept = new Set(choice.kept);
  return [
    ...unknownProblems(check.unknown),
    ...choice.problems,
    ...(check.report?.problems ?? []),
    ...(check.report?.capabilities ?? [])
      .filter((c) => kept.has(c.id) && c.state !== "ready")
      .map((c) => `${c.id} is ${c.state}`),
  ];
}

// Writes a pack's selected modules into the workspace: their Fluent source into the
// projects under source/, committed to the pack branch and merged (ADR-0026, item 2, as amended
// by ADR-0031), and lists the out-of-box records to adopt. Nothing on the instance changes;
// plan_push and push deliver it. Demo modules follow the install's rule (ADR-0048): a process's
// are left out and named without --demo, and one named without it stops the add.
export async function addPack(
  deps: {
    readonly packs: PackSource;
    readonly inventory: InventoryReader;
    readonly workspace: PackWorkspace;
  },
  query: AddQuery,
): Promise<AddResult> {
  const check = await checkPack(deps, query);
  // The add writes no instance, and only a development instance can be pushed to.
  const choice = demoChoice({
    manifest: await manifestOf(deps.packs, query.pack),
    selected: check.selected,
    named: query.modules ?? [],
    demo: query.demo,
    development: true,
  });
  const problems = notAddable(check, choice);
  const mirror = await deps.workspace.mirrorCommit();
  if (check.report === null || mirror === null) problems.push(`pull ${query.instance.name} first`);
  if (problems.length > 0 || mirror === null) throw new PackNotAddableError(query.pack, problems);
  if (!(await deps.workspace.includes(mirror))) {
    throw new MirrorNotMergedError(query.pack, query.instance.name);
  }
  const files = await deps.packs.files(query.pack);
  const parse = (text: string) => deps.workspace.parse(text);
  const result = materialize({ selected: choice.kept, files, parse });
  if (result.problems.length > 0) throw new PackNotAddableError(query.pack, result.problems);
  const message = `snagentic accelerator add ${query.pack} ${check.pack.version}: ${choice.kept.join(", ")}`;
  const { keep, removed } = carried(
    await deps.workspace.previous(query.pack),
    result.files.map((f) => f.path),
    query.drop,
  );
  const commit = await deps.workspace.commit(query.pack, mirror, result.files, message, keep);
  const { branch, conflicts, repeated } = await deps.workspace.merge(query.pack);
  return {
    pack: query.pack,
    instance: query.instance.name,
    version: check.pack.version,
    selected: choice.kept,
    demoOnly: choice.leftOut,
    waiting: check.waiting,
    branch,
    commit,
    copied: result.files.map((f) => f.path),
    adoptions: result.adoptions,
    removed,
    conflicts,
    repeated,
  };
}
