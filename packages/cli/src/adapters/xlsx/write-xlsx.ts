import type { SheetToWrite } from "@snagentic/core";
import { strToU8, zipSync } from "fflate";
import { columnName } from "./xlsx-parts";

// Makes an .xlsx workbook (ADR-0092, decision 8). Every cell is text, so Excel changes no date and
// no user ID, and nothing in it is a formula.

const MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const OFFICE = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml";
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

// How far down a drop-down reaches: more rows than a client's list has.
const LAST_ROW = 5_000;

const ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

// XML has no place for control characters, and Excel refuses a file that holds one.
const plain = (text: string): string =>
  [...text].filter((c) => c >= " " || c === "\n" || c === "\t").join("");

const xml = (text: string): string => plain(text).replace(/[&<>"]/g, (c) => ENTITIES[c] ?? c);

const TEXT = 1;
const HEADING = 2;

function row(cells: readonly string[], number: number, style: number): string {
  const written = cells.map((text, at) =>
    text === ""
      ? ""
      : `<c r="${columnName(at)}${number}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`,
  );
  return `<row r="${number}">${written.join("")}</row>`;
}

const cells = (from: string, column: number, last: number): string => {
  const letter = columnName(column);
  return `'${from.replaceAll("'", "''")}'!$${letter}$2:$${letter}$${last}`;
};

// A column's drop-down: it offers the names, and refuses another only where nothing else is right.
function dropDowns({ columns }: SheetToWrite): string {
  const made = columns.flatMap(({ choices }, at) => {
    if (choices === null) return [];
    const letter = columnName(at);
    const { sheet, column, closed } = choices;
    const refuses = closed ? "1" : "0";
    return [
      `<dataValidation type="list" allowBlank="1" showErrorMessage="${refuses}" sqref="${letter}2:${letter}${LAST_ROW}"><formula1>${xml(cells(sheet, column, LAST_ROW))}</formula1></dataValidation>`,
    ];
  });
  return made.length === 0
    ? ""
    : `<dataValidations count="${made.length}">${made.join("")}</dataValidations>`;
}

function sheetXml(sheet: SheetToWrite): string {
  const { columns, rows } = sheet;
  const widths = columns.map(({ label, width }, at) => {
    const wide = width ?? Math.min(40, Math.max(14, label.length + 4));
    return `<col min="${at + 1}" max="${at + 1}" width="${wide}" style="${TEXT}" customWidth="1"/>`;
  });
  const head = row(
    columns.map((c) => c.label),
    1,
    HEADING,
  );
  return `${XML}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.join("")}</cols><sheetData>${head}${rows.map((r, i) => row(r, i + 2, TEXT)).join("")}</sheetData>${dropDowns(sheet)}</worksheet>`;
}

const STYLES = `${XML}<styleSheet xmlns="${MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf xfId="0"/><xf numFmtId="49" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs></styleSheet>`;

const relation = (id: number, type: string, target: string): string =>
  `<Relationship Id="rId${id}" Type="${OFFICE}/${type}" Target="${target}"/>`;

const relations = (all: readonly string[]): string =>
  `${XML}<Relationships xmlns="${PACKAGE}/relationships">${all.join("")}</Relationships>`;

export function writeXlsx(sheets: readonly SheetToWrite[]): Uint8Array {
  const each = <T>(made: (sheet: SheetToWrite, number: number) => T): T[] =>
    sheets.map((sheet, i) => made(sheet, i + 1));
  const part = (name: string, type: string) =>
    `<Override PartName="${name}" ContentType="${TYPE}.${type}+xml"/>`;
  const parts: Record<string, string> = {
    "[Content_Types].xml": `${XML}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${part("/xl/workbook.xml", "sheet.main")}${part("/xl/styles.xml", "styles")}${each((_, n) => part(`/xl/worksheets/sheet${n}.xml`, "worksheet")).join("")}</Types>`,
    "_rels/.rels": relations([relation(1, "officeDocument", "xl/workbook.xml")]),
    "xl/workbook.xml": `${XML}<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets>${each((s, n) => `<sheet name="${xml(s.name)}" sheetId="${n}" r:id="rId${n}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": relations([
      ...each((_, n) => relation(n, "worksheet", `worksheets/sheet${n}.xml`)),
      relation(sheets.length + 1, "styles", "styles.xml"),
    ]),
    "xl/styles.xml": STYLES,
    ...Object.fromEntries(each((s, n) => [`xl/worksheets/sheet${n}.xml`, sheetXml(s)])),
  };
  return zipSync(
    Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])),
  );
}
