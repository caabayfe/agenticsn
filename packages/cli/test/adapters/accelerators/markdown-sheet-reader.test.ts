import { describe, expect, it } from "bun:test";
import type { SheetSpan, WrittenBlock } from "@snagentic/core";
import { MarkdownSheetReader } from "../../../src/adapters/accelerators/markdown-sheet-reader";

const blocks = (markdown: string) => new MarkdownSheetReader().blocks(markdown);
const span = (text: string, style: Partial<SheetSpan> = {}): SheetSpan => ({
  text,
  strong: false,
  emphasis: false,
  code: false,
  href: null,
  ...style,
});
const texts = (block: WrittenBlock | undefined) =>
  block === undefined || block.kind === "table" || block.kind === "code"
    ? []
    : block.spans.map((s) => s.text);

describe("a sheet's Markdown as blocks (ADR-0073)", () => {
  it("reads headings with their level and paragraphs with their styles, each style one span", () => {
    expect(
      blocks("# incident-core\n\n## 1. Purpose\n\nThe **base** of the *incident* `process`."),
    ).toEqual([
      { kind: "heading", level: 1, spans: [span("incident-core")] },
      { kind: "heading", level: 2, spans: [span("1. Purpose")] },
      {
        kind: "paragraph",
        quoted: false,
        spans: [
          span("The "),
          span("base", { strong: true }),
          span(" of the "),
          span("incident", { emphasis: true }),
          span(" "),
          span("process", { code: true }),
          span("."),
        ],
      },
    ]);
  });

  it("joins the lines of a paragraph with a space, and marks a quoted one", () => {
    expect(blocks("> A new incident reaches\n> the right team.")).toEqual([
      { kind: "paragraph", quoted: true, spans: [span("A new incident reaches the right team.")] },
    ]);
  });

  it("reads a list as items with their depth, in order", () => {
    const list = blocks(
      "1. one\n   - nested **b**\n     - deeper\n2. two\n\n- loose\n\n  its second paragraph\n",
    );
    expect(
      list.map((b) =>
        b.kind === "item" ? [b.depth, b.ordered, ...texts(b)] : [b.kind, ...texts(b)],
      ),
    ).toEqual([
      [0, true, "one"],
      [1, false, "nested ", "b"],
      [2, false, "deeper"],
      [0, true, "two"],
      [0, false, "loose"],
      ["paragraph", "its second paragraph"],
    ]);
  });

  it("reads a table as a head and rows of cells", () => {
    const [table] = blocks(
      "| Property | Default |\n|---|---|\n| `a.b` | `true` |\n| c | x \\| y |\n",
    );
    expect(table).toEqual({
      kind: "table",
      head: [[span("Property")], [span("Default")]],
      rows: [
        [[span("a.b", { code: true })], [span("true", { code: true })]],
        [[span("c")], [span("x | y")]],
      ],
    });
  });

  it("keeps fenced code as written, with its language", () => {
    expect(blocks("```mermaid\nflowchart LR\n  I --> V\n```\n\n    indented\n")).toEqual([
      { kind: "code", language: "mermaid", text: "flowchart LR\n  I --> V" },
      { kind: "code", language: "", text: "indented" },
    ]);
  });

  it("follows a link only to an http or https address", () => {
    const [paragraph] = blocks(
      "[site](https://example.com/a) [file](docs/guide.md) [bad](javascript:alert(1)) ![alt text](p.png)",
    );
    expect(paragraph).toEqual({
      kind: "paragraph",
      quoted: false,
      spans: [span("site", { href: "https://example.com/a" }), span(" file bad alt text")],
    });
  });

  it("shows markup as the text it is, and leaves a comment out", () => {
    expect(
      blocks("Text <b>raw</b>.\n\n<script>alert(1)</script>\n\n<!-- a note to authors -->\n"),
    ).toEqual([
      { kind: "paragraph", quoted: false, spans: [span("Text <b>raw</b>.")] },
      { kind: "paragraph", quoted: false, spans: [span("<script>alert(1)</script>")] },
    ]);
  });

  it("reads text that looks like one of its own places as text", () => {
    expect(blocks("I <3> this <0> and `<1>`").map(texts)).toEqual([["I <3> this <0> and ", "<1>"]]);
  });

  it("reads nothing from an empty sheet, and a rule as nothing", () => {
    expect(blocks("")).toEqual([]);
    expect(blocks("one\n\n---\n\ntwo").map(texts)).toEqual([["one"], ["two"]]);
  });
});
