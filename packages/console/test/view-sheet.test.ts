import { describe, expect, it } from "bun:test";
import type { Sheet, SheetBlock, SheetSpan } from "../src/api";
import { sheetView } from "../src/view-sheet";

const span = (text: string, style: Partial<SheetSpan> = {}): SheetSpan => ({
  text,
  strong: false,
  emphasis: false,
  code: false,
  href: null,
  ...style,
});
const heading = (level: number, text: string): SheetBlock => ({
  kind: "heading",
  level,
  spans: [span(text)],
});
const paragraph = (text: string, quoted = false): SheetBlock => ({
  kind: "paragraph",
  quoted,
  spans: [span(text)],
});
const item = (depth: number, text: string, ordered = false): SheetBlock => ({
  kind: "item",
  depth,
  ordered,
  spans: [span(text)],
});

const sheet = (blocks: readonly SheetBlock[], module: string | null = "incident-core"): Sheet => ({
  pack: "itsm",
  version: "0.25.0",
  module,
  label: module === null ? "itsm" : "ITSM accelerator: incident core",
  summary: null,
  markdown: "",
  blocks,
});
const shown = (blocks: readonly SheetBlock[]) => sheetView(sheet(blocks)).html;

describe("a sheet on the page (ADR-0073)", () => {
  it("names the module and its pack, and leads back to the board", () => {
    const markup = shown([heading(1, "incident-core"), paragraph("Routing.")]);
    expect(markup).toContain("<h2>ITSM accelerator: incident core</h2>");
    expect(markup).toContain("Module <code>incident-core</code> of itsm 0.25.0");
    // The keyboard starts on the way back, and a long sheet ends with it too.
    expect(markup).toContain('<button id="close-sheet" data-do="close" class="quiet" autofocus>');
    expect(markup.split('data-do="close"').length).toBe(3);
    expect(markup).toContain("<p>Routing.</p>");
    // The sheet's own title would say the id twice.
    expect(markup).not.toContain("<h3");
    expect(sheetView(sheet([paragraph("x")], null)).html).toContain("The accelerator itsm 0.25.0");
  });

  it("lists the sheet's sections, each one a place to jump to", () => {
    const markup = shown([
      heading(2, "1. Purpose"),
      paragraph("a"),
      heading(3, "The primitives"),
      heading(2, "3. Switches"),
    ]);
    expect(markup).toContain('<a href="#sheet-1">1. Purpose</a><a href="#sheet-2">3. Switches</a>');
    expect(markup).toContain('<h3 id="sheet-1">1. Purpose</h3>');
    expect(markup).toContain("<h4>The primitives</h4>");
    expect(markup).toContain('<h3 id="sheet-2">3. Switches</h3>');
    expect(shown([heading(2, "Only one")])).not.toContain("<nav");
  });

  it("rebuilds lists from the items' depth, ordered or not", () => {
    const markup = shown([
      item(0, "one", true),
      item(1, "nested"),
      item(2, "deeper"),
      item(0, "two", true),
      paragraph("then"),
      item(0, "apart"),
    ]);
    expect(markup).toContain(
      "<ol><li>one<ul><li>nested<ul><li>deeper</li></ul></li></ul></li><li>two</li></ol><p>then</p><ul><li>apart</li></ul>",
    );
  });

  it("shows styles, a quote, a table and code, and a diagram as its source", () => {
    const styled: SheetBlock = {
      kind: "paragraph",
      quoted: true,
      spans: [span("a", { strong: true, emphasis: true }), span("b.c", { code: true })],
    };
    const cells: SheetBlock = {
      kind: "table",
      head: [[span("Property")], [span("Default")]],
      rows: [[[span("a.b", { code: true })], [span("true")]]],
    };
    const markup = shown([
      styled,
      cells,
      { kind: "code", language: "sh", text: "snagentic ui" },
      { kind: "code", language: "mermaid", text: "flowchart LR" },
    ]);
    expect(markup).toContain(
      "<blockquote><p><em><strong>a</strong></em><code>b.c</code></p></blockquote>",
    );
    expect(markup).toContain("<thead><tr><th>Property</th><th>Default</th></tr></thead>");
    expect(markup).toContain("<tr><td><code>a.b</code></td><td>true</td></tr>");
    expect(markup).toContain("<pre>snagentic ui</pre>");
    expect(markup).toContain(
      '<details class="diagram"><summary>Diagram, as its source text</summary><pre>flowchart LR</pre></details>',
    );
  });

  describe("a flow the sheet draws (ADR-0074)", () => {
    const flow: SheetBlock = {
      kind: "diagram",
      direction: "right",
      steps: [
        { id: "I", text: "incident insert", shape: "box" },
        { id: "V", text: "caller VIP?", shape: "question" },
        { id: "U", text: "urgency - 1", shape: "round" },
      ],
      lines: [
        { from: "I", to: "V", text: "", dotted: false },
        { from: "V", to: "U", text: "yes, switch on", dotted: true },
        { from: "U", to: "U", text: "until it is 1", dotted: false },
      ],
      text: "flowchart LR",
    };

    it("gives each step as text of the page, and marks a question, a rounded step and the start", () => {
      const markup = shown([heading(2, "2. Data flow"), flow]);
      // The block's place in the sheet names the flow, so the page finds what to draw.
      expect(markup).toContain('<div class="flow" data-diagram="1">');
      expect(markup).toContain('<div class="step start" data-step="I">incident insert</div>');
      expect(markup).toContain('<div class="step question" data-step="V">caller VIP?</div>');
      // The source is not shown beside its drawing.
      expect(markup).not.toContain("flowchart LR");
      expect(markup).not.toContain("as its source text");
    });

    it("gives each line a path for the page to draw, and what it says as text", () => {
      const markup = shown([flow]);
      expect(markup).toContain('<path data-line="0" data-from="I" data-to="V"></path>');
      expect(markup).toContain(
        '<path data-line="1" data-from="V" data-to="U" class="dotted"></path>',
      );
      expect(markup).toContain(
        '<span class="said" data-said="1" data-from="V" data-to="U">yes, switch on</span>',
      );
      expect(markup).toContain('<marker id="tip-0"');
      expect(markup).toContain('<marker id="tip-0-lit"');
      expect(markup.split("<path data-line").length).toBe(3);
    });

    it("says on the step that it leads back to itself, and draws no line for it", () => {
      const markup = shown([flow]);
      expect(markup).toContain(
        '<div class="step round" data-step="U">urgency - 1<small>↺ until it is 1</small></div>',
      );
      expect(markup).not.toContain('data-line="2"');
      const bare: SheetBlock = {
        ...flow,
        lines: [{ from: "I", to: "I", text: "", dotted: false }],
      };
      expect(shown([bare])).toContain("<small>↺ repeats</small>");
    });

    it("says the same flow in words, line by line", () => {
      const markup = shown([flow]);
      expect(markup).toContain("<summary>The same flow as a list</summary>");
      expect(markup).toContain("<li><b>incident insert</b> leads to <b>caller VIP?</b></li>");
      expect(markup).toContain(
        "<li><b>caller VIP?</b> leads to <b>urgency - 1</b> (dotted line): yes, switch on</li>",
      );
      expect(markup).toContain("<li><b>urgency - 1</b> repeats: until it is 1</li>");
    });

    it("never lets a step's text, a line's text or an id become markup", () => {
      const sly: SheetBlock = {
        ...flow,
        steps: [
          { id: 'a"><script>', text: "<img src=x onerror=alert(1)>", shape: "box" },
          { id: "b", text: "b", shape: "box" },
        ],
        lines: [{ from: 'a"><script>', to: "b", text: "<b>bold</b>", dotted: false }],
      };
      const markup = shown([sly]);
      expect(markup).not.toContain("<script>");
      expect(markup).not.toContain("<img");
      expect(markup).toContain("&lt;img src=x onerror=alert(1)&gt;");
      expect(markup).toContain('data-step="a&quot;&gt;&lt;script&gt;"');
      expect(markup).toContain("&lt;b&gt;bold&lt;/b&gt;");
    });

    it("numbers each flow of a sheet by its own place", () => {
      const markup = shown([flow, paragraph("then"), flow]);
      expect(markup).toContain('data-diagram="0"');
      expect(markup).toContain('data-diagram="2"');
      expect(markup).toContain('<marker id="tip-2"');
    });
  });

  it("never lets a sheet's text become markup, and opens only a web address", () => {
    const markup = shown([
      {
        kind: "paragraph",
        quoted: false,
        spans: [
          span("<script>alert(1)</script>"),
          span("site", { href: "https://example.com/a?b=1&c=2" }),
          span("bad", { href: "javascript:alert(1)" }),
        ],
      },
    ]);
    expect(markup).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(markup).toContain(
      '<a href="https://example.com/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">site</a>',
    );
    expect(markup).not.toContain("javascript:");
    expect(markup).toContain("bad");
  });

  it("says where the sheet would be when there is none", () => {
    const markup = shown([]);
    expect(markup).toContain("Nothing says what this module provides yet");
    expect(markup).toContain("<code>modules/incident-core/README.md</code>");
    // Nothing was written, so nothing is said to be its authors' words.
    expect(markup).not.toContain("as its authors wrote it");
    expect(markup.split('data-do="close"').length).toBe(2);
    expect(sheetView(sheet([], null)).html).toContain(
      "Nothing says what this accelerator provides",
    );
  });
});
