import { describe, expect, it } from "bun:test";
import * as fc from "fast-check";
import { type WrittenBlock, withDiagrams } from "../../src/accelerators/guide/domain/sheet";
import {
  DIAGRAM_LIMITS,
  type DiagramLine,
  type DiagramStep,
  diagramOf,
} from "../../src/accelerators/guide/domain/sheet-diagram";

const step = (id: string, text: string, shape: DiagramStep["shape"] = "box"): DiagramStep => ({
  id,
  text,
  shape,
});
const line = (from: string, to: string, text = "", dotted = false): DiagramLine => ({
  from,
  to,
  text,
  dotted,
});
const chart = (...lines: readonly string[]): string => ["flowchart LR", ...lines].join("\n");

describe("a sheet's flow, read as steps and lines (ADR-0074)", () => {
  it("reads each step once, in the order written, and each line with its text", () => {
    const source = chart(
      "  I[incident insert] --> V{caller VIP?}",
      "  V -- yes, switch on --> U[urgency - 1]",
      "  I -->|group empty: lookup, 75| L[dl_u_assignment rows]",
    );
    expect(diagramOf(source)).toEqual({
      direction: "right",
      steps: [
        step("I", "incident insert"),
        step("V", "caller VIP?", "question"),
        step("U", "urgency - 1"),
        step("L", "dl_u_assignment rows"),
      ],
      lines: [
        line("I", "V"),
        line("V", "U", "yes, switch on"),
        line("I", "L", "group empty: lookup, 75"),
      ],
    });
  });

  it("tells a question and a rounded step from a plain one", () => {
    const read = diagramOf(chart("A[a] --> B{b}", "B --> C(c)", "C --> D([d])", "D --> E((e))"));
    expect(read?.steps.map((s) => s.shape)).toEqual(["box", "question", "round", "round", "round"]);
    expect(read?.steps.map((s) => s.text)).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("reads a dotted line, with its text written either way", () => {
    const read = diagramOf(chart("A -.-> B", "A -. later .-> C", "A -.->|never| D", "A ==> E"));
    expect(read?.lines).toEqual([
      line("A", "B", "", true),
      line("A", "C", "later", true),
      line("A", "D", "never", true),
      line("A", "E"),
    ]);
  });

  it("reads a chain as a line from each step to the next", () => {
    const read = diagramOf(chart("C[Caller] -->|category| N{outage?} -->|yes| M[We know]"));
    expect(read?.lines).toEqual([line("C", "N", "category"), line("N", "M", "yes")]);
    expect(read?.steps.map((s) => s.id)).toEqual(["C", "N", "M"]);
  });

  it("reads steps joined by & as a line for each pair", () => {
    expect(diagramOf(chart("A & B --> C & D"))?.lines).toEqual([
      line("A", "C"),
      line("A", "D"),
      line("B", "C"),
      line("B", "D"),
    ]);
  });

  it("names a step by its id until a text is given, and keeps the last text given", () => {
    const read = diagramOf(chart("A --> B", "B[second] --> C", "B[third]"));
    expect(read?.steps).toEqual([step("A", "A"), step("B", "third"), step("C", "C")]);
  });

  it("keeps a step that leads back to itself, and a loop between steps", () => {
    const read = diagramOf(chart("A[ask] -->|due date: reject| A", "A --> B[b]", "B --> A"));
    expect(read?.lines).toEqual([
      line("A", "A", "due date: reject"),
      line("A", "B"),
      line("B", "A"),
    ]);
  });

  it("reads a text as text: quotes around it and line breaks in it are not part of it", () => {
    const read = diagramOf(
      chart('A["a quoted text"] --> B[two<br/>lines]', "B --> C[  spaced   out ]"),
    );
    expect(read?.steps.map((s) => s.text)).toEqual(["a quoted text", "two lines", "spaced out"]);
    // Brackets inside a text are the text's own.
    expect(diagramOf(chart("D[amount ((price + recurring) x quantity)]"))?.steps).toEqual([
      step("D", "amount ((price + recurring) x quantity)"),
    ]);
  });

  it("takes the direction it is drawn in: across the page or down it", () => {
    const drawn = (header: string) => diagramOf(`${header}\n  A --> B`)?.direction;
    expect(drawn("flowchart LR")).toBe("right");
    expect(drawn("graph RL")).toBe("right");
    expect(drawn("flowchart TD")).toBe("down");
    expect(drawn("graph TB;")).toBe("down");
    expect(drawn("flowchart BT")).toBe("down");
  });

  it("passes over comments, blank lines, a closing semicolon and Windows line ends", () => {
    const source = "\n%% routing\nflowchart LR\r\n\r\n  A[a] --> B[b];\r\n  %% the end\r\n";
    expect(diagramOf(source)).toEqual({
      direction: "right",
      steps: [step("A", "a"), step("B", "b")],
      lines: [line("A", "B")],
    });
  });

  it("does not read another kind of diagram", () => {
    expect(diagramOf("sequenceDiagram\n  Agent->>Inc: Resolve")).toBeNull();
    expect(diagramOf("stateDiagram-v2\n  [*] --> New")).toBeNull();
    expect(diagramOf("")).toBeNull();
    expect(diagramOf("flowchart LR")).toBeNull();
    expect(diagramOf("A --> B")).toBeNull();
  });

  it("does not read a flowchart that says more than steps and lines", () => {
    for (const more of [
      "subgraph one",
      "style A fill:#f9f",
      "classDef big font-size:20px",
      "click A callback",
      "A --- B",
      "A --o B",
      "A <--> B",
      "A[[subroutine]]",
      "A[(database)]",
      "A{{hexagon}}",
      "A[/slanted/]",
      "A --> B extra",
      "A -->",
    ]) {
      expect(diagramOf(chart("A[a] --> B[b]", more))).toBeNull();
    }
  });

  it("reads all of a diagram or none of it", () => {
    // One line it cannot read, and the diagram is left as its authors wrote it.
    expect(diagramOf(chart("A --> B", "B --> C", "C ~~> D"))).toBeNull();
  });

  it("does not read a flowchart too large to draw", () => {
    const steps = (count: number) =>
      chart(...Array.from({ length: count }, (_, at) => `S${at}[step ${at}]`));
    expect(diagramOf(steps(DIAGRAM_LIMITS.steps))?.steps).toHaveLength(DIAGRAM_LIMITS.steps);
    expect(diagramOf(steps(DIAGRAM_LIMITS.steps + 1))).toBeNull();
    const lines = (count: number) => chart(...Array.from({ length: count }, () => "A --> B"));
    expect(diagramOf(lines(DIAGRAM_LIMITS.lines))?.lines).toHaveLength(DIAGRAM_LIMITS.lines);
    expect(diagramOf(lines(DIAGRAM_LIMITS.lines + 1))).toBeNull();
  });

  it("reads back any flow written in the syntax it knows", () => {
    const text = fc
      .array(fc.stringMatching(/^[a-z0-9,:?]{1,8}$/), { minLength: 1, maxLength: 4 })
      .map((words) => words.join(" "));
    const shape = fc.constantFrom<DiagramStep["shape"]>("box", "question", "round");
    const flow = fc.array(fc.tuple(text, shape), { minLength: 1, maxLength: 8 }).chain((made) => {
      const at = fc.nat({ max: made.length - 1 });
      const lines = fc.array(fc.tuple(at, at, fc.option(text, { nil: "" }), fc.boolean()), {
        maxLength: 12,
      });
      return fc.tuple(fc.constant(made), lines, fc.constantFrom("LR", "TD"));
    });
    const OPEN = { box: "[", question: "{", round: "(" } as const;
    const CLOSE = { box: "]", question: "}", round: ")" } as const;
    fc.assert(
      fc.property(flow, ([made, joins, header]) => {
        const steps = made.map(([said, form], at) => step(`s${at}`, said, form));
        const lines = joins.map(([from, to, said, dotted]) =>
          line(`s${from}`, `s${to}`, said, dotted),
        );
        const arrow = (l: DiagramLine) =>
          l.dotted
            ? l.text === ""
              ? "-.->"
              : `-. ${l.text} .->`
            : `-->${l.text === "" ? "" : `|${l.text}|`}`;
        const source = [
          `flowchart ${header}`,
          ...steps.map((s) => `  ${s.id}${OPEN[s.shape]}${s.text}${CLOSE[s.shape]}`),
          ...lines.map((l) => `  ${l.from} ${arrow(l)} ${l.to}`),
        ].join("\n");
        expect(diagramOf(source)).toEqual({
          direction: header === "LR" ? "right" : "down",
          steps,
          lines,
        });
      }),
    );
  });
});

describe("a sheet's blocks, with its flow as a diagram (ADR-0074)", () => {
  const code = (language: string, text: string): WrittenBlock => ({ kind: "code", language, text });

  it("gives a Mermaid flowchart as its steps and lines, and keeps what was written", () => {
    const source = chart("A[a] --> B[b]");
    expect(withDiagrams([code("mermaid", source)])).toEqual([
      {
        kind: "diagram",
        direction: "right",
        steps: [step("A", "a"), step("B", "b")],
        lines: [line("A", "B")],
        text: source,
      },
    ]);
  });

  it("leaves a diagram it cannot read, and every other block, as they are", () => {
    const blocks: WrittenBlock[] = [
      { kind: "heading", level: 2, spans: [] },
      code("mermaid", "sequenceDiagram\n  Agent->>Inc: Resolve"),
      // A flowchart that is not said to be Mermaid is code like any other.
      code("", chart("A --> B")),
      code("js", "gs.info('x')"),
    ];
    expect(withDiagrams(blocks)).toEqual(blocks);
  });
});
