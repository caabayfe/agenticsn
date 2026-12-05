import {
  type AffectedCounter,
  actionState,
  activateSkill,
  checkAssistant,
  checkSkill,
  countAffected,
  type InstanceApi,
  type InstanceReader,
  type InstanceWriter,
  type KeysetPager,
  PLATFORM_ACTIONS_SET,
  type PlatformAction,
  type PlatformActions,
  runJobOnce,
  shippedJob,
  switchOnAssistant,
  writeApart,
} from "@snagentic/core";

// The install's platform actions (ADR-0066) over the open connection: wiring only, the rules are
// in the core's accelerators and delivery contexts.

// The open connection's reader, writer and pager, and the user it signs in as: the installer.
interface Connection {
  readonly pager: KeysetPager;
  readonly reader: InstanceReader & {
    readonly writer: InstanceWriter;
    readonly api?: InstanceApi;
  };
  readonly profile: { readonly auth: { readonly username: string } };
}

interface Timing {
  readonly clock: () => Date;
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

// Counts a data job's records through the connection's pager, for the plan and the report.
export const affectedCounter = (pager: KeysetPager): AffectedCounter => ({
  count: (affects, signal) => countAffected(pager, affects, signal),
});

export function platformActions(connection: Connection, timing: Timing): PlatformActions {
  const { reader } = connection;
  const username = connection.profile.auth.username;
  const session = (signal: AbortSignal) => ({ reader, writer: reader.writer, signal });
  const clock = { now: timing.clock, sleep: timing.sleep };
  // Each item of a skills or assistant action, as the instance has it.
  const items = (action: Exclude<PlatformAction, { type: "run-job" }>, signal: AbortSignal) => {
    const at = session(signal);
    if (action.type === "assistant") return Promise.all([checkAssistant(at, action.deployment)]);
    return names(action.names, (name) => checkSkill(at, name));
  };
  return {
    async check(action, signal) {
      if (action.type !== "run-job") return actionState(await items(action, signal));
      const job = await shippedJob(session(signal), action.job);
      return { state: "applies", detail: `script ${job.scriptHash.slice(0, 12)}` };
    },
    async apply(action, signal) {
      if (action.type === "run-job") {
        const job = await shippedJob(session(signal), action.job);
        await runJobOnce(session(signal), clock, { job, username });
        return;
      }
      const api = reader.api;
      if (api === undefined) throw new Error("this connection cannot call the instance's APIs");
      for (const item of await items(action, signal)) {
        if (item.state !== "applies") continue;
        if (action.type === "skills") await activateSkill(api, item.id, signal);
        else await switchOnAssistant(session(signal), api, item);
      }
    },
    apart: (work, signal) => writeApart(session(signal), username, PLATFORM_ACTIONS_SET, work),
    affected: affectedCounter(connection.pager),
  };
}

// One at a time: the instance's load matters more than the install's speed (ADR-0016).
async function names<T>(list: readonly string[], each: (name: string) => Promise<T>) {
  const found: T[] = [];
  for (const name of list) found.push(await each(name));
  return found;
}
