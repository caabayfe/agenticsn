// What is left to a person once modules are installed (ADR-0081), from what the pack declares:
// its settings and jobs, and the part of each module's sheet written for the client. Pure.
import type { ModuleSetting } from "../../pack/domain/manifest-types";
import type { SheetBlock, SheetSpan } from "./sheet";
import type { SheetPart, SheetSection } from "./sheet-sections";

// What the instance holds for a setting: a value of its own; nothing, or what ServiceNow ships;
// no such property; or not known, because the instance was not read.
export type SettingFact = "held" | "unset" | "missing" | "unread";

export function settingFact(setting: ModuleSetting, value: string | null): SettingFact {
  if (value === null) return "missing";
  const held = value.trim();
  return held === "" || setting.shipped.includes(held) ? "unset" : "held";
}

const said = (spans: readonly SheetSpan[]): string => spans.map((s) => s.text).join("");

function wordsOf(block: SheetBlock): string {
  if (block.kind === "table") return [...block.head, ...block.rows.flat()].map(said).join(" ");
  return "spans" in block ? said(block.spans) : block.text;
}

// The blocks of a sheet's section about one part of the module, without its heading. Empty where
// it has none, or where the section only says that there is none.
export function partOf(
  blocks: readonly SheetBlock[],
  sections: readonly SheetSection[],
  part: SheetPart,
): readonly SheetBlock[] {
  const found = sections
    .filter((section) => section.part === part)
    .flatMap((section) => blocks.slice(section.from + 1, section.to));
  const words = found.map(wordsOf).join(" ").trim().toLowerCase();
  return words === "" || /^none\.?$/.test(words) ? [] : found;
}

// How a step a person ticks is named, whatever version of the pack it is from.
export const jobStep = (job: string): string => `job:${job}`;
export const moduleStep = (module: string): string => `module:${module}`;
