import { describe, expect, it } from "bun:test";
import { type ChoiceRows, type PackChoice, packStatus } from "@snagentic/core";
import { memoryJournal } from "../support/install-fakes";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// What a choice by process comes to, as a person reads it while they make it (ADR-0080, ADR-0084).
const PRO = "itsm-pro";
const module = (process: string | null, dependsOn: readonly string[] = [], more: object = {}) => ({
  label: "M",
  dependsOn,
  ...(process === null ? {} : { process }),
  ...more,
});
const licensed = {
  data: [{ entity: "location", table: "imp_location", key: ["name"], after: [] }],
  components: [{ kind: "plugin", id: "p", entitlement: "licensed", licence: PRO }],
};
// A shared foundation; incident; major incident, which needs two of incident's; change, which
// needs a licence; and reports, which follow: one for incident and one for change.
const PACK: PackFixture = {
  pack: {
    id: "itsm",
    version: "1.0.0",
    requires: { snagentic: ">=2.1.0" },
    licences: { [PRO]: "ITSM Professional" },
    processes: {
      shared: "Shared",
      incident: "Incident",
      major: "Major",
      change: "Change",
      reports: { label: "Reports", follows: true },
      demo: { label: "Demo", follows: true },
    },
  },
  modules: {
    base: module("shared"),
    core: module("incident", ["base"]),
    quality: module("incident", ["core"]),
    survey: module("incident", ["core"]),
    tour: module("shared", ["core"], { demo: true }),
    mim: module("major", ["quality"]),
    walk: module("demo", ["core"], { demo: true }),
    risk: module("change", ["base"], licensed),
    "incident-report": module("reports", ["survey"]),
    "change-report": module("reports", ["risk"]),
    broken: module("major", ["base"], { components: [{ kind: "app", id: "sn_nowhere" }] }),
    harness: module(null),
  },
};

async function choose(
  processes: readonly string[],
  given: {
    readonly without?: readonly string[];
    readonly licences?: readonly string[];
    readonly installed?: readonly string[];
    readonly signedIn?: boolean;
  } = {},
): Promise<PackChoice> {
  const { installed = [], ...asked } = given;
  const status = await packStatus(
    {
      packs: memoryPacks({ itsm: packFiles(PACK) }),
      inventory: {
        read: async (_root: string, _instance: string, file: string) =>
          file === "plugins" ? [{ id: "p", active: "active", version: "1.0.0" }] : [],
      },
      workspace: {
        installedModules: async () => installed.map((m) => ({ module: m, report: "r.md" })),
      },
      journal: memoryJournal(null).journal,
    },
    {
      pack: "itsm",
      instance: { root: "/w", name: "pdi" },
      snagentic: "2.39.0",
      signedIn: true,
      processes,
      ...asked,
    },
  );
  if (status.choice === null) throw new Error("no choice was worked out");
  return status.choice;
}
const row = (choice: ChoiceRows, id: string) => choice.processes.find((p) => p.id === id);
const on = (choice: ChoiceRows, id: string) =>
  row(choice, id)
    ?.modules.filter((m) => m.on)
    .map((m) => m.id);

describe("what a choice by process comes to", () => {
  it("lists what each process holds, without demo modules or those the instance cannot take", async () => {
    const choice = await choose([]);
    expect(choice).toMatchObject({ modules: [], total: 0 });
    expect(choice.processes.map((p) => [p.id, p.modules.map((m) => m.id), p.unlicensed])).toEqual([
      ["shared", ["base"], 0],
      ["incident", ["core", "quality", "survey"], 0],
      ["major", ["mim"], 0],
      ["change", [], 1],
      ["reports", ["incident-report"], 1],
    ]);
  });

  it("says what a process brings along, and which process needs it", async () => {
    const choice = await choose(["major"]);
    expect(row(choice, "major")).toMatchObject({
      count: 1,
      brings: [{ id: "incident", count: 2 }],
    });
    expect(row(choice, "incident")).toMatchObject({ count: 2, neededBy: ["major"] });
    expect(row(choice, "shared")).toMatchObject({ count: 1, neededBy: ["major"] });
    expect(choice).toMatchObject({ modules: ["mim"], total: 4 });
  });

  // One form asks everything (ADR-0082), so the choice says what its install needs from the person.
  it("says what the install of the choice needs, for what would be installed and nothing else", async () => {
    const choice = await choose(["major"], { licences: [], signedIn: false });
    expect(choice.selected).toEqual(["base", "core", "quality", "mim"]);
    expect(choice.needs).toEqual([{ kind: "sign-in" }]);
    // Change is picked and not licensed: nothing of it is installed, so its data is not asked for.
    expect((await choose(["change"], { licences: [] })).needs).toEqual([]);
    const licensedToo = await choose(["change"], { licences: [PRO] });
    expect(licensedToo.needs).toEqual([
      { kind: "data-source", demo: { modules: [], applications: [] } },
    ]);
  });

  it("offers what the client's licences cover", async () => {
    const choice = await choose(["change"], { licences: [PRO] });
    expect(on(choice, "change")).toEqual(["risk"]);
    expect((await choose(["change"])).modules).toEqual([]);
  });

  it("leaves out a module, with what needs it", async () => {
    const choice = await choose(["incident", "major"], { without: ["quality"] });
    expect(choice.modules).toEqual(["core", "survey"]);
    expect(row(choice, "major")?.modules).toEqual([
      { id: "mim", on: false, waitsOn: ["quality"], waits: null },
    ]);
  });

  it("adds of a process that follows only what fits, and says what the rest waits for", async () => {
    const choice = await choose(["incident", "reports"], { licences: [PRO] });
    expect(on(choice, "reports")).toEqual(["incident-report"]);
    expect(row(choice, "reports")).toMatchObject({ count: 1, brings: [] });
    expect(row(choice, "reports")?.modules).toContainEqual({
      id: "change-report",
      on: false,
      waitsOn: [],
      waits: "waits for risk (Change): neither picked nor installed",
    });
  });

  it("counts what is installed as there, and not to install again", async () => {
    const choice = await choose(["reports"], { installed: ["base", "core", "survey"] });
    expect(choice).toMatchObject({ modules: ["incident-report"], total: 1 });
    expect(row(choice, "incident")).toMatchObject({ installed: 2, count: 0 });
  });
});
