import { describe, expect, it } from "bun:test";
import { type Manifest, parseManifest, type Selection, selectCapabilities } from "@snagentic/core";
import * as fc from "fast-check";

// What a person picks, and the modules it comes to (ADR-0084).
const module = (process: string | null, dependsOn: readonly string[] = [], more: object = {}) => ({
  label: "M",
  dependsOn,
  ...(process === null ? {} : { process }),
  ...more,
});
const DOCUMENT = {
  id: "itsm",
  version: "1.0.0",
  requires: { snagentic: ">=2.40.0" },
  processes: {
    base: "Base",
    incident: { label: "Incident, basic", when: "Every client" },
    problem: "Problem",
    change: "Change",
    analytics: { label: "Analytics", when: "Managers want trends", follows: true },
    demo: { label: "Demo", follows: true },
  },
  modules: {
    foundation: module("base"),
    incident: module("incident", ["foundation"]),
    problem: module("problem", ["foundation", "incident"]),
    change: module("change", ["foundation"]),
    "incident-trends": module("analytics", ["incident"]),
    "problem-trends": module("analytics", ["problem"]),
    overview: module("analytics", ["incident-trends", "problem-trends"]),
    "ai-usage": module("analytics", ["foundation"], {
      requires: [{ pack: "ai", module: "usage", why: "counts its calls" }],
    }),
    "incident-tour": module("demo", ["incident"], { demo: true }),
    "change-tour": module("demo", ["change"], { demo: true }),
    regression: module(null),
  },
};
const manifest: Manifest = (() => {
  const outcome = parseManifest(DOCUMENT);
  if (!outcome.ok) throw new Error(outcome.problems.join("; "));
  return outcome.manifest;
})();

const choose = (ask: Selection, installed: readonly string[] = [], demo = false) =>
  selectCapabilities(manifest, ask, { installed: new Set(installed), demo });
const ids = (...args: Parameters<typeof choose>) => choose(...args).capabilities;

describe("choosing by process", () => {
  it("installs the modules of the processes picked, several at once, with what they need", () => {
    expect(ids({ processes: ["incident", "change"] })).toEqual([
      "foundation",
      "change",
      "incident",
    ]);
  });

  it("brings what a process needs from one that was not picked", () => {
    expect(ids({ processes: ["problem"] })).toEqual(["foundation", "incident", "problem"]);
  });

  it("adds modules named one by one to the processes", () => {
    expect(ids({ processes: ["incident"], modules: ["regression"] })).toEqual([
      "foundation",
      "incident",
      "regression",
    ]);
  });

  it("names a process the pack does not have", () => {
    expect(choose({ processes: ["incident", "nope"] }).unknown).toEqual(["process nope"]);
  });

  it("leaves a module of no process to be installed by name", () => {
    expect(ids({})).not.toContain("regression");
    expect(ids({ modules: ["regression"] })).toEqual(["regression"]);
  });
});

// A process its pack is still finishing (ADR-0089).
describe("a process that is not ready", () => {
  const unready: Manifest = {
    ...manifest,
    processes: manifest.processes.map((p) =>
      p.id === "change" ? { ...p, notReady: "Still being tested" } : p,
    ),
  };
  const of = (ask: Selection) => selectCapabilities(unready, ask, { demo: true });

  it("is left out of everything, and when it is picked, with why", () => {
    const everything = of({});
    expect(everything.capabilities).not.toContain("change");
    expect(everything.capabilities).toContain("overview");
    expect(everything.waiting).toEqual([
      { id: "change", needs: [], notReady: "Still being tested" },
      { id: "change-tour", needs: ["change"] },
    ]);
    const picked = of({ processes: ["incident", "change"] });
    expect(picked.capabilities).toEqual(["foundation", "incident", "incident-tour"]);
    expect(picked.waiting).toEqual([
      { id: "change", needs: [], notReady: "Still being tested" },
      { id: "change-tour", needs: ["change"] },
    ]);
  });

  it("still installs by name, for whoever is finishing it", () => {
    expect(of({ modules: ["change"] }).capabilities).toEqual(["foundation", "change"]);
  });
});

describe("a process that follows", () => {
  it("adds only the modules whose needs are picked, and says what the others wait for", () => {
    const choice = choose({ processes: ["incident", "analytics"] });
    expect(choice.capabilities).toEqual(["foundation", "incident", "incident-trends"]);
    expect(choice.waiting).toEqual([
      { id: "ai-usage", needs: ["ai/usage"] },
      { id: "overview", needs: ["problem"] },
      { id: "problem-trends", needs: ["problem"] },
    ]);
  });

  it("counts what the instance has, another pack's modules too", () => {
    const there = ["itsm/foundation", "itsm/incident", "ai/usage"];
    const { waiting, capabilities } = choose({ processes: ["analytics"] }, there);
    expect(capabilities).toEqual(["foundation", "ai-usage", "incident", "incident-trends"]);
    expect(waiting.map((w) => w.id)).toEqual(["overview", "problem-trends"]);
  });

  it("needs nothing said about the shared foundations: they come along", () => {
    expect(ids({ processes: ["analytics"] }, ["ai/usage"])).toEqual(["foundation", "ai-usage"]);
  });

  // A stopped install runs its command again: what it had installed must not change the choice.
  it("chooses the same modules once what it brings is installed", () => {
    const ask = { processes: ["problem", "analytics"] };
    const first = ids(ask);
    expect(first).toContain("overview");
    expect(
      ids(
        ask,
        first.slice(0, 2).map((id) => `itsm/${id}`),
      ),
    ).toEqual(first);
  });

  it("adds the demo modules of what is picked with --demo, and no other", () => {
    expect(ids({ processes: ["incident"] }, [], true)).toEqual([
      "foundation",
      "incident",
      "incident-tour",
    ]);
    expect(ids({ processes: ["incident"] })).not.toContain("incident-tour");
    expect(ids({ modules: ["incident"] }, [], true)).toEqual(["foundation", "incident"]);
  });

  it("never brings a module of a process neither picked nor shared (property)", () => {
    const processOf = new Map(manifest.capabilities.map((c) => [c.id, c.process]));
    const follows = manifest.processes.filter((p) => p.follows === true).map((p) => p.id);
    fc.assert(
      fc.property(fc.subarray(manifest.processes.map((p) => p.id)), (processes) => {
        const alone = ids({ processes: processes.filter((p) => !follows.includes(p)) });
        for (const id of ids({ processes })) {
          const process = processOf.get(id) ?? "";
          expect(alone.includes(id) || processes.includes(process) || process === "base").toBe(
            true,
          );
        }
      }),
    );
  });
});
