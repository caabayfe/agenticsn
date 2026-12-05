import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import type { PlatformAction } from "@snagentic/core";
import { fakeInstance } from "../../../core/test/support/fake-instance";
import { platformActions } from "../../src/registry/platform-actions";

// The install's platform actions over the open connection (ADR-0066): run-job is performed, in
// snagentic's own update set set to ignore; skills and assistant are not yet.

const LIVE = new AbortController().signal;
const SCRIPT = "gs.info('now assist on');";
const NAME = "ACC action: Now Assist and its panel";
const JOB: PlatformAction = {
  type: "run-job",
  job: NAME,
  kind: "settings",
  on: ["development", "test"],
  note: "Now Assist on",
};

function connected() {
  const fake = fakeInstance({
    sys_user: [{ sys_id: "u1", user_name: "installer" }],
    sys_user_preference: [{ sys_id: "p1", user: "u1", name: "sys_update_set", value: "mine" }],
    sysauto_script: [
      {
        sys_id: "job1",
        name: NAME,
        active: "true",
        run_type: "on_demand",
        run_start: "",
        run_as: "",
        script: SCRIPT,
      },
    ],
  });
  let ms = Date.parse("2026-12-06T00:00:00Z");
  const actions = platformActions(
    { reader: fake.reader, profile: { auth: { username: "installer" } } },
    {
      clock: () => new Date(ms),
      sleep: async (wait) => {
        ms += wait;
      },
    },
  );
  return { actions, tables: fake.tables };
}

describe("platform actions over the connection (ADR-0066)", () => {
  it("checks a job by its script's hash and runs it once inside the platform actions set", async () => {
    const { actions, tables } = connected();
    const hash = createHash("sha256").update(SCRIPT).digest("hex").slice(0, 12);
    expect(await actions.check(JOB, LIVE)).toEqual({ state: "applies", detail: `script ${hash}` });
    await actions.apart(() => actions.apply(JOB, LIVE), LIVE);
    const set = tables["sys_update_set"]?.find(
      (s) => s["name"] === "snagentic: platform actions (never promote)",
    );
    expect(set?.["state"]).toBe("ignore");
    expect(tables["sysauto_script"]?.[0]?.["run_type"]).toBe("on_demand");
  });

  it("says skills and assistant actions are not possible with this version yet", async () => {
    const { actions } = connected();
    const skills: PlatformAction = { type: "skills", names: ["x"], on: ["development"] };
    expect(await actions.check(skills, LIVE)).toEqual({
      state: "not-yet",
      detail: "this version of snagentic cannot perform skills actions yet",
    });
    await actions.apply(skills, LIVE);
  });
});
