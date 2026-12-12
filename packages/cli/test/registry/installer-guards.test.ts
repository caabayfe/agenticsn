import { afterEach, describe, expect, it } from "bun:test";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { CLAUDE_SETTINGS, SHELL_DENY } from "@snagentic/agent-packs";
import { z } from "zod";
import { acceleratorInstallPlatform } from "../../src/registry/accelerator-install-platform";
import { executeUseCase } from "../../src/registry/execute";
import { USE_CASES } from "../../src/registry/registry";
import { defineUseCase } from "../../src/registry/use-case";
import { instanceWorkspace } from "../support/instance-workspace";

// ADR-0038 section 5 and ADR-0066 decisions 6 and 7: the one write use case for test and
// production, CLI only, the only one that can open the installer connection.
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

const CREDENTIAL = { username: "acme.installer", password: "pw" };

// A use case that asks for the installer connection, with the flags it is given.
const reaching = (flags: { requiresDevelopmentInstance: boolean }) =>
  defineUseCase({
    group: "thing",
    name: "reach-installer",
    description: "asks for the installer connection",
    input: z.object({ instance: z.string() }),
    output: z.object({}),
    flags: { readOnly: false, destructive: true, ...flags },
    mcp: false,
    async handle(input, context) {
      const { getInstance, InstanceName } = await import("@snagentic/core");
      const profile = await getInstance(
        context.host.cwd,
        InstanceName.parse(input.instance),
        context.profiles,
      );
      context.connections.openInstaller?.(profile, CREDENTIAL);
      return {};
    },
    render: () => "",
    exitCode: () => 0,
  });

describe("the test and production installer (ADR-0038 §5, ADR-0066 d6, d7)", () => {
  it("is the only use case declared as writing to test and production", () => {
    const declared = USE_CASES.filter((u) => u.flags.installsOnTestAndProduction === true);
    expect(declared).toEqual([acceleratorInstallPlatform]);
  });

  it("is a CLI command only: never an MCP tool", () => {
    expect(acceleratorInstallPlatform.mcp).toBe(false);
    expect(acceleratorInstallPlatform.mcpProfiles).toBeUndefined();
    expect(() => defineUseCase({ ...acceleratorInstallPlatform, mcp: true })).toThrow(
      "the test and production installer is a CLI command only",
    );
  });

  it("is never run by a hook", async () => {
    const hooks = join(import.meta.dir, "../../src/hooks");
    for (const file of await readdir(hooks)) {
      const text = await readFile(join(hooks, file), "utf8");
      expect(text).not.toMatch(/install-platform|acceleratorInstallPlatform/);
    }
  });

  it("is denied to agents, by permission rule and by the shell hook", () => {
    expect(CLAUDE_SETTINGS.permissions.deny).toContain(
      "Bash(snagentic accelerator install-platform:*)",
    );
    const command = "snagentic accelerator install-platform itsm uat --from dev --confirm x";
    expect(SHELL_DENY.some((rule) => rule.pattern.test(command))).toBe(true);
  });

  it.each([
    ["a development use case", true],
    ["a use case that changes no instance", false],
  ] as const)("withholds the installer connection from %s", async (_what, development) => {
    const ws = await instanceWorkspace({}, "development");
    cleanups.push(ws.cleanup);
    let opened = 0;
    const context = {
      ...ws.context,
      connections: {
        ...ws.context.connections,
        openInstaller: () => {
          opened += 1;
          throw new Error("opened");
        },
      },
    };
    await expect(
      executeUseCase(
        reaching({ requiresDevelopmentInstance: development }),
        { instance: "pdi" },
        context,
      ),
    ).rejects.toThrow("is not the test and production installer");
    expect(opened).toBe(0);
  });
});
