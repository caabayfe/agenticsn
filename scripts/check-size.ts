// Size gates: no product file over 300 lines (v1.0 plan, section 6), and no area of the product
// over its budget (ADR-0083). A budget is raised only on the product owner's decision.
import { join } from "node:path";
import budgets from "./area-budgets.json";

export const MAX_PRODUCT_FILE_LINES = 300;
const PRODUCT_FILES = "packages/*/src/**/*.ts";

export interface FileSize {
  readonly path: string;
  readonly lineCount: number;
}

// Counts lines as an editor shows them: a final newline does not start a new line.
export function countLines(text: string): number {
  if (text === "") {
    return 0;
  }
  const lines = text.split("\n").length;
  return text.endsWith("\n") ? lines - 1 : lines;
}

export function oversizedFiles(files: readonly FileSize[], limit: number): FileSize[] {
  return files
    .filter((file) => file.lineCount > limit)
    .sort((left, right) => right.lineCount - left.lineCount);
}

export interface AreaSize {
  readonly area: string;
  readonly lineCount: number;
  // null: a folder of product code no budget names.
  readonly budget: number | null;
}

// Folders of many areas: each folder in them is an area, so a new one needs a budget.
const AREAS =
  /^(packages\/core\/src\/accelerators\/[^/]+|packages\/(?:core|cli)\/src\/[^/]+|packages\/[^/]+\/src)\//;
// The entry files beside those folders (index.ts, main.ts) are in no area.
const ENTRY = /^packages\/(?:core\/src\/accelerators|(?:core|cli)\/src)\/[^/]+\.ts$/;

export function areasOverBudget(
  files: readonly FileSize[],
  budget: Readonly<Record<string, number>>,
): AreaSize[] {
  const lines = new Map<string, number>();
  for (const { path, lineCount } of files) {
    const area = ENTRY.test(path) ? undefined : AREAS.exec(path)?.[1];
    if (area !== undefined) lines.set(area, (lines.get(area) ?? 0) + lineCount);
  }
  return [...lines]
    .map(([area, lineCount]) => ({ area, lineCount, budget: budget[area] ?? null }))
    .filter((a) => a.budget === null || a.lineCount > a.budget);
}

export async function productFileSizes(root: string): Promise<FileSize[]> {
  const sizes: FileSize[] = [];
  for await (const path of new Bun.Glob(PRODUCT_FILES).scan({ cwd: root })) {
    sizes.push({
      path: path.replaceAll("\\", "/"),
      lineCount: countLines(await Bun.file(join(root, path)).text()),
    });
  }
  return sizes;
}

if (import.meta.main) {
  const sizes = await productFileSizes(process.cwd());
  const oversized = oversizedFiles(sizes, MAX_PRODUCT_FILE_LINES);
  for (const file of oversized) {
    console.error(`${file.path}: ${file.lineCount} lines (limit ${MAX_PRODUCT_FILE_LINES})`);
  }
  if (sizes.length === 0 || oversized.length > 0) {
    console.error(
      sizes.length === 0 ? "file size check found no product files" : "split these files",
    );
    process.exit(1);
  }
  const over = areasOverBudget(sizes, budgets);
  for (const { area, lineCount, budget } of over) {
    console.error(`${area}: ${lineCount} lines (budget ${budget ?? "missing"})`);
  }
  if (over.length > 0) {
    console.error("remove what the area no longer needs, or ask the product owner (ADR-0083)");
    process.exit(1);
  }
  const largest = oversizedFiles(sizes, 0)[0];
  console.log(
    `file sizes: ${sizes.length} files, largest ${largest?.path} (${largest?.lineCount} lines)`,
  );
}
