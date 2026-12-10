import { describe, expect, it } from "bun:test";
import {
  boundedPlatformApi,
  boundedPlatformWriter,
  createProfile,
  InstanceName,
} from "@snagentic/core";
import { fakeInstance } from "../../../core/test/support/fake-instance";
import { openInstaller, platformInstaller } from "../../src/registry/platform-installer";
import { FAKE_CONTEXT } from "../support/fakes";

const LIVE = new AbortController().signal;
const UAT = createProfile({
  name: InstanceName.parse("uat"),
  url: "uat",
  username: "svc_readonly",
  kind: "test",
  acknowledgeReadOnly: true,
});

function opened() {
  const target = fakeInstance({
    sys_remote_app: [
      {
        sys_id: "r1",
        scope: "sn_agents",
        name: "Agents",
        latest_version: "2.1.0",
        block_install: "false",
      },
    ],
  });
  const connection = {
    reader: target.reader,
    plugins: target.reader.plugins,
    apps: target.reader.apps,
    writer: boundedPlatformWriter(target.reader.writer),
    api: boundedPlatformApi({ callApi: async () => ({}) }),
  };
  return { target, connection };
}

// The installer credential's side of accelerator install-platform: wiring only.
describe("the platform installer", () => {
  it("installs a store application at the version asked, without demo data", async () => {
    const { target, connection } = opened();
    const installer = platformInstaller(FAKE_CONTEXT, "uat", {
      connection,
      username: "acme.installer",
    });
    await installer.installApp("sn_agents", "2.0.0", LIVE);
    expect(target.installs).toEqual(["sn_agents 2.0.0"]);
    expect((await installer.progress("progress-sn_agents", LIVE)).status).toBe("successful");
  });

  it("refuses when this snagentic cannot open an installer connection", async () => {
    const context = {
      ...FAKE_CONTEXT,
      installerCredentials: {
        read: async () => ({ username: "acme.installer", password: "pw" }),
        variables: () => [],
      },
    };
    await expect(openInstaller(context, UAT, undefined, LIVE)).rejects.toThrow(
      "cannot open an installer connection",
    );
  });
});
