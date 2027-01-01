// Where a pack keeps its sheets, and the opening of one: what it provides, in one line (ADR-0073).
// Pure.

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

const CLIENT_STEPS = /^##\s+(\d+[.)]\s*)?client steps\s*$/i;

// Whether a module's sheet leaves something to the client: a section for it that says more than
// that there is none.
export function leavesSteps(markdown: string | undefined): boolean {
  const lines = (markdown ?? "").split(/\r?\n/);
  const start = lines.findIndex((line) => CLIENT_STEPS.test(line));
  if (start === -1) return false;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^##?\s/.test(line));
  const text = (end === -1 ? rest : rest.slice(0, end)).join(" ").trim();
  return text !== "" && !/^none\.?$/i.test(text);
}
