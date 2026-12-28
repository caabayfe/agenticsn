// A sheet's flow (ADR-0074): the flowchart its authors write in Mermaid, read as steps and
// lines, so that an interface draws it without reading Mermaid itself.
//
// It reads what a flowchart of steps and lines says, and nothing else of Mermaid: a diagram
// that says more (a subgraph, a style, another kind of diagram) is not read at all, and stays
// the text its authors wrote. Half a diagram would say something its authors did not.

export interface DiagramStep {
  readonly id: string;
  readonly text: string;
  // A plain step, a question (Mermaid's `{}`), or a rounded one (`()`, `([])`, `(())`).
  readonly shape: "box" | "question" | "round";
}

export interface DiagramLine {
  readonly from: string;
  // The same step as `from` where a step leads back to itself.
  readonly to: string;
  // What the line says: the condition it is taken on. Empty where it says nothing.
  readonly text: string;
  readonly dotted: boolean;
}

export interface SheetDiagram {
  // The way its authors drew it: across the page or down it. An interface may turn it to fit.
  readonly direction: "right" | "down";
  // In the order they are first written.
  readonly steps: readonly DiagramStep[];
  readonly lines: readonly DiagramLine[];
}

// A flow beyond these is not one a person reads on a page: it stays text.
export const DIAGRAM_LIMITS = { steps: 60, lines: 120 } as const;

type Shape = DiagramStep["shape"];
type Link = Pick<DiagramLine, "text" | "dotted">;
// What was read, and where the reading goes on.
interface Read<T> {
  readonly value: T;
  readonly next: number;
}
// A step as one mention writes it: with no text where only its id stands.
interface Mention {
  readonly id: string;
  readonly text: string | null;
  readonly shape: Shape;
}

const HEADER = /^(?:flowchart|graph)\s+(LR|RL|TD|TB|BT)\s*;?$/;
const COMMENT = /^%%/;
const NAME = /\s*([A-Za-z0-9_]+)/y;
// The longer marks first: `([` before `(`.
const SHAPES: readonly (readonly [RegExp, Shape])[] = [
  [/\(\[(.*?)\]\)/y, "round"],
  [/\(\((.*?)\)\)/y, "round"],
  [/\[(.*?)\]/y, "box"],
  [/\{(.*?)\}/y, "question"],
  [/\((.*?)\)/y, "round"],
];
// A text that opens like this is another of Mermaid's shapes (`[[ ]]`, `[( )]`, `[/ /]`, `{{ }}`).
const OTHER_SHAPE = /^[[({/\\]/;
const AND = /\s*&/y;
const SAID = /\s*--\s+(.+?)\s+-->\s*/y;
const SAID_DOTTED = /\s*-\.\s+(.+?)\s+\.->\s*/y;
const ARROW = /\s*(-->|-\.->|==>)\s*(?:\|([^|]*)\|)?\s*/y;
const END = /\s*;?\s*$/y;

const at = (pattern: RegExp, source: string, from: number): RegExpExecArray | null => {
  pattern.lastIndex = from;
  return pattern.exec(source);
};

// A step's text as text: Mermaid's quotes and line breaks are its marks, not its words.
const worded = (written: string): string =>
  written
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

function shapeAt(source: string, from: number): Read<Pick<Mention, "text" | "shape">> | null {
  for (const [pattern, shape] of SHAPES) {
    const found = at(pattern, source, from);
    if (found === null) continue;
    const written = found[1] ?? "";
    if (OTHER_SHAPE.test(written.trim())) return null;
    return { value: { text: worded(written), shape }, next: from + found[0].length };
  }
  return { value: { text: null, shape: "box" }, next: from };
}

function mentionAt(source: string, from: number): Read<Mention> | null {
  const name = at(NAME, source, from);
  const id = name?.[1];
  if (name === null || id === undefined) return null;
  const shaped = shapeAt(source, from + name[0].length);
  return shaped === null ? null : { value: { id, ...shaped.value }, next: shaped.next };
}

// One step, or several joined by `&`.
function groupAt(source: string, from: number): Read<readonly Mention[]> | null {
  const group: Mention[] = [];
  let next = from;
  for (;;) {
    const mention = mentionAt(source, next);
    if (mention === null) return null;
    group.push(mention.value);
    const and = at(AND, source, mention.next);
    if (and === null) return { value: group, next: mention.next };
    next = mention.next + and[0].length;
  }
}

function linkAt(source: string, from: number): Read<Link> | null {
  for (const [pattern, dotted] of [
    [SAID, false],
    [SAID_DOTTED, true],
  ] as const) {
    const said = at(pattern, source, from);
    if (said !== null) {
      return { value: { text: worded(said[1] ?? ""), dotted }, next: from + said[0].length };
    }
  }
  const arrow = at(ARROW, source, from);
  if (arrow === null) return null;
  const link = { text: worded(arrow[2] ?? ""), dotted: arrow[1] === "-.->" };
  return { value: link, next: from + arrow[0].length };
}

// What a diagram holds while it is read.
interface Reading {
  readonly steps: Map<string, DiagramStep>;
  readonly lines: DiagramLine[];
}

// A step is named by its id until a mention gives it a text; the last text given stands.
function note(reading: Reading, mention: Mention): void {
  const known = reading.steps.get(mention.id);
  if (mention.text !== null && mention.text !== "") {
    reading.steps.set(mention.id, { id: mention.id, text: mention.text, shape: mention.shape });
  } else if (known === undefined) {
    reading.steps.set(mention.id, { id: mention.id, text: mention.id, shape: mention.shape });
  }
}

// A line from each step of one group to each step of the next.
function join(
  reading: Reading,
  from: readonly Mention[],
  to: readonly Mention[],
  link: Link,
): void {
  for (const a of from) {
    for (const b of to) reading.lines.push({ from: a.id, to: b.id, ...link });
  }
}

// One line of the diagram: steps, and the lines from each to the next. False where it says
// anything else.
function statement(reading: Reading, source: string): boolean {
  let from: readonly Mention[] = [];
  let link: Link | null = null;
  let next = 0;
  for (;;) {
    const group = groupAt(source, next);
    if (group === null) return false;
    for (const mention of group.value) note(reading, mention);
    if (link !== null) join(reading, from, group.value, link);
    const following = linkAt(source, group.next);
    if (following === null) return at(END, source, group.next) !== null;
    from = group.value;
    link = following.value;
    next = following.next;
  }
}

const within = (reading: Reading): boolean =>
  reading.steps.size > 0 &&
  reading.steps.size <= DIAGRAM_LIMITS.steps &&
  reading.lines.length <= DIAGRAM_LIMITS.lines;

// The flow a Mermaid text draws, or null where it is not a flowchart of steps and lines.
export function diagramOf(source: string): SheetDiagram | null {
  const written = source
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !COMMENT.test(line));
  const [header, ...statements] = written;
  const way = HEADER.exec(header ?? "")?.[1];
  if (way === undefined) return null;
  const reading: Reading = { steps: new Map(), lines: [] };
  if (!statements.every((line) => statement(reading, line)) || !within(reading)) return null;
  return {
    direction: way === "LR" || way === "RL" ? "right" : "down",
    steps: [...reading.steps.values()],
    lines: reading.lines,
  };
}
