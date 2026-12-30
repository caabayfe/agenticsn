import { describe, expect, it } from "bun:test";
import {
  type ActivationProgress,
  type AppUpdate,
  type BatchItem,
  InstanceError,
  installedStoreApps,
  isMajor,
  KeysetPager,
  RequestTimedOutError,
  type StoreAppBatches,
  updateStoreApps,
  updatesOf,
  updatesPlanId,
} from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

const LIVE = new AbortController().signal;

const installed = (scope: string, version: string, latest?: string) => ({
  sys_id: `id-${scope}`,
  sys_class_name: "sys_store_app",
  active: "true",
  scope,
  name: scope.toUpperCase(),
  version,
  ...(latest === undefined ? {} : { "ref_sys_store_app.latest_version": latest }),
});

const read = async (rows: Record<string, string>[]) =>
  updatesOf(
    await installedStoreApps(new KeysetPager(fakeInstance({ sys_scope: rows }).reader), LIVE),
  );

describe("the updates waiting on an instance (ADR-0088)", () => {
  it("lists each installed application with a newer version, major versions first", async () => {
    const updates = await read([
      installed("sn_b", "1.0.0", "1.0.1"),
      installed("sn_c", "1.9.0", "2.0.0"),
      installed("sn_a", "1.2.0", "1.10.0"),
    ]);
    expect(updates.map((u) => [u.scope, u.from, u.to, isMajor(u)])).toEqual([
      ["sn_c", "1.9.0", "2.0.0", true],
      ["sn_a", "1.2.0", "1.10.0", false],
      ["sn_b", "1.0.0", "1.0.1", false],
    ]);
  });

  it("leaves out an application already at the store's version or newer", async () => {
    expect(
      await read([installed("sn_a", "1.10.0", "1.9.0"), installed("sn_b", "1.0.0", "")]),
    ).toEqual([]);
  });

  it("does not take an instance that hides the versions for one that is up to date", async () => {
    await expect(read([installed("sn_a", "1.0.0")])).rejects.toMatchObject({
      code: "store-versions-unreadable",
    });
  });
});

const UPDATES: readonly AppUpdate[] = [
  { sysId: "id-a", scope: "sn_a", name: "A", from: "1.0.0", to: "2.0.0" },
  { sysId: "id-b", scope: "sn_b", name: "B", from: "1.0.0", to: "1.1.0" },
];
const progress = (status: ActivationProgress["status"], error = ""): ActivationProgress => ({
  progressId: "p1",
  status,
  percent: 0,
  message: "",
  error,
});
const item = (id: string, state: string, message = ""): BatchItem => ({ id, state, message });

function batches(end: ActivationProgress, items: readonly BatchItem[] | Error) {
  const started: unknown[] = [];
  const port: StoreAppBatches = {
    start: async (name, packages) => {
      started.push({ name, packages });
      return { progress: progress("pending"), resultsId: "r1" };
    },
    progress: async () => end,
    results: async () => {
      if (items instanceof Error) throw items;
      return items;
    },
  };
  let time = 0;
  const deps = {
    batches: port,
    sleep: async (ms: number) => {
      time += ms;
    },
    now: () => new Date(time),
  };
  return { deps, started };
}

describe("updateStoreApps (ADR-0088)", () => {
  it("asks for every application in one batch, at the versions approved", async () => {
    const { deps, started } = batches(progress("successful"), [
      item("id-a", "Installed"),
      item("id-b", "Installed"),
    ]);
    const outcome = await updateStoreApps(deps, UPDATES, "snagentic: updates", LIVE);
    expect(started).toEqual([
      {
        name: "snagentic: updates",
        packages: [
          { sysId: "id-a", scope: "sn_a", version: "2.0.0" },
          { sysId: "id-b", scope: "sn_b", version: "1.1.0" },
        ],
      },
    ]);
    expect(outcome).toEqual({ updated: 2, refused: [], progressId: "p1", seconds: 15 });
  });

  it("names the applications the instance refused, and keeps the ones it updated", async () => {
    const { deps } = batches(progress("failed", "1 of 2 failed"), [
      item("id-a", "Installed"),
      item("id-b", "Failed", "Not entitled"),
    ]);
    expect(await updateStoreApps(deps, UPDATES, "n", LIVE)).toMatchObject({
      updated: 1,
      refused: [{ scope: "sn_b", reason: "Not entitled" }],
    });
  });

  it("counts an application the batch says nothing about as not updated", async () => {
    const { deps } = batches(progress("successful"), [item("id-a", "Installed")]);
    expect((await updateStoreApps(deps, UPDATES, "n", LIVE)).refused).toEqual([
      { scope: "sn_b", reason: "the batch did not report it" },
    ]);
  });

  it("does not fail when the instance refuses every one of them, each with its reason", async () => {
    const { deps } = batches(progress("failed", "2 of 2 failed"), [
      item("id-a", "Failed", "Not entitled"),
      item("id-b", "Failed", "Not entitled"),
    ]);
    expect(await updateStoreApps(deps, UPDATES, "n", LIVE)).toMatchObject({
      updated: 0,
      refused: [{ scope: "sn_a" }, { scope: "sn_b" }],
    });
  });

  it("fails when the batch reports no application", async () => {
    const { deps } = batches(progress("failed", "store unreachable"), []);
    await expect(updateStoreApps(deps, UPDATES, "n", LIVE)).rejects.toMatchObject({
      code: "store-app-update-failed",
      message: expect.stringContaining("store unreachable"),
    });
  });

  it("says the outcome is unknown when the result cannot be read, with the progress to look at", async () => {
    const { deps } = batches(progress("successful"), new InstanceError("HTTP 502"));
    await expect(updateStoreApps(deps, UPDATES, "n", LIVE)).rejects.toMatchObject({
      code: "store-app-update-state-unknown",
      progressId: "p1",
    });
  });

  it("asks for the result again when the instance is too busy to answer at first", async () => {
    const { deps } = batches(progress("successful"), []);
    const answers = [
      new RequestTimedOutError("https://dev.example"),
      [item("id-a", "Installed"), item("id-b", "Installed")],
    ];
    const results = async () => {
      const next = answers.shift() ?? [];
      if (next instanceof Error) throw next;
      return next;
    };
    const busy = { ...deps, batches: { ...deps.batches, results } };
    expect(await updateStoreApps(busy, UPDATES, "n", LIVE)).toMatchObject({ updated: 2 });
  });
});

describe("updatesPlanId (ADR-0088)", () => {
  it("changes with the instance, the applications and the versions, not with their order", () => {
    const id = updatesPlanId("dev", UPDATES);
    const [first, second] = UPDATES as [AppUpdate, AppUpdate];
    expect(updatesPlanId("dev", [second, first])).toBe(id);
    expect(updatesPlanId("other", UPDATES)).not.toBe(id);
    expect(updatesPlanId("dev", [first])).not.toBe(id);
    expect(updatesPlanId("dev", [first, { ...second, to: "1.2.0" }])).not.toBe(id);
  });
});
