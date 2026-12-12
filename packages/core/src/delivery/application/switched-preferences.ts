import type { SwitchedPreference } from "../ports";
import {
  applyPreference,
  currentPreference,
  type InstanceSession,
  restorePreference,
  restoring,
  userSysId,
} from "./push-steps";

// Work done under the user's preferences switched (current application, update sets), each put
// back afterwards, as push does: the install's writes outside a push (ADR-0047, ADR-0064).

// Puts back every preference read before its switch, newest first, then runs `close`, trying all
// of them even after a cancel; the first failure is returned, not thrown.
async function putBack(
  session: InstanceSession,
  switched: readonly SwitchedPreference[],
  close: (cleanup: InstanceSession) => Promise<void>,
): Promise<unknown> {
  const cleanup = restoring(session);
  const steps = [
    ...[...switched].reverse().map((preference) => () => restorePreference(cleanup, preference)),
    () => close(cleanup),
  ];
  let failure: unknown = null;
  for (const step of steps) {
    await step().catch((error: unknown) => {
      failure ??= error;
    });
  }
  return failure;
}

// Runs `work`, which switches the preferences it needs through `prefer`; every one switched is
// put back whatever happens, and the work's own failure is the one thrown first.
export async function withPreferences(
  session: InstanceSession,
  username: string,
  work: (prefer: (name: string, value: string) => Promise<void>) => Promise<void>,
  close: (cleanup: InstanceSession) => Promise<void> = async () => {},
): Promise<void> {
  const user = await userSysId(session, username);
  // Each preference is kept before it is switched, so a switch that fails, or whose outcome is
  // unknown, is put back too.
  const switched: SwitchedPreference[] = [];
  const prefer = async (name: string, value: string) => {
    const current = await currentPreference(session, user, name);
    switched.push(current);
    switched[switched.length - 1] = await applyPreference(session, current, value);
  };
  let failure: unknown = null;
  try {
    await work(prefer);
  } catch (error) {
    failure = error;
  }
  const restoreFailure = await putBack(session, switched, close);
  if (failure !== null) throw failure;
  if (restoreFailure !== null) throw restoreFailure;
}
