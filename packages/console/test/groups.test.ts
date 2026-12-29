import { describe, expect, it } from "bun:test";
import { groupingOf, groupsOf, namer, shownOf, tagger, tally, titled } from "../src/groups";
import { BOARD, module } from "./support/samples";

const ids = (group: { readonly modules: readonly { readonly id: string }[] }) =>
  group.modules.map((m) => m.id);

describe("the board's groups", () => {
  it("lists every module once, under its process, in the pack's order", () => {
    const groups = groupsOf(BOARD, "process");
    expect(groups.map((g) => [g.key, g.title, ids(g)])).toEqual([
      ["process:shared", "Shared foundations", ["foundation"]],
      ["process:incident", "Incident management", ["incident", "on-call"]],
      ["process:", "Other modules", ["predictive"]],
    ]);
  });

  it("leaves out a process no module names, and keeps a module whose process the pack does not list", () => {
    const processes = [...BOARD.processes, { id: "change", label: "Change" }];
    const modules = [...BOARD.modules, module("stray", { process: "gone" })];
    const groups = groupsOf({ ...BOARD, processes, modules }, "process");
    expect(groups.map((g) => g.key)).toEqual(["process:shared", "process:incident", "process:"]);
    expect(ids(groups[2] ?? { modules: [] })).toEqual(["predictive", "stray"]);
  });

  it("lists every module once under the licence the status lists it under, none first", () => {
    const groups = groupsOf(BOARD, "licence");
    expect(groups.map((g) => [g.key, g.title, ids(g)])).toEqual([
      ["licence:", "No licence needed", ["foundation", "incident", "on-call"]],
      ["licence:itsm-pro", "ITSM Professional", ["predictive"]],
    ]);
  });

  it("reads a pack that names no process by licence, whichever grouping is chosen", () => {
    const plain = {
      ...BOARD,
      processes: [],
      modules: BOARD.modules.map((m) => ({ ...m, process: null })),
    };
    expect(groupingOf(plain, "process")).toBe("licence");
    expect(groupsOf(plain, "process").map((g) => g.key)).toEqual(["licence:", "licence:itsm-pro"]);
    expect(tagger(plain, "process")(module("m", { licenceGroup: "itsm-pro" }))).toBe("");
  });

  it("reads a pack that names its processes the way that is chosen", () => {
    expect(groupingOf(BOARD, "process")).toBe("process");
    expect(groupingOf(BOARD, "licence")).toBe("licence");
  });

  it("gives a licence the status does not list a group of its own, by its id", () => {
    const modules = [module("mobile", { licenceGroup: "sn_mobile" })];
    expect(groupsOf({ ...BOARD, modules }, "licence").map((g) => [g.key, g.title])).toEqual([
      ["licence:sn_mobile", "sn_mobile"],
    ]);
  });

  it("reads a label as a name and what it covers", () => {
    expect(titled("ITSM Advanced or Prime: problem, change: all of it")).toEqual({
      title: "ITSM Advanced or Prime",
      note: "problem, change: all of it",
    });
    expect(titled("Microsoft Teams")).toEqual({ title: "Microsoft Teams", note: "" });
  });
});

describe("what a group holds", () => {
  it("counts what is installed and, of the rest, what each lacks", () => {
    const modules = [
      ...BOARD.modules,
      module("dex", { state: "not-entitled", installable: false }),
      module("unread", { state: "unknown", installable: false }),
      module("draft", { state: "not-ready", installable: false }),
      // Installed counts as installed, whatever the instance says of it now.
      module("old", { installed: true, state: "blocked" }),
    ];
    expect(tally(modules)).toEqual({
      total: 8,
      installed: 2,
      ready: 2,
      licensed: 1,
      blocked: 1,
      unfinished: 1,
      unread: 1,
    });
  });

  it("shows all of it, or what is left to install", () => {
    expect(shownOf(BOARD.modules, "all")).toHaveLength(4);
    expect(shownOf(BOARD.modules, "left").map((m) => m.id)).toEqual([
      "incident",
      "on-call",
      "predictive",
    ]);
  });
});

describe("a module on the board", () => {
  it("is named without what every label starts with, up to its colon", () => {
    const name = namer(BOARD.modules);
    expect(BOARD.modules.map(name)).toEqual(["Foundation", "Incident", "On-call", "Predictive"]);
  });

  it("keeps its whole label where the labels share no start, or there is one module", () => {
    const one = [module("a", { label: "ITSM: a" })];
    expect(one.map(namer(one))).toEqual(["ITSM: a"]);
    const plain = [module("a", { label: "Alpha" }), module("b", { label: "Beta" })];
    expect(plain.map(namer(plain))).toEqual(["Alpha", "Beta"]);
    // A label that is only the shared start would be left with no name.
    const bare = [module("a", { label: "ITSM: " }), module("b", { label: "ITSM: b" })];
    expect(bare.map(namer(bare))).toEqual(["ITSM: ", "ITSM: b"]);
    expect(namer([])(module("a"))).toBe("ITSM: a");
  });

  it("is tagged with its licence on a board by process, and its process on one by licence", () => {
    const [foundation, , , predictive] = BOARD.modules;
    if (foundation === undefined || predictive === undefined) throw new Error("the sample changed");
    expect(tagger(BOARD, "process")(predictive)).toBe("ITSM Professional");
    expect(tagger(BOARD, "process")(foundation)).toBe("");
    expect(tagger(BOARD, "licence")(foundation)).toBe("Shared foundations");
    expect(tagger(BOARD, "licence")(predictive)).toBe("");
    // An id the status does not list is shown as it is.
    expect(tagger(BOARD, "process")(module("m", { licenceGroup: "sn_mobile" }))).toBe("sn_mobile");
    expect(tagger(BOARD, "licence")(module("m", { process: "gone" }))).toBe("gone");
  });
});
