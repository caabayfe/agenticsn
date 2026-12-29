import { manifestOf } from "../../pack/application/check-pack";
import { ModuleNotFoundError } from "../../pack/domain/errors";
import { sheetPath, summaryOf } from "../../pack/domain/sheet-summary";
import type { PackSource } from "../../pack/ports";
import { type SheetBlock, withDiagrams } from "../domain/sheet";
import { type SheetSection, sectionsOf } from "../domain/sheet-sections";
import type { SheetReader } from "../ports";

// What a pack or one of its modules provides, as its sheet says it (ADR-0073). It reads the
// pack only.

export interface SheetQuery {
  readonly pack: string;
  // The module whose sheet to give; the pack's own without one.
  readonly module?: string;
}

export interface Sheet {
  readonly pack: string;
  readonly version: string;
  // Null for the pack's own sheet.
  readonly module: string | null;
  // The module's label, or the pack's id.
  readonly label: string;
  readonly summary: string | null;
  // The sheet as written; empty where there is none.
  readonly markdown: string;
  readonly blocks: readonly SheetBlock[];
  // The sheet's sections, each a run of the blocks (ADR-0075). A module's say which part of
  // the module they are about.
  readonly sections: readonly SheetSection[];
}

export async function describePack(
  deps: { readonly packs: PackSource; readonly sheets: SheetReader },
  query: SheetQuery,
): Promise<Sheet> {
  const manifest = await manifestOf(deps.packs, query.pack);
  const module = manifest.capabilities.find((c) => c.id === query.module);
  if (query.module !== undefined && module === undefined) {
    const known = manifest.capabilities.map((c) => c.id);
    throw new ModuleNotFoundError(manifest.id, query.module, known);
  }
  const files = await deps.packs.files(query.pack);
  const markdown = files.get(sheetPath(query.module)) ?? "";
  // A flow the sheet draws is given as its steps and lines (ADR-0074).
  const blocks = withDiagrams(deps.sheets.blocks(markdown));
  return {
    pack: manifest.id,
    version: manifest.version,
    module: module?.id ?? null,
    label: module?.label ?? manifest.id,
    summary: summaryOf(markdown),
    markdown,
    blocks,
    sections: sectionsOf(blocks, module === undefined ? "pack" : "module"),
  };
}
