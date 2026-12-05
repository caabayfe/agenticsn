import {
  type ActionCheck,
  type InstanceReader,
  type InstanceWriter,
  PLATFORM_ACTIONS_SET,
  type PlatformAction,
  type PlatformActions,
  runJobOnce,
  shippedJob,
  writeApart,
} from "@snagentic/core";

// The install's platform actions (ADR-0066) over the open connection: wiring only, the rules are
// in the core's accelerators and delivery contexts. run-job is performed; skills and assistant
// report that this version cannot perform them yet.

// The open connection's reader and writer, and the user it signs in as: the installer.
interface Connection {
  readonly reader: InstanceReader & { readonly writer: InstanceWriter };
  readonly profile: { readonly auth: { readonly username: string } };
}

interface Timing {
  readonly clock: () => Date;
  readonly sleep: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

const notYet = (action: PlatformAction): ActionCheck => ({
  state: "not-yet",
  detail: `this version of snagentic cannot perform ${action.type} actions yet`,
});

export function platformActions(connection: Connection, timing: Timing): PlatformActions {
  const { reader } = connection;
  const username = connection.profile.auth.username;
  const session = (signal: AbortSignal) => ({ reader, writer: reader.writer, signal });
  const clock = { now: timing.clock, sleep: timing.sleep };
  return {
    async check(action, signal) {
      if (action.type !== "run-job") return notYet(action);
      const job = await shippedJob(session(signal), action.job);
      return { state: "applies", detail: `script ${job.scriptHash.slice(0, 12)}` };
    },
    async apply(action, signal) {
      if (action.type !== "run-job") return;
      const job = await shippedJob(session(signal), action.job);
      await runJobOnce(session(signal), clock, { job, username });
    },
    apart: (work, signal) => writeApart(session(signal), username, PLATFORM_ACTIONS_SET, work),
  };
}
