import { describe, expect, it } from "bun:test";
import {
  describePack,
  InvalidPackError,
  PackNotFoundError,
  type WrittenBlock,
} from "@snagentic/core";
import { memoryPacks, type PackFixture, packFiles } from "../support/memory-packs";

const SHEET =
  "# incident\n\n> A new incident reaches the right team.\n\n## 1. Purpose\n\nRouting.\n";

const PACK: PackFixture = {
  pack: { id: "itsm", version: "0.3.0", requires: { snagentic: ">=2.1.0" } },
  modules: { incident: { label: "ITSM: incident" }, bare: { label: "Bare" } },
  files: {
    "README.md": "# ITSM accelerator\n\nA service-centred ITSM implementation.\n",
    "modules/incident/README.md": SHEET,
  },
};

const span = (text: string) => ({
  text,
  strong: false,
  emphasis: false,
  code: false,
  href: null,
});

// A reader that says what it was given: the blocks are the adapter's to get right.
const read: WrittenBlock[] = [{ kind: "code", language: "", text: "as read" }];
const deps = (pack: PackFixture = PACK) => {
  const given: string[] = [];
  return {
    given,
    packs: memoryPacks({ itsm: packFiles(pack) }),
    sheets: {
      blocks: (markdown: string) => {
        given.push(markdown);
        return read;
      },
    },
  };
};

describe("accelerator describe (ADR-0073)", () => {
  it("gives a module's sheet: its label, its summary, its Markdown and its blocks", async () => {
    const world = deps();
    expect(await describePack(world, { pack: "itsm", module: "incident" })).toEqual({
      pack: "itsm",
      version: "0.3.0",
      module: "incident",
      label: "ITSM: incident",
      summary: "A new incident reaches the right team.",
      markdown: SHEET,
      blocks: read,
      sections: [],
    });
    expect(world.given).toEqual([SHEET]);
  });

  it("gives a module's sections, each with the part of the module it is about (ADR-0075)", async () => {
    const written: WrittenBlock[] = [
      { kind: "heading", level: 2, spans: [span("1. Purpose")] },
      { kind: "paragraph", quoted: false, spans: [span("Routing.")] },
      { kind: "heading", level: 2, spans: [span("2. Data flow")] },
    ];
    const world = { ...deps(), sheets: { blocks: () => written } };
    expect((await describePack(world, { pack: "itsm", module: "incident" })).sections).toEqual([
      { title: "1. Purpose", part: "purpose", from: 0, to: 2 },
      { title: "2. Data flow", part: "flow", from: 2, to: 3 },
    ]);
    // A pack's own sheet is written freely: its sections are given, and none is named.
    expect((await describePack(world, { pack: "itsm" })).sections.map((s) => s.part)).toEqual([
      "other",
      "other",
    ]);
  });

  it("gives the flow a sheet draws as its steps and lines (ADR-0074)", async () => {
    const flow = "flowchart LR\n  I[incident insert] -->|caller is a VIP| U{urgency above 1?}";
    const drawn: WrittenBlock[] = [{ kind: "code", language: "mermaid", text: flow }];
    const world = { ...deps(), sheets: { blocks: () => drawn } };
    const sheet = await describePack(world, { pack: "itsm", module: "incident" });
    expect(sheet.blocks).toEqual([
      {
        kind: "diagram",
        direction: "right",
        steps: [
          { id: "I", text: "incident insert", shape: "box" },
          { id: "U", text: "urgency above 1?", shape: "question" },
        ],
        lines: [{ from: "I", to: "U", text: "caller is a VIP", dotted: false }],
        text: flow,
      },
    ]);
  });

  it("gives the pack's own sheet without a module", async () => {
    expect(await describePack(deps(), { pack: "itsm" })).toMatchObject({
      module: null,
      label: "itsm",
      summary: "A service-centred ITSM implementation.",
    });
  });

  it("gives an empty sheet for a module that has none", async () => {
    expect(await describePack(deps(), { pack: "itsm", module: "bare" })).toMatchObject({
      label: "Bare",
      summary: null,
      markdown: "",
    });
  });

  it("names the pack's modules when asked for one it does not have", async () => {
    await expect(describePack(deps(), { pack: "itsm", module: "nope" })).rejects.toThrow(
      "accelerator pack itsm has no module nope",
    );
    await expect(describePack(deps(), { pack: "itsm", module: "nope" })).rejects.toMatchObject({
      code: "module-not-found",
      hint: "its modules: bare, incident",
    });
  });

  it("refuses a pack it does not have, and one that is not valid", async () => {
    await expect(describePack(deps(), { pack: "hr" })).rejects.toThrow(PackNotFoundError);
    const invalid = { ...PACK, pack: { ...PACK.pack, version: "x" } };
    await expect(describePack(deps(invalid), { pack: "itsm" })).rejects.toThrow(InvalidPackError);
  });
});
