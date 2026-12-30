// The Excel workbook of a client's lists (ADR-0092, decision 8): the lists each file holds, and its
// sheets, made from the pack's workshop and the rows given so far. Pure.

import type { ClientAnswers } from "./answers";
import type { SheetToWrite } from "./sheets";
import type { Question, Workshop, WorkshopList } from "./workshop";

export const READ_ME = "Read me";
export const NAMES = "Names";

// One file for everything, or for what one session needs: its owner gets only that.
export interface ListFile {
  // "all", or the session's id.
  readonly id: string;
  readonly title: string;
  readonly lists: readonly string[];
}

const filled = ({ lists, marks }: Question) => (marks === null ? lists : [...lists, marks.list]);
const pickedFrom = ({ setting }: Question) => setting?.in ?? [];

export function listFiles(workshop: Workshop): readonly ListFile[] {
  const each = workshop.sessions.map(({ id, title, questions }) => {
    // A session that fills no list, and only picks a name, still gets the list it picks from.
    const own = questions.flatMap(filled);
    const needed = new Set(own.length > 0 ? own : questions.flatMap(pickedFrom));
    const lists = workshop.lists.filter((l) => needed.has(l.name)).map((l) => l.name);
    return { id, title, lists };
  });
  const all = { id: "all", title: "Everything", lists: workshop.lists.map((l) => l.name) };
  return [all, ...each.filter((file) => file.lists.length > 0)];
}

// A sheet's name as Excel takes it: 31 characters at most, and none of these.
export const sheetName = (list: string): string =>
  list.replaceAll(/[[\]:*?/\\]/g, " ").slice(0, 31);

const firstCells = (list: WorkshopList | undefined, said: ClientAnswers): readonly string[] => {
  const label = list?.columns[0]?.label ?? "";
  const cells = (said.lists[list?.name ?? ""] ?? []).map((row) => row[label] ?? "");
  return [...new Set(cells)].filter((cell) => cell !== "");
};

// The names the drop-downs offer, one column for each: an import does not read this sheet.
class NamesSheet {
  readonly columns: { readonly label: string; readonly names: readonly string[] }[] = [];

  at(label: string, names: readonly string[]): number {
    const known = this.columns.findIndex((c) => c.label === label);
    return known < 0 ? this.columns.push({ label, names }) - 1 : known;
  }

  sheet(): SheetToWrite {
    const longest = Math.max(0, ...this.columns.map((c) => c.names.length));
    return {
      name: NAMES,
      columns: this.columns.map(({ label }) => ({ label, width: null, choices: null })),
      rows: Array.from({ length: longest }, (_, i) => this.columns.map((c) => c.names[i] ?? "")),
    };
  }
}

interface WorkbookContent {
  readonly workshop: Workshop;
  readonly said: ClientAnswers;
  // The lists it holds, by name.
  readonly lists: readonly string[];
  // Without the rows given so far.
  readonly empty: boolean;
  // Said on its first sheet: which lists these are.
  readonly about: string;
}

function listSheet(
  list: WorkshopList,
  { workshop, said, lists, empty }: WorkbookContent,
  names: NamesSheet,
): SheetToWrite {
  const choices = (column: WorkshopList["columns"][number]) => {
    if (column.answers !== null) {
      const label = `${list.name}: ${column.label}`;
      return { sheet: NAMES, column: names.at(label, Object.keys(column.answers)), closed: true };
    }
    if (column.in === null) return null;
    // A list of the same workbook offers its own rows, the ones added there too.
    if (lists.includes(column.in)) return { sheet: sheetName(column.in), column: 0, closed: false };
    const other = workshop.lists.find((l) => l.name === column.in);
    return { sheet: NAMES, column: names.at(column.in, firstCells(other, said)), closed: false };
  };
  return {
    name: sheetName(list.name),
    columns: list.columns.map((column) => ({
      label: column.required ? `${column.label} *` : column.label,
      width: null,
      choices: choices(column),
    })),
    rows: empty
      ? []
      : (said.lists[list.name] ?? []).map((row) => list.columns.map((c) => row[c.label] ?? "")),
  };
}

const example = (list: WorkshopList): string =>
  list.columns
    .filter((c) => c.example !== null)
    .map((c) => `${c.label}: ${c.example}`)
    .join(", ");

export function workbookSheets(content: WorkbookContent): readonly SheetToWrite[] {
  const { workshop, about } = content;
  const lists = workshop.lists.filter((l) => content.lists.includes(l.name));
  const names = new NamesSheet();
  const sheets = lists.map((list) => listSheet(list, content, names));
  const readMe: SheetToWrite = {
    name: READ_ME,
    columns: [
      { label: "Sheet", width: 24, choices: null },
      { label: "What to give", width: 90, choices: null },
      { label: "An example row", width: 90, choices: null },
    ],
    rows: [
      ...lists.map((list) => [sheetName(list.name), list.say, example(list)]),
      [
        "",
        "A column with * must be filled in every row. Leave a list empty when it is not needed.",
        "",
      ],
      ["", about, ""],
    ],
  };
  return [readMe, ...sheets, ...(names.columns.length === 0 ? [] : [names.sheet()])];
}
