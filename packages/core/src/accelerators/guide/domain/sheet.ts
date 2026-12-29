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

// A sheet's blocks with its flows as diagrams (ADR-0074): a Mermaid block that is a flowchart
// of steps and lines. Any other block, and a diagram that says more, stays as it was read.
export const withDiagrams = (blocks: readonly WrittenBlock[]): SheetBlock[] =>
  blocks.map((block) => {
    if (block.kind !== "code" || block.language !== "mermaid") return block;
    const diagram = diagramOf(block.text);
    return diagram === null ? block : { kind: "diagram", text: block.text, ...diagram };
  });
