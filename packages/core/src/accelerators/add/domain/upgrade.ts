// What a pack's next add does with a file the last one wrote that this version no longer ships
// (ADR-0026, M8, as amended by ADR-0095). `accelerator add` keeps it as that add wrote it: kept as
// the merge base has it, the three-way merge leaves the user's copy alone. An install takes it
// away: left out of the pack's branch, the same merge removes a copy nobody changed. Pure.

export interface PreviousAdd {
  // Workspace paths the last add wrote.
  readonly written: readonly string[];
  // Paths it kept from earlier versions.
  readonly kept: readonly string[];
  // The module each of them came with; absent for what snagentic 2.45 and earlier wrote.
  readonly owners?: ReadonlyMap<string, string>;
  // Paths earlier adds wrote that a later one took away.
  readonly dropped?: readonly string[];
}

export interface Carried {
  // Paths to keep as the last add wrote them.
  readonly keep: readonly string[];
  // Paths this version dropped: reported once, when they are first kept.
  readonly removed: readonly string[];
}

// `drop`: the paths an install takes away.
export function carried(
  previous: PreviousAdd,
  written: readonly string[],
  drop: readonly string[] = [],
): Carried {
  const now = new Set([...written, ...drop]);
  const gone = (path: string) => !now.has(path);
  return {
    keep: [...new Set([...previous.written, ...previous.kept])].filter(gone).sort(),
    removed: previous.written.filter(gone).sort(),
  };
}

// A project's own files (its configuration) stay when its last source goes: a project that
// declares nothing builds nothing, and what it once put on the instance is then found removed.
const isSource = (path: string) => /^source\/[^/]+\/src\//.test(path);

// Files an earlier add wrote that no module of this pack version ships, as candidates.
export const noLongerShipped = (previous: PreviousAdd, shipped: readonly string[]) =>
  carried(previous, shipped).keep.filter(isSource);

// The modules this version delivers that something leaves the workspace with.
interface Leaving {
  readonly with: readonly string[];
}

export interface DroppedFiles {
  // Those the install takes away.
  readonly removed: readonly (Leaving & { readonly path: string })[];
  // Those that stay until the plan holds the modules they came with.
  readonly waiting: readonly string[];
  // The installed modules this version no longer has at all, once the plan holds all the others:
  // what the install generated for them goes too.
  readonly modules: readonly (Leaving & { readonly id: string })[];
}

// A dropped file goes with its module's new version, never before it: the workspace's source for
// that module still uses it. One whose module is not known, or is gone from the pack, goes when
// the plan brings every installed module of the pack to this version.
export function droppedFiles(
  paths: readonly string[],
  plan: {
    readonly owners: ReadonlyMap<string, string>;
    readonly planned: readonly string[];
    // The modules this version has, those installed on the instance, and those of other packs
    // installed there, which one of them may have moved to.
    readonly shipped: readonly string[];
    readonly installed: readonly string[];
    readonly elsewhere: readonly string[];
  },
): DroppedFiles {
  const planned = new Set(plan.planned);
  const shipped = new Set(plan.shipped);
  const whole = plan.installed.filter((id) => shipped.has(id));
  const comesWith = (path: string) => {
    const owner = plan.owners.get(path);
    return owner !== undefined && shipped.has(owner) ? [owner] : whole;
  };
  const retired = plan.installed.filter((id) => !shipped.has(id) && !plan.elsewhere.includes(id));
  const all: DroppedFiles = {
    removed: [...paths].sort().map((path) => ({ path, with: comesWith(path) })),
    waiting: [],
    modules: [...retired].sort().map((id) => ({ id, with: whole })),
  };
  const missing = [...new Set([...whole, ...plan.owners.values()])].filter((m) => !planned.has(m));
  return withoutDelivery(all, new Set(missing.filter((m) => shipped.has(m))));
}

// What still goes when these modules are not delivered: a module left out while the install runs
// keeps the source it had, so the files its new version drops wait with it.
export function withoutDelivery(files: DroppedFiles, left: ReadonlySet<string>): DroppedFiles {
  const goes = (item: Leaving) => !item.with.some((id) => left.has(id));
  const stay = files.removed.filter((file) => !goes(file)).map((file) => file.path);
  return {
    removed: files.removed.filter(goes),
    waiting: [...files.waiting, ...stay].sort(),
    modules: files.modules.filter(goes),
  };
}

// A dropped file somebody changed in the workspace stops the install: it holds their work.
export const changedFileProblem = (path: string, branch: string): string =>
  `${path} was changed in this workspace, and this version no longer has it: keep what was changed if somebody needs it, then remove the file (git rm ${path}) or put it back as it was (git checkout ${branch} -- ${path}), commit, and plan again`;
