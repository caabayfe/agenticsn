// The modules an install's text names as delivered or left out, read from the run's steps.

interface Step {
  readonly step: string;
  readonly outcome: "done" | "skipped" | "stopped";
}

interface Steps {
  readonly steps: readonly Step[];
}

const ALREADY = "modules already installed: ";

// The modules a step delivered or found delivered: its own, or those it re-installed together.
export function delivered(step: Step): string[] {
  if (step.outcome === "stopped") return [];
  if (step.step.startsWith("module ")) return [step.step.slice("module ".length)];
  if (step.step.startsWith(ALREADY)) return step.step.slice(ALREADY.length).split(", ");
  return [];
}

const SKIP = "skip module ";
const SET_ASIDE = "set aside module ";

function named(view: Steps, prefixes: readonly string[]): string[] {
  const installed = new Set(view.steps.flatMap(delivered));
  return view.steps
    .flatMap((s) => {
      const prefix = prefixes.find((p) => s.step.startsWith(p));
      return prefix === undefined ? [] : [s.step.slice(prefix.length)];
    })
    .filter((m) => !installed.has(m));
}

// The modules the run left out, because the instance refused a component they need or someone
// changed a record they change, unless a resumed run delivered them after all.
export const leftOut = (view: Steps): string[] => named(view, [SKIP, SET_ASIDE]);

export function leftOutLines(view: Steps): string[] {
  const out = named(view, [SKIP]);
  if (out.length === 0) return [];
  return [
    `Left out (${out.length}), the instance refused a component they need: ${out.join(", ")}`,
    "  run the install again once the instance is entitled",
  ];
}
