import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PlanChangedError } from "@snagentic/core";
import { SdkToolchain } from "../../src/adapters/fluent/fluent-toolchain";
import { reusedBuilds } from "../../src/adapters/fluent/reused-builds";
import type { FluentRuntime } from "../../src/adapters/fluent/sdk-runtime";
import { executeUseCase } from "../../src/registry/execute";
import { planPush } from "../../src/registry/plan-push";
import { push } from "../../src/registry/push";
import { PLAN_TIMEOUT, SI_FILE, SI_UNIT, unitWorkspace } from "../support/unit-workspace";

// Plan and push of the S11 workspace with builds reused by content (ADR-0069): the guarantees a
// fresh build gave still hold, because a reused build is one of the same files.

const FIXTURE = join(import.meta.dir, "../../../../tests/fixtures/sdk/units", SI_FILE);
const SOURCE = "source/x_2222332_s11/src/fluent/si.now.ts";

// An SDK stand-in building the script include with the description its source names, counting
// the builds it really ran.
function counted(): { readonly runtime: FluentRuntime; readonly builds: () => number } {
  let builds = 0;
  const runtime: FluentRuntime = {
    sdkVersion: "4.14.3",
    build: async (dir) => {
      builds += 1;
      const source = readFileSync(join(dir, "src/fluent/si.now.ts"), "utf8");
      const description = source.replace(/^\/\/ /, "").trim();
      const xml = readFileSync(FIXTURE, "utf8").replace(
        "<description/>",
        `<description>${description}</description>`,
      );
      mkdirSync(join(dir, "dist/app/update"), { recursive: true });
      writeFileSync(join(dir, "dist/app/update", SI_FILE), xml);
      return { success: true, records: [`dist/app/update/${SI_FILE}`] };
    },
    transform: async () => ({ success: false, message: "unused" }),
  };
  return { runtime, builds: () => builds };
}

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((cleanup) => cleanup()));
});

async function reusing(source: string) {
  const ws = await unitWorkspace({ source, instance: "" });
  cleanups.push(ws.cleanup);
  const sdk = counted();
  const runtime = reusedBuilds(sdk.runtime);
  const toolchain = new SdkToolchain(ws.root, async () => runtime);
  const authoring = ws.context.authoring(ws.root);
  const context = { ...ws.context, authoring: () => ({ ...authoring, toolchain }) };
  return { ...ws, context, builds: sdk.builds };
}

const pushed = (context: Parameters<typeof executeUseCase>[2], plan: unknown) =>
  executeUseCase(push, { instance: "pdi", plan: String(plan), confirm: true }, context);

describe("plan and push with builds reused (ADR-0069)", () => {
  it(
    "builds unchanged source once for a plan, the plan again and its push",
    async () => {
      const { context, builds, tables } = await reusing("Edited in source.");
      await executeUseCase(planPush, {}, context);
      const plan = await executeUseCase(planPush, {}, context);
      const result = await pushed(context, plan.output["planId"]);
      expect(result.output).toMatchObject({ notApplied: 0, notCaptured: 0 });
      expect(tables["sys_script_include"]?.[0]?.["description"]).toBe("Edited in source.");
      expect(builds()).toBe(1);
    },
    PLAN_TIMEOUT,
  );

  it(
    "still refuses a push whose source changed after the plan",
    async () => {
      const { context, root, git, builds } = await reusing("Edited in source.");
      const plan = await executeUseCase(planPush, {}, context);
      await writeFile(join(root, SOURCE), "// Edited again.\n");
      await git("commit", "-qam", "edit");
      await expect(pushed(context, plan.output["planId"])).rejects.toBeInstanceOf(PlanChangedError);
      expect(builds()).toBe(2);
    },
    PLAN_TIMEOUT,
  );

  it(
    "still refuses a push when the record changed on the instance after the plan",
    async () => {
      const { context, tables } = await reusing("Edited in source.");
      const plan = await executeUseCase(planPush, {}, context);
      tables["sys_script_include"] = (tables["sys_script_include"] ?? []).map((row) => ({
        ...row,
        description: "Edited there.",
        sys_mod_count: "2",
        sys_updated_on: "2026-12-08 09:00:00",
      }));
      await expect(pushed(context, plan.output["planId"])).rejects.toBeInstanceOf(PlanChangedError);
      expect(tables["sys_script_include"]?.[0]?.["description"]).toBe("Edited there.");
    },
    PLAN_TIMEOUT,
  );

  it(
    "still stops a plan on drift found after a reused build",
    async () => {
      const { context, tables } = await reusing("Edited in source.");
      await executeUseCase(planPush, {}, context);
      tables["sys_script_include"] = (tables["sys_script_include"] ?? []).map((row) => ({
        ...row,
        description: "Edited there.",
        sys_mod_count: "2",
      }));
      const { output, exitCode } = await executeUseCase(planPush, {}, context);
      expect(exitCode).toBe(1);
      expect(output).toMatchObject({ ready: false, problems: [{ updateName: SI_UNIT }] });
      expect(planPush.render(output as never, "text")).toContain("changed on the instance");
    },
    PLAN_TIMEOUT,
  );

  it(
    "still reports a load the update set did not capture, and keeps its ledger",
    async () => {
      const { context, tables, git } = await reusing("Edited in source.");
      const plan = await executeUseCase(planPush, {}, context);
      const write = context.connections.openForWrite;
      const uncaptured = {
        ...context,
        connections: {
          ...context.connections,
          openForWrite: (...args: Parameters<typeof write>) => {
            const reader = write(...args);
            const installer = reader.fluent;
            if (installer === undefined) throw new Error("no installer");
            const load: typeof installer.load = async (...load) => {
              await installer.load(...load);
              tables["sys_update_xml"] = [];
            };
            return { ...reader, fluent: { ...installer, load } };
          },
        },
      };
      const result = await pushed(uncaptured, plan.output["planId"]);
      expect(result.output).toMatchObject({ notCaptured: 1, ledgerCommit: null });
      expect(await git("log", "-1", "--format=%s")).toBe("adopt\n");
    },
    PLAN_TIMEOUT,
  );
});
