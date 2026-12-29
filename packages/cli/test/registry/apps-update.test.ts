import { afterEach, describe, expect, it } from "bun:test";
import { appsUpdate } from "../../src/registry/apps-update";
import { executeUseCase } from "../../src/registry/execute";
import { instanceWorkspace } from "../support/instance-workspace";

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

const app = (scope: string, version: string, latest: string) => ({
  sys_id: `id-${scope}`,
  sys_class_name: "sys_store_app",
  active: "true",
  scope,
  name: scope.toUpperCase(),
  version,
  "ref_sys_store_app.latest_version": latest,
});

async function instanceWith(
  kind: "development" | "test" = "development",
  apps = [app("sn_a", "1.0.0", "1.1.0"), app("sn_b", "1.0.0", "2.0.0"), app("sn_c", "3.0", "3.0")],
) {
  const roles =
    kind === "test"
      ? [{ sys_id: "r", user: "u1", state: "active", "role.name": "snc_read_only" }]
      : [];
  const ws = await instanceWorkspace({ sys_scope: apps, sys_user_has_role: roles }, kind);
  cleanups.push(ws.cleanup);
  const run = async (input: { only?: string[]; confirm?: string } = {}) => {
    const { output } = await executeUseCase(appsUpdate, { instance: "pdi", ...input }, ws.context);
    const parsed = appsUpdate.output.parse(output);
    return { ...parsed, text: appsUpdate.render(parsed, "text") };
  };
  return { run, installs: ws.instance.installs };
}

describe("apps update (ADR-0088)", () => {
  it("lists the updates, major versions first, and changes nothing without --confirm", async () => {
    const { run, installs } = await instanceWith();
    const { updates, done, text, planId } = await run();
    expect(updates.map((u) => [u.scope, u.from, u.to, u.major])).toEqual([
      ["sn_b", "1.0.0", "2.0.0", true],
      ["sn_a", "1.0.0", "1.1.0", false],
    ]);
    expect(done).toBeNull();
    expect(installs).toEqual([]);
    expect(text).toContain("2 store application(s) to update on pdi, 1 across a major version");
    expect(text).toContain(`--confirm ${planId}`);
  });

  it("updates exactly the list confirmed, in one batch", async () => {
    const { run, installs } = await instanceWith();
    const { planId } = await run();
    const { done, text } = await run({ confirm: planId });
    expect(done).toMatchObject({ updated: 2, refused: [] });
    expect(installs).toEqual(["id-sn_b 2.0.0", "id-sn_a 1.1.0"]);
    expect(text).toContain(
      'roll back the batch install plan "snagentic: store application updates"',
    );
  });

  it("updates only the applications named, and names those without a newer version", async () => {
    const { run, installs } = await instanceWith();
    const only = ["sn_a", "sn_c"];
    const { planId, absent } = await run({ only });
    expect(absent).toEqual(["sn_c"]);
    await run({ only, confirm: planId });
    expect(installs).toEqual(["id-sn_a 1.1.0"]);
  });

  it("refuses an id that is not the one of the list as it is now", async () => {
    const { run, installs } = await instanceWith();
    await expect(run({ confirm: "0123456789abcdef" })).rejects.toMatchObject({
      code: "store-app-updates-changed",
    });
    expect(installs).toEqual([]);
  });

  it("says so when every application is at its latest version", async () => {
    const { run } = await instanceWith("development", [app("sn_c", "3.0", "3.0")]);
    expect((await run()).text).toBe("every store application is at its latest version");
  });

  it("does not exist for a test instance", async () => {
    const { run } = await instanceWith("test");
    await expect(run()).rejects.toMatchObject({ code: "development-instance-required" });
  });
});
