import {
  InstanceName,
  knownJobs,
  packFindings,
  SdkUnavailableError,
  type UnitPlanDependencies,
  VERSION,
} from "@snagentic/core";
import type { connect, connectForWrite } from "./connect";
import type { RunControl, UseCaseContext } from "./use-case";

type Connection = Awaited<ReturnType<typeof connect>>;

// What plan and push on built units read (ADR-0031, ADR-0033), wired from the context.
export function unitPlanDependencies(
  context: UseCaseContext,
  connection: Connection,
  signal: AbortSignal,
  // An install's observations for its step (never a command's input).
  observed: Pick<RunControl, "recheckUnits" | "approvedDeletions"> = {},
): UnitPlanDependencies {
  const { recheckUnits, approvedDeletions } = observed;
  const { root, reader, pager } = connection;
  const instance = InstanceName.parse(connection.name);
  return {
    authoring: context.authoring(root),
    ...(recheckUnits === undefined ? {} : { recheckUnits }),
    ...(approvedDeletions === undefined ? {} : { approvedDeletions }),
    reader,
    journal: context.pushJournal(root, instance),
    url: connection.profile.url,
    decodeCapture: context.decodeCapture,
    workspace: context.delivery(root, instance),
    // Team mode is a profile with a shared mirror (ADR-0052): the gate then accepts only waivers
    // on that remote's default branch (ADR-0058).
    ...(connection.profile.sharedMirror === undefined
      ? {}
      : { reviewedRemote: connection.profile.sharedMirror.remote }),
    governance: context.governance(root, instance),
    packGate: (paths, units) =>
      packFindings(
        { packs: context.packs, inventory: context.inventory },
        { instance: { root, name: instance }, paths, snagentic: VERSION, units },
      ),
    // The jobs the packs run, so the gate checks each against its module's kind (ADR-0066).
    jobs: () => knownJobs(context.packs),
    updateSets: { pager, statistics: reader, now: context.clock },
    now: context.clock,
    signal,
  };
}

// The connection's fluent/load, without which nothing can be pushed.
export function installerOf(connection: Awaited<ReturnType<typeof connectForWrite>>) {
  const installer = connection.reader.fluent;
  if (installer === undefined) throw new SdkUnavailableError(connection.name);
  return installer;
}
