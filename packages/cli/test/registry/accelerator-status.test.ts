import { describe, expect, it } from "bun:test";
import { resolve } from "node:path";
import type { InstallRecord } from "@snagentic/core";
import { DirectoryPackSource } from "../../src/adapters/accelerators/directory-pack-source";
import { acceleratorStatus } from "../../src/registry/accelerator-status";
import { executeUseCase } from "../../src/registry/execute";
import { instanceWorkspace } from "../support/instance-workspace";

const PACKS = new DirectoryPackSource([
  resolve(import.meta.dir, "../../../../tests/fixtures/accelerators"),
]);

interface Given {
  readonly installed?: readonly { module: string; report: string }[];
  readonly journal?: InstallRecord | null;
  readonly signedIn?: boolean;
}

async function board(given: Given = {}) {
  const { context } = await instanceWorkspace({});
  const calls: string[] = [];
  return {
    calls,
    context: {
      ...context,
      packs: PACKS,
      ...(given.signedIn === false
        ? {
            credentials: {
              read: async () => null,
              write: async () => {},
              remove: async () => false,
            },
          }
        : {}),
      inventory: {
        read: async (_root: string, _instance: string, file: string) =>
          file === "plugins"
            ? [{ id: "com.snc.on_call_rotation", active: "inactive", version: "1.0.0" }]
            : [],
      },
      packWorkspace: () => ({
        ...context.packWorkspace("", "pdi" as never),
        installedModules: async () => given.installed ?? [],
      }),
      installJournal: () => ({
        read: async () => given.journal ?? null,
        write: async () => {},
        clear: async () => {},
      }),
      connections: {
        open: () => {
          calls.push("open");
          throw new Error("accelerator status calls no instance");
        },
        openForWrite: () => {
          calls.push("openForWrite");
          throw new Error("accelerator status calls no instance");
        },
      },
    },
  };
}

const run = async (input: Record<string, unknown>, given: Given = {}) => {
  const { context, calls } = await board(given);
  const { output, exitCode } = await executeUseCase(acceleratorStatus, input, context);
  return { output, exitCode, calls, text: acceleratorStatus.render(output as never, "text") };
};

