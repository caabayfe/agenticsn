import { describe, expect, it } from "bun:test";
import { checkPack, type Manifest, parseManifest } from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// A module may require a module of another pack (ADR-0068, decisions 1 and 3): the manifest says
// which, and validation checks the pack is known, has the module, and that packs do not require
// each other in a cycle. A run-job may name a job of a module it requires, and no other pack's.

const AI_SEARCH_JOB = "ACC action: AI Search";
const runJob = (job: string) => ({ "run-job": { job, kind: "settings", note: "asks for it" } });
const head = (id: string) => ({ id, version: "1.0.0", requires: { snagentic: ">=2.30.0" } });
const WHY = "asks ServiceNow for AI Search; this module needs it on";

const ITSM: PackFixture = {
  pack: head("itsm"),
  modules: {
    "ai-search": { label: "ITSM: AI Search", actions: [runJob(AI_SEARCH_JOB)] },
    incident: { label: "ITSM: incident" },
  },
};

const ai = (module: Record<string, unknown>): PackFixture => ({
  pack: head("ai"),
  modules: { "ai-enablement": { label: "AI: enablement", ...module } },
});

const check = (packs: Record<string, PackFixture>, pack = "ai") =>
  checkPack(
    {
      packs: memoryPacks(
        Object.fromEntries(Object.entries(packs).map(([id, p]) => [id, packFiles(p)])),
      ),
      inventory: { read: async () => null },
    },
    { pack, snagentic: "2.30.0" },
  );

const parsed = (module: Record<string, unknown>): Manifest => {
  const outcome = parseManifest({ ...head("ai"), modules: { "ai-enablement": module } });
  if (!outcome.ok) throw new Error(outcome.problems.join("; "));
  return outcome.manifest;
};

const problems = (module: Record<string, unknown>): readonly string[] => {
  const outcome = parseManifest({ ...head("ai"), modules: { "ai-enablement": module } });
  return outcome.ok ? [] : outcome.problems;
};

describe("a module's requires (ADR-0068, decision 1)", () => {
  it("reads the module of another pack it requires, and why", () => {
    const manifest = parsed({
      requires: [{ pack: " itsm ", module: "ai-search", why: ` ${WHY} ` }],
    });
    expect(manifest.capabilities[0]?.requires).toEqual([
      { pack: "itsm", module: "ai-search", why: WHY },
    ]);
  });

  it("has no requires when the module names none", () => {
    expect(parsed({})).not.toHaveProperty("capabilities.0.requires");
  });

  it("refuses a requirement without its pack, its module or why", () => {
    expect(
      problems({
        requires: [
          { module: "ai-search", why: WHY },
          { pack: "itsm", why: WHY },
          { pack: "itsm", module: "ai-search" },
        ],
      }),
    ).toEqual([
      "module ai-enablement: requires 1 needs pack, the pack whose install brings the module",
      "module ai-enablement: requires 2 needs module, the module of that pack",
      "module ai-enablement: requires 3 needs why, what this module needs it for",
    ]);
  });

  it("refuses requires that is not a list, and a module required twice", () => {
    expect(problems({ requires: { pack: "itsm" } })).toEqual([
      "module ai-enablement: requires is a list of { pack, module, why } (ADR-0068)",
    ]);
    const twice = { pack: "itsm", module: "ai-search", why: WHY };
    expect(problems({ requires: [twice, twice] })).toEqual([
      "module ai-enablement: requires 2 names itsm ai-search again",
    ]);
  });

  it("refuses a requirement on a module of its own pack: that is dependsOn", () => {
    expect(problems({ requires: [{ pack: "ai", module: "other", why: WHY }] })).toEqual([
      "module ai-enablement: requires ai other, a module of its own pack: use dependsOn",
    ]);
  });

  it("accepts a requirement on a module the other pack has", async () => {
    const result = await check({
      itsm: ITSM,
      ai: ai({ requires: [{ pack: "itsm", module: "ai-search", why: WHY }] }),
    });
    expect(result.selected).toEqual(["ai-enablement"]);
  });

  it("refuses a requirement on a pack the workspace does not know", async () => {
    await expect(
      check({ ai: ai({ requires: [{ pack: "itsm", module: "ai-search", why: WHY }] }) }),
    ).rejects.toThrow(
      "module ai-enablement requires itsm ai-search: no pack itsm in this snagentic or the workspace's pack paths",
    );
  });

  it("refuses a requirement on a module the other pack does not have", async () => {
    await expect(
      check({
        itsm: ITSM,
        ai: ai({ requires: [{ pack: "itsm", module: "search", why: WHY }] }),
      }),
    ).rejects.toThrow("module ai-enablement requires itsm search, which pack itsm does not have");
  });

  it("refuses packs that require each other's modules in a cycle", async () => {
    const itsm: PackFixture = {
      ...ITSM,
      modules: {
        ...ITSM.modules,
        incident: {
          label: "ITSM: incident",
          requires: [{ pack: "ai", module: "ai-enablement", why: "summaries" }],
        },
      },
    };
    const packs = {
      itsm,
      ai: ai({ requires: [{ pack: "itsm", module: "ai-search", why: WHY }] }),
    };
    await expect(check(packs)).rejects.toThrow(
      "packs require each other in a cycle: ai → itsm → ai",
    );
    await expect(check(packs, "itsm")).rejects.toThrow(
      "packs require each other in a cycle: itsm → ai → itsm",
    );
  });

  it("follows one level only: a required module's own requires are not checked", async () => {
    const itsm: PackFixture = {
      ...ITSM,
      modules: {
        ...ITSM.modules,
        "ai-search": {
          label: "ITSM: AI Search",
          requires: [{ pack: "csdm", module: "base", why: "services" }],
        },
      },
    };
    const result = await check({
      itsm,
      ai: ai({ requires: [{ pack: "itsm", module: "ai-search", why: WHY }] }),
    });
    expect(result.selected).toEqual(["ai-enablement"]);
  });
});

describe("a run-job naming another pack's job (ADR-0068, decision 3)", () => {
  it("accepts a job of a module it requires", async () => {
    const packs = {
      itsm: ITSM,
      ai: ai({
        requires: [{ pack: "itsm", module: "ai-search", why: WHY }],
        actions: [runJob(AI_SEARCH_JOB)],
      }),
    };
    expect((await check(packs)).selected).toEqual(["ai-enablement"]);
    // The required module's pack stays valid: the job is its own.
    expect((await check(packs, "itsm")).selected).toEqual(["ai-search", "incident"]);
  });

  it("refuses a job of another pack's module it does not require", async () => {
    await expect(
      check({ itsm: ITSM, ai: ai({ actions: [runJob(AI_SEARCH_JOB)] }) }),
    ).rejects.toThrow(
      `module ai-enablement: run-job ${AI_SEARCH_JOB} is the job of module ai-search of pack itsm: require that module (requires: { pack: itsm, module: ai-search, why })`,
    );
  });

  it("refuses a job of another pack's module when it requires a different one", async () => {
    await expect(
      check({
        itsm: ITSM,
        ai: ai({
          requires: [{ pack: "itsm", module: "incident", why: "incidents" }],
          actions: [runJob(AI_SEARCH_JOB)],
        }),
      }),
    ).rejects.toThrow("is the job of module ai-search of pack itsm: require that module");
  });

  it("accepts a job no other pack's module runs: the pack's own, or one ServiceNow ships", async () => {
    const result = await check({
      itsm: ITSM,
      ai: ai({ actions: [runJob("ACC action: Now Assist"), runJob("Shipped by ServiceNow")] }),
    });
    expect(result.selected).toEqual(["ai-enablement"]);
  });
});
