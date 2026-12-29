import { describe, expect, it } from "bun:test";
import {
  type ChecklistDependencies,
  InvalidInputError,
  OperationCancelledError,
  type SetupChecklist,
  setupChecklist,
} from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

// What is left to do for the modules an instance has (ADR-0081).

const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.3.0", requires: { snagentic: ">=2.1.0" } },
  modules: {
    foundation: { label: "Foundation" },
    incident: {
      label: "Incident",
      dependsOn: ["foundation"],
      components: [
        { kind: "plugin", id: "com.on", entitlement: "free" },
        { kind: "plugin", id: "com.off", entitlement: "free" },
      ],
      settings: [
        ...["held", "empty", "shipped", "gone"].map((property) => ({
          property,
          default: "x",
          shipped: ["false"],
          note: `what ${property} does`,
        })),
        // The module ships it with its value, so it is never left to do (ADR-0085).
        { property: "own", own: true, note: "what own does" },
      ],
      setup: [{ job: "Train", note: "Trains the model" }],
    },
    reports: {
      label: "Reports",
      components: [{ kind: "plugin", id: "com.on", entitlement: "free" }],
    },
    absent: { label: "Absent", setup: [{ job: "Never", note: "Not installed" }] },
  },
  files: {
    "modules/foundation/README.md": "## 6. Client steps\nNone.",
    "modules/incident/README.md":
      "## Client steps\nName the groups.\n## Demo storyline\nRaise one.\n## Tests\nMany.",
    "modules/reports/README.md": "## Demo storyline\nNone",
  },
};
const HELD: Readonly<Record<string, string>> = { held: "mine", empty: " ", shipped: "false" };
const SCOPE = { id: "global", name: "global" };

interface World {
  readonly installed?: readonly string[];
  readonly plugins?: Record<string, string>[] | null;
  readonly settings?: ChecklistDependencies["settings"];
  readonly done?: readonly string[];
}

async function checklist(given: World = {}) {
  const read: string[] = [];
  const list: SetupChecklist = await setupChecklist(
    {
      packs: memoryPacks({ itsm: packFiles(PACK) }),
      inventory: {
        read: async (_root, _instance, file) => {
          if (file !== "plugins") return given.plugins === null ? null : [];
          return given.plugins === undefined
            ? [
                { id: "com.on", active: "active", version: "1.0.0" },
                { id: "com.off", active: "inactive", version: "1.0.0" },
              ]
            : given.plugins;
        },
      },
      workspace: {
        installedModules: async () =>
          (given.installed ?? ["foundation", "incident", "reports"]).map((module) => ({
            module,
            report: "r.md",
          })),
      },
      // Each line of a sheet as a block: a second-level heading, or a paragraph.
      sheets: {
        blocks: (markdown) =>
          markdown
            .split("\n")
            .filter((line) => line !== "")
            .map((line) => {
              const span = { strong: false, emphasis: false, code: false, href: null };
              return line.startsWith("## ")
                ? { kind: "heading", level: 2, spans: [{ ...span, text: line.slice(3) }] }
                : { kind: "paragraph", quoted: false, spans: [{ ...span, text: line }] };
            }),
      },
      settings:
        given.settings ??
        (async () => ({
          property: async (name) => {
            read.push(name);
            const value = HELD[name];
            return value === undefined ? null : { sysId: name, value, scope: SCOPE };
          },
        })),
    },
    {
      pack: "itsm",
      instance: { root: "/w", name: "pdi" },
      snagentic: "2.40.0",
      done: given.done ?? [],
      signal: new AbortController().signal,
    },
  );
  return { list, read };
}

describe("the checklist of a set-up (ADR-0081)", () => {
  it("says which settings hold a value, reading each once on the instance", async () => {
    const { list, read } = await checklist();
    expect(list.settings.map((s) => [s.property, s.fact])).toEqual([
      ["held", "held"],
      ["empty", "unset"],
      ["shipped", "unset"],
      ["gone", "missing"],
    ]);
    expect(read).toEqual(["held", "empty", "shipped", "gone"]);
    expect(list.unread).toBeNull();
  });

  it("names each plugin once, with the modules that need it", async () => {
    expect((await checklist()).list.components).toEqual([
      { kind: "plugin", id: "com.on", active: true, modules: ["incident", "reports"] },
      { kind: "plugin", id: "com.off", active: false, modules: ["incident"] },
    ]);
    expect((await checklist({ plugins: null })).list.components).toBeNull();
  });

  it("lists what the installed modules leave to a person, with what is done", async () => {
    const { list } = await checklist({ done: ["module:incident", "job:Old"] });
    expect(list.jobs).toEqual([
      {
        id: "job:Train",
        done: false,
        job: "Train",
        note: "Trains the model",
        modules: ["incident"],
      },
    ]);
    // A sheet that says there is none leaves nothing.
    expect(list.steps.map((s) => [s.id, s.done, s.blocks.length])).toEqual([
      ["module:incident", true, 1],
    ]);
    expect(list.tries).toEqual(["incident"]);
  });

  it("asks nothing of the instance where no module is installed, or none names a setting", async () => {
    const settings = async () => {
      throw new Error("not to be opened");
    };
    const { list } = await checklist({ installed: [], settings });
    expect(list).toMatchObject({ modules: [], settings: [], components: [], jobs: [], steps: [] });
    expect((await checklist({ installed: ["reports"], settings })).list.settings).toEqual([]);
  });

  it("keeps the rest when the instance cannot be read, and stops when it is told to", async () => {
    const failing = (error: Error) => ({
      settings: async () => {
        throw error;
      },
    });
    const { list } = await checklist(failing(new InvalidInputError("asleep")));
    expect(list.settings.map((s) => s.fact)).toEqual(["unread", "unread", "unread", "unread"]);
    expect(list.unread).toMatchObject({ code: "invalid-input", message: "asleep" });
    expect(list.jobs).toHaveLength(1);
    expect(checklist(failing(new OperationCancelledError()))).rejects.toThrow();
    expect(checklist(failing(new TypeError("a fault")))).rejects.toThrow("a fault");
  });
});
