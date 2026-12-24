// A module's sheet and a pack's (ADR-0073): the Markdown beside a manifest that says what it
// provides. An install does not read it.
import { diagramOf, type SheetDiagram } from "./sheet-diagram";

// A run of a sheet's text in one style.
export interface SheetSpan {
  readonly text: string;
  readonly strong: boolean;
  readonly emphasis: boolean;
  readonly code: boolean;
  // The http or https address the text links to, or null.
  readonly href: string | null;
}

// A sheet as written, as a flat list, so that nothing is nested: a list item carries its depth
// and a quoted paragraph is marked.
export type WrittenBlock =
  | { readonly kind: "heading"; readonly level: number; readonly spans: readonly SheetSpan[] }
  | { readonly kind: "paragraph"; readonly quoted: boolean; readonly spans: readonly SheetSpan[] }
  | {
      readonly kind: "item";
      readonly depth: number;
      readonly ordered: boolean;
      readonly spans: readonly SheetSpan[];
    }
  | {
      readonly kind: "table";
      readonly head: readonly (readonly SheetSpan[])[];
      readonly rows: readonly (readonly (readonly SheetSpan[])[])[];
    }
  | { readonly kind: "code"; readonly language: string; readonly text: string };

// A sheet as an interface is given it: what was written, with each flow it draws read
// (ADR-0074) as its steps and lines, beside the Mermaid text its authors wrote.
export type SheetBlock =
  WrittenBlock | ({ readonly kind: "diagram"; readonly text: string } & SheetDiagram);

// Where a module's sheet is in its pack, or the pack's own.
export const sheetPath = (module?: string): string =>
  module === undefined ? "README.md" : `modules/${module}/README.md`;

const TITLE = /^#\s/;
const SECTION = /^#{1,6}\s/;
// What a summary is not: a section, a table, a list, code or markup.
const NOT_PROSE = /^\s*(#|\||```|~~~|[-*+]\s|\d+[.)]\s|<)/;
const LINK = /!?\[([^\]]*)\]\([^)]*\)/g;
const EMPHASIS = /\*{1,3}([^*]+)\*{1,3}/g;

// Markdown's marks dropped. What stands in code marks is kept as written: a name such as
// `promote_to_p1` is not emphasis.
const plain = (text: string): string =>
  text
    .split(/(`[^`]*`)/)
    .map((part) =>
      part.startsWith("`") && part.length > 1
        ? part.slice(1, -1)
        : part.replace(LINK, "$1").replace(EMPHASIS, "$1"),
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();

// The lines of the sheet's opening: what stands under its title, up to a blank line or a
// section.
function opening(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() !== "");
  if (start === -1) return [];
  const body = lines.slice(TITLE.test(lines[start] ?? "") ? start + 1 : start);
  const from = body.findIndex((line) => line.trim() !== "");
  if (from === -1) return [];
  const rest = body.slice(from);
  const end = rest.findIndex((line, at) => line.trim() === "" || (at > 0 && SECTION.test(line)));
  return end === -1 ? rest : rest.slice(0, end);
}

// A sheet's summary (ADR-0073, decision 2): its opening paragraph or quote, as plain text on one
// line. Null where the sheet has none.
export function summaryOf(markdown: string | undefined): string | null {
  const block = opening(markdown ?? "");
  if (block.length === 0 || NOT_PROSE.test(block[0] ?? "")) return null;
  const text = plain(block.map((line) => line.replace(/^\s*>\s?/, "")).join(" "));
  return text === "" ? null : text;
}

// A sheet's blocks with its flows as diagrams (ADR-0074): a Mermaid block that is a flowchart
// of steps and lines. Any other block, and a diagram that says more, stays as it was read.
export const withDiagrams = (blocks: readonly WrittenBlock[]): SheetBlock[] =>
  blocks.map((block) => {
    if (block.kind !== "code" || block.language !== "mermaid") return block;
    const diagram = diagramOf(block.text);
    return diagram === null ? block : { kind: "diagram", text: block.text, ...diagram };
  });
