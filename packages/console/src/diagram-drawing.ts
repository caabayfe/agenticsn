// A flow as the page draws it (ADR-0074): where each step and each line's text stands, and the
// path of each line. The page measures the steps as the browser sets them and puts them where
// this says. It is geometry only: what the flow says is the use case's output.
import type { Diagram } from "./api";
import { type Item, type Link, layersOf, type Sizes } from "./diagram-layers";
import { placeAcross } from "./diagram-place";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DrawnLine {
  // Its place among the diagram's lines.
  readonly line: number;
  // Its path, in SVG's words.
  readonly d: string;
  // It closes a loop: its arrow is at its start.
  readonly back: boolean;
  readonly said: Rect | null;
}

export interface Drawing {
  readonly direction: Diagram["direction"];
  readonly width: number;
  readonly height: number;
  readonly steps: ReadonlyMap<string, Rect>;
  readonly lines: readonly DrawnLine[];
  // The lines that cross.
  readonly crossings: number;
}

// Measures the flow's steps set at one width, and its lines' texts at most at another.
export type Measure = (stepWidth: number, saidWidth: number) => Sizes;

interface Point {
  // Along the flow, and across it.
  readonly a: number;
  readonly c: number;
}
// Where each layer starts along the flow, and how thick it is.
interface Frame {
  readonly start: readonly number[];
  readonly thick: readonly number[];
}
interface Ports {
  readonly out: ReadonlyMap<number, number>;
  readonly in: ReadonlyMap<number, number>;
}

// The room an arrow's head takes at the end of its line.
const HEAD = 7;
// A layer that holds only lanes still takes the room of a bend.
const BEND = { right: 14, down: 10 } as const;
// A layer between steps no deeper than this is all bend: a line has no straight run across it.
const SHALLOW = 14;
const GAP = { right: 18, down: 22 } as const;
// Down the page, the lines of one step are at most this far apart, and keep off its corners.
const PORT = { apart: 26, corners: 56 } as const;
// The widths a step is tried at, across the page and down it.
const ACROSS_WIDTHS = [212, 188, 168, 150, 136] as const;
const DOWN_WIDTHS = [208, 184, 164, 148] as const;

const tenth = (value: number): number => Math.round(value * 10) / 10;

function frameOf(layers: readonly (readonly Item[])[], right: boolean): Frame {
  const bend = right ? BEND.right : BEND.down;
  const thick = layers.map((layer, rank) =>
    layer.reduce((most, it) => Math.max(most, it.along), rank % 2 === 1 ? bend : 0),
  );
  const start: number[] = [];
  let at = 0;
  for (const depth of thick) {
    start.push(at);
    at += depth + (right ? GAP.right : GAP.down);
  }
  return { start, thick };
}

const startOf = (frame: Frame, it: Item): number => frame.start[it.rank] ?? 0;
const thickOf = (frame: Frame, it: Item): number => frame.thick[it.rank] ?? 0;

// A step stands at the start of its layer; what a line says, in the middle of its own.
function rectOf(it: Item, frame: Frame, right: boolean): Rect {
  const inset = it.kind === "step" ? 0 : (thickOf(frame, it) - it.along) / 2;
  const a = tenth(startOf(frame, it) + inset);
  const c = tenth(it.c - it.across / 2);
  return right ? { x: a, y: c, ...it.size } : { x: c, y: a, ...it.size };
}

// How far from a step's middle each of its lines leaves or arrives. Across the page they share
// one point; down it they stand side by side, in the order of where they go.
function spread(links: readonly Link[], far: (link: Link) => Item | undefined, room: number) {
  const sorted = [...links].sort((p, q) => (far(p)?.c ?? 0) - (far(q)?.c ?? 0));
  const apart =
    sorted.length < 2
      ? 0
      : Math.min(PORT.apart, Math.max(0, room - PORT.corners) / (sorted.length - 1));
  return sorted.map((link, at): [number, number] => [
    link.line,
    (at - (sorted.length - 1) / 2) * apart,
  ]);
}

