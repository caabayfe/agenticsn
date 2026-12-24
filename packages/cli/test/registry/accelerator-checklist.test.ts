import { describe, expect, it } from "bun:test";
import { InvalidInputError } from "@snagentic/core";
import { MarkdownSheetReader } from "../../src/adapters/accelerators/markdown-sheet-reader";
import { acceleratorChecklist } from "../../src/registry/accelerator-checklist";
import { executeUseCase } from "../../src/registry/execute";
import { settingsSave } from "../../src/registry/settings-save";
import type { UseCaseContext } from "../../src/registry/use-case";
import { instanceWorkspace } from "../support/instance-workspace";

// The use case and what the terminal prints (ADR-0081).

const FILES = new Map([
  [
    "accelerator.yaml",
    JSON.stringify({ id: "mini", version: "1.0.0", requires: { snagentic: ">=1.0.0" } }),
  ],
  [
    "modules/base/module.yaml",
    JSON.stringify({
      label: "Base",
      components: [{ kind: "plugin", id: "com.off", entitlement: "free" }],
      settings: [{ property: "mini.group", default: "a", shipped: [], note: "the group" }],
      setup: [{ job: "Train", note: "Trains it" }],
    }),
  ],
  [
    "modules/base/README.md",
    "# Base\n\n## Client steps\n\n1. Name the groups.\n\n## Demo storyline\n\nRaise one.\n",
  ],
]);

async function world(installed: readonly string[] = ["base"]) {
  const { context } = await instanceWorkspace({});
  let saved: unknown = null;
  const opened: string[] = [];
  const made: UseCaseContext = {
    ...context,
    packs: { ids: async () => ["mini"], files: async () => FILES, parse: (t) => JSON.parse(t) },
    sheets: new MarkdownSheetReader(),
    inventory: {
      read: async (_root, _instance, file) =>
        file === "plugins" ? [{ id: "com.off", active: "inactive", version: "1.0.0" }] : [],
    },
    packWorkspace: (root, name) => ({
      ...context.packWorkspace(root, name),
      installedModules: async () => installed.map((module) => ({ module, report: "r.md" })),
    }),
    settings: {
      ...context.settings,
      store: {
        file: "/s.json",
        read: async () => saved,
        write: async (next) => {
          saved = next;
        },
      },
    },
    connections: {
      open: () => {
        opened.push("read");
        throw new InvalidInputError("the instance is asleep");
      },
      openForWrite: () => {
        throw new Error("a checklist changes nothing");
      },
    },
  };
  return { context: made, opened };
}

const ask = { pack: "mini", instance: "pdi" };
const run = async (context: UseCaseContext) => {
  const { output } = await executeUseCase(acceleratorChecklist, ask, context);
  const parsed = acceleratorChecklist.output.parse(output);
  return { output: parsed, text: acceleratorChecklist.render(parsed, "text") };
};

describe("accelerator checklist (ADR-0081)", () => {
  it("lists what is left, and says why the instance was not read", async () => {
    const { context, opened } = await world();
    const { output, text } = await run(context);
    expect(opened).toEqual(["read"]);
    expect(output).toMatchObject({
      pack: "mini",
      version: "1.0.0",
      instance: "pdi",
      tries: ["base"],
    });
    expect(text).toContain("the instance was not read: the instance is asleep");
    expect(text).toContain("[ ] setting mini.group was not read: the group");
    expect(text).toContain("[ ] plugin com.off is not as base needs it");
    expect(text).toContain("[ ] run the job Train once: Trains it");
    expect(text).toContain("[ ] client steps of base: snagentic accelerator describe mini base");
    expect(text).toContain("0 of 1 plugins and applications are active, as last pulled");
    expect(text).toContain("to try: base");
  });

  it("keeps what a person said is done, by the instance's address", async () => {
    const { context } = await world();
    await executeUseCase(settingsSave, { ...ask, done: ["job:Train"] }, context);
    const { text } = await run(context);
    expect(text).toContain("[x] run the job Train once");
    expect(text).toContain("[ ] client steps of base");
    await executeUseCase(settingsSave, { ...ask, done: [] }, context);
    expect((await run(context)).text).toContain("[ ] run the job Train once");
  });

  it("leaves nothing where no module is installed", async () => {
    const { context, opened } = await world([]);
    const { text } = await run(context);
    expect(text).toContain("0 modules installed");
    expect(text).toContain("for you to do:\n  nothing");
    expect(opened).toEqual([]);
  });
});
