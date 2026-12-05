import { describe, expect, it } from "bun:test";
import {
  AssistantRefusedError,
  actionState,
  activateSkill,
  checkAssistant,
  checkSkill,
  type InstanceApi,
  PLATFORM_ACTIONS_SET,
  type Row,
  switchOnAssistant,
} from "@snagentic/core";
import { fakeInstance } from "../support/fake-instance";

// skills and assistant actions (ADR-0066): read through the Table API, switched on through Now
// Assist's own console APIs, and kept as they are wherever someone changed them on the instance.

const LIVE = new AbortController().signal;
const SKILL = {
  sys_id: "sk1",
  name: "Incident summarization",
  "sys_scope.scope": "sn_itsm_gen_ai",
};

function instance(tables: Record<string, Row[]>) {
  const fake = fakeInstance(tables);
  return { reader: fake.reader, writer: fake.reader.writer, signal: LIVE };
}

function api(answer: unknown = {}) {
  const calls: string[] = [];
  const caller: InstanceApi = {
    async callApi(method, path, _what, _signal, post) {
      calls.push(`${method} ${path} ${post?.body ?? ""}`);
      return answer;
    },
  };
  return { caller, calls };
}

const status = (active: string, extra: Row = {}) => ({
  sn_nowassist_skill_config_status: [
    { sys_id: "st1", skill_config: "sk1", active, in_product_active: active, ...extra },
  ],
});

describe("checking a skill", () => {
  it("applies to a shipped skill still off as shipped", async () => {
    const session = instance({ sn_nowassist_skill_config: [SKILL], ...status("false") });
    expect(await checkSkill(session, SKILL.name)).toEqual({
      name: SKILL.name,
      state: "applies",
      id: "sk1",
      why: "",
    });
  });

  it("is on when active and shown in product, or active with no in-product roles", async () => {
    const shown = instance({ sn_nowassist_skill_config: [SKILL], ...status("true") });
    expect((await checkSkill(shown, SKILL.name)).state).toBe("on");
    const portal = instance({
      sn_nowassist_skill_config: [SKILL],
      ...status("true", { in_product_active: "false" }),
    });
    expect((await checkSkill(portal, SKILL.name)).state).toBe("on");
  });

  it("keeps a skill someone changed on the instance, but not one snagentic's own set changed", async () => {
    const version = (source: string) => ({
      sys_update_version: [
        {
          sys_id: "v1",
          name: "sn_nowassist_skill_config_status_st1",
          state: "current",
          source_table: "sys_update_set",
          source,
        },
      ],
      sys_update_set: [
        { sys_id: "client", name: "Default" },
        { sys_id: "ours", name: PLATFORM_ACTIONS_SET },
      ],
    });
    const changed = instance({
      sn_nowassist_skill_config: [SKILL],
      ...status("false"),
      ...version("client"),
    });
    expect(await checkSkill(changed, SKILL.name)).toMatchObject({
      state: "kept",
      why: "changed on this instance",
    });
    const ours = instance({
      sn_nowassist_skill_config: [SKILL],
      ...status("false"),
      ...version("ours"),
    });
    expect((await checkSkill(ours, SKILL.name)).state).toBe("applies");
  });

  it("finds only ServiceNow's skill, and leaves one with a variant or a twin", async () => {
    const copy = { ...SKILL, sys_id: "c1", "sys_scope.scope": "x_client_app" };
    expect(
      (await checkSkill(instance({ sn_nowassist_skill_config: [copy] }), SKILL.name)).state,
    ).toBe("missing");
    const variant = instance({
      sn_nowassist_skill_config: [SKILL, { sys_id: "v1", name: "My summary", parent: "sk1" }],
    });
    expect((await checkSkill(variant, SKILL.name)).why).toBe(
      "it has a variant, which switching it on would switch off",
    );
    const twin = instance({ sn_nowassist_skill_config: [SKILL, { ...SKILL, sys_id: "sk2" }] });
    expect((await checkSkill(twin, SKILL.name)).why).toBe("2 shipped skills have this name");
  });

  it("activates a skill as Now Assist Admin's console does", async () => {
    const { caller, calls } = api();
    await activateSkill(caller, "sk1", LIVE);
    expect(calls).toEqual([
      'POST /api/sn_nowassist_admin/now_assist_admin_console_api/util {"operation":"ACTIVATE_SKILL_CONFIG","skillConfigId":"sk1","hasVarSet":false}',
    ]);
  });
});

describe("checking and switching on an assistant", () => {
  const OTTO = { sys_id: "d1", name: "Otto panel", active: "false" };

  it("applies to a deployment off as shipped, is on when active, and is missing when absent", async () => {
    expect(
      (await checkAssistant(instance({ sys_now_assist_deployment: [OTTO] }), "Otto panel")).state,
    ).toBe("applies");
    const on = instance({ sys_now_assist_deployment: [{ ...OTTO, active: "true" }] });
    expect((await checkAssistant(on, "Otto panel")).state).toBe("on");
    expect((await checkAssistant(instance({}), "Otto panel")).state).toBe("missing");
  });

  it("toggles only a deployment it reads off", async () => {
    const off = api({ validation: "success" });
    await switchOnAssistant(instance({ sys_now_assist_deployment: [OTTO] }), off.caller, {
      name: "Otto panel",
      id: "d1",
    });
    expect(off.calls).toEqual([
      "PUT /api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant/d1 {}",
    ]);
    const on = api();
    const active = instance({ sys_now_assist_deployment: [{ ...OTTO, active: "true" }] });
    await switchOnAssistant(active, on.caller, { name: "Otto panel", id: "d1" });
    expect(on.calls).toEqual([]);
  });

  it("stops with ServiceNow's reason when it refuses an assistant not set up", async () => {
    const refusing = api({
      validation: "failure",
      error: "You need to select at least one display experience to activate this assistant",
    });
    const run = switchOnAssistant(
      instance({ sys_now_assist_deployment: [OTTO] }),
      refusing.caller,
      {
        name: "Otto panel",
        id: "d1",
      },
    );
    await expect(run).rejects.toBeInstanceOf(AssistantRefusedError);
  });
});

describe("an action's state from its items", () => {
  const at = (name: string, state: "on" | "applies" | "kept" | "missing", why = "") => ({
    name,
    state,
    id: name,
    why,
  });

  it("applies while any item applies, naming each item's state", () => {
    expect(
      actionState([at("a", "applies"), at("b", "on"), at("c", "kept", "changed on this instance")]),
    ).toEqual({
      state: "applies",
      detail: "to switch on: a; on: b; kept: c (changed on this instance)",
    });
  });

  it("is done when something is on, kept when someone changed the rest, not yet when nothing is there", () => {
    expect(actionState([at("a", "on"), at("b", "missing", "not on this instance")]).state).toBe(
      "done",
    );
    expect(actionState([at("a", "kept", "x"), at("b", "missing", "y")]).state).toBe("kept");
    expect(actionState([at("a", "missing", "not on this instance")])).toEqual({
      state: "not-yet",
      detail: "missing: a (not on this instance)",
    });
  });
});
