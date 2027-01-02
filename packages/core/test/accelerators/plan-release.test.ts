import { describe, expect, it } from "bun:test";
import { type InstanceSettings, planInstall } from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";
import { memoryRehearsal, unedited } from "../support/memory-rehearsal";

// The plan checks the platform release (ADR-0038, item 2.1) against those the pack was tested on.

const pack = (tested: readonly string[]): PackFixture => ({
  pack: { id: "itsm", version: "1.0.0", requires: { snagentic: ">=2.1.0" }, platform: { tested } },
  modules: { foundation: { label: "Foundation" } },
  files: { "modules/foundation/source/global/src/fluent/a.now.ts": "// a" },
});

// An instance whose glide.war is `war`, and the properties a plan asked it for.
function instance(war: string | null) {
  const asked: string[] = [];
  const settings: InstanceSettings = {
    property: async (name) => {
      asked.push(name);
      return war === null
        ? null
        : { sysId: "a".repeat(32), value: war, scope: { name: "global", id: "global" } };
    },
    find: async () => [],
  };
  return { asked, settings };
}

async function warningsOn(tested: readonly string[], settings?: InstanceSettings) {
  const plan = await planInstall(
    {
      packs: memoryPacks({ itsm: packFiles(pack(tested)) }),
      inventory: { read: async () => [] },
      workspace: {
        pendingSource: async () => [],
        mirrorCommit: async () => "m1",
        ...unedited,
        installReports: async () => [],
        installedModules: async () => [],
        includes: async () => true,
        present: async () => [],
        parse: (text) => JSON.parse(text),
        previous: async () => ({ written: [], kept: [] }),
        commit: async () => "c",
        merge: async () => ({ branch: "b", conflicts: [], repeated: [] }),
      },
      rehearsal: memoryRehearsal().rehearsal,
      updateSets: { open: async () => [] },
      catalog: { available: async () => [], installed: async () => [] },
      templates: {
        tracked: async () => false,
        read: async () => null,
        parse: () => ({ columns: [], rows: [] }),
      },
      schema: { ready: async () => true, fieldsOf: async () => [], refresh: () => {} },
      ...(settings === undefined ? {} : { settings }),
    },
    {
      pack: "itsm",
      instance: { root: "/w", name: "dev12345", kind: "development" },
      source: { kind: "demo" },
      snagentic: "2.40.0",
      signal: new AbortController().signal,
    },
  );
  expect(plan.problems).toEqual([]);
  return plan.warnings;
}

describe("the instance's release in an install plan", () => {
  it("warns when the pack was not tested on it", async () => {
    const { settings } = instance("glide-australia-02-11-2026__patch1-03-20-2026_1200.zip");
    expect(await warningsOn(["brazil"], settings)).toEqual([
      {
        kind: "untested-release",
        text: "the pack was tested on brazil; this instance runs australia: review the plan with care",
      },
    ]);
  });

  it("says nothing on a release the pack was tested on, after one read", async () => {
    const { asked, settings } = instance("glide-brazil-08-05-2026__patch0-09-01-2026_1200.zip");
    expect(await warningsOn(["brazil"], settings)).toEqual([]);
    expect(asked).toEqual(["glide.war"]);
  });

  it("asks nothing when the pack names no release", async () => {
    const { asked, settings } = instance("glide-australia-02-11-2026__patch1.zip");
    expect(await warningsOn([], settings)).toEqual([]);
    expect(asked).toEqual([]);
  });

  it("says nothing when the release cannot be told", async () => {
    expect(await warningsOn(["brazil"], instance(null).settings)).toEqual([]);
    expect(await warningsOn(["brazil"], instance("custom-build.zip").settings)).toEqual([]);
    expect(await warningsOn(["brazil"])).toEqual([]);
  });
});
