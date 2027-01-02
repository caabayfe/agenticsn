import { describe, expect, it } from "bun:test";
import {
  addPack,
  InvalidPackError,
  type InventoryReader,
  type MaterializedFile,
  PackNotAddableError,
  type PackSource,
  type PackWorkspace,
  type RepeatedProperty,
} from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { unedited } from "../support/memory-rehearsal";

const SLA = "3d5fd9f1c0a8016400cbc76ea0b4c9a4";

const ADOPT = JSON.stringify([{ table: "contract_sla", sys_id: SLA, note: "set duration to 4h" }]);
const FIXTURE: PackFixture = {
  pack: { id: "minimal", version: "1.0.0", requires: { snagentic: ">=1.8.0" } },
  modules: {
    base: { label: "base" },
    extra: {
      label: "extra",
      dependsOn: ["base"],
      components: [{ kind: "plugin", id: "com.snc.on_call_rotation", entitlement: "free" }],
    },
  },
  files: {
    "modules/base/source/x_snagentic_min/src/fluent/app.now.ts": "Record({})\n",
    "modules/base/adopt.yaml": ADOPT,
    "modules/extra/source/global/src/fluent/rule.now.ts": "BusinessRule({})\n",
  },
};
const FILES = packFiles(FIXTURE);

const packs = (files: ReadonlyMap<string, string> = FILES): PackSource =>
  memoryPacks({ minimal: files });

const inventory = (onCall: "active" | "inactive"): InventoryReader => ({
  read: async (_r, _i, file) =>
    file === "plugins"
      ? [{ id: "com.snc.on_call_rotation", active: onCall, version: "1.0.0" }]
      : null,
});

function fakeWorkspace(
  state: {
    mirror?: string | null;
    integrated?: boolean;
    conflicts?: string[];
    repeated?: RepeatedProperty[];
    previous?: { written: string[]; kept: string[] };
  } = {},
) {
  const calls: {
    committed?: readonly MaterializedFile[];
    kept?: readonly string[];
    message?: string;
  } = {};
  const workspace: PackWorkspace = {
    ...unedited,
    installReports: async () => [],
    installedModules: async () => [],
    mirrorCommit: async () => (state.mirror === undefined ? "m1" : state.mirror),
    includes: async () => state.integrated ?? true,
    present: async () => [],
    parse: (text) => JSON.parse(text),
    previous: async () => state.previous ?? { written: [], kept: [] },
    pendingSource: async () => [],
    commit: async (_pack, _mirror, files, message, keep) => {
      calls.committed = files;
      calls.kept = keep;
      calls.message = message;
      return "c1";
    },
    merge: async (pack) => ({
      branch: `accelerator/${pack}/pdi2`,
      conflicts: state.conflicts ?? [],
      repeated: state.repeated ?? [],
    }),
  };
  return { workspace, calls };
}

const QUERY = {
  pack: "minimal",
  instance: { root: "/w", name: "pdi2" },
  snagentic: "1.8.0",
  demo: false,
};

describe("accelerator add (ADR-0026, ADR-0031)", () => {
  it("commits the selection's Fluent source to the pack branch, merges it, and lists what to adopt", async () => {
    const { workspace, calls } = fakeWorkspace();
    const result = await addPack(
      { packs: packs(), inventory: inventory("active"), workspace },
      QUERY,
    );
    expect(result).toEqual({
      pack: "minimal",
      instance: "pdi2",
      version: "1.0.0",
      selected: ["base", "extra"],
      demoOnly: [],
      waiting: [],
      branch: "accelerator/minimal/pdi2",
      commit: "c1",
      copied: [
        "source/x_snagentic_min/src/fluent/app.now.ts",
        "source/global/src/fluent/rule.now.ts",
      ],
      adoptions: [
        {
          capability: "base",
          table: "contract_sla",
          sysId: SLA,
          note: "set duration to 4h",
          whenAbsent: "stop",
        },
      ],
      removed: [],
      conflicts: [],
      repeated: [],
    });
    expect(calls.kept).toEqual([]);
    expect(calls.message).toBe("snagentic accelerator add minimal 1.0.0: base, extra");
    expect(calls.committed?.[0]).toEqual({
      path: "source/x_snagentic_min/src/fluent/app.now.ts",
      text: "Record({})\n",
      capability: "base",
    });
  });

  it("keeps a file the last add wrote and this version dropped, and reports it (M8)", async () => {
    const dropped = "source/x_snagentic_min/src/fluent/old.now.ts";
    const { workspace, calls } = fakeWorkspace({
      previous: { written: ["source/x_snagentic_min/src/fluent/app.now.ts", dropped], kept: [] },
    });
    const result = await addPack(
      { packs: packs(), inventory: inventory("active"), workspace },
      QUERY,
    );
    expect(result.removed).toEqual([dropped]);
    expect(calls.kept).toEqual([dropped]);
  });

  it("reports the files the merge left in conflict with the user's edits", async () => {
    const { workspace } = fakeWorkspace({ conflicts: ["source/global/src/fluent/rule.now.ts"] });
    const result = await addPack(
      { packs: packs(), inventory: inventory("active"), workspace },
      QUERY,
    );
    expect(result.conflicts).toEqual(["source/global/src/fluent/rule.now.ts"]);
  });

  it("reports a property the merge set twice, so the user keeps one before the build", async () => {
    const repeated = {
      path: "source/global/src/fluent/rule.now.ts",
      property: "month",
      lines: [4, 9],
    };
    const { workspace } = fakeWorkspace({ repeated: [repeated] });
    const result = await addPack(
      { packs: packs(), inventory: inventory("active"), workspace },
      QUERY,
    );
    expect(result.repeated).toEqual([repeated]);
  });

  it("refuses a selection that is not ready, naming why, and writes nothing", async () => {
    const { workspace, calls } = fakeWorkspace();
    const add = addPack(
      { packs: packs(), inventory: inventory("inactive"), workspace },
      { ...QUERY, modules: ["extra", "nope"] },
    );
    await expect(add).rejects.toThrow(PackNotAddableError);
    await expect(add).rejects.toThrow("the pack has no module nope; extra is needs-components");
    expect(calls.committed).toBeUndefined();
  });

  it("refuses a process the pack does not have", async () => {
    const { workspace, calls } = fakeWorkspace();
    await expect(
      addPack(
        { packs: packs(), inventory: inventory("active"), workspace },
        { ...QUERY, processes: ["full"] },
      ),
    ).rejects.toThrow("the pack has no process full");
    expect(calls.committed).toBeUndefined();
  });

  it("refuses before the first pull, and while the latest pull is not integrated", async () => {
    const never = fakeWorkspace({ mirror: null }).workspace;
    await expect(
      addPack({ packs: packs(), inventory: inventory("active"), workspace: never }, QUERY),
    ).rejects.toThrow("pull pdi2 first");
    const behind = fakeWorkspace({ integrated: false }).workspace;
    await expect(
      addPack({ packs: packs(), inventory: inventory("active"), workspace: behind }, QUERY),
    ).rejects.toThrow("integrate pdi2 first");
  });

  it("refuses a pack still in format 1, and writes nothing", async () => {
    const { workspace, calls } = fakeWorkspace();
    const old = new Map([...FILES, ["patches/base/sla.yaml", "table: contract_sla"]]);
    const add = addPack({ packs: packs(old), inventory: inventory("active"), workspace }, QUERY);
    await expect(add).rejects.toThrow(InvalidPackError);
    await expect(add).rejects.toThrow("pack format 1");
    expect(calls.committed).toBeUndefined();
  });
});

