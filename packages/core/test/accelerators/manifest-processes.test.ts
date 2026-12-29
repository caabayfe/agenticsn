import { describe, expect, it } from "bun:test";
import { type Manifest, parseManifest } from "@snagentic/core";

// A pack names its processes, and each module the one it belongs to (ADR-0072).
const PACK = {
  id: "itsm",
  version: "1.0.0",
  requires: { snagentic: ">=2.37.0" },
  processes: { shared: "Shared foundations", incident: "Incident management" },
  modules: {
    foundation: { label: "Foundation", process: "shared" },
    incident: { label: "Incident", dependsOn: ["foundation"], process: "incident" },
    regression: { label: "Regression" },
  },
};

const parsed = (document: unknown): Manifest => {
  const outcome = parseManifest(document);
  if (!outcome.ok) throw new Error(outcome.problems.join("; "));
  return outcome.manifest;
};
const problems = (document: unknown): readonly string[] => {
  const outcome = parseManifest(document);
  return outcome.ok ? [] : outcome.problems;
};
const processOf = (manifest: Manifest, id: string) =>
  manifest.capabilities.find((c) => c.id === id)?.process;

describe("a pack's processes", () => {
  it("keeps them in the order the pack lists them", () => {
    expect(parsed(PACK).processes).toEqual([
      { id: "shared", label: "Shared foundations" },
      { id: "incident", label: "Incident management" },
    ]);
  });

  // ADR-0084: a process says when to pick it, and whether it only follows the others.
  it("keeps when to pick a process, and that it follows", () => {
    const analytics = { label: "Analytics", when: "Managers want trends", follows: true };
    const { processes } = parsed({ ...PACK, processes: { ...PACK.processes, analytics } });
    expect(processes.at(-1)).toEqual({ id: "analytics", ...analytics, follows: true });
  });

  // ADR-0089: a process still being finished is shown, and not offered.
  it("keeps why a process is not ready", () => {
    const request = { label: "Request", notReady: "It is still being tested" };
    const { processes } = parsed({ ...PACK, processes: { ...PACK.processes, request } });
    expect(processes.at(-1)).toEqual({ id: "request", ...request });
    const bad = { ...PACK.processes, request: { label: "Request", notReady: true } };
    expect(problems({ ...PACK, processes: bad })).toEqual([
      "process request: notReady is one line saying why",
    ]);
  });

  it("refuses a module that brings one of a process that is not ready", () => {
    const processes = { ...PACK.processes, shared: { label: "Shared", notReady: "Not tested" } };
    expect(problems({ ...PACK, processes })).toEqual([
      "module incident: needs foundation, of process shared, which is not ready",
    ]);
    const incident = { label: "Incident", follows: true };
    expect(problems({ ...PACK, processes: { ...processes, incident } })).toEqual([]);
  });

  it("refuses a process written with a key or a value it does not read", () => {
    const processes = { ...PACK.processes, extra: { when: " ", follows: "yes", profile: "x" } };
    expect(problems({ ...PACK, processes })).toEqual([
      "process extra: profile is not one of label, when, follows, notReady",
      "process extra: when is one line of text",
      "process extra: follows is true or false",
      "process extra: needs a label, the name a person reads",
    ]);
  });

  it("keeps the process each module names, and none for a module that names none", () => {
    const manifest = parsed(PACK);
    expect(processOf(manifest, "foundation")).toBe("shared");
    expect(processOf(manifest, "incident")).toBe("incident");
    expect(processOf(manifest, "regression")).toBeUndefined();
  });

  it("has none in a pack that lists none", () => {
    const { processes: _, modules, ...rest } = PACK;
    const plain = { ...rest, modules: { regression: modules.regression } };
    expect(parsed(plain).processes).toEqual([]);
  });

  it("refuses a module's process the pack does not list", () => {
    const modules = { ...PACK.modules, change: { label: "Change", process: "change" } };
    expect(problems({ ...PACK, modules })).toEqual([
      "module change: process change is not one of the pack's processes (shared, incident)",
    ]);
  });

  it("refuses a process without a label, or with an id that is not a plain one", () => {
    const processes = { shared: "", "Incident Mgmt": "Incident management" };
    const modules = { regression: PACK.modules.regression };
    expect(problems({ ...PACK, processes, modules })).toEqual([
      "process shared: needs a label, the name a person reads",
      "process Incident Mgmt: lowercase letters, digits, - or _",
    ]);
  });

  it("refuses processes that are not a mapping of id to label", () => {
    const modules = { regression: PACK.modules.regression };
    expect(problems({ ...PACK, processes: ["incident"], modules })).toEqual([
      "processes: a mapping of id to label, in the order to show them",
    ]);
  });
});
