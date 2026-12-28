import { minutesSince } from "../../kernel/raw-timestamp";
import { nextCommand, type SyncPhase, syncPhase } from "../domain/sync-phase";
import type { MirrorInspector, SyncStateStore } from "../ports";
import type { SharedMirrorStatus } from "./shared-mirror";

export interface StatusDependencies {
  readonly state: SyncStateStore;
  readonly inspector: MirrorInspector;
  readonly now: () => Date;
  // The team's shared mirror, as git last fetched it (ADR-0052 item 6).
  readonly shared?: SharedMirrorStatus;
}

export interface InstanceStatus {
  readonly instance: string;
  readonly phase: SyncPhase;
  // Watermark of the last completed pull: changes before it are mirrored.
  readonly lastPull: string | null;
  readonly lastFullPull: string | null;
  readonly minutesSinceLastPull: number | null;
  readonly interrupted: { readonly startedAt: string; readonly completedClasses: number } | null;
  readonly remoteCommit: string | null;
  readonly unintegratedPulls: number;
  readonly localChanges: readonly string[];
  // Changed records the pulls since the last full one could not store (see SyncState.unstored).
  readonly unstoredRecords: number;
  readonly sharedMirror: SharedMirrorStatus | null;
  readonly next: string;
}

// How fresh an instance's mirror is and what is pending, from local state and git only:
// it never calls the instance.
export async function instanceStatus(
  root: string,
  instance: string,
  deps: StatusDependencies,
): Promise<InstanceStatus> {
  const state = await deps.state.readState();
  const checkpoint = await deps.state.readCheckpoint();
  const view = await deps.inspector.inspect(root, instance);
  const phase = syncPhase({
    pulled: state !== null,
    interrupted: checkpoint !== null,
    unintegratedPulls: view.unintegratedPulls,
  });
  const minutesSinceLastPull = state === null ? null : minutesSince(state.watermark, deps.now());
  return {
    instance,
    phase,
    lastPull: state?.watermark ?? null,
    lastFullPull: state?.lastFullPull ?? null,
    minutesSinceLastPull,
    interrupted:
      checkpoint === null
        ? null
        : { startedAt: checkpoint.startedAt, completedClasses: checkpoint.completedClasses.length },
    remoteCommit: view.remoteCommit,
    unintegratedPulls: view.unintegratedPulls,
    localChanges: view.localChanges,
    unstoredRecords: state?.unstored?.length ?? 0,
    sharedMirror: deps.shared ?? null,
    next: nextCommand(phase, instance, deps.shared),
  };
}

export interface InstanceProgress {
  readonly phase: SyncPhase;
  // Nothing is left of connecting it (ADR-0056): a first read finished and reached the
  // workspace once. A later read that waits, or that stopped, does not undo it.
  readonly connected: boolean;
  readonly lastPull: string | null;
  readonly minutesSinceLastPull: number | null;
}

// Where an instance's mirror is, for a list of instances: from the pull state and git's refs
// only. It reads no file of the working tree, so a large mirror costs no more than a small one,
// and it never calls the instance.
export async function instanceProgress(
  root: string,
  instance: string,
  deps: Pick<StatusDependencies, "state" | "inspector" | "now">,
): Promise<InstanceProgress> {
  const state = await deps.state.readState();
  const checkpoint = await deps.state.readCheckpoint();
  const { unintegratedPulls, integratedOnce } = await deps.inspector.pending(root, instance);
  const phase = syncPhase({
    pulled: state !== null,
    interrupted: checkpoint !== null,
    unintegratedPulls,
  });
  return {
    phase,
    connected: state !== null && integratedOnce,
    lastPull: state?.watermark ?? null,
    minutesSinceLastPull: state === null ? null : minutesSince(state.watermark, deps.now()),
  };
}
