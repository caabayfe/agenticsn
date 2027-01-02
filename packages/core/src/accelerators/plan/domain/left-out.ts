import { withoutDelivery } from "../../add/domain/upgrade";
import type { InstallPlan, SkippedModule } from "./install-plan";
import type { InstallRecord } from "./install-record";

// The modules an install leaves out while it runs, with those that depend on them: for a component
// the instance refused, or for a record someone changed there (ADR-0082). Pure.

const SKIP = "skip module ";
const SET_ASIDE = "set aside module ";
// The step that records a module left out for a refused component, and one set aside.
export const skipStep = (module: string) => `${SKIP}${module}`;
export const setAsideStep = (module: string) => `${SET_ASIDE}${module}`;

// The modules `own` gives a reason for, then those that depend on one; the plan's modules come
// dependencies first, so one pass finds them all.
function leftOut(
  plan: InstallPlan,
  own: (module: string) => string | undefined,
  word: string,
): SkippedModule[] {
  const out: SkippedModule[] = [];
  for (const { id, dependsOn } of plan.modules) {
    const reason = own(id);
    const upstream = dependsOn.filter((d) => out.some((s) => s.id === d));
    if (reason !== undefined) out.push({ id, reason });
    else if (upstream.length > 0) {
      const verb = upstream.length > 1 ? "are" : "is";
      out.push({ id, reason: `depends on ${upstream.join(", ")}, which ${verb} ${word}` });
    }
  }
  return out;
}

// The plan the rest of the run follows: without those modules, their fields and their data, and
// with the files their new version drops left where they are. The plan that was approved keeps its id; the report names what was left out.
export function withoutModules(
  plan: InstallPlan,
  own: (module: string) => string | undefined,
  word: string,
): { readonly plan: InstallPlan; readonly skipped: readonly SkippedModule[] } {
  const skipped = leftOut(plan, own, word);
  if (skipped.length === 0) return { plan, skipped };
  const gone = new Set(skipped.map((s) => s.id));
  return {
    plan: {
      ...plan,
      modules: plan.modules.filter((m) => !gone.has(m.id)),
      skipped: [...plan.skipped, ...skipped],
      fields: plan.fields.filter((f) => !gone.has(f.module)),
      data: { ...plan.data, entities: plan.data.entities.filter((e) => !gone.has(e.module)) },
      dropped: withoutDelivery(plan.dropped, gone),
    },
    skipped,
  };
}

// The modules whose steps start with one of `prefixes`, unless a resumed run delivered them.
function recorded(record: InstallRecord, prefixes: readonly string[]): string[] {
  const delivered = new Set(record.steps.filter((s) => s.outcome === "done").map((s) => s.step));
  return record.steps
    .flatMap((s) => {
      const prefix = prefixes.find((p) => s.step.startsWith(p));
      return prefix === undefined ? [] : [s.step.slice(prefix.length)];
    })
    .filter((id) => !delivered.has(`module ${id}`));
}

export const leftOutModules = (record: InstallRecord): string[] =>
  recorded(record, [SKIP, SET_ASIDE]);

// The report's result of a run that finished: installed, or installed without the modules it left
// out (a resumed run that installed one after all names it no more).
export function installedResult(record: InstallRecord): string {
  const refused = recorded(record, [SKIP]);
  const aside = recorded(record, [SET_ASIDE]);
  const without = [
    ...(refused.length === 0
      ? []
      : [
          `${refused.join(", ")}, which need a component the instance refused: run the install again once the instance is entitled`,
        ]),
    ...(aside.length === 0
      ? []
      : [
          `${aside.join(", ")}, set aside because someone changed a record they change too: decide which version stays, then install them`,
        ]),
  ];
  return without.length === 0 ? "installed" : `installed without ${without.join("; and without ")}`;
}
