import { describe, expect, it } from "bun:test";
import { createProfile, type InstanceKind, InstanceName, TableName } from "@snagentic/core";
import type { HttpRequest, Transport } from "../../../src/adapters/servicenow/http-types";
import { InstanceConnections } from "../../../src/adapters/servicenow/instance-connections";
import { fakeClock, response } from "./scheduler-fakes";

// The installer connection (ADR-0038 §5, ADR-0066 d6, d7): its own account, test and production
// only, and nothing sent but the bounded platform writes.
const LIVE = new AbortController().signal;
const CREDENTIAL = { username: "acme.installer", password: "installer-pw" };

function profileOf(kind: InstanceKind) {
  return createProfile({
    name: InstanceName.parse("uat"),
    url: "uat.service-now.com",
    username: "svc_readonly",
    kind,
    acknowledgeReadOnly: kind !== "development",
  });
}

function recorded() {
  const sent: HttpRequest[] = [];
  const transport: Transport = async (request) => {
    sent.push(request);
    return response(200, '{"result":[]}');
  };
  const pool = new InstanceConnections({
    transport,
    environment: {},
    version: "snagentic 1.2.3",
    clock: fakeClock(),
  });
  return { sent, pool };
}

describe("the installer connection", () => {
  it("is never opened to a development instance", () => {
    const { pool, sent } = recorded();
    expect(() => pool.openInstaller(profileOf("development"), CREDENTIAL)).toThrow(
      "development instance",
    );
    expect(sent).toEqual([]);
  });

  it("is never opened with the instance's read-only user or without a password", () => {
    const { pool } = recorded();
    expect(() =>
      pool.openInstaller(profileOf("test"), { username: "SVC_READONLY", password: "x" }),
    ).toThrow("read-only user");
    expect(() =>
      pool.openInstaller(profileOf("test"), { username: "acme.installer", password: "" }),
    ).toThrow("no installer credential");
  });

  it("signs in as the installer account", async () => {
    const { pool, sent } = recorded();
    const client = pool.openInstaller(profileOf("production"), CREDENTIAL);
    await client.reader.query(
      {
        table: TableName.parse("sys_user_has_role"),
        query: "user=x",
        fields: ["sys_id"],
        limit: 1,
      },
      LIVE,
    );
    const expected = `Basic ${Buffer.from("acme.installer:installer-pw").toString("base64")}`;
    expect(sent[0]?.headers["Authorization"]).toBe(expected);
  });

  it("refuses a write outside the platform actions' bounds before sending it", async () => {
    const { pool, sent } = recorded();
    const client = pool.openInstaller(profileOf("production"), CREDENTIAL);
    await expect(client.writer.insert("sys_script", { name: "x" }, LIVE)).rejects.toMatchObject({
      code: "platform-write-refused",
    });
    await expect(client.api.callApi("POST", "/api/x_acc/run", "{}", LIVE)).rejects.toMatchObject({
      code: "platform-write-refused",
    });
    expect(sent).toEqual([]);
  });
});
