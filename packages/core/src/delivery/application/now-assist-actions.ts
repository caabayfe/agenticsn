import { TableName } from "../../kernel/table-name";
import { AssistantRefusedError } from "../domain/errors";
import { PLATFORM_ACTIONS_SET } from "./development-settings";
import type { InstanceSession } from "./push-steps";

// The skills and assistant actions (ADR-0066, as amended by the spikes on pdi15): read through the
// Table API, applied through the scripted REST APIs Now Assist's own consoles call, which ADR-0066
// names. The keep rule reads the record's version history: a current version from an update set
// other than snagentic's platform actions set means someone changed it on this instance.

// The instance's other APIs, through the connection's scheduler.
export interface InstanceApi {
  callApi(
    method: "GET" | "POST" | "PUT",
    path: string,
    what: string,
    signal: AbortSignal,
    post?: { readonly body?: string },
  ): Promise<unknown>;
}

// One skill or assistant as the instance has it: on, still as shipped (the action applies),
// changed by someone (kept), or missing.
export interface ItemCheck {
  readonly name: string;
  readonly state: "on" | "applies" | "kept" | "missing";
  // The record the action acts on, when found.
  readonly id: string;
  readonly why: string;
}

const SKILL_ADMIN = "/api/sn_nowassist_admin/now_assist_admin_console_api/util";
const TOGGLE = "/api/sn_nowassist_va/now_assist_in_virtual_agent/toggle-assistant";

async function rows(
  session: InstanceSession,
  table: string,
  query: string,
  fields: readonly string[],
  limit: number,
) {
  return session.reader.query(
    { table: TableName.parse(table), query, fields, limit },
    session.signal,
  );
}

// Whether someone changed the record on this instance: its current version came from an update
// set, and not from snagentic's own platform actions set.
export async function changedOnInstance(
  session: InstanceSession,
  updateName: string,
): Promise<boolean> {
  const [current] = await rows(
    session,
    "sys_update_version",
    `name=${updateName}^state=current`,
    ["source_table", "source"],
    1,
  );
  if (current === undefined || current["source_table"] !== "sys_update_set") return false;
  const [set] = await rows(
    session,
    "sys_update_set",
    `sys_id=${current["source"] ?? ""}`,
    ["name"],
    1,
  );
  return set?.["name"] !== PLATFORM_ACTIONS_SET;
}

const item = (name: string, state: ItemCheck["state"], id = "", why = ""): ItemCheck => ({
  name,
  state,
  id,
  why,
});

// The skill ServiceNow ships under that name: one record in a ServiceNow scope (sn_ or now_).
async function shippedSkill(session: InstanceSession, name: string) {
  const found = await rows(
    session,
    "sn_nowassist_skill_config",
    `name=${name}`,
    ["sys_id", "sys_scope.scope", "in_product_roles"],
    10,
  );
  return found.filter((r) => /^(sn_|now_)/.test(r["sys_scope.scope"] ?? ""));
}

export async function checkSkill(session: InstanceSession, name: string): Promise<ItemCheck> {
  const shipped = await shippedSkill(session, name);
  const [skill] = shipped;
  if (skill === undefined) return item(name, "missing", "", "not on this instance");
  const id = skill["sys_id"] ?? "";
  if (shipped.length > 1)
    return item(name, "kept", id, `${shipped.length} shipped skills have this name`);
  const variants = await rows(session, "sn_nowassist_skill_config", `parent=${id}`, ["sys_id"], 1);
  if (variants.length > 0) {
    return item(name, "kept", id, "it has a variant, which switching it on would switch off");
  }
  const fields = ["sys_id", "active", "in_product_active"];
  const [status] = await rows(
    session,
    "sn_nowassist_skill_config_status",
    `skill_config=${id}`,
    fields,
    1,
  );
  // A skill with no in-product roles (a portal or Virtual Agent skill) has no "shown in product".
  const shown =
    status?.["in_product_active"] === "true" || (skill["in_product_roles"] ?? "") === "";
  if (status?.["active"] === "true" && shown) return item(name, "on", id);
  const update = `sn_nowassist_skill_config_status_${status?.["sys_id"] ?? ""}`;
  if (status !== undefined && (await changedOnInstance(session, update))) {
    return item(name, "kept", id, "changed on this instance");
  }
  return item(name, "applies", id);
}

// Now Assist Admin's Activate: on, and shown in product for the roles the skill ships with.
export async function activateSkill(api: InstanceApi, id: string, signal: AbortSignal) {
  const body = JSON.stringify({
    operation: "ACTIVATE_SKILL_CONFIG",
    skillConfigId: id,
    hasVarSet: false,
  });
  await api.callApi("POST", SKILL_ADMIN, "activate a Now Assist skill", signal, { body });
}

export async function checkAssistant(session: InstanceSession, name: string): Promise<ItemCheck> {
  const found = await rows(
    session,
    "sys_now_assist_deployment",
    `name=${name}`,
    ["sys_id", "active"],
    2,
  );
  const [deployment] = found;
  if (deployment === undefined) return item(name, "missing", "", "not on this instance");
  const id = deployment["sys_id"] ?? "";
  if (found.length > 1) return item(name, "kept", id, "2 deployments have this name");
  if (deployment["active"] === "true") return item(name, "on", id);
  if (await changedOnInstance(session, `sys_now_assist_deployment_${id}`)) {
    return item(name, "kept", id, "changed on this instance");
  }
  return item(name, "applies", id);
}

const field = (value: unknown, name: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, name) : undefined;

// Now Assist in Virtual Agent's toggle flips the state, so it is called only right after the
// deployment was read off. ServiceNow refuses an assistant that is not set up, and says why.
export async function switchOnAssistant(
  session: InstanceSession,
  api: InstanceApi,
  target: { readonly name: string; readonly id: string },
): Promise<void> {
  const [now] = await rows(
    session,
    "sys_now_assist_deployment",
    `sys_id=${target.id}`,
    ["active"],
    1,
  );
  if (now?.["active"] !== "false") return;
  const path = `${TOGGLE}/${target.id}`;
  const answer = await api.callApi(
    "PUT",
    path,
    "switch on a Now Assist assistant",
    session.signal,
    {
      body: "{}",
    },
  );
  if (field(answer, "validation") === "failure") {
    throw new AssistantRefusedError(target.name, String(field(answer, "error") ?? ""));
  }
}

// A skills or assistant action's state from its items' (ADR-0066, decision 2): it applies while
// any item still applies; otherwise it is done when something is on, kept when someone changed
// everything, and not possible yet when nothing is on the instance.
export function actionState(items: readonly ItemCheck[]): {
  readonly state: "applies" | "done" | "kept" | "not-yet";
  readonly detail: string;
} {
  const named = (state: ItemCheck["state"]) => items.filter((i) => i.state === state);
  const list = (state: ItemCheck["state"], label: string) => {
    const found = named(state);
    if (found.length === 0) return [];
    return [
      `${label}: ${found.map((i) => (i.why === "" ? i.name : `${i.name} (${i.why})`)).join(", ")}`,
    ];
  };
  const detail = [
    ...list("applies", "to switch on"),
    ...list("on", "on"),
    ...list("kept", "kept"),
    ...list("missing", "missing"),
  ].join("; ");
  if (named("applies").length > 0) return { state: "applies", detail };
  if (named("on").length > 0) return { state: "done", detail };
  return { state: named("kept").length > 0 ? "kept" : "not-yet", detail };
}