describe("accelerator status (ADR-0071)", () => {
  it("shows the pack's modules on the instance, and who it acts as", async () => {
    const report = "accelerators/installs/pdi/minimal-abc123/report.md";
    const { output, text, exitCode } = await run(
      { pack: "minimal", instance: "pdi" },
      { installed: [{ module: "base", report }] },
    );
    expect(output).toMatchObject({
      pack: "minimal",
      version: "1.0.0",
      instance: "pdi",
      kind: "development",
      pulled: true,
      selected: [],
      needs: [],
      unfinished: null,
      modules: [
        { id: "base", installed: true, report, state: "ready" },
        { id: "extra", installed: false, state: "needs-components", dependsOn: ["base"] },
      ],
    });
    expect(exitCode).toBe(0);
    expect(text).toContain("minimal 1.0.0 on pdi (development, as ");
    expect(text).toContain(`installed         base   snagentic test pack: base  (${report})`);
    expect(text).toContain("needs-components  extra  snagentic test pack: extra");
    expect(text).toContain("plugin com.snc.on_call_rotation: inactive");
    expect(text).toContain("installed: as the install reports committed in this workspace show");
  });

  // ADR-0084: the processes are what a person installs by, so the terminal names them.
  it("lists the processes with when to pick each, and what a choice leaves out", async () => {
    const { output } = await run({ pack: "minimal", instance: "pdi" });
    const shown = {
      ...(output as object),
      processes: [
        { id: "incident", label: "Incident", when: "Every client" },
        { id: "on-call", label: "On-call" },
      ],
      waiting: [{ id: "trends", reason: "waits for change: neither picked nor installed" }],
    };
    const text = acceleratorStatus.render(shown as never, "text");
    expect(text).toContain("processes, to install by with --processes:");
    expect(text).toContain("  incident  Incident. Every client\n  on-call   On-call");
    expect(text).toContain("left out: trends waits for change");
  });

  it("says what a selection still needs before its install is planned", async () => {
    const { output, text } = await run(
      { pack: "minimal", instance: "pdi", processes: ["extra"] },
      { signedIn: false },
    );
    expect(output).toMatchObject({
      selected: ["base", "extra"],
      needs: [
        { kind: "sign-in" },
        { kind: "data-source", demo: { modules: [], applications: [] } },
      ],
    });
    expect(text).toContain("selected: base, extra");
    expect(text).toContain("needs: a sign-in (snagentic auth login pdi)");
    expect(text).toContain(
      "needs: a data source (--data <folder> for the client's own data, or --demo for the pack's fictional demo data)",
    );
  });

  it("says what --demo brings for the selection, so the choice is made knowing it", async () => {
    const { output, text } = await run({ pack: "minimal", instance: "pdi", processes: ["extra"] });
    expect(text).not.toContain("--demo also brings");
    const render = (demo: { modules: string[]; applications: string[] }) =>
      acceleratorStatus.render(
        { ...(output as object), needs: [{ kind: "data-source", demo }] } as never,
        "text",
      );
    expect(render({ modules: ["tour", "walk"], applications: ["sn_dex"] })).toContain(
      "  --demo also brings demo modules: tour, walk; store applications with their own demo data: sn_dex",
    );
    expect(render({ modules: [], applications: ["sn_dex"] })).toContain(
      "  --demo also brings store applications with their own demo data: sn_dex",
    );
  });

  it("names an install that has not finished, and the command that continues it", async () => {
    const journal: InstallRecord = {
      planId: "abc123",
      startedAt: "2026-12-13T10:00:00.000Z",
      steps: [{ step: "module base", outcome: "stopped", detail: "the gate blocks 1", seconds: 3 }],
      approved: { pack: "minimal", version: "1.0.0", modules: ["base"], content: "h" },
      request: {
        processes: ["core"],
        source: { kind: "directory", directory: "/clients/acme corp/data" },
        licences: ["itsm-pro"],
        keepApps: true,
      },
    };
    const { output, text } = await run({ pack: "minimal", instance: "pdi" }, { journal });
    expect(output).toMatchObject({
      unfinished: {
        planId: "abc123",
        done: 0,
        continueWith: {
          pack: "minimal",
          instance: "pdi",
          processes: ["core"],
          demo: false,
          data: "/clients/acme corp/data",
          licences: ["itsm-pro"],
          keepApps: true,
          confirm: "abc123",
        },
      },
    });
    expect(text).toContain(
      "unfinished: the install of minimal (base) started 2026-12-13T10:00:00.000Z stopped at module base: the gate blocks 1",
    );
    expect(text).toContain(
      '  continue with: snagentic accelerator install minimal pdi --processes core --data "/clients/acme corp/data" --licences itsm-pro --keep-apps --confirm abc123',
    );
  });

  it("cannot say how to continue an install whose journal does not hold what it was asked", async () => {
    const journal: InstallRecord = {
      planId: "abc123",
      startedAt: "2026-12-13T10:00:00.000Z",
      steps: [],
      approved: { pack: "minimal", version: "1.0.0", modules: ["base"], content: "h" },
    };
    const { output, text } = await run({ pack: "minimal", instance: "pdi" }, { journal });
    expect(output).toMatchObject({ unfinished: { continueWith: null, last: null } });
    expect(text).toContain("started 2026-12-13T10:00:00.000Z has not finished");
    expect(text).toContain("run the same accelerator install again to continue");
  });

  it("fails on a module the pack does not have", async () => {
    const { exitCode, text } = await run({ pack: "minimal", instance: "pdi", modules: ["nope"] });
    expect(exitCode).toBe(1);
    expect(text).toContain("unknown: nope");
  });

  it("calls no instance, changes nothing and is for people", async () => {
    const { calls } = await run({ pack: "minimal", instance: "pdi", processes: ["extra"] });
    expect(calls).toEqual([]);
    expect(acceleratorStatus.flags).toMatchObject({
      readOnly: true,
      destructive: false,
      requiresDevelopmentInstance: false,
    });
    expect(acceleratorStatus.mcp).toBe(false);
  });
});
