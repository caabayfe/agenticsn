import {
  estimateInstall,
  type InstallPlan,
  type InstallTime,
  type InstanceReader,
  installSettings,
  type PackWorkspace,
  SnagenticError,
} from "@snagentic/core";
import type { RunControl, UseCaseContext } from "./use-case";

// What an install left alone needs of this computer and of the connection (ADR-0079).

const NOT_THERE: readonly string[] = [
  "instance-unreachable",
  "instance-hibernating",
  "request-timed-out",
];

// Whether the instance answers: one property read. An answer it refuses is an answer: the step
// the install goes on with then says what is wrong.
export const answering =
  (connection: { readonly reader: InstanceReader }) =>
  async (signal: AbortSignal): Promise<boolean> => {
    try {
      await installSettings(connection.reader).property("instance_name", signal);
      return true;
    } catch (error) {
      return !(error instanceof SnagenticError && NOT_THERE.includes(error.code));
    }
  };

// Holds the computer awake for the run, and says so when it cannot.
export function heldAwake(context: UseCaseContext, run: RunControl) {
  const awake = context.keepAwake();
  if (!awake.held) {
    run.progress({ message: "snagentic cannot keep this computer awake: set it not to sleep" });
  }
  return awake;
}

export async function installTime(
  workspace: Pick<PackWorkspace, "installReports" | "present">,
  plan: InstallPlan,
): Promise<InstallTime> {
  const there = new Set(await workspace.present(plan.modules.flatMap((m) => m.files)));
  const fresh = plan.modules.filter((m) => !m.files.some((f) => there.has(f)));
  return estimateInstall(
    {
      modules: fresh.length,
      components: plan.components.filter((c) => ["activate", "install"].includes(c.action)).length,
      updates: plan.updates?.length ?? 0,
      data: plan.data.entities.length > 0,
    },
    await workspace.installReports(plan.pack),
  );
}
