import { describe, expect, it } from "bun:test";
import * as fc from "fast-check";
import type { SheetSpan, WrittenBlock } from "../../src/accelerators/guide/domain/sheet";
import { type SheetPart, sectionsOf } from "../../src/accelerators/guide/domain/sheet-sections";

const run = (text: string, code = false): SheetSpan => ({
  text,
  strong: false,
  emphasis: false,
  code,
  href: null,
});
const heading = (level: number, ...spans: readonly SheetSpan[]): WrittenBlock => ({
  kind: "heading",
  level,
  spans,
});
const section = (title: string): WrittenBlock => heading(2, run(title));
const text = (words: string): WrittenBlock => ({
  kind: "paragraph",
  quoted: false,
  spans: [run(words)],
});

// A module's sheet as the packs write one: a title, an opening, then its sections.
const SHEET: readonly WrittenBlock[] = [
  heading(1, run("incident-core")),
  { kind: "paragraph", quoted: true, spans: [run("A new incident reaches the right team.")] },
  section("1. Purpose"),
  text("The base of the incident process."),
  section("2. Data flow"),
  { kind: "code", language: "mermaid", text: "flowchart LR\n  A --> B" },
  heading(3, run("In words")),
  text("An incident is routed."),
  section("3. Switches"),
  section("Troubleshooting"),
  text("No group: see the fallback rule."),
];

const parts = (...titles: readonly string[]): SheetPart[] =>
  sectionsOf(titles.map(section), "module").map((found) => found.part);

describe("the sections of a sheet (ADR-0075)", () => {
  it("gives each second-level heading with what stands under it, up to the next one", () => {
    expect(sectionsOf(SHEET, "module")).toEqual([
      { title: "1. Purpose", part: "purpose", from: 2, to: 4 },
      { title: "2. Data flow", part: "flow", from: 4, to: 8 },
      { title: "3. Switches", part: "settings", from: 8, to: 9 },
      { title: "Troubleshooting", part: "troubleshooting", from: 9, to: 11 },
    ]);
  });

  it("names the part of the module a section is about by the title the packs' sheets share", () => {
    expect(
      parts(
        "1. Purpose",
        "2. Data flow",
        "3. Switches",
        "3. Settings",
        "4. Components",
        "5. Delivered",
        "6. Data",
        "7. Demo storyline",
        "7. Client steps",
        "8. Tests",
        "Known limits",
        "Troubleshooting",
      ),
    ).toEqual([
      "purpose",
      "flow",
      "settings",
      "settings",
      "needs",
      "delivered",
      "data",
      "story",
      "steps",
      "tests",
      "limits",
      "troubleshooting",
    ]);
  });

  it("reads a title whatever its number, its case and the space around it", () => {
    expect(parts("Purpose", "12. data FLOW", "2) Delivered", "  4.  Components ")).toEqual([
      "purpose",
      "flow",
      "delivered",
      "needs",
    ]);
  });

  it("gives a section with any other title as one of the sheet's own", () => {
    expect(
      parts("Reconcile a dated daily result", "Data flows", "9. Purpose of the tests"),
    ).toEqual(["other", "other", "other"]);
  });

  it("gives a title as plain text, whatever marks it is written with", () => {
    const marked = [heading(2, run("5. "), { ...run("Delivered"), strong: true })];
    expect(sectionsOf(marked, "module")).toEqual([
      { title: "5. Delivered", part: "delivered", from: 0, to: 1 },
    ]);
  });

  it("names no part in a pack's own sheet: the titles are a module sheet's", () => {
    const pack = [section("Purpose"), text("An ITSM implementation."), section("Security")];
    expect(sectionsOf(pack, "pack")).toEqual([
      { title: "Purpose", part: "other", from: 0, to: 2 },
      { title: "Security", part: "other", from: 2, to: 3 },
    ]);
  });

  it("gives no section for a sheet that has none", () => {
    expect(sectionsOf([], "module")).toEqual([]);
    expect(sectionsOf([heading(1, run("bare")), text("Only an opening.")], "module")).toEqual([]);
  });

  it("covers every block from the first section to the end, each in one section", () => {
    const block = fc.oneof(
      fc.constant(text("words")),
      fc.constantFrom("1. Purpose", "2. Data flow", "Other", "8. Tests").map(section),
      fc.constant(heading(3, run("deeper"))),
    );
    fc.assert(
      fc.property(fc.array(block, { maxLength: 30 }), (blocks) => {
        const found = sectionsOf(blocks, "module");
        const first = blocks.findIndex((b) => b.kind === "heading" && b.level === 2);
        if (first === -1) return found.length === 0;
        const joined = found.every((at, i) => at.from === (found[i - 1]?.to ?? first));
        const headed = found.every((at) => {
          const head = blocks[at.from];
          return head?.kind === "heading" && head.level === 2 && at.to > at.from;
        });
        return joined && headed && found.at(-1)?.to === blocks.length;
      }),
    );
  });
});
