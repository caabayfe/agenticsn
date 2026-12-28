import type { WrittenBlock } from "./domain/sheet";

// Reads a sheet's Markdown as blocks (ADR-0073), so that no interface reads Markdown itself.
// It gives what is written: a diagram is code, and the domain reads the flow in it (ADR-0074).
export interface SheetReader {
  blocks(markdown: string): readonly WrittenBlock[];
}
