// The sections of a sheet (ADR-0075): each second-level heading with what stands under it. In a
// module's sheet, a section whose title is one the packs' sheets share says which part of the
// module it is about, so an interface arranges a module's page without reading titles itself.
import type { SheetBlock } from "./sheet";

export type SheetPart =
  | "purpose"
  | "flow"
  | "settings"
  | "needs"
  | "delivered"
  | "data"
  | "story"
  | "steps"
  | "tests"
  | "limits"
  | "troubleshooting"
  // A section of the sheet's own: its title is none of the shared ones.
  | "other";

export interface SheetSection {
  // The heading as written, as plain text: "2. Data flow".
  readonly title: string;
  readonly part: SheetPart;
  // The place of its heading in the sheet's blocks, and the place after its last block.
  readonly from: number;
  readonly to: number;
}

// A shared title, without its number and in lower case, and the part it names. Two titles name
// the same part where the packs write both.
const PARTS: ReadonlyMap<string, SheetPart> = new Map<string, SheetPart>([
  ["purpose", "purpose"],
  ["data flow", "flow"],
  ["switches", "settings"],
  ["settings", "settings"],
  ["components", "needs"],
  ["delivered", "delivered"],
  ["data", "data"],
  ["demo storyline", "story"],
  ["client steps", "steps"],
  ["tests", "tests"],
  ["known limits", "limits"],
  ["troubleshooting", "troubleshooting"],
]);

// A sheet numbers its sections ("5. Delivered") and refers to them by number; the number is not
// part of the name.
const NUMBER = /^\d+[.)]\s*/;

const named = (title: string): SheetPart =>
  PARTS.get(title.replace(NUMBER, "").trim().toLowerCase()) ?? "other";

// What stands before the first section (the title, the opening) is in none. The shared titles
// are a module sheet's: a pack's own sheet is written freely, so none of its sections is named.
export function sectionsOf(
  blocks: readonly SheetBlock[],
  sheet: "module" | "pack",
): SheetSection[] {
  const heads: { readonly at: number; readonly title: string }[] = [];
  for (const [at, block] of blocks.entries()) {
    if (block.kind !== "heading" || block.level !== 2) continue;
    heads.push({
      at,
      title: block.spans
        .map((run) => run.text)
        .join("")
        .trim(),
    });
  }
  return heads.map(({ at, title }, index) => ({
    title,
    part: sheet === "module" ? named(title) : "other",
    from: at,
    to: heads[index + 1]?.at ?? blocks.length,
  }));
}
