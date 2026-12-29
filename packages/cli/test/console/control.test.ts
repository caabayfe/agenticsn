import { describe, expect, it } from "bun:test";
import { control, isControl, KEY_HEADER, pageAddress } from "../../src/console/control";
import type { WorkingRun } from "../../src/console/runs";

const HOST = "127.0.0.1:4170";
const record = { host: HOST, key: "k".repeat(43) };
const INSTALL: WorkingRun = {
  id: "run-1",
  summary: "Install an accelerator",
  workspace: "/work/acme",
  changes: true,
};

function controlled(working: readonly WorkingRun[] = [], browser = true) {
  const did: string[] = [];
  const call = (method: string, path: string, body?: unknown, headers: object = {}) => {
    const request = new Request(`http://${HOST}${path}`, {
      method,
      headers: { host: HOST, [KEY_HEADER]: record.key, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return control(request, {
      record,
      version: "2.42.0",
      working: () => working,
      open: async (workspace) => {
        did.push(`open ${workspace}`);
        return browser;
      },
      stop: () => did.push("stop"),
    });
  };
  return { call, did };
}

describe("what another terminal may ask of the running console (ADR-0090)", () => {
  it("answers only to its key, at its own address, and never to a page", async () => {
    const { call, did } = controlled();
    const refused = [
      call("POST", "/control/stop", {}, { [KEY_HEADER]: "wrong" }),
      call("POST", "/control/stop", {}, { [KEY_HEADER]: "" }),
      call("POST", "/control/stop", {}, { host: "evil.example" }),
      call("POST", "/control/stop", {}, { origin: `http://${HOST}` }),
    ];
    for (const response of await Promise.all(refused)) expect(response.status).toBe(403);
    expect(did).toEqual([]);
  });

  it("says its version and what it is doing, and nothing that opens its page", async () => {
    const response = await controlled([INSTALL]).call("GET", "/control");
    expect(await response.json()).toEqual({
      version: "2.42.0",
      working: ["Install an accelerator"],
    });
  });

  it("opens its page itself, and says whether the browser opened", async () => {
    const { call, did } = controlled([], false);
    const response = await call("POST", "/control/open", { workspace: "/work/acme" });
    expect(await response.json()).toEqual({ opened: false });
    expect(did).toEqual(["open /work/acme"]);
    expect((await call("POST", "/control/open", { workspace: 3 })).status).toBe(400);
    expect((await call("POST", "/control/open")).status).toBe(400);
  });

  it("stops, and knows nothing else", async () => {
    const { call, did } = controlled();
    expect((await call("POST", "/control/stop", {})).status).toBe(202);
    expect(did).toEqual(["stop"]);
    expect((await call("GET", "/control/stop")).status).toBe(404);
    expect(isControl(new Request(`http://${HOST}/control/stop`))).toBe(true);
    expect(isControl(new Request(`http://${HOST}/api/use-cases`))).toBe(false);
  });
});

describe("the address that opens the page (ADR-0090)", () => {
  const access = { host: HOST, token: "t" };
  const hashOf = (workspace: string | null, working: readonly WorkingRun[]) =>
    new URL(pageAddress(access, workspace, working)).hash;

  // The page reads these back: `workspaceIn` and `runIn` in packages/console/src/dom-actions.ts.
  it("is the console's own, with the workspace asked for", () => {
    expect(pageAddress(access, null, [])).toBe(`http://${HOST}/?token=t`);
    expect(hashOf("/work/a b", [])).toBe("#workspace=%2Fwork%2Fa%20b");
  });

  it("goes to what is being changed there, so the person finds it again", () => {
    expect(hashOf(null, [INSTALL])).toBe("#workspace=%2Fwork%2Facme&run=run-1");
    expect(hashOf("/work/acme", [INSTALL])).toBe("#workspace=%2Fwork%2Facme&run=run-1");
    expect(hashOf("/work/other", [INSTALL])).toBe("#workspace=%2Fwork%2Fother");
    expect(hashOf(null, [{ ...INSTALL, changes: false }])).toBe("");
    expect(hashOf(null, [{ ...INSTALL, workspace: null }])).toBe("");
  });
});
