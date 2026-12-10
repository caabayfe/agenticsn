import type { InstallRecord } from "../domain/install-plan";
import type { PlatformPlan } from "../domain/platform-plan";
import type { RefusedComponent } from "../domain/refused-components";
import type { PlatformInstaller } from "../platform-ports";
import { change } from "./install-components";
import { type StepDependencies, step } from "./install-step";
import { resumeLost } from "./resume-components";

// The components of a test or production install, through the installer credential, at the
// versions development holds; then a read-only pull, so the check after sees them. The same
// journaled steps as development's: a lost outcome is read before anything is asked again, and a
// licensed component the instance refuses leaves out its modules.

export interface PlatformStepDependencies extends StepDependencies {
  // A read-only pull of the instance into its mirror.
  readonly refresh: (signal: AbortSignal) => Promise<void>;
}

export async function platformComponents(
  deps: PlatformStepDependencies,
  installer: PlatformInstaller,
  plan: PlatformPlan,
  record: { current: InstallRecord },
  signal: AbortSignal,
): Promise<readonly RefusedComponent[]> {
  await resumeLost({ ...deps, steps: { progress: installer.progress } }, record, signal);
  const done = new Set(record.current.steps.filter((s) => s.outcome === "done").map((s) => s.step));
  const refused: RefusedComponent[] = [];
  let changed = false;
  for (const c of plan.components) {
    if (c.action !== "activate" && c.action !== "install") continue;
    const version = c.development ?? c.version ?? "";
    const name = c.action === "activate" ? `activate ${c.id}` : `install ${c.id} ${version}`;
    if (done.has(name)) continue;
    changed = true;
    const request =
      c.action === "activate"
        ? () => installer.activatePlugin(c.id, signal)
        : () => installer.installApp(c.id, version, signal);
    const verb = c.action === "activate" ? "active" : "installed";
    await step(deps, record, name, () =>
      change(c, refused, request, (s) => `${verb} after ${s} s`),
    );
  }
  if (changed) {
    await step(deps, record, "pull", async () => {
      await deps.refresh(signal);
      return { outcome: "done", detail: "the mirror holds the new components" };
    });
  }
  return refused;
}

// The modules a refused component leaves out, with those depending on them.
export function leftOut(
  plan: PlatformPlan,
  refused: readonly RefusedComponent[],
): ReadonlySet<string> {
  const gone = new Set<string>();
  for (const module of plan.modules) {
    const own = refused.some((r) =>
      plan.components.some((c) => c.kind === r.kind && c.id === r.id && c.modules.includes(module)),
    );
    if (own || (plan.dependsOn[module] ?? []).some((d) => gone.has(d))) gone.add(module);
  }
  return gone;
}
