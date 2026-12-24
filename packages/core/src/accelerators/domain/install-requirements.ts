// A module's requirement on a module of another pack, met on the instance (ADR-0068): an earlier
// install of that pack, at any version, put the module there. Pure.

export interface MetRequirement {
  // The module of this install that requires it.
  readonly module: string;
  readonly pack: string;
  // The required module of that pack.
  readonly requires: string;
  readonly why: string;
  // The install report that shows the required module installed.
  readonly report: string;
}

const MODULE_STEP = "module ";
// The step that delivers the modules already installed together, as the install names it.
export const UPGRADE_STEP = "modules already installed: ";

// The modules an install report shows installed: each module step it finished (delivered, or held
// as built), and those delivered together as already installed. A stopped step installed nothing.
export function modulesInstalledBy(report: string): string[] {
  return report.split("\n").flatMap((line) => {
    const [step = "", outcome = ""] = line.replace(/^\| /, "").split(" | ");
    if (!line.startsWith("| ") || (outcome !== "done" && outcome !== "skipped")) return [];
    return modulesFinished([step]);
  });
}

// The modules an install's finished steps cover: each delivered on its own, and those already
// installed, delivered together as one step.
export function modulesFinished(finished: Iterable<string>): string[] {
  return [...finished].flatMap((step) =>
    step.startsWith(UPGRADE_STEP)
      ? step.slice(UPGRADE_STEP.length).split(", ")
      : step.startsWith(MODULE_STEP)
        ? [step.slice(MODULE_STEP.length)]
        : [],
  );
}

// The modules an install found installed before it, from its journal: its first delivery says.
// Null when it delivered nothing yet. A resumed run cannot read them from the workspace, which
// holds the files of a module that stopped, some of them shared with modules not installed.
export function modulesBefore(
  steps: readonly { readonly step: string }[],
): readonly string[] | null {
  const first = steps.find(
    (s) => s.step.startsWith(UPGRADE_STEP) || s.step.startsWith(MODULE_STEP),
  );
  if (first === undefined) return null;
  return first.step.startsWith(UPGRADE_STEP)
    ? first.step.slice(UPGRADE_STEP.length).split(", ")
    : [];
}
