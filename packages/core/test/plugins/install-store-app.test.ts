import { describe, expect, it } from "bun:test";
import {
  type ActivationProgress,
  type BatchItem,
  InstanceError,
  installStoreApp,
  KeysetPager,
  type StoreAppBatches,
  type StoreAppInstaller,
  storeOffers,
} from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

const LIVE = new AbortController().signal;
const step = (
  status: ActivationProgress["status"],
  percent = 0,
  extra: Partial<ActivationProgress> = {},
): ActivationProgress => ({
  progressId: "prog1",
  status,
  percent,
  message: "",
  error: "",
  ...extra,
});

const OFFERED = {
  sys_id: "r1",
  scope: "sn_ztsd",
  name: "Zero Touch Service Desk",
  latest_version: "3.3.3",
  block_install: "false",
};

function setup(
  tables: {
    installed?: Record<string, string>[];
    offered?: Record<string, string>[];
    // What became of each batch, in order.
    results?: BatchItem[][];
  },
  progress: (ActivationProgress | Error)[],
  start: ActivationProgress | Error = step("pending"),
) {
  const instance = fakeInstance({
    sys_scope: tables.installed ?? [],
    sys_remote_app: tables.offered ?? [OFFERED],
  });
  const calls = { install: [] as string[], batch: [] as string[], progress: 0 };
  let time = 0;
  const installer: StoreAppInstaller = {
    install: async (scope, version, demoData) => {
      calls.install.push(`${scope} ${version}${demoData ? " with demo data" : ""}`);
      if (start instanceof Error) throw start;
      return start;
    },
    progress: async () => {
      const next = progress[calls.progress] ?? step("running");
      calls.progress += 1;
      if (next instanceof Error) throw next;
      return next;
    },
  };
  const batches: StoreAppBatches = {
    start: async (name, packages) => {
      calls.batch.push(`${name}: ${packages.map((p) => `${p.sysId} ${p.version}`).join(", ")}`);
      return { progress: step("pending"), resultsId: "result1" };
    },
    progress: installer.progress,
    results: async () => tables.results?.shift() ?? [],
  };
  const deps = {
    pager: new KeysetPager(instance.reader),
    installer,
    batches,
    sleep: async (ms: number) => {
      time += ms;
    },
    now: () => new Date(time),
  };
  return { deps, calls };
}

const LIMITS = { pollMs: 5_000, maxWaitMs: 60_000 };

describe("storeOffers (spec 011, I3)", () => {
  it("returns the store's latest version of each scope asked for, and whether it is blocked", async () => {
    const { deps } = setup(
      {
        offered: [
          OFFERED,
          {
            ...OFFERED,
            sys_id: "r2",
            scope: "sn_dex",
            latest_version: "5.3.2",
            block_install: "true",
          },
          { ...OFFERED, sys_id: "r3", scope: "sn_other" },
        ],
      },
      [],
    );
    expect(await storeOffers(deps.pager, ["sn_ztsd", "sn_dex"], LIVE)).toEqual([
      { scope: "sn_ztsd", version: "3.3.3", blocked: false },
      { scope: "sn_dex", version: "5.3.2", blocked: true },
    ]);
  });

  it("asks nothing for no scopes", async () => {
    const { deps } = setup({}, []);
    expect(await storeOffers(deps.pager, [], LIVE)).toEqual([]);
  });
});

