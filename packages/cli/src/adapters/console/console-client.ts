import {
  CONTROL_PATH,
  type ConsoleRecord,
  KEY_HEADER,
  Opened,
  Standing,
} from "../../console/control";
import type { ConsoleClient } from "../../console/open-console";

// A console that is there answers at once; one that opens a browser takes a little longer.
const ANSWERS_WITHIN_MS = 3_000;
const OPENS_WITHIN_MS = 20_000;

async function ask(record: ConsoleRecord, path: string, within: number, body?: unknown) {
  try {
    const response = await fetch(`http://${record.host}${CONTROL_PATH}${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { [KEY_HEADER]: record.key },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error",
      signal: AbortSignal.timeout(within),
    });
    return response.ok ? await response.json() : null;
  } catch {
    // Nothing listens there now, it is not snagentic, or it had nothing to say.
    return null;
  }
}

export const consoleClient: ConsoleClient = {
  async standing(record) {
    return Standing.safeParse(await ask(record, "", ANSWERS_WITHIN_MS)).data ?? null;
  },
  async open(record, workspace) {
    const said = Opened.safeParse(await ask(record, "/open", OPENS_WITHIN_MS, { workspace }));
    return said.data?.opened ?? false;
  },
  async stop(record) {
    await ask(record, "/stop", ANSWERS_WITHIN_MS, {});
  },
};