function portsOf(links: readonly Link[], steps: Iterable<Item>, right: boolean): Ports {
  const out = new Map<number, number>();
  const into = new Map<number, number>();
  if (right) return { out, in: into };
  for (const step of steps) {
    const leaving = links.filter((link) => link.chain[0] === step);
    const arriving = links.filter((link) => link.chain.at(-1) === step);
    for (const [line, by] of spread(leaving, (link) => link.chain[1], step.across))
      out.set(line, by);
    for (const [line, by] of spread(arriving, (link) => link.chain.at(-2), step.across)) {
      into.set(line, by);
    }
  }
  return { out, in: into };
}

// The points a line goes through: out of its first step, straight across every layer that has
// depth, into its last step. The bends fall in the gaps between layers.
function pointsOf(link: Link, frame: Frame, ports: Ports): Point[] {
  const from = link.chain[0];
  const to = link.chain.at(-1);
  if (from === undefined || to === undefined) return [];
  const points: Point[] = [
    { a: startOf(frame, from) + from.along, c: from.c + (ports.out.get(link.line) ?? 0) },
  ];
  for (const it of link.chain.slice(1, -1)) {
    if (thickOf(frame, it) <= SHALLOW && it.rank % 2 === 1) continue;
    points.push({ a: startOf(frame, it), c: it.c });
    points.push({ a: startOf(frame, it) + thickOf(frame, it), c: it.c });
  }
  points.push({ a: startOf(frame, to), c: to.c + (ports.in.get(link.line) ?? 0) });
  return points;
}

// A straight stretch where two points are level, a curve where they are not.
function pathOf(points: readonly Point[], right: boolean, back: boolean): string {
  const at = (a: number, c: number): string =>
    right ? `${tenth(a)} ${tenth(c)}` : `${tenth(c)} ${tenth(a)}`;
  const headed = points.map((point, index) => {
    const head = back ? index === 0 : index === points.length - 1;
    return head ? { a: point.a + (back ? HEAD : -HEAD), c: point.c } : point;
  });
  return headed
    .map((point, index) => {
      const before = headed[index - 1];
      if (before === undefined) return `M${at(point.a, point.c)}`;
      if (Math.abs(before.c - point.c) < 0.5) return `L${at(point.a, point.c)}`;
      const middle = (before.a + point.a) / 2;
      return `C${at(middle, before.c)} ${at(middle, point.c)} ${at(point.a, point.c)}`;
    })
    .join("");
}

// The flow in one direction, with its steps and texts at the sizes given.
export function layout(diagram: Diagram, sizes: Sizes, direction: Diagram["direction"]): Drawing {
  const right = direction === "right";
  const { layers, links, steps, crossings } = layersOf(diagram, sizes, right);
  placeAcross(layers, right);
  const frame = frameOf(layers, right);
  const ports = portsOf(links, steps.values(), right);
  const long = (frame.start.at(-1) ?? 0) + (frame.thick.at(-1) ?? 0);
  const wide = layers.flat().reduce((most, it) => Math.max(most, it.c + it.across / 2), 0);
  return {
    direction,
    width: Math.ceil(right ? long : wide),
    height: Math.ceil(right ? wide : long),
    steps: new Map([...steps].map(([id, it]) => [id, rectOf(it, frame, right)])),
    lines: links.map((link) => {
      const said = link.chain.find((it) => it.kind === "said");
      return {
        line: link.line,
        d: pathOf(pointsOf(link, frame, ports), right, link.back),
        back: link.back,
        said: said === undefined ? null : rectOf(said, frame, right),
      };
    }),
    crossings,
  };
}

// The flow as it fits the room the page has: across it, with narrower steps while it does not
// fit; then down it. Where nothing fits, the narrowest: the page lets its figure scroll. The
// drawing given is the one measured last.
export function drawn(diagram: Diagram, available: number, measure: Measure): Drawing {
  if (diagram.direction === "right") {
    for (const width of ACROSS_WIDTHS) {
      const tried = layout(diagram, measure(width, width < 160 ? 92 : 108), "right");
      if (tried.width <= available) return tried;
    }
  }
  const [widest, ...narrower] = DOWN_WIDTHS;
  const down = (width: number): Drawing =>
    layout(diagram, measure(width, Math.min(150, width - 30)), "down");
  let tried = down(widest);
  for (const width of narrower) {
    if (tried.width <= available) break;
    tried = down(width);
  }
  return tried;
}
