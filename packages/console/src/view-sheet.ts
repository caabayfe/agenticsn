// A pack's or a module's sheet (ADR-0073), built from its blocks. A sheet's text is data: it
// goes through the templates like any other, and never becomes markup.
import type { Sheet, SheetBlock, SheetSpan } from "./api";
import { html, type Markup, NOTHING } from "./html";
import { diagramView } from "./view-diagram";

type Item = Extract<SheetBlock, { kind: "item" }>;
type Table = Extract<SheetBlock, { kind: "table" }>;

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

const text = (spans: readonly SheetSpan[]): Markup => html`${spans.map(span)}`;
const plain = (spans: readonly SheetSpan[]): string => spans.map((run) => run.text).join("");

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

// A sheet's sections are its second-level headings; `section` counts them. `at` is the block's
// place in the sheet.
function one(block: Exclude<SheetBlock, Item>, section: number, at: number): Markup {
  if (block.kind === "heading") {
    // The page has the title already.
    if (block.level === 1) return NOTHING;
    return block.level === 2
      ? html`<h3 id="sheet-${section}">${text(block.spans)}</h3>`
      : html`<h4>${text(block.spans)}</h4>`;
  }
  if (block.kind === "paragraph") {
    return block.quoted
      ? html`<blockquote><p>${text(block.spans)}</p></blockquote>`
      : html`<p>${text(block.spans)}</p>`;
  }
  if (block.kind === "diagram") return diagramView(block, at);
  return block.kind === "table" ? table(block) : code(block);
}

const isSection = (block: SheetBlock): block is Extract<SheetBlock, { kind: "heading" }> =>
  block.kind === "heading" && block.level === 2;

function body(blocks: readonly SheetBlock[]): Markup[] {
  const parts: Markup[] = [];
  let items: Item[] = [];
  let section = 0;
  for (const [at, block] of blocks.entries()) {
    if (block.kind === "item") {
      items.push(block);
      continue;
    }
    parts.push(list(items));
    items = [];
    if (isSection(block)) section += 1;
    parts.push(one(block, section, at));
  }
  return [...parts, list(items)];
}

function contents(blocks: readonly SheetBlock[]): Markup {
  const sections = blocks.filter(isSection);
  if (sections.length < 2) return NOTHING;
  return html`<nav class="contents" aria-label="In this sheet">${sections.map(
    (heading, at) => html`<a href="#sheet-${at + 1}">${plain(heading.spans)}</a>`,
  )}</nav>`;
}

const where = (sheet: Sheet): string =>
  sheet.module === null ? "README.md" : `modules/${sheet.module}/README.md`;

export function sheetView(sheet: Sheet): Markup {
  const what = sheet.module === null ? "accelerator" : "module";
  return html`<article class="sheet">
    <p><button id="close-sheet" data-do="close" class="quiet" autofocus>← Back to the board</button></p>
    <h2>${sheet.label}</h2>
    <p class="who">${
      sheet.module === null
        ? html`The accelerator ${sheet.pack} ${sheet.version}`
        : html`Module <code>${sheet.module}</code> of ${sheet.pack} ${sheet.version}`
    }</p>
    ${
      sheet.blocks.length === 0
        ? html`<p class="notice">Nothing says what this ${what} provides yet: its pack has no <code>${where(sheet)}</code>. Whoever keeps the pack writes it there.</p>`
        : html`${contents(sheet.blocks)}${body(sheet.blocks)}
    <p class="hint">This is the sheet the pack keeps for this ${what} (<code>${where(sheet)}</code>), as its authors wrote it.</p>
    <p><button data-do="close" class="quiet">← Back to the board</button></p>`
    }
  </article>`;
}