// A process with a demo module in it (ADR-0048). The demo module needs
// a plugin the instance may lack.
const STORY: PackFixture = {
  pack: { ...FIXTURE.pack, processes: { all: "All" } },
  modules: {
    base: { label: "base", process: "all" },
    story: {
      label: "story",
      process: "all",
      demo: true,
      dependsOn: ["base"],
      components: [{ kind: "plugin", id: "com.snc.on_call_rotation", entitlement: "free" }],
    },
  },
  files: {
    "modules/base/source/x_snagentic_min/src/fluent/app.now.ts": "Record({})\n",
    "modules/story/source/global/src/fluent/story.now.ts": "Record({})\n",
  },
};
const story = (): PackSource => packs(packFiles(STORY));
const BASE_FILE = "source/x_snagentic_min/src/fluent/app.now.ts";
const STORY_FILE = "source/global/src/fluent/story.now.ts";

describe("accelerator add and demo modules (ADR-0048)", () => {
  it("leaves a process's demo modules out without --demo, and names them", async () => {
    const { workspace, calls } = fakeWorkspace();
    const result = await addPack(
      { packs: story(), inventory: inventory("active"), workspace },
      { ...QUERY, processes: ["all"] },
    );
    expect(result.selected).toEqual(["base"]);
    expect(result.demoOnly).toEqual(["story"]);
    expect(result.copied).toEqual([BASE_FILE]);
    expect(calls.message).toBe("snagentic accelerator add minimal 1.0.0: base");
  });

  it("leaves the demo modules out when no module is named, which selects every module", async () => {
    const { workspace } = fakeWorkspace();
    const result = await addPack(
      { packs: story(), inventory: inventory("active"), workspace },
      QUERY,
    );
    expect(result.selected).toEqual(["base"]);
    expect(result.demoOnly).toEqual(["story"]);
  });

  it("adds the demo modules with --demo", async () => {
    const { workspace } = fakeWorkspace();
    const result = await addPack(
      { packs: story(), inventory: inventory("active"), workspace },
      { ...QUERY, processes: ["all"], demo: true },
    );
    expect(result.selected).toEqual(["base", "story"]);
    expect(result.demoOnly).toEqual([]);
    expect(result.copied).toEqual([BASE_FILE, STORY_FILE]);
  });

  it("refuses a demo module named without --demo, and writes nothing", async () => {
    const { workspace, calls } = fakeWorkspace();
    const add = addPack(
      { packs: story(), inventory: inventory("active"), workspace },
      { ...QUERY, modules: ["story"] },
    );
    await expect(add).rejects.toThrow(PackNotAddableError);
    await expect(add).rejects.toThrow(
      "story is a demo module: install it with --demo, or leave it out",
    );
    expect(calls.committed).toBeUndefined();
  });

  it("adds the rest when a demo module it leaves out is not ready", async () => {
    const { workspace } = fakeWorkspace();
    const result = await addPack(
      { packs: story(), inventory: inventory("inactive"), workspace },
      { ...QUERY, processes: ["all"] },
    );
    expect(result.selected).toEqual(["base"]);
  });

  it("with --demo, refuses while a demo module is not ready", async () => {
    const { workspace, calls } = fakeWorkspace();
    const add = addPack(
      { packs: story(), inventory: inventory("inactive"), workspace },
      { ...QUERY, processes: ["all"], demo: true },
    );
    await expect(add).rejects.toThrow("story is needs-components");
    expect(calls.committed).toBeUndefined();
  });
});
