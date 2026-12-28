import { describe, expect, it } from "bun:test";
import * as fc from "fast-check";
import type { Diagram } from "../src/api";
import { type Drawing, drawn, layout, type Rect } from "../src/diagram-drawing";
import type { Sizes } from "../src/diagram-layers";

type Written = readonly [from: string, to: string, text?: string];

// A flow from its lines: its steps are the ends of the lines, in the order they are met.
const flow = (
  lines: readonly Written[],
  direction: Diagram["direction"] = "right",
  alone: readonly string[] = [],
): Diagram => {
  const ids = new Set<string>();
  for (const [from, to] of lines) ids.add(from).add(to);
  for (const id of alone) ids.add(id);
  return {
    kind: "diagram",
    direction,
    steps: [...ids].map((id) => ({ id, text: id, shape: "box" })),
    lines: lines.map(([from, to, text = ""]) => ({ from, to, text, dotted: false })),
    text: "",
  };
};

// Every step 160 by 40 and every line's text 60 by 18, whatever they say.
const SIZES: Sizes = { step: () => ({ w: 160, h: 40 }), said: () => ({ w: 60, h: 18 }) };

const across = (lines: readonly Written[]) => layout(flow(lines), SIZES, "right");
const down = (lines: readonly Written[]) => layout(flow(lines, "down"), SIZES, "down");
const NOWHERE: Rect = { x: -1, y: -1, w: 0, h: 0 };
const step = (drawing: Drawing, id: string): Rect => drawing.steps.get(id) ?? NOWHERE;
const line = (drawing: Drawing, at: number) => drawing.lines.find((l) => l.line === at);
const middle = (rect: Rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w - 0.01 &&
  b.x < a.x + a.w - 0.01 &&
  a.y < b.y + b.h - 0.01 &&
  b.y < a.y + a.h - 0.01;
// Every box of a drawing: its steps and what its lines say.
const boxes = (drawing: Drawing): Rect[] => [
  ...drawing.steps.values(),
  ...drawing.lines.flatMap((l) => (l.said === null ? [] : [l.said])),
];

describe("a flow, laid out (ADR-0074)", () => {
  it("puts each step after the one that leads to it, on one line across the page", () => {
    const drawing = across([
      ["A", "B"],
      ["B", "C"],
    ]);
    const [a, b, c] = [step(drawing, "A"), step(drawing, "B"), step(drawing, "C")];
    expect(a).toEqual({ x: 0, y: 0, w: 160, h: 40 });
    expect(b.x).toBeGreaterThan(a.x + a.w);
    expect(c.x).toBeGreaterThan(b.x + b.w);
    expect([b.y, c.y]).toEqual([0, 0]);
    expect(drawing).toMatchObject({ direction: "right", width: c.x + 160, height: 40 });
  });

  it("puts them one under the other when the flow goes down", () => {
    const drawing = down([
      ["A", "B"],
      ["B", "C"],
    ]);
    const [a, b, c] = [step(drawing, "A"), step(drawing, "B"), step(drawing, "C")];
    expect(b.y).toBeGreaterThan(a.y + a.h);
    expect(c.y).toBeGreaterThan(b.y + b.h);
    expect([a.x, b.x, c.x]).toEqual([0, 0, 0]);
    expect(drawing).toMatchObject({ direction: "down", width: 160, height: c.y + 40 });
  });

  it("draws a line from the edge of a step to the edge of the next, short of it by the arrow's head", () => {
    const drawing = across([["A", "B"]]);
    const b = step(drawing, "B");
    expect(line(drawing, 0)).toEqual({
      line: 0,
      d: `M160 20L${b.x - 7} 20`,
      back: false,
      said: null,
    });
  });

  it("stands what a line says on the line, between the two steps", () => {
    const drawing = across([["A", "B", "when it is a VIP"]]);
    const [a, b] = [step(drawing, "A"), step(drawing, "B")];
    const said = line(drawing, 0)?.said ?? NOWHERE;
    expect(said).toMatchObject({ w: 60, h: 18 });
    expect(said.x).toBeGreaterThan(a.x + a.w);
    expect(said.x + said.w).toBeLessThan(b.x);
    expect(middle(said).y).toBe(middle(a).y);
  });

  it("stands the steps one step leads to apart, and that step level with their middle", () => {
    const drawing = across([
      ["A", "B"],
      ["A", "C"],
    ]);
    const [a, b, c] = [step(drawing, "A"), step(drawing, "B"), step(drawing, "C")];
    expect(b.x).toBe(c.x);
    expect(c.y).toBeGreaterThanOrEqual(b.y + b.h + 12);
    expect(middle(a).y).toBe((middle(b).y + middle(c).y) / 2);
    // A line that turns is a curve.
    expect(line(drawing, 0)?.d).toContain("C");
  });

  it("orders the steps of a layer so that lines do not cross where they need not", () => {
    // As written, A to Y and B to X would cross.
    const drawing = layout(
      {
        ...flow([
          ["A", "Y"],
          ["B", "X"],
        ]),
        steps: ["A", "B", "X", "Y"].map((id) => ({ id, text: id, shape: "box" })),
      },
      SIZES,
      "right",
    );
    expect(drawing.crossings).toBe(0);
    expect(step(drawing, "A").y).toBeLessThan(step(drawing, "B").y);
    expect(step(drawing, "Y").y).toBeLessThan(step(drawing, "X").y);
  });

  it("draws a line that closes a loop from the later step back, with its arrow at its start", () => {
    const drawing = across([
      ["A", "B"],
      ["B", "A", "again"],
    ]);
    expect(step(drawing, "B").x).toBeGreaterThan(step(drawing, "A").x);
    expect(line(drawing, 0)?.back).toBe(false);
    const back = line(drawing, 1);
    expect(back?.back).toBe(true);
    // It starts at the step it arrives at, past its arrow's head.
    expect(back?.d.startsWith("M167 ")).toBe(true);
    expect(back?.said).not.toBeNull();
  });

  it("draws no line for a step that leads back to itself: the step says it", () => {
    const drawing = across([
      ["A", "A", "until it is approved"],
      ["A", "B"],
    ]);
    expect(drawing.lines.map((l) => l.line)).toEqual([1]);
    expect(drawing.steps.size).toBe(2);
  });

  it("takes a line that passes a step beside it, not through it", () => {
    const drawing = across([
      ["A", "B"],
      ["B", "C"],
      ["A", "C"],
    ]);
    const b = step(drawing, "B");
    // The long line runs straight across the layer of B: both ends of that run are at one height.
    const run = /L([\d.]+) ([\d.]+)/.exec(line(drawing, 2)?.d ?? "");
    const height = Number(run?.[2]);
    expect(run).not.toBeNull();
    expect(height < b.y || height > b.y + b.h).toBe(true);
  });

  it("brings together the parts of a flow that nothing joins", () => {
    const drawing = layout(
      flow(
        [
          ["A", "B"],
          ["C", "D"],
        ],
        "right",
        ["E"],
      ),
      SIZES,
      "right",
    );
    const [a, c, e] = [step(drawing, "A"), step(drawing, "C"), step(drawing, "E")];
    expect(c.y - (a.y + a.h)).toBeLessThanOrEqual(22);
    expect(e.y - (c.y + c.h)).toBeLessThanOrEqual(22);
    expect(drawing.height).toBeLessThanOrEqual(3 * 40 + 2 * 22);
  });

  it("does not bring a part up onto one that is placed after it", () => {
    const wide: Readonly<Record<string, number>> = { s2: 187, s5: 120, s8: 233 };
    const drawing = layout(
      flow(
        [
          ["s0", "s2"],
          ["s1", "s1"],
          ["s3", "s8"],
          ["s5", "s3"],
        ],
        "down",
        Array.from({ length: 9 }, (_, at) => `s${at}`),
      ),
      { step: (id) => ({ w: wide[id] ?? 40, h: 20 }), said: () => ({ w: 40, h: 20 }) },
      "down",
    );
    const all = boxes(drawing);
    for (const [at, box] of all.entries()) {
      for (const other of all.slice(at + 1)) expect(overlap(box, other)).toBe(false);
    }
  });

  it("down the page, the lines of a step leave it side by side", () => {
    const drawing = down([
      ["A", "B"],
      ["A", "C"],
    ]);
    const starts = [0, 1].map((at) => Number(/^M([\d.]+) /.exec(line(drawing, at)?.d ?? "")?.[1]));
    const [left = 0, right = 0] = starts.sort((p, q) => p - q);
    expect(right - left).toBeGreaterThan(0);
    expect(right - left).toBeLessThanOrEqual(26);
  });

  it("draws nothing for a line to a step the flow does not have, and a flow of no steps", () => {
    const stray = {
      ...flow([["A", "B"]]),
      lines: [{ from: "A", to: "Z", text: "", dotted: false }],
    };
    expect(layout(stray, SIZES, "right").lines).toEqual([]);
    expect(layout(flow([]), SIZES, "right")).toMatchObject({ width: 0, height: 0, lines: [] });
  });

  it("never puts a step or a line's text on another, and keeps them all inside the drawing", () => {
    const sizes = fc.record({
      w: fc.integer({ min: 40, max: 280 }),
      h: fc.integer({ min: 20, max: 140 }),
    });
    const written = fc.integer({ min: 1, max: 9 }).chain((count) => {
      const at = fc.nat({ max: count - 1 });
      return fc.record({
        count: fc.constant(count),
        lines: fc.array(fc.tuple(at, at, fc.boolean()), { maxLength: 14 }),
        step: fc.array(sizes, { minLength: count, maxLength: count }),
        said: fc.array(sizes, { minLength: 14, maxLength: 14 }),
        right: fc.boolean(),
      });
    });
    fc.assert(
      fc.property(written, ({ count, lines, step: stepSizes, said, right }) => {
        const ids = Array.from({ length: count }, (_, at) => `s${at}`);
        const diagram = flow(
          lines.map(([from, to, says]): Written => [`s${from}`, `s${to}`, says ? "text" : ""]),
          right ? "right" : "down",
          ids,
        );
        const measured: Sizes = {
          step: (id) => stepSizes[ids.indexOf(id)] ?? { w: 100, h: 30 },
          said: (at) => said[at] ?? { w: 50, h: 16 },
        };
        const drawing = layout(diagram, measured, diagram.direction);
        const all = boxes(drawing);
        expect(drawing.steps.size).toBe(count);
        for (const [at, box] of all.entries()) {
          expect(box.x).toBeGreaterThanOrEqual(-0.01);
          expect(box.y).toBeGreaterThanOrEqual(-0.01);
          expect(box.x + box.w).toBeLessThanOrEqual(drawing.width + 0.01);
          expect(box.y + box.h).toBeLessThanOrEqual(drawing.height + 0.01);
          for (const other of all.slice(at + 1)) expect(overlap(box, other)).toBe(false);
        }
        // Every line that joins two steps is drawn once, and says what it said.
        const joining = diagram.lines.flatMap((l, at) => (l.from === l.to ? [] : [at]));
        expect(drawing.lines.map((l) => l.line)).toEqual(joining);
        for (const l of drawing.lines) {
          expect(l.said === null).toBe(diagram.lines[l.line]?.text === "");
          expect(l.d).toMatch(/^M[-\d.]+ [-\d.]+([LC][-\d. ]+)+$/);
        }
        expect(layout(diagram, measured, diagram.direction)).toEqual(drawing);
      }),
    );
  });
});

describe("a flow, fitted to the page (ADR-0074)", () => {
  // The browser's part: a step is as wide as asked and 40 high; a line's text 60 by 18.
  const measuring = () => {
    const asked: [number, number][] = [];
    const measure = (stepWidth: number, saidWidth: number): Sizes => {
      asked.push([stepWidth, saidWidth]);
      return { step: () => ({ w: stepWidth, h: 40 }), said: () => ({ w: 60, h: 18 }) };
    };
    return { asked, measure };
  };
  const chain = flow([
    ["A", "B"],
    ["B", "C"],
  ]);

  it("draws it across with the widest steps when there is room", () => {
    const { asked, measure } = measuring();
    const drawing = drawn(chain, 800, measure);
    expect(drawing.direction).toBe("right");
    expect(step(drawing, "A").w).toBe(212);
    expect(asked).toEqual([[212, 108]]);
  });

  it("narrows the steps until it fits", () => {
    const { asked, measure } = measuring();
    const drawing = drawn(chain, 600, measure);
    expect(drawing.direction).toBe("right");
    expect(drawing.width).toBeLessThanOrEqual(600);
    expect(step(drawing, "A").w).toBe(asked.at(-1)?.[0] ?? 0);
    expect(asked.length).toBeGreaterThan(1);
  });

  it("draws it down the page where it does not fit across", () => {
    const { asked, measure } = measuring();
    const drawing = drawn(chain, 400, measure);
    expect(drawing.direction).toBe("down");
    expect(drawing.width).toBe(208);
    // What the page measured last is what is drawn.
    expect(asked.at(-1)).toEqual([208, 150]);
  });

  it("draws down a flow its authors drew down, even where it would fit across", () => {
    const { measure } = measuring();
    expect(drawn({ ...chain, direction: "down" }, 2000, measure).direction).toBe("down");
  });

  it("draws the narrowest it can where nothing fits: the figure scrolls", () => {
    const { asked, measure } = measuring();
    const drawing = drawn(chain, 100, measure);
    expect(drawing).toMatchObject({ direction: "down", width: 148 });
    expect(asked.at(-1)).toEqual([148, 118]);
  });
});
