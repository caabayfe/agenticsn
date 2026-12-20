import type { SheetReader, SheetSpan, WrittenBlock } from "@snagentic/core";

// Reads a sheet's Markdown with the runtime's own parser (ADR-0073). Its callbacks hand back
// strings, so each one returns the places of the nodes it made, and its parent finds them there.

type Cell = readonly SheetSpan[];
type Node =
  | { readonly span: SheetSpan }
  | { readonly block: WrittenBlock }
  | { readonly cell: Cell }
  | { readonly row: readonly Cell[] }
  | { readonly rows: readonly (readonly Cell[])[]; readonly head: boolean };

type Callbacks = Bun.markdown.RenderCallbacks;

// A node's place, or a line end: the parser writes one between the lines of a paragraph.
const PLACE = /<(\d+)>|\n/g;
const SPACE: SheetSpan = { text: " ", strong: false, emphasis: false, code: false, href: null };
const plain = (text: string): SheetSpan => ({ ...SPACE, text });

// The nodes of one sheet. Text never goes through the parser's strings, only places do, so
// nothing a sheet says can be read as a place.
class Nodes {
  private readonly made: Node[] = [];

  put(...nodes: readonly Node[]): string {
    return nodes.map((node) => `<${this.made.push(node) - 1}>`).join("");
  }

  of(children: string): Node[] {
    const found: Node[] = [];
    for (const match of children.matchAll(PLACE)) {
      const node = match[1] === undefined ? { span: SPACE } : this.made[Number(match[1])];
      if (node !== undefined) found.push(node);
    }
    return found;
  }
}

const spansIn = (nodes: readonly Node[]): SheetSpan[] =>
  nodes.flatMap((node) => ("span" in node ? [node.span] : []));
const blocksIn = (nodes: readonly Node[]): WrittenBlock[] =>
  nodes.flatMap((node) => ("block" in node ? [node.block] : []));

const alike = (a: SheetSpan, b: SheetSpan): boolean =>
  a.strong === b.strong && a.emphasis === b.emphasis && a.code === b.code && a.href === b.href;

// Neighbours of one style are one span.
function joined(spans: readonly SheetSpan[]): SheetSpan[] {
  const runs: SheetSpan[] = [];
  for (const span of spans) {
    const last = runs.at(-1);
    if (last !== undefined && alike(last, span)) {
      runs[runs.length - 1] = { ...last, text: last.text + span.text };
    } else {
      runs.push(span);
    }
  }
  return runs;
}

const textOf = (nodes: Nodes, children: string): SheetSpan[] => joined(spansIn(nodes.of(children)));
const written = (nodes: Nodes, children: string): string =>
  spansIn(nodes.of(children))
    .map((span) => span.text)
    .join("");

const restyled = (nodes: Nodes, children: string, change: (span: SheetSpan) => SheetSpan) =>
  nodes.put(...spansIn(nodes.of(children)).map((span) => ({ span: change(span) })));

// A page follows a link only to the web: a path in the pack leads nowhere from a browser.
const followed = (href: string): string | null => (/^https?:\/\//i.test(href) ? href : null);

const inline = (nodes: Nodes): Callbacks => ({
  text: (text) => nodes.put({ span: plain(text) }),
  strong: (children) => restyled(nodes, children, (span) => ({ ...span, strong: true })),
  emphasis: (children) => restyled(nodes, children, (span) => ({ ...span, emphasis: true })),
  codespan: (children) => restyled(nodes, children, (span) => ({ ...span, code: true })),
  link: (children, meta) =>
    restyled(nodes, children, (span) => ({ ...span, href: followed(meta.href) })),
  // An image is its alternative text, and struck text is text.
  image: (children) => children,
  strikethrough: (children) => children,
});

function item(nodes: Nodes, children: string, meta: { depth: number; ordered: boolean }): string {
  const inside = nodes.of(children);
  const own = spansIn(inside);
  const [first, ...rest] = blocksIn(inside);
  // A loose item holds paragraphs: the first one is the item's own text.
  const lead = own.length === 0 && first?.kind === "paragraph" ? first : null;
  const spans = lead === null ? joined(own) : lead.spans;
  const after = lead === null ? blocksIn(inside) : rest;
  return nodes.put(
    { block: { kind: "item", depth: meta.depth, ordered: meta.ordered, spans } },
    ...after.map((block) => ({ block })),
  );
}

// Markup is shown as the text it is. A comment is its author's note to authors: left out.
function markup(nodes: Nodes, children: string): string {
  const text = written(nodes, children).trim();
  return text === "" || text.startsWith("<!--")
    ? ""
    : nodes.put({ block: { kind: "paragraph", quoted: false, spans: [plain(text)] } });
}

const blockLevel = (nodes: Nodes): Callbacks => ({
  heading: (children, meta) =>
    nodes.put({ block: { kind: "heading", level: meta.level, spans: textOf(nodes, children) } }),
  paragraph: (children) =>
    nodes.put({ block: { kind: "paragraph", quoted: false, spans: textOf(nodes, children) } }),
  blockquote: (children) =>
    nodes.put(
      ...blocksIn(nodes.of(children)).map((block) => ({
        block: block.kind === "paragraph" ? { ...block, quoted: true } : block,
      })),
    ),
  list: (children) => children,
  listItem: (children, meta) => item(nodes, children, meta),
  code: (children, meta) =>
    nodes.put({
      block: {
        kind: "code",
        language: meta?.language ?? "",
        text: written(nodes, children).replace(/\n$/, ""),
      },
    }),
  html: (children) => markup(nodes, children),
  hr: () => "",
});

function tables(nodes: Nodes): Callbacks {
  const cell = (children: string) => nodes.put({ cell: textOf(nodes, children) });
  const rowsIn = (children: string) =>
    nodes.of(children).flatMap((node) => ("row" in node ? [node.row] : []));
  return {
    th: cell,
    td: cell,
    tr: (children) =>
      nodes.put({ row: nodes.of(children).flatMap((node) => ("cell" in node ? [node.cell] : [])) }),
    thead: (children) => nodes.put({ rows: rowsIn(children), head: true }),
    tbody: (children) => nodes.put({ rows: rowsIn(children), head: false }),
    table: (children) => {
      const parts = nodes.of(children).flatMap((node) => ("rows" in node ? [node] : []));
      const head = parts.find((part) => part.head)?.rows[0] ?? [];
      const rows = parts.filter((part) => !part.head).flatMap((part) => part.rows);
      return nodes.put({ block: { kind: "table", head, rows } });
    },
  };
}

export class MarkdownSheetReader implements SheetReader {
  blocks(markdown: string): WrittenBlock[] {
    const nodes = new Nodes();
    const callbacks = { ...inline(nodes), ...blockLevel(nodes), ...tables(nodes) };
    return blocksIn(nodes.of(Bun.markdown.render(markdown, callbacks)));
  }
}
