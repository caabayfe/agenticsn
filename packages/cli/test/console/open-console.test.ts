import { describe, expect, it } from "bun:test";
import type { ConsoleRecord, Standing } from "../../src/console/control";
import {
  type Beginning,
  claimConsole,
  type OpenConsolePorts,
  openConsole,
  shortcutMade,
  stopConsole,
} from "../../src/console/open-console";
import { memoryRecords } from "../support/console-ports";

const THERE: ConsoleRecord = { host: "127.0.0.1:4170", key: "k1" };
const URL_ = "http://127.0.0.1:4171/?token=abc";
const IDLE: Standing = { version: "2.42.0", working: [] };
const INSTALLING: Standing = { version: "2.42.0", working: ["Install an accelerator"] };

interface Scene {
  // The console written down, and what answers at it: null once nothing does.
  readonly record?: ConsoleRecord;
  readonly standing?: Standing;
  readonly begins?: Beginning;
  readonly browser?: boolean;
  // Looks it still answers after it was told to stop.
  readonly stopsAfter?: number;
}

function scene({ record, standing, begins, browser = true, stopsAfter = 1 }: Scene) {
  const said: string[] = [];
  const did: string[] = [];
  let answers = standing ?? null;
  let left = Number.POSITIVE_INFINITY;
  const records = memoryRecords(record ?? null);
  const ports: OpenConsolePorts = {
    version: "2.42.0",
    records,
    client: {
      standing: async () => {
        left -= 1;
        if (left < 0) answers = null;
        return answers;
      },
      open: async (_record, workspace) => {
        did.push(`open ${workspace}`);
        return browser;
      },
      stop: async () => {
        did.push("stop");
        left = stopsAfter;
      },
    },
    start: async () => {
      did.push("start");
      return begins ?? { kind: "started", url: URL_, opened: true };
    },
    say: (text) => said.push(text),
    sleep: async () => {},
  };
  return { ports, did, records, text: () => said.join("") };
}

describe("one console per person, in the background (ADR-0090)", () => {
  it("starts one when none runs, and says how to stop it", async () => {
    const { ports, did, text } = scene({});
    await openConsole(true, "/work", ports);
    expect(did).toEqual(["start"]);
    expect(text()).toContain("snagentic console: open in your browser\n");
    expect(text()).toContain("snagentic ui --stop");
    expect(text()).not.toContain("token=");
  });

  it("prints the address when it opened no browser", async () => {
    const begins = { kind: "started", url: URL_, opened: false } as const;
    const asked = scene({ begins });
    await openConsole(false, null, asked.ports);
    expect(asked.text()).toContain(`snagentic console: ${URL_}\n`);
    expect(asked.text()).not.toContain("did not open");
    const failed = scene({ begins });
    await openConsole(true, null, failed.ports);
    expect(failed.text()).toContain("the browser did not open: open the address above yourself");
  });

  it("opens the one that runs, on the workspace this terminal is in, and starts no other", async () => {
    const { ports, did, text } = scene({ record: THERE, standing: INSTALLING });
    await openConsole(true, "/work", ports);
    expect(did).toEqual(["open /work"]);
    expect(text()).toContain("it is running “Install an accelerator”");
  });

  it("says how to get an address when the running console's browser does not open", async () => {
    const { ports, text } = scene({ record: THERE, standing: IDLE, browser: false });
    await openConsole(true, null, ports);
    expect(text()).toContain("snagentic ui --stop, then snagentic ui --no-open");
  });

  it("never gives the running console's address away", async () => {
    const { ports, did } = scene({ record: THERE, standing: IDLE });
    await expect(openConsole(false, null, ports)).rejects.toMatchObject({
      code: "console-running",
      hint: "snagentic ui opens it; snagentic ui --stop stops it",
    });
    expect(did).toEqual([]);
  });

  it("forgets one that no longer answers, and starts another", async () => {
    const { ports, did, records } = scene({ record: THERE });
    await openConsole(true, null, ports);
    expect(did).toEqual(["start"]);
    expect(await records.read()).toBeNull();
  });

  it("replaces one an upgrade left behind, but never while it works", async () => {
    const idle = scene({ record: THERE, standing: { version: "2.41.0", working: [] } });
    await openConsole(true, null, idle.ports);
    expect(idle.did).toEqual(["stop", "start"]);
    const busy = scene({ record: THERE, standing: { ...INSTALLING, version: "2.41.0" } });
    await openConsole(true, null, busy.ports);
    expect(busy.did).toEqual(["open null"]);
  });

  it("says why the console did not start, as it said it", async () => {
    const begins: Beginning = {
      kind: "failed",
      code: "console-port-in-use",
      category: "precondition",
      message: "port 4170 on this computer is in use",
      hint: "name another port",
    };
    await expect(openConsole(true, null, scene({ begins }).ports)).rejects.toMatchObject({
      code: "console-port-in-use",
      hint: "name another port",
    });
    const silent = scene({ begins: { kind: "silent" } });
    await expect(openConsole(true, null, silent.ports)).rejects.toMatchObject({
      code: "console-not-started",
    });
  });

  it("opens the other one when two terminals start at once", async () => {
    const { ports, did, records } = scene({ standing: IDLE });
    const start = async (): Promise<Beginning> => {
      await records.claim(THERE);
      const told = { code: "console-running", message: "m", hint: "h" };
      return { kind: "failed", category: "precondition", ...told };
    };
    await openConsole(true, "/work", { ...ports, start });
    expect(did).toEqual(["open /work"]);
  });

  it("stops the one that runs, waits until it is gone, and says what it was doing", async () => {
    const { ports, did, text, records } = scene({
      record: THERE,
      standing: INSTALLING,
      stopsAfter: 3,
    });
    await stopConsole(ports);
    expect(did).toEqual(["stop"]);
    expect(text()).toBe(
      "snagentic's console has stopped\n  it was running “Install an accelerator”: start it again\n",
    );
    expect(await records.read()).toBeNull();
  });

  it("says where the shortcut is, or that it could not be made", () => {
    const said: string[] = [];
    shortcutMade({ file: "/home/ana/Desktop/snagentic.command" }, (text) => said.push(text));
    expect(said.join("")).toStartWith("shortcut made: /home/ana/Desktop/snagentic.command\n");
    expect(() => shortcutMade({ file: null }, () => {})).toThrow("could not be put");
  });

  it("says when there is none to stop, and when it takes long to end", async () => {
    const none = scene({});
    await stopConsole(none.ports);
    expect(none.text()).toBe("snagentic's console is not running\n");
    const slow = scene({ record: THERE, standing: INSTALLING, stopsAfter: 1_000 });
    await stopConsole(slow.ports);
    expect(slow.text()).toContain("once its current step ends");
  });

  it("lets one console be written down at a time, and takes the place of one that is gone", async () => {
    const mine = { host: "127.0.0.1:4171", key: "k2" };
    const alive = scene({ record: THERE, standing: IDLE });
    await expect(claimConsole(mine, alive.ports)).rejects.toMatchObject({
      code: "console-running",
    });
    expect(await alive.records.read()).toEqual(THERE);
    const dead = scene({ record: THERE });
    await claimConsole(mine, dead.ports);
    expect(await dead.records.read()).toEqual(mine);
  });
});
