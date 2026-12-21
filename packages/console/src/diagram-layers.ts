// A flow's steps in layers (ADR-0074): each step after the ones that lead to it, and what a
// line says, or the lane a line passes in, on a layer of its own between them. This is
// geometry: which steps and lines there are is what the use case said.
import type { Diagram } from "./api";

export interface Size {
  readonly w: number;
  readonly h: number;
}

// What the page measured: a step by its id, what a line says by the line's place in the diagram.
export interface Sizes {
  readonly step: (id: string) => Size;
  readonly said: (line: number) => Size;
}

// What stands in a layer: a step, what a line says, or the room a passing line takes.
export interface Item {
  readonly kind: "step" | "said" | "lane";
  readonly rank: number;
  readonly size: Size;
  // Its extent along the flow, and across it.
  readonly along: number;
  readonly across: number;
  readonly prev: Item[];
  readonly next: Item[];
  // Its place in its layer, and its centre across the flow.
  o: number;
  c: number;
}

// A line as it is laid out: from the earlier step to the later, through each layer between.
export interface Link {
  // Its place among the diagram's lines.
  readonly line: number;
  // It closes a loop: laid out the other way round, and drawn with its arrow at its start.
  readonly back: boolean;
  readonly chain: readonly Item[];
}

export interface Layers {
  readonly layers: readonly (readonly Item[])[];
  readonly links: readonly Link[];
  readonly steps: ReadonlyMap<string, Item>;
  // The lines that still cross.
  readonly crossings: number;
}

// A line that joins two steps, as written.
interface Joined {
  readonly line: number;
  readonly from: string;
  readonly to: string;
  readonly said: boolean;
}
// The same as it is laid out: from the earlier step to the later.
interface Arc extends Joined {
  readonly back: boolean;
}

const LANE = 6;
const SWEEPS = 12;

export const mean = (values: readonly number[]): number | null =>
  values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0) / values.length;

// The lines that close a loop: those that lead back to a step still being followed.
function closing(ids: readonly string[], arcs: readonly Joined[]): Set<number> {
  const out = new Map<string, Joined[]>(ids.map((id) => [id, []]));
  for (const arc of arcs) out.get(arc.from)?.push(arc);
  const seen = new Map<string, "open" | "done">();
  const back = new Set<number>();
  const follow = (id: string): void => {
    seen.set(id, "open");
    for (const arc of out.get(id) ?? []) {
      const met = seen.get(arc.to);
      if (met === "open") back.add(arc.line);
      else if (met === undefined) follow(arc.to);
    }
    seen.set(id, "done");
  };
  for (const id of ids) if (!seen.has(id)) follow(id);
  return back;
}

// The lines that join two steps of the diagram, each from the earlier step to the later. The
// page did not check what it was given: a line to a step that is not there is left out.
function arcsOf(diagram: Diagram): Arc[] {
  const ids = diagram.steps.map((step) => step.id);
  const known = new Set(ids);
  const written = diagram.lines
    .map((line, at) => ({ line: at, from: line.from, to: line.to, said: line.text !== "" }))
    .filter((arc) => arc.from !== arc.to && known.has(arc.from) && known.has(arc.to));
  const back = closing(ids, written);
  return written.map((arc) =>
    back.has(arc.line)
      ? { ...arc, from: arc.to, to: arc.from, back: true }
      : { ...arc, back: false },
  );
}

// How far along the flow each step stands: after the longest way that leads to it.
function ranked(ids: readonly string[], arcs: readonly Arc[]): Map<string, number> {
  const rank = new Map(ids.map((id) => [id, 0]));
  const of = (id: string): number => rank.get(id) ?? 0;
  for (let pass = 0; pass <= ids.length; pass += 1) {
    let moved = false;
    for (const arc of arcs) {
      if (of(arc.to) >= of(arc.from) + 1) continue;
      rank.set(arc.to, of(arc.from) + 1);
      moved = true;
    }
    if (!moved) break;
  }
  // A step nothing leads to stands next to what it leads to, not at the far start.
  const fed = new Set(arcs.map((arc) => arc.to));
  for (const id of ids) {
    const next = arcs.filter((arc) => arc.from === id).map((arc) => of(arc.to));
    if (!fed.has(id) && next.length > 0) rank.set(id, Math.min(...next) - 1);
  }
  return rank;
}

