// Which list a sheet of a client's own file is, which column is which, and what its rows would
// change (ADR-0092, decision 8). The person corrects it before any row is taken. Pure.
import { InvalidInputError } from "../../../kernel/errors";
import type { ClientAnswers, ListRow } from "./answers";
import { NAMES, READ_ME, sheetName } from "./list-files";
import type { SheetCells } from "./sheets";
import type { Workshop, WorkshopList } from "./workshop";

// What the person corrected of a sheet, by its name.
export interface SheetChoice {
  readonly sheet: string;
  // The list it goes to; null leaves the sheet out.
  readonly list: string | null;
  // The list's column for each of the sheet's headings that is not as it was matched; an empty one
  // leaves the column out.
  readonly columns?: Readonly<Record<string, string>>;
}

export interface MatchedSheet {
  readonly sheet: string;
  // Null: no list looks like it, or the person left it out.
  readonly list: string | null;
  readonly columns: readonly {
    readonly heading: string;
    // The list's column; null is not taken.
    readonly label: string | null;
    // The first value under it, for a person to tell which column it is.
    readonly sample: string;
  }[];
  // The list's columns the sheet does not have.
  readonly missing: readonly string[];
  readonly rows: number;
  // Rows the list does not have, has otherwise, and has just the same.
  readonly added: number;
  readonly changed: number;
  readonly same: number;
}

const plain = (text: string): string =>
  text
    .normalize("NFKD")
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]/gu, "");

const alike = (a: string, b: string): boolean => plain(a) === plain(b);

// The column of each heading: the person's, else the one of the same name, each taken once.
function columnsFor(list: WorkshopList, headings: readonly string[], choice?: SheetChoice) {
  const labels = list.columns.map((c) => c.label);
  const chosen = headings.map((heading) => choice?.columns?.[heading]);
  const wrong = chosen.find(
    (label) => label !== undefined && label !== "" && !labels.includes(label),
  );
  if (wrong !== undefined) throw new InvalidInputError(`${list.name} has no column ${wrong}`);
  const taken = new Set(chosen.filter((label) => label !== undefined));
  return headings.map((heading, i) => {
    const said = chosen[i];
    if (said !== undefined) return said === "" ? null : said;
    const found = labels.find((label) => !taken.has(label) && alike(label, heading));
    if (found !== undefined) taken.add(found);
    return found ?? null;
  });
}

// The list of a sheet: of the same name, else the one most of whose columns it has.
function listFor(workshop: Workshop, { name, rows }: SheetCells): WorkshopList | null {
  if ([READ_ME, NAMES].includes(name)) return null;
  const named = workshop.lists.find((l) => alike(sheetName(l.name), name));
  if (named !== undefined) return named;
  const has = (list: WorkshopList): number =>
    columnsFor(list, rows[0] ?? []).filter((label) => label !== null).length;
  const [best] = workshop.lists
    .map((list) => ({ list, share: has(list) / list.columns.length, columns: has(list) }))
    .sort((a, b) => b.share - a.share);
  return best !== undefined && best.columns >= 2 && best.share >= 0.5 ? best.list : null;
}

const keyOf = (list: WorkshopList, row: ListRow): string =>
  list.key.map((label) => (row[label] ?? "").trim().toLowerCase()).join("\n");

interface Taken {
  readonly rows: readonly ListRow[];
  readonly added: number;
  readonly changed: number;
  readonly same: number;
}

// The list with the sheet's rows: a row of the same key takes its place, with what the sheet does
// not have a column for kept, and the others come after.
function merged(list: WorkshopList, before: readonly ListRow[], given: readonly ListRow[]): Taken {
  const rows = [...before];
  // A key holds a name, or a line break for each of its other columns.
  const places = new Map(rows.map((row, i) => [keyOf(list, row), i] as const));
  let [added, changed, same] = [0, 0, 0];
  for (const row of given) {
    const key = keyOf(list, row);
    const at = key.trim() === "" ? undefined : places.get(key);
    if (at === undefined) {
      places.set(key, rows.push(row) - 1);
      added += 1;
      continue;
    }
    const old = rows[at] ?? {};
    const isSame = Object.entries(row).every(([label, cell]) => (old[label] ?? "") === cell);
    if (isSame) same += 1;
    else changed += 1;
    rows[at] = { ...old, ...row };
  }
  return { rows, added, changed, same };
}

