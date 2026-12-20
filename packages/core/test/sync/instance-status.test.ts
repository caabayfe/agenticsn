import { describe, expect, it } from "bun:test";
import {
  instanceProgress,
  instanceStatus,
  type MirrorView,
  type PullCheckpoint,
  type SyncState,
  type SyncStateStore,
} from "@snagentic/core";

const NOW = new Date("2026-10-06T10:00:00Z");
const PULLED: SyncState = { watermark: "2026-10-06 09:15:00", lastFullPull: "2026-10-05 16:15:49" };
const NO_VIEW: MirrorView = { remoteCommit: null, unintegratedPulls: 0, localChanges: [] };

function deps(state: SyncState | null, checkpoint: PullCheckpoint | null, view = NO_VIEW) {
  const store: SyncStateStore = {
    readCatalog: async () => null,
    readCheckpoint: async () => checkpoint,
    writeCheckpoint: async () => {},
    clearCheckpoint: async () => {},
    readState: async () => state,
    heldLocally: async () => false,
    noteUnchanged: async () => {},
    forgetLocalState: async () => {},
    readTrust: async () => ({}),
    noteTrust: async () => {},
  };
  const inspector = {
    inspect: async () => view,
    pending: async () => ({ ...view, integratedOnce: false }),
  };
  return { state: store, inspector, now: () => NOW };
}

describe("instanceStatus", () => {
  it("tells a never-pulled instance to pull", async () => {
    const status = await instanceStatus("/w", "pdi", deps(null, null));
    expect(status).toMatchObject({
      phase: "never-pulled",
      lastPull: null,
      minutesSinceLastPull: null,
      next: "snagentic pull pdi",
    });
  });

  it("reports how long ago the last pull was and what is not integrated yet", async () => {
    const view = { remoteCommit: "abc", unintegratedPulls: 2, localChanges: [] };
    const status = await instanceStatus("/w", "pdi", deps(PULLED, null, view));
    expect(status).toMatchObject({
      phase: "not-integrated",
      lastPull: "2026-10-06 09:15:00",
      lastFullPull: "2026-10-05 16:15:49",
      minutesSinceLastPull: 45,
      remoteCommit: "abc",
      unintegratedPulls: 2,
      next: "snagentic integrate pdi",
    });
  });

  it("counts the changed records the pulls could not store", async () => {
    const unstored = [
      { table: "sys_script", sysId: "a1" },
      { table: "sys_script", sysId: "b2" },
    ];
    const status = await instanceStatus("/w", "pdi", deps({ ...PULLED, unstored }, null));
    expect(status.unstoredRecords).toBe(2);
    expect((await instanceStatus("/w", "pdi", deps(PULLED, null))).unstoredRecords).toBe(0);
  });

  it("reports an interrupted full pull, which the next pull resumes", async () => {
    const checkpoint = {
      startedAt: "2026-10-06 08:00:00",
      completedClasses: ["a", "b"],
      records: 9,
    };
    const status = await instanceStatus("/w", "pdi", deps(null, checkpoint));
    expect(status).toMatchObject({
      phase: "interrupted",
      interrupted: { startedAt: "2026-10-06 08:00:00", completedClasses: 2 },
      next: "snagentic pull pdi",
    });
  });

  it("with a shared mirror, says to integrate what it holds, and to pull only once it is old", async () => {
    const shared = {
      remote: "origin",
      reachable: true,
      commit: "s1",
      ageMinutes: 5,
      maxAgeMinutes: 15,
      ahead: true,
      current: true,
      publisher: "svc_ci",
      stale: false,
    };
    const never = await instanceStatus("/w", "pdi", { ...deps(null, null), shared });
    expect(never).toMatchObject({ phase: "never-pulled", next: "snagentic integrate pdi" });
    const current = { ...shared, ahead: false };
    const integrated = await instanceStatus("/w", "pdi", {
      ...deps({ ...PULLED, watermark: "2026-10-06 09:58:00" }, null),
      shared: current,
    });
    expect(integrated.next).toBe("nothing: the mirror is current");
    const old = { ...current, ageMinutes: 60, current: false };
    expect((await instanceStatus("/w", "pdi", { ...deps(PULLED, null), shared: old })).next).toBe(
      "snagentic pull pdi",
    );
    const stale = { ...old, stale: true };
    expect((await instanceStatus("/w", "pdi", { ...deps(PULLED, null), shared: stale })).next).toBe(
      "nothing yet: the shared mirror is stale (60 min old, max 15); wait for svc_ci's next scheduled pull, or run snagentic pull pdi --now",
    );
  });

  it("lists local changes to synced files", async () => {
    const view = { remoteCommit: "abc", unintegratedPulls: 0, localChanges: ["a.script.js"] };
    const status = await instanceStatus("/w", "pdi", deps(PULLED, null, view));
    expect(status).toMatchObject({ phase: "integrated", localChanges: ["a.script.js"] });
  });
});

describe("instanceProgress (for a list of instances)", () => {
  const CHECKPOINT = { startedAt: "2026-10-06 09:50:00", completedClasses: ["a"], records: 1 };
  const progress = (
    state: SyncState | null,
    checkpoint: PullCheckpoint | null,
    pending: { unintegratedPulls: number; integratedOnce: boolean },
  ) => {
    const inspector = {
      inspect: async () => {
        throw new Error("a list of instances reads no working tree");
      },
      pending: async () => ({ remoteCommit: state === null ? null : "abc", ...pending }),
    };
    return instanceProgress("/w", "pdi", { ...deps(state, checkpoint), inspector });
  };

  it("says where a mirror is from the pull state and git's refs, without reading its files", async () => {
    expect(await progress(PULLED, null, { unintegratedPulls: 0, integratedOnce: true })).toEqual({
      phase: "integrated",
      connected: true,
      lastPull: "2026-10-06 09:15:00",
      minutesSinceLastPull: 45,
    });
  });

  it("is not connected until a first read finished and reached the workspace", async () => {
    const never = { unintegratedPulls: 0, integratedOnce: false };
    const phases = [
      await progress(null, null, never),
      await progress(null, CHECKPOINT, never),
      await progress(PULLED, null, { unintegratedPulls: 1, integratedOnce: false }),
    ];
    expect(phases.map((p) => [p.phase, p.connected])).toEqual([
      ["never-pulled", false],
      ["interrupted", false],
      ["not-integrated", false],
    ]);
  });

  it("stays connected when a later read waits or stopped part way", async () => {
    const waiting = await progress(PULLED, null, { unintegratedPulls: 2, integratedOnce: true });
    const stopped = await progress(PULLED, CHECKPOINT, {
      unintegratedPulls: 0,
      integratedOnce: true,
    });
    expect([waiting, stopped].map((p) => [p.phase, p.connected])).toEqual([
      ["not-integrated", true],
      ["interrupted", true],
    ]);
  });
});