describe("installStoreApp (spec 011, I3)", () => {
  it("does nothing for an application installed at the version asked or newer", async () => {
    const { deps, calls } = setup(
      { installed: [{ sys_id: "s1", scope: "sn_ztsd", name: "ZTSD", version: "3.4.0" }] },
      [],
    );
    expect(
      await installStoreApp(deps, "pdi", "sn_ztsd", { version: "3.3.3", demoData: false }, LIVE),
    ).toEqual({
      state: "already-installed",
      name: "ZTSD",
      version: "3.4.0",
    });
    expect(calls.install).toEqual([]);
  });

  it("refuses an older installed version, naming the command that updates it (ADR-0088)", async () => {
    const { deps, calls } = setup(
      { installed: [{ sys_id: "s1", scope: "sn_ztsd", name: "ZTSD", version: "3.0.0" }] },
      [],
    );
    await expect(
      installStoreApp(deps, "pdi", "sn_ztsd", { version: "3.3.3", demoData: false }, LIVE),
    ).rejects.toMatchObject({
      code: "store-app-outdated",
      hint: expect.stringContaining("snagentic apps update pdi --only sn_ztsd"),
    });
    expect(calls.install).toEqual([]);
  });

  it("refuses an application the store does not offer, or blocks", async () => {
    const none = setup({ offered: [] }, []);
    await expect(
      installStoreApp(none.deps, "pdi", "sn_ztsd", { version: null, demoData: false }, LIVE),
    ).rejects.toMatchObject({
      code: "store-app-not-offered",
    });
    const blocked = setup({ offered: [{ ...OFFERED, block_install: "true" }] }, []);
    await expect(
      installStoreApp(blocked.deps, "pdi", "sn_ztsd", { version: null, demoData: false }, LIVE),
    ).rejects.toMatchObject({ code: "store-app-not-offered" });
    expect([...none.calls.install, ...blocked.calls.install]).toEqual([]);
  });

  it("installs the store's latest version when none is named, once, and follows it to success", async () => {
    const { deps, calls } = setup({}, [step("running", 50), step("successful", 100)]);
    const reports: number[] = [];
    const outcome = await installStoreApp(
      deps,
      "pdi",
      "sn_ztsd",
      { version: null, demoData: false },
      LIVE,
      (p) => reports.push(p.percent),
      LIMITS,
    );
    expect(outcome).toEqual({
      state: "installed",
      name: "Zero Touch Service Desk",
      version: "3.3.3",
      progressId: "prog1",
      seconds: 10,
    });
    expect(calls.install).toEqual(["sn_ztsd 3.3.3"]);
    expect(reports).toEqual([0, 50]);
  });

  it("reports a progress only when it moves, not every poll (everis2, 2026-11-03)", async () => {
    const polls = [
      step("running", 99),
      step("running", 99),
      step("running", 99),
      step("successful", 100),
    ];
    const { deps } = setup({}, [step("running", 50), ...polls]);
    const reports: string[] = [];
    await installStoreApp(
      deps,
      "pdi",
      "sn_ztsd",
      { version: null, demoData: false },
      LIVE,
      (p) => reports.push(`${p.status} ${p.percent}`),
      LIMITS,
    );
    expect(reports).toEqual(["pending 0", "running 50", "running 99"]);
  });

  it("installs the version named", async () => {
    const { deps, calls } = setup({}, [step("successful", 100)]);
    await installStoreApp(
      deps,
      "pdi",
      "sn_ztsd",
      { version: "3.2.0", demoData: false },
      LIVE,
      () => {},
      LIMITS,
    );
    expect(calls.install).toEqual(["sn_ztsd 3.2.0"]);
  });

  it("asks for the application's demo data only when told to (ADR-0048)", async () => {
    const { deps, calls } = setup({}, [step("successful", 100)]);
    await installStoreApp(
      deps,
      "pdi",
      "sn_ztsd",
      { version: null, demoData: true },
      LIVE,
      () => {},
      LIMITS,
    );
    expect(calls.install).toEqual(["sn_ztsd 3.3.3 with demo data"]);
  });

  it("reports a failure the instance states", async () => {
    const { deps } = setup({}, [step("failed", 100, { error: "Unable to download app package" })]);
    await expect(
      installStoreApp(
        deps,
        "pdi",
        "sn_ztsd",
        { version: null, demoData: false },
        LIVE,
        () => {},
        LIMITS,
      ),
    ).rejects.toMatchObject({
      code: "store-app-install-failed",
      message: expect.stringContaining("Unable to download app package"),
    });
  });

  it("calls the outcome unknown, and does not retry, when the start's answer is lost", async () => {
    const { deps, calls } = setup({}, [], new InstanceError("socket hang up"));
    await expect(
      installStoreApp(
        deps,
        "pdi",
        "sn_ztsd",
        { version: null, demoData: false },
        LIVE,
        () => {},
        LIMITS,
      ),
    ).rejects.toMatchObject({ code: "store-app-install-state-unknown" });
    expect(calls.install).toHaveLength(1);
  });

  it("stops waiting after the time limit, naming the progress to check", async () => {
    const { deps } = setup({}, []);
    await expect(
      installStoreApp(
        deps,
        "pdi",
        "sn_ztsd",
        { version: null, demoData: false },
        LIVE,
        () => {},
        LIMITS,
      ),
    ).rejects.toMatchObject({
      code: "store-app-install-state-unknown",
      hint: expect.stringContaining("prog1"),
    });
  });
});