export interface MatchedWorkbook {
  readonly sheets: readonly MatchedSheet[];
  // The lists as they are once the rows are taken; only those that get any.
  readonly lists: ReadonlyMap<string, readonly ListRow[]>;
}

// The list a sheet goes to: the person's, or the one it looks like.
function goesTo(workshop: Workshop, sheet: SheetCells, choice?: SheetChoice): WorkshopList | null {
  if (choice === undefined) return listFor(workshop, sheet);
  const list = workshop.lists.find((l) => l.name === choice.list);
  if (choice.list !== null && list === undefined) {
    throw new InvalidInputError(`there is no list ${choice.list}`);
  }
  return list ?? null;
}

const NOTHING: Taken = { rows: [], added: 0, changed: 0, same: 0 };

// The sheet's rows by the list's columns, the empty ones left out.
function rowsBy(labels: readonly (string | null)[], body: SheetCells["rows"]): readonly ListRow[] {
  const rows = body.map((cells) =>
    Object.fromEntries(
      labels.flatMap((label, i) => (label === null ? [] : [[label, (cells[i] ?? "").trim()]])),
    ),
  );
  return rows.filter((row) => Object.values(row).some((cell) => cell !== ""));
}

function matchedSheet(
  { name, rows }: SheetCells,
  list: WorkshopList | null,
  choice: SheetChoice | undefined,
  before: readonly ListRow[],
): { readonly sheet: MatchedSheet; readonly rows: readonly ListRow[] } {
  const [headings = [], ...body] = rows;
  const labels = list === null ? [] : columnsFor(list, headings, choice);
  const given = rowsBy(labels, body);
  const taken = list === null ? NOTHING : merged(list, before, given);
  const sample = (i: number) => body.find((cells) => (cells[i] ?? "") !== "")?.[i] ?? "";
  const { added, changed, same } = taken;
  const sheet = {
    sheet: name,
    list: list?.name ?? null,
    columns: headings.map((heading, i) => ({
      heading,
      label: labels[i] ?? null,
      sample: sample(i),
    })),
    missing: (list?.columns ?? []).map((c) => c.label).filter((l) => !labels.includes(l)),
    rows: list === null ? body.length : given.length,
    ...{ added, changed, same },
  };
  return { sheet, rows: given.length === 0 ? [] : taken.rows };
}

export function matchSheets(
  workshop: Workshop,
  said: ClientAnswers,
  sheets: readonly SheetCells[],
  choices: readonly SheetChoice[],
): MatchedWorkbook {
  const lists = new Map<string, readonly ListRow[]>();
  const matched: MatchedSheet[] = [];
  for (const sheet of sheets) {
    if ([READ_ME, NAMES].includes(sheet.name) || sheet.rows.length === 0) continue;
    const choice = choices.find((c) => c.sheet === sheet.name);
    const list = goesTo(workshop, sheet, choice);
    const name = list?.name ?? "";
    // Two sheets of the same list: the second adds to the first.
    const found = matchedSheet(sheet, list, choice, lists.get(name) ?? said.lists[name] ?? []);
    if (found.rows.length > 0) lists.set(name, found.rows);
    matched.push(found.sheet);
  }
  return { sheets: matched, lists };
}

export const PASTED = "Pasted rows";

// Rows copied from a client's sheet, as a sheet of their own. Without a heading any list knows,
// the columns are in the list's own order.
export function pastedSheet(
  workshop: Workshop,
  name: string,
  table: readonly (readonly string[])[],
): SheetCells {
  const list = workshop.lists.find((l) => l.name === name);
  if (list === undefined) throw new InvalidInputError(`there is no list ${name}`);
  const labels = list.columns.map((c) => c.label);
  const headed = (table[0] ?? []).some((cell) => labels.some((label) => alike(label, cell)));
  return { name: PASTED, rows: headed ? table : [labels, ...table] };
}
