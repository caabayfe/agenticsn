// A sheet's blocks as markup (ADR-0073). A sheet's text is data: it goes through the templates
// like any other, and never becomes markup.
import type { SheetBlock, SheetSpan } from "./api";
import { html, type Markup, NOTHING } from "./html";
import { diagramView } from "./view-diagram";

type Item = Extract<SheetBlock, { kind: "item" }>;
type Table = Extract<SheetBlock, { kind: "table" }>;

// How a heading inside a section is set: under the section's title, whose level is the
// layout's to choose.
export type Under = (title: Markup) => Markup;

// The console gives a link only to the web; the page still opens no other kind.
const web = (href: string | null): href is string => href !== null && /^https?:\/\//i.test(href);

function span(run: SheetSpan): Markup {
  const code = run.code ? html`<code>${run.text}</code>` : html`${run.text}`;
  const strong = run.strong ? html`<strong>${code}</strong>` : code;
  const styled = run.emphasis ? html`<em>${strong}</em>` : strong;
  return web(run.href)
    ? html`<a href="${run.href}" target="_blank" rel="noopener noreferrer">${styled}</a>`
    : styled;
}

export const text = (spans: readonly SheetSpan[]): Markup => html`${spans.map(span)}`;

// Items come flat, each with its depth: an item holds the deeper ones that follow it.
function list(items: readonly Item[]): Markup {
  const [first] = items;
  if (first === undefined) return NOTHING;
  const groups: Item[][] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last === undefined || item.depth <= first.depth) groups.push([item]);
    else last.push(item);
  }
  const rows = groups.map(([head, ...deeper]) =>
    head === undefined ? NOTHING : html`<li>${text(head.spans)}${list(deeper)}</li>`,
  );
  return first.ordered ? html`<ol>${rows}</ol>` : html`<ul>${rows}</ul>`;
}

const table = (block: Table): Markup =>
  html`<div class="wide"><table>
    <thead><tr>${block.head.map((cell) => html`<th>${text(cell)}</th>`)}</tr></thead>
    <tbody>${block.rows.map(
      (row) => html`<tr>${row.map((cell) => html`<td>${text(cell)}</td>`)}</tr>`,
    )}</tbody>
  </table></div>`;

// A diagram that was not read as a flow (ADR-0074) is kept as its source: the page draws only
// the steps and lines it is given.
const code = (block: Extract<SheetBlock, { kind: "code" }>): Markup =>
  block.language === "mermaid"
    ? html`<details class="diagram"><summary>Diagram, as its source text</summary><pre>${block.text}</pre></details>`
    : html`<pre>${block.text}</pre>`;

// `at` is the block's place in the sheet: it names a flow, so the page finds what to draw.
function one(block: Exclude<SheetBlock, Item>, at: number, under: Under): Markup {
  if (block.kind === "heading") {
    // The page has the sheet's title already.
    return block.level === 1 ? NOTHING : under(text(block.spans));
  }
  if (block.kind === "paragraph") {
    return block.quoted
      ? html`<blockquote><p>${text(block.spans)}</p></blockquote>`
      : html`<p>${text(block.spans)}</p>`;
  }
  if (block.kind === "diagram") return diagramView(block, at);
  return block.kind === "table" ? table(block) : code(block);
}

// The blocks from one place up to another, each list rebuilt from its items.
export function blocksView(
  blocks: readonly SheetBlock[],
  from: number,
  to: number,
  under: Under,
): Markup[] {
  const parts: Markup[] = [];
  let items: Item[] = [];
  for (const [at, block] of blocks.entries()) {
    if (at < from || at >= to) continue;
    if (block.kind === "item") {
      items.push(block);
      continue;
    }
    parts.push(list(items));
    items = [];
    parts.push(one(block, at, under));
  }
  return [...parts, list(items)];
}
