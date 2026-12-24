// Sheets as `accelerator describe` gives them (ADR-0073, ADR-0075), for the page's tests.
import type { Sheet, SheetBlock, SheetSpan } from "../../src/api";

type Section = Sheet["sections"][number];
export type Parts = Readonly<Record<string, Section["part"]>>;

export const span = (text: string, style: Partial<SheetSpan> = {}): SheetSpan => ({
  text,
  strong: false,
  emphasis: false,
  code: false,
  href: null,
  ...style,
});
export const heading = (level: number, text: string): SheetBlock => ({
  kind: "heading",
  level,
  spans: [span(text)],
});
export const paragraph = (text: string, quoted = false): SheetBlock => ({
  kind: "paragraph",
  quoted,
  spans: [span(text)],
});
export const item = (depth: number, text: string, ordered = false): SheetBlock => ({
  kind: "item",
  depth,
  ordered,
  spans: [span(text)],
});

// The sections the use case gives: each second-level heading up to the next one. The part of
// each is the use case's to say; here the test says it, by title. Any other is the sheet's own.
function sectionsOf(blocks: readonly SheetBlock[], parts: Parts): Section[] {
  const heads: { at: number; title: string }[] = [];
  for (const [at, block] of blocks.entries()) {
    if (block.kind !== "heading" || block.level !== 2) continue;
    heads.push({ at, title: block.spans.map((run) => run.text).join("") });
  }
  return heads.map(({ at, title }, index) => ({
    title,
    part: parts[title] ?? "other",
    from: at,
    to: heads[index + 1]?.at ?? blocks.length,
  }));
}

export const sheetOf = (
  blocks: readonly SheetBlock[],
  module: string | null = "incident-core",
  parts: Parts = {},
): Sheet => ({
  pack: "itsm",
  version: "0.25.0",
  module,
  label: module === null ? "itsm" : "ITSM accelerator: incident core",
  summary: null,
  markdown: "",
  blocks,
  sections: sectionsOf(blocks, parts),
});