// pdi15, 2026-12-29: the server stopped during the install of Impact. What it had begun stayed,
// inactive; ServiceNow then refuses the application alone, as a version already installed.
describe("installing again what a cut install left inactive (spec 011, I3)", () => {
  const app = (scope: string, active: string, version = "3.3.3") => ({
    sys_id: `id-${scope}`,
    scope,
    name: scope,
    version,
    active,
    sys_class_name: "sys_store_app",
  });
  const offer = (scope: string, dependencies = "", version = "3.3.3") => ({
    ...OFFERED,
    sys_id: `id-${scope}`,
    scope,
    latest_version: version,
    dependencies,
  });
  const OFFERS = [
    offer("sn_ztsd", "sn_health:7.2.1,sn_done:1.0.0,com.snc.incident:sys"),
    offer("sn_health", "sn_base:2.5.2", "7.2.1"),
    offer("sn_base", "", "2.5.2"),
    offer("sn_unrelated"),
  ];
  const LEFT = [
    app("sn_health", "false", "7.2.1"),
    app("sn_base", "false", "2.3.29"),
    app("sn_done", "true", "1.0.0"),
    app("sn_unrelated", "false"),
  ];
  const done = (...scopes: string[]) =>
    scopes.map((s) => ({ id: `id-${s}`, state: "Installed", message: "" }));
  const install = (deps: ReturnType<typeof setup>["deps"]) =>
    installStoreApp(deps, "pdi", "sn_ztsd", { version: null, demoData: false }, LIVE);

  it("installs it in one batch with the inactive applications it depends on, and no other", async () => {
    const { deps, calls } = setup(
      {
        installed: [app("sn_ztsd", "false"), ...LEFT],
        offered: OFFERS,
        results: [done("sn_ztsd", "sn_health", "sn_base")],
      },
      [step("successful", 100)],
    );
    expect(await install(deps)).toMatchObject({ state: "installed", version: "3.3.3" });
    expect(calls.install).toEqual([]);
    expect(calls.batch).toEqual([
      "snagentic: install sn_ztsd again: id-sn_ztsd 3.3.3, id-sn_health 7.2.1, id-sn_base 2.5.2",
    ]);
  });

  it("does the same when the application itself was not reached", async () => {
    const { deps, calls } = setup(
      { installed: LEFT, offered: OFFERS, results: [done("sn_ztsd", "sn_health", "sn_base")] },
      [step("successful", 100)],
    );
    expect(await install(deps)).toMatchObject({ state: "installed", version: "3.3.3" });
    expect(calls.batch).toHaveLength(1);
  });

  const refusal = (scope: string, message: string) => ({
    id: `id-${scope}`,
    state: "Invalid",
    message,
  });

  // ServiceNow checks an application before it installs the others of the batch (pdi15, 2026-12-30).
  it("asks again for what waited for the others of its batch", async () => {
    const waits = refusal("sn_ztsd", "depends on other applications which are not accessible");
    const { deps, calls } = setup(
      {
        installed: [app("sn_ztsd", "false"), ...LEFT],
        offered: OFFERS,
        results: [[...done("sn_health", "sn_base"), waits], done("sn_ztsd")],
      },
      [step("failed", 100), step("successful", 100)],
    );
    expect(await install(deps)).toMatchObject({ state: "installed", version: "3.3.3" });
    expect(calls.batch.at(-1)).toBe("snagentic: install sn_ztsd again: id-sn_ztsd 3.3.3");
    expect(calls.batch).toHaveLength(2);
  });

  it("fails with the instance's reason once a batch installs nothing more", async () => {
    const no = refusal("sn_ztsd", "not entitled");
    const { deps, calls } = setup(
      {
        installed: [app("sn_ztsd", "false"), ...LEFT],
        offered: OFFERS,
        results: [[...done("sn_health", "sn_base"), no], [no]],
      },
      [step("failed", 100), step("failed", 100)],
    );
    await expect(install(deps)).rejects.toMatchObject({
      code: "store-app-install-failed",
      message: expect.stringContaining("sn_ztsd: not entitled"),
    });
    expect(calls.batch).toHaveLength(2);
  });

  it("does not call it installed when the store does not offer it", async () => {
    const { deps, calls } = setup({ installed: [app("sn_ztsd", "false")], offered: [] }, []);
    await expect(install(deps)).rejects.toMatchObject({ code: "store-app-not-offered" });
    expect([...calls.install, ...calls.batch]).toEqual([]);
  });
});
