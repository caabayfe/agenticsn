import type { InstallPlan, PlannedComponent, SkippedModule } from "./install-plan";
import { withoutModules } from "./left-out";

// A licensed component the instance refused while the install ran: the store offered it, so the
// plan installed it, and the platform's installer then said no (pdi2, 2026-11-07: "Unable to
// download app package"). The install leaves its modules out and goes on (owner, 2026-11-08).
export interface RefusedComponent {
  readonly kind: PlannedComponent["kind"];
  readonly id: string;
  readonly reason: string;
}

// The plan without the modules that need a refused component, and those that depend on them.
export function withoutRefused(
  plan: InstallPlan,
  refused: readonly RefusedComponent[],
): { readonly plan: InstallPlan; readonly skipped: readonly SkippedModule[] } {
  const reasonOf = (module: string) => {
    const own = refused.find((r) =>
      plan.components.some((c) => c.kind === r.kind && c.id === r.id && c.modules.includes(module)),
    );
    return own === undefined
      ? undefined
      : `needs ${own.kind} ${own.id}: the instance refused it (${own.reason}); run the install again once the instance is entitled`;
  };
  return withoutModules(plan, reasonOf, "skipped");
}
