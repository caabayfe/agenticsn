import { type SheetCells, WorkbookUnreadableError } from "@snagentic/core";
import { XMLParser } from "fast-xml-parser";
import { strFromU8, unzipSync } from "fflate";
import { dateStyles, dayOf } from "./xlsx-dates";
import { columnOf } from "./xlsx-parts";
import { asList, attribute, child, type Node, textOf } from "./xml-node";

// Reads the values of an .xlsx workbook a client sent (ADR-0092, decision 8). It comes from
// outside: its size, its unpacked size and its rows are limited, a formula counts by its last
// result, and nothing in it is run.

const MOST_BYTES = 10_000_000;
const MOST_UNPACKED = 60_000_000;
const MOST_SHEETS = 60;
const MOST_ROWS = 5_000;
const MOST_COLUMNS = 60;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: false,
});

type Parts = Readonly<Record<string, Uint8Array>>;

function unpacked(content: Uint8Array): Parts {
  if (content.length > MOST_BYTES) throw new WorkbookUnreadableError("it is larger than 10 MB");
  let size = 0;
  try {
    return unzipSync(content, {
      filter: ({ name, originalSize }) => {
        const wanted = /^xl\/.*\.(xml|rels)$/i.test(name);
        size += wanted ? originalSize : 0;
        if (size > MOST_UNPACKED) throw new WorkbookUnreadableError("it is too large unpacked");
        return wanted;
      },
    });
  } catch (error) {
    if (error instanceof WorkbookUnreadableError) throw error;
    throw new WorkbookUnreadableError("it is not an .xlsx workbook, or it has a password");
  }
}

function read(parts: Parts, name: string): Node {
  const part = parts[name];
  if (part === undefined) return {};
  const text = strFromU8(part);
  // No program writes one in a workbook, and it could define entities that grow without end.
  if (text.includes("<!DOCTYPE")) throw new WorkbookUnreadableError("it holds a document type");
  try {
    return child(parser.parse(text));
  } catch {
    throw new WorkbookUnreadableError(`its part ${name} is damaged`);
  }
}

interface Book {
  readonly shared: readonly string[];
  readonly dates: ReadonlySet<number>;
  readonly from1904: boolean;
}

function cellText(cell: Node, { shared, dates, from1904 }: Book): string {
  const type = attribute(cell, "t");
  const value = textOf(cell["v"]);
  if (type === "s") return shared[Number(value)] ?? "";
  if (type === "inlineStr") return textOf(cell["is"]);
  if (type === "b") return value === "1" ? "Yes" : "No";
  if (type === "e") return "";
  if (type === "str" || value === "") return value;
  const number = Number(value);
  if (dates.has(Number(attribute(cell, "s")))) return dayOf(number, from1904) ?? value;
  // 0.1 + 0.2 is kept as 0.30000000000000004: Excel shows fifteen digits.
  return Number.isFinite(number) ? String(Number(number.toPrecision(15))) : value;
}

function rowsOf(sheet: Node, book: Book, name: string): string[][] {
  const rows: string[][] = [];
  for (const row of asList(child(sheet["worksheet"], "sheetData")["row"])) {
    const cells: string[] = [];
    let next = 0;
    for (const cell of asList(row["c"])) {
      const at = columnOf(attribute(cell, "r")) ?? next;
      next = at + 1;
      if (at >= MOST_COLUMNS) continue;
      while (cells.length < at) cells.push("");
      cells[at] = cellText(cell, book).trim();
    }
    if (cells.some((text) => text !== "")) rows.push(cells);
    if (rows.length > MOST_ROWS + 1) {
      throw new WorkbookUnreadableError(`the sheet ${name} has more than ${MOST_ROWS} rows`);
    }
  }
  return rows;
}

// Where the workbook keeps each sheet: a part's name, by the id its sheet names.
const targets = (parts: Parts): ReadonlyMap<string, string> =>
  new Map(
    asList(child(read(parts, "xl/_rels/workbook.xml.rels"), "Relationships")["Relationship"]).map(
      (relation) => {
        const target = attribute(relation, "Target");
        const name = target.startsWith("/") ? target.slice(1) : `xl/${target}`;
        return [attribute(relation, "Id"), name];
      },
    ),
  );

export function readXlsx(content: Uint8Array): readonly SheetCells[] {
  const parts = unpacked(content);
  const workbook = child(read(parts, "xl/workbook.xml"), "workbook");
  const sheets = asList(child(workbook, "sheets")["sheet"]);
  if (sheets.length === 0) throw new WorkbookUnreadableError("it holds no sheet");
  if (sheets.length > MOST_SHEETS) throw new WorkbookUnreadableError("it has too many sheets");
  const strings = child(read(parts, "xl/sharedStrings.xml"), "sst")["si"];
  const from1904 = ["1", "true"].includes(attribute(child(workbook, "workbookPr"), "date1904"));
  const book: Book = {
    shared: asList(strings).map(textOf),
    dates: dateStyles(child(read(parts, "xl/styles.xml"), "styleSheet")),
    from1904,
  };
  const at = targets(parts);
  return sheets.map((sheet) => {
    const name = attribute(sheet, "name");
    return { name, rows: rowsOf(read(parts, at.get(attribute(sheet, "id")) ?? ""), book, name) };
  });
}
