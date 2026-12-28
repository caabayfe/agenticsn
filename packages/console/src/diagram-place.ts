// Where each item of a flow's layers stands across the flow (ADR-0074): as near as it can be
// to what it is joined to, without touching its neighbours.
import { type Item, mean } from "./diagram-layers";

const PASSES = 10;
// The room between two parts of a flow that nothing joins.
const APART = 22;

const centres = (items: readonly Item[]): number[] => items.map((it) => it.c);
const top = (items: readonly Item[]): number =>
  items.reduce((least, it) => Math.min(least, it.c - it.across / 2), Number.POSITIVE_INFINITY);

// The room between two neighbours of a layer.
function room(a: Item, b: Item, right: boolean): number {
  if (a.kind === "lane" && b.kind === "lane") return 8;
  if (a.kind === "step" && b.kind === "step") return right ? 12 : 16;
  return 10;
}

// Each item's centre when its layer is packed from nothing.
function packed(layer: readonly Item[], right: boolean): number[] {
  const at: number[] = [];
  let before: Item | undefined;
  let centre = 0;
  for (const it of layer) {
    if (before !== undefined) centre += (before.across + it.across) / 2 + room(before, it, right);
    at.push(centre);
    before = it;
  }
  return at;
}

interface Block {
  sum: number;
  count: number;
}

// Moves each item of a layer to where it wants to be, or as near as its neighbours leave it:
// neighbours that want to cross share the middle of what they want.
function settle(layer: readonly Item[], right: boolean, want: (it: Item) => number | null): void {
  const off = packed(layer, right);
  const blocks: Block[] = [];
  layer.forEach((it, at) => {
    blocks.push({ sum: (want(it) ?? it.c) - (off[at] ?? 0), count: 1 });
    for (;;) {
      const [before, last] = [blocks.at(-2), blocks.at(-1)];
      if (before === undefined || last === undefined) break;
      if (before.sum / before.count <= last.sum / last.count) break;
      blocks.pop();
      before.sum += last.sum;
      before.count += last.count;
    }
  });
  const moved = blocks.flatMap((block) => Array<number>(block.count).fill(block.sum / block.count));
  layer.forEach((it, at) => {
    it.c = (moved[at] ?? 0) + (off[at] ?? 0);
  });
}

// What stands on a line lines up with the end that has that line to itself, so the stretch
// into that step is straight and the bend falls where the lines part.
function lone(it: Item): number | null {
  const [next] = it.next;
  const [prev] = it.prev;
  if (it.kind === "step" || next === undefined || prev === undefined) return null;
  if (next.kind === "step" && next.prev.length === 1) return next.c;
  return prev.kind === "step" && prev.next.length === 1 ? prev.c : null;
}

// The parts of a flow: the items a line joins, directly or through others.
function parts(all: readonly Item[]): Item[][] {
  const part = new Map<Item, number>();
  let count = 0;
  for (const first of all) {
    if (part.has(first)) continue;
    const waiting = [first];
    for (let it = waiting.pop(); it !== undefined; it = waiting.pop()) {
      if (part.has(it)) continue;
      part.set(it, count);
      waiting.push(...it.prev, ...it.next);
    }
    count += 1;
  }
  return Array.from({ length: count }, (_, at) => all.filter((it) => part.get(it) === at));
}

// How far a part can move up before it meets another: one placed, or one still to be placed that
// has an item above it.
function slack(mine: readonly Item[], others: readonly Item[], placed: readonly Item[]): number {
  let least = Number.POSITIVE_INFINITY;
  for (const it of mine) {
    for (const other of others) {
      if (other.rank !== it.rank || other.c >= it.c) continue;
      least = Math.min(least, it.c - it.across / 2 - (other.c + other.across / 2) - APART);
    }
  }
  if (least !== Number.POSITIVE_INFINITY) return least;
  return placed.length === 0 ? 0 : top(mine) - top(placed);
}

// No line holds apart the parts nothing joins: each is brought up to the ones before it.
function gathered(all: readonly Item[]): void {
  const placed: Item[] = [];
  for (const mine of parts(all).sort((p, q) => top(p) - top(q))) {
    const others = all.filter((it) => !mine.includes(it));
    const up = slack(mine, others, placed);
    if (up > 0) for (const it of mine) it.c -= up;
    placed.push(...mine);
  }
  const least = top(all);
  if (least !== Number.POSITIVE_INFINITY) for (const it of all) it.c -= least;
}

export function placeAcross(layers: readonly (readonly Item[])[], right: boolean): void {
  for (const layer of layers) {
    const at = packed(layer, right);
    layer.forEach((it, o) => {
      it.c = at[o] ?? 0;
    });
  }
  const backwards = [...layers].reverse();
  const joined = (it: Item): number | null => mean(centres([...it.prev, ...it.next]));
  for (let pass = 0; pass < PASSES; pass += 1) {
    for (const layer of layers) settle(layer, right, (it) => mean(centres(it.prev)));
    for (const layer of backwards) settle(layer, right, (it) => mean(centres(it.next)));
  }
  for (let pass = 0; pass < 3; pass += 1) for (const layer of layers) settle(layer, right, joined);
  for (let pass = 0; pass < 2; pass += 1) {
    layers.forEach((layer, rank) => {
      if (rank % 2 === 1) settle(layer, right, (it) => lone(it) ?? joined(it));
    });
  }
  gathered(layers.flat());
}
