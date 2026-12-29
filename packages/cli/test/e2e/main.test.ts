import { describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { VERSION } from "@snagentic/core";

const MAIN = "packages/cli/src/main.ts";

async function snagentic(...args: string[]) {
  return run(args, process.env);
}

async function run(args: readonly string[], env: Record<string, string | undefined>) {
  const child = Bun.spawn(["bun", MAIN, ...args], { stdout: "pipe", stderr: "pipe", env });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

describe("snagentic entry point (real adapters)", () => {
  it("prints its version", async () => {
    expect(await snagentic("--version")).toMatchObject({
      exitCode: 0,
      stdout: `snagentic ${VERSION}\n`,
    });
  });

  it("refuses to start with runtime options from the environment (SEC3-05)", async () => {
    const result = await run(["--version"], { ...process.env, BUN_OPTIONS: "--smol" });
    expect(result.exitCode).toBe(5);
    expect(result.stdout).toBe("");
    expect(result.stderr).toStartWith("error[runtime-options-set]: BUN_OPTIONS is set");
    expect(result.stderr).toContain("\nhint: ");
  });

  // The real process, detached: found by a second command, and gone after a third (ADR-0090).
  it("keeps its console running in the background until told to stop", async () => {
    const config = await mkdtemp(join(tmpdir(), "snagentic-ui-"));
    const env = { ...process.env, XDG_CONFIG_HOME: config };
    try {
      const started = await run(["ui", "--no-open"], env);
      expect(started).toMatchObject({ exitCode: 0, stderr: "" });
      const url = /http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]{43}/.exec(started.stdout)?.[0] ?? "";
      expect((await fetch(url, { redirect: "manual" })).status).toBe(303);
      expect((await run(["ui", "--no-open"], env)).stderr).toStartWith("error[console-running]");
      expect((await run(["ui", "--stop"], env)).stdout).toBe("snagentic's console has stopped\n");
      await expect(fetch(url)).rejects.toThrow();
    } finally {
      await run(["ui", "--stop"], env);
      await rm(config, { recursive: true, force: true });
    }
  }, 30_000);

  // doctor builds a test flow with the embedded SDK (ADR-0028): about 4 s on a CI runner.
  const DOCTOR_TIMEOUT = 30_000;

  it(
    "runs doctor with the real local checks",
    async () => {
      const { exitCode, stdout } = await snagentic("doctor", "--format", "json");
      const report = JSON.parse(stdout);
      expect(report.checks.map((check: { name: string }) => check.name)).toEqual([
        "git",
        "keychain",
        "search-index",
        "fluent",
        "network",
      ]);
      // The embedded ServiceNow SDK builds its test flow from source too (ADR-0028).
      expect(report.checks.find((c: { name: string }) => c.name === "fluent")?.status).toBe("ok");
      expect(exitCode).toBe(report.ok ? 0 : 3);
    },
    DOCTOR_TIMEOUT,
  );

  it(
    "serves the agent's tools over stdio",
    async () => {
      const client = new Client({ name: "e2e", version: "1.0.0" });
      await client.connect(new StdioClientTransport({ command: "bun", args: [MAIN, "mcp"] }));
      try {
        const { tools } = await client.listTools();
        expect(tools.map((tool) => tool.name).sort()).toEqual([
          "accelerator",
          "advise",
          "describe",
          "find",
          "plan_push",
          "plugins",
          "pull",
          "status",
          "update_sets",
          "validate",
        ]);
        expect(client.getInstructions()).toStartWith("# ServiceNow workspace (snagentic)");
        const { prompts } = await client.listPrompts();
        expect(prompts.map((prompt) => prompt.name)).toEqual([
          "design",
          "review",
          "explain",
          "deliver",
          "document",
          "troubleshoot",
          "test",
        ]);
        const result = await client.callTool({ name: "accelerator", arguments: {} });
        expect(result.structuredContent).toHaveProperty("packs");
      } finally {
        await client.close();
      }
    },
    DOCTOR_TIMEOUT,
  );
});
