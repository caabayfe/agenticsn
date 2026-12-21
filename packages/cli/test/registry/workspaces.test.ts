import { afterEach, describe, expect, it } from "bun:test";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SyncState } from "@snagentic/core";
import { YamlProfileStore } from "../../src/adapters/profiles/yaml-profile-store";
import { FsWorkspaceStore } from "../../src/adapters/workspace/fs-workspace-store";
import { executeUseCase } from "../../src/registry/execute";
import { init } from "../../src/registry/init";
import { instanceAdd } from "../../src/registry/instance-add";
import type { UseCaseContext } from "../../src/registry/use-case";
import { inWorkspace } from "../../src/registry/workspace-root";
import { workspaces } from "../../src/registry/workspaces";
import { FAKE_CONTEXT } from "../support/fakes";

const temporary: string[] = [];
afterEach(async () => {
  await Promise.all(temporary.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const PULLED = { watermark: "2026-12-20 09:00:00", lastFullPull: "2026-12-20 09:00:00" };

// A person's computer: `home`, and what each instance's mirror holds, by instance name.
async function computer(mirrors: Record<string, "pulled" | "stopped"> = {}) {
  const home = await realpath(await mkdtemp(join(tmpdir(), "snagentic-workspaces-")));
  temporary.push(home);
  const context: UseCaseContext = {
    ...FAKE_CONTEXT,
    workspaces: new FsWorkspaceStore(),
    profiles: new YamlProfileStore(),
    clock: () => new Date("2026-12-20T10:30:00Z"),
    syncState: (_root, instance) =>
      ({
        readState: async () => (mirrors[instance] === "pulled" ? (PULLED as SyncState) : null),
        readCheckpoint: async () =>
          mirrors[instance] === "stopped"
            ? { startedAt: "2026-12-20 10:00:00", completedClasses: ["a", "b"] }
            : null,
      }) as never,
    inspector: {
      // The list never looks at a workspace's files: that takes seconds on a large mirror.
      inspect: async () => {
        throw new Error("the list of workspaces reads no working tree");
      },
      pending: async (_root, instance) => ({
        remoteCommit: mirrors[instance] === "pulled" ? "c1" : null,
        unintegratedPulls: 0,
        integratedOnce: mirrors[instance] === "pulled",
      }),
    },
    host: { cwd: join(home, "elsewhere"), home, version: "test" },
  };
  const add = async (path: string, name: string, kind = "development") => {
    await executeUseCase(init, { path }, context);
    const profile = { name, url: `https://${name}.service-now.com`, username: "admin", kind };
    const input = kind === "development" ? profile : { ...profile, acknowledgeReadOnly: true };
    await executeUseCase(instanceAdd, input, inWorkspace(context, path));
  };
  return { home, context, add };
}

const listed = async (context: UseCaseContext) =>
  workspaces.output.parse((await executeUseCase(workspaces, {}, context)).output);

describe("workspaces (ADR-0071, phase 2)", () => {
  it("lists every workspace of the person with its instances and where each one is", async () => {
    const { home, context, add } = await computer({ acme: "pulled", pdi: "stopped" });
    await add(join(home, "snagentic", "pdi"), "pdi");
    await add(join(home, "snagentic", "acme"), "acme", "production");
    expect((await executeUseCase(workspaces, {}, context)).exitCode).toBe(0);
    expect(await listed(context)).toEqual({
      folder: join(home, "snagentic"),
      workspaces: [
        {
          path: join(home, "snagentic", "acme"),
          problem: null,
          instances: [
            {
              name: "acme",
              url: "https://acme.service-now.com",
              kind: "production",
              username: "admin",
              clientId: null,
              phase: "integrated",
              ready: true,
              lastPull: "2026-12-20 09:00:00",
              minutesSinceLastPull: 90,
            },
          ],
        },
        {
          path: join(home, "snagentic", "pdi"),
          problem: null,
          instances: [
            {
              name: "pdi",
              url: "https://pdi.service-now.com",
              kind: "development",
              username: "admin",
              clientId: null,
              phase: "interrupted",
              ready: false,
              lastPull: null,
              minutesSinceLastPull: null,
            },
          ],
        },
      ],
    });
  });

  it("looks in the folder the person keeps workspaces in, and adds the one it is run in", async () => {
    const { home, context, add } = await computer();
    await add(join(home, "spaces", "dev"), "dev");
    await add(join(home, "client", "acme"), "acme");
    await add(join(home, "snagentic", "other"), "other");
    const kept = { ...context, host: { ...context.host, workspacesDir: join(home, "spaces") } };
    const output = await listed(inWorkspace(kept, join(home, "client", "acme")));
    expect(output.folder).toBe(join(home, "spaces"));
    expect(output.workspaces.map((workspace) => workspace.path)).toEqual([
      join(home, "client", "acme"),
      join(home, "spaces", "dev"),
    ]);
    expect(output.workspaces[1]?.instances[0]).toMatchObject({
      phase: "never-pulled",
      ready: false,
    });
  });

  it("names a workspace it cannot read with the reason, and still lists the others", async () => {
    const { home, context, add } = await computer();
    await add(join(home, "snagentic", "dev"), "dev");
    await mkdir(join(home, "snagentic", "old"), { recursive: true });
    await writeFile(join(home, "snagentic", "old", "snagentic.yaml"), "layout: 1\n");
    const output = await listed(context);
    expect(output.workspaces.map((w) => [w.path, w.problem === null, w.instances.length])).toEqual([
      [join(home, "snagentic", "dev"), true, 1],
      [join(home, "snagentic", "old"), false, 0],
    ]);
    expect(output.workspaces[1]?.problem).toContain("older or unreadable layout");
  });

  it("says in words where each instance is, and how to continue one that is not connected", async () => {
    const { home, context, add } = await computer({ acme: "pulled", pdi: "stopped" });
    await add(join(home, "snagentic", "pdi"), "pdi");
    await add(join(home, "snagentic", "acme"), "acme");
    const text = workspaces.render?.(await listed(context), "text") ?? "";
    expect(text).toContain(`workspaces in ${join(home, "snagentic")}`);
    expect(text).toContain("connected, last read 2026-12-20 09:00:00 UTC");
    expect(text).toContain("its first read stopped part way");
    expect(text).toContain(
      "snagentic onboard pdi --url https://pdi.service-now.com --username admin",
    );
    const none = await listed((await computer()).context);
    expect(workspaces.render?.(none, "text")).toContain("snagentic onboard <name>");
  });
});