const item = (kind: Item["kind"], rank: number, size: Size, right: boolean): Item => ({
  kind,
  rank,
  size,
  along: right ? size.w : size.h,
  across: right ? size.h : size.w,
  prev: [],
  next: [],
  o: 0,
  c: 0,
});

// A line's way from one step to another: what it says on the layer between steps nearest its
// middle, a lane on every other layer it passes.
function chained(arc: Arc, from: Item, to: Item, sizes: Sizes, right: boolean): Item[] {
  const middle = (from.rank + to.rank) / 2;
  const says = arc.said ? (middle % 2 === 1 ? middle : middle - 1) : -1;
  const lane: Size = right ? { w: 0, h: LANE } : { w: LANE, h: 0 };
  const chain = [from];
  for (let rank = from.rank + 1; rank < to.rank; rank += 1) {
    chain.push(
      rank === says
        ? item("said", rank, sizes.said(arc.line), right)
        : item("lane", rank, lane, right),
    );
  }
  chain.push(to);
  chain.forEach((next, at) => {
    const before = chain[at - 1];
    if (before === undefined) return;
    before.next.push(next);
    next.prev.push(before);
  });
  return chain;
}

function linksOf(
  arcs: readonly Arc[],
  steps: ReadonlyMap<string, Item>,
  sizes: Sizes,
  right: boolean,
): Link[] {
  return arcs.flatMap((arc) => {
    const from = steps.get(arc.from);
    const to = steps.get(arc.to);
    if (from === undefined || to === undefined) return [];
    return [{ line: arc.line, back: arc.back, chain: chained(arc, from, to, sizes, right) }];
  });
}

const place = (layers: readonly (readonly Item[])[]): void => {
  for (const layer of layers) {
    layer.forEach((it, at) => {
      it.o = at;
    });
  }
};

function crossings(layers: readonly (readonly Item[])[]): number {
  let count = 0;
  for (const layer of layers) {
    const pairs = layer.flatMap((it) =>
      it.next.map((to): readonly [number, number] => [it.o, to.o]),
    );
    pairs.forEach(([a, b], at) => {
      for (const [c, d] of pairs.slice(at + 1)) if ((a - c) * (b - d) < 0) count += 1;
    });
  }
  return count;
}

// Each item of a layer goes nearest to what it is joined to on one side.
function sweep(layers: readonly Item[][], side: "prev" | "next"): void {
  for (const layer of side === "next" ? [...layers].reverse() : layers) {
    const key = new Map(layer.map((it) => [it, mean(it[side].map((to) => to.o)) ?? it.o]));
    layer.sort((p, q) => (key.get(p) ?? 0) - (key.get(q) ?? 0) || p.o - q.o);
    place([layer]);
  }
}

// The order of each layer with the fewest crossings a few sweeps find.
function ordered(layers: readonly Item[][]): { layers: Item[][]; crossings: number } {
  place(layers);
  let best = { layers: layers.map((layer) => [...layer]), crossings: crossings(layers) };
  for (let pass = 0; pass < SWEEPS && best.crossings > 0; pass += 1) {
    sweep(layers, pass % 2 === 1 ? "next" : "prev");
    const count = crossings(layers);
    if (count < best.crossings)
      best = { layers: layers.map((layer) => [...layer]), crossings: count };
  }
  place(best.layers);
  return best;
}

// Steps stand on the even layers; what a line says, or the lane of a line that passes, on the
// layers between and on the layers of the steps it passes.
export function layersOf(diagram: Diagram, sizes: Sizes, right: boolean): Layers {
  const ids = [...new Set(diagram.steps.map((step) => step.id))];
  const arcs = arcsOf(diagram);
  const rank = ranked(ids, arcs);
  const steps = new Map(
    ids.map((id) => [id, item("step", (rank.get(id) ?? 0) * 2, sizes.step(id), right)]),
  );
  const links = linksOf(arcs, steps, sizes, right);
  const all = [...steps.values(), ...links.flatMap((link) => link.chain.slice(1, -1))];
  const count = all.reduce((most, it) => Math.max(most, it.rank + 1), 0);
  const written = Array.from({ length: count }, (_, at) => all.filter((it) => it.rank === at));
  return { ...ordered(written), links, steps };
}
