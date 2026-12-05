import { describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { type InstanceApi, KeysetPager, type PlatformAction, type Row } from "@snagentic/core";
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

function connected(extra: Record<string, Row[]> = {}, calls: string[] | null = []) {
  const fake = fakeInstance({
    ...extra,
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
  const api: InstanceApi = {
    async callApi(method, path, _what, _signal, post) {
      calls?.push(`${method} ${path} ${post?.body ?? ""}`);
      return { validation: "success" };
    },
  };
  const reader = calls === null ? fake.reader : { ...fake.reader, api };
  const actions = platformActions(
    { reader, pager: new KeysetPager(fake.reader), profile: { auth: { username: "installer" } } },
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

  it("activates the shipped skills still off as shipped, through Now Assist Admin's API", async () => {
    const calls: string[] = [];
    const { actions } = connected(
      {
        sn_nowassist_skill_config: [
          { sys_id: "sk1", name: "Incident summarization", "sys_scope.scope": "sn_itsm_gen_ai" },
        ],
        sn_nowassist_skill_config_status: [
          { sys_id: "st1", skill_config: "sk1", active: "false", in_product_active: "false" },
        ],
        sys_now_assist_deployment: [{ sys_id: "d1", name: "Otto panel", active: "false" }],
      },
      calls,
    );
    const skills: PlatformAction = {
      type: "skills",
      names: ["Incident summarization", "Ghost skill"],
      on: ["development"],
    };
    expect(await actions.check(skills, LIVE)).toEqual({
      state: "applies",
      detail: "to switch on: Incident summarization; missing: Ghost skill (not on this instance)",
    });
    await actions.apply(skills, LIVE);
    const assistant: PlatformAction = {
      type: "assistant",
      deployment: "Otto panel",
      on: ["development"],
    };
    expect((await actions.check(assistant, LIVE)).state).toBe("applies");
    await actions.apply(assistant, LIVE);
    expect(calls).toEqual([
      'POST /api/sn_nowassist_admin/now_assist_admin_console_api/util {"operation":"ACTIVATE_SKILL_CONFIG","skillConfigId":"sk1","hasVarSet":false}',
      "PUT /api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant/d1 {}",
    ]);
  });

  it("counts a data job's records through the connection's pager", async () => {
    const { actions } = connected({ problem: [{ sys_id: "p1", active: "true" }] });
    const counted = await actions.affected?.count({ table: "problem", query: "active=true" }, LIVE);
    expect(counted).toEqual({ count: 1, atLeast: false });
  });

  it("refuses skills and assistant actions over a connection that cannot call the instance's APIs", async () => {
    const { actions } = connected({}, null);
    const skills: PlatformAction = { type: "skills", names: ["x"], on: ["development"] };
    await expect(actions.apply(skills, LIVE)).rejects.toThrow(
      "this connection cannot call the instance's APIs",
    );
  });
});
