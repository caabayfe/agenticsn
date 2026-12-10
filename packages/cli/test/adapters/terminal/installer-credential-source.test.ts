import { describe, expect, it } from "bun:test";
import { createProfile, InstanceName } from "@snagentic/core";
import { RunInstallerCredentials } from "../../../src/adapters/terminal/installer-credential-source";

// The installer credential is supplied for one run and never stored (ADR-0038 section 5).
const UAT = createProfile({
  name: InstanceName.parse("uat"),
  url: "uat",
  username: "svc_readonly",
  kind: "test",
  acknowledgeReadOnly: true,
});

function source(environment: Record<string, string>, typed = "") {
  const prompts: string[] = [];
  const credentials = new RunInstallerCredentials(environment, {
    read: async (prompt: string) => {
      prompts.push(prompt);
      return typed;
    },
  });
  return { credentials, prompts };
}

describe("the installer credential source", () => {
  it("names the variables a pipeline sets", () => {
    expect(source({}).credentials.variables(UAT)).toEqual([
      "SNAGENTIC_UAT_INSTALLER_USERNAME",
      "SNAGENTIC_UAT_INSTALLER_PASSWORD",
    ]);
  });

  it("reads both from the pipeline's environment without asking", async () => {
    const { credentials, prompts } = source({
      SNAGENTIC_UAT_INSTALLER_USERNAME: "ci.installer",
      SNAGENTIC_UAT_INSTALLER_PASSWORD: "pw",
    });
    expect(await credentials.read(UAT, undefined)).toEqual({
      username: "ci.installer",
      password: "pw",
    });
    expect(prompts).toEqual([]);
  });

  it("asks for the password of the account named on the command line", async () => {
    const { credentials, prompts } = source({}, "typed");
    expect(await credentials.read(UAT, "acme.installer")).toEqual({
      username: "acme.installer",
      password: "typed",
    });
    expect(prompts).toEqual(["password of acme.installer on uat (used once, not stored): "]);
  });

  it("has no credential without an account or a password", async () => {
    expect(await source({}).credentials.read(UAT, undefined)).toBeNull();
    expect(await source({}, "").credentials.read(UAT, "acme.installer")).toBeNull();
  });
});
