import { describe, expect, it } from "bun:test";
import type { SheetToWrite } from "@snagentic/core";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { readXlsx } from "../../../src/adapters/xlsx/read-xlsx";
import { writeXlsx } from "../../../src/adapters/xlsx/write-xlsx";

// Excel workbooks of a client's lists (ADR-0092, decision 8).

const column = (label: string, choices: SheetToWrite["columns"][number]["choices"] = null) => ({
  label,
  width: null,
  choices,
});
const sheet = (name: string, labels: string[], ...rows: string[][]): SheetToWrite => ({
  name,
  columns: labels.map((label) => column(label)),
  rows,
});

// A workbook as another program writes it: its parts by name.
const workbook = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])));

const REL = 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

const excel = (cells: string, more: Record<string, string> = {}, properties = "") =>
  workbook({
    "xl/workbook.xml": `<workbook ${REL}>${properties}<sheets><sheet name="People" sheetId="1" r:id="rId9"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels":
      '<Relationships><Relationship Id="rId9" Target="/xl/worksheets/a.xml"/></Relationships>',
    "xl/worksheets/a.xml": `<worksheet><sheetData>${cells}</sheetData></worksheet>`,
    ...more,
  });

const values = (content: Uint8Array) => readXlsx(content)[0]?.rows;

const refused = (content: Uint8Array): string => {
  try {
    readXlsx(content);
    return "nothing";
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

describe("writing a workbook", () => {
  it("gives back what was written, as text, whatever it holds", () => {
    const rows = [
      ["ana.ruiz", "Solé & <co>", '"quoted"', "=1+1"],
      ["007", "", "two\nlines", "2027-05-01"],
    ];
    const made = writeXlsx([sheet("People", ["a", "b", "c", "d"], ...rows), sheet("Teams", ["x"])]);
    expect(readXlsx(made)).toEqual([
      { name: "People", rows: [["a", "b", "c", "d"], ...rows] },
      { name: "Teams", rows: [["x"]] },
    ]);
  });

  it("writes no formula, and leaves out what Excel cannot open", () => {
    const made = writeXlsx([sheet("P", ["a"], ["=HYPERLINK(1)"], ["bell\u0007"])]);
    const text = strFromU8(unzipSync(made)["xl/worksheets/sheet1.xml"] ?? new Uint8Array());
    expect(text).not.toContain("<f>");
    expect(values(made)).toEqual([["a"], ["=HYPERLINK(1)"], ["bell"]]);
  });

  it("gives a column its drop-down, which refuses another value only when no other is right", () => {
    const pick = { sheet: "Bob's names", column: 1 };
    const made = writeXlsx([
      {
        name: "People",
        columns: [
          column("VIP?", { ...pick, closed: true }),
          column("Manager", { ...pick, closed: false }),
        ],
        rows: [],
      },
    ]);
    const text = strFromU8(unzipSync(made)["xl/worksheets/sheet1.xml"] ?? new Uint8Array());
    expect(text).toContain('showErrorMessage="1" sqref="A2:A5000"');
    expect(text).toContain('showErrorMessage="0" sqref="B2:B5000"');
    expect(text).toContain("<formula1>'Bob''s names'!$B$2:$B$5000</formula1>");
  });
});

describe("reading a workbook another program wrote", () => {
  it("reads shared text and its formatted runs, numbers, ticks and a formula's last result", () => {
    const strings =
      "<sst><si><t>User ID</t></si><si><r><t>Ana </t></r><r><rPr/><t>Ruiz</t></r><rPh><t>x</t></rPh></si></sst>";
    const cells =
      '<row><c r="A1" t="s"><v>0</v></c></row>' +
      '<row><c r="A2" t="s"><v>1</v></c><c r="C2"><v>0.30000000000000004</v></c><c r="D2" t="b"><v>1</v></c>' +
      '<c r="E2" t="str"><f>A1</f><v>last</v></c><c r="F2" t="e"><v>#REF!</v></c><c r="G2"><v>12</v></c></row>';
    expect(values(excel(cells, { "xl/sharedStrings.xml": strings }))).toEqual([
      ["User ID"],
      ["Ana Ruiz", "", "0.3", "Yes", "last", "", "12"],
    ]);
  });

  it("reads a day as a day, by the cell's format and the workbook's calendar", () => {
    const styles =
      '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/><numFmt numFmtId="171" formatCode="0 &quot;days&quot;"/></numFmts>' +
      '<cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>';
    const cells =
      '<row><c r="A1" s="1"><v>46508</v></c><c r="B1" s="2"><v>46508.5</v></c><c r="C1" s="3"><v>46508</v></c><c r="D1"><v>46508</v></c></row>';
    const more = { "xl/styles.xml": styles };
    expect(values(excel(cells, more))).toEqual([["2027-05-01", "2027-05-01", "46508", "46508"]]);
    const old = '<workbookPr date1904="1"/>';
    expect(values(excel('<row><c s="1"><v>45046</v></c></row>', more, old))).toEqual([
      ["2027-05-01"],
    ]);
  });

  it("leaves out empty rows, and places cells that name no place one after another", () => {
    const cells =
      '<row><c><v>1</v></c><c><v>2</v></c></row><row/><row><c r="B3"/></row><row><c r="B4"><v>3</v></c></row>';
    expect(values(excel(cells))).toEqual([
      ["1", "2"],
      ["", "3"],
    ]);
  });
});

describe("a file that cannot be trusted", () => {
  it("is refused when it is not a workbook", () => {
    expect(refused(strToU8("name,email"))).toContain("not an .xlsx workbook");
    expect(refused(workbook({ "word/document.xml": "<a/>" }))).toContain("holds no sheet");
  });

  it("is refused when it is too large, packed, unpacked or in rows", () => {
    expect(refused(new Uint8Array(10_000_001))).toContain("larger than 10 MB");
    const bomb = excel("", { "xl/worksheets/b.xml": " ".repeat(60_000_001) });
    expect(bomb.length).toBeLessThan(1_000_000);
    expect(refused(bomb)).toContain("too large unpacked");
    const many = "<row><c><v>1</v></c></row>".repeat(5_002);
    expect(refused(excel(many))).toContain("sheet People has more than 5000 rows");
  });

  it("is refused when it defines entities of its own", () => {
    const evil = '<!DOCTYPE x [<!ENTITY a "aaaa">]><sst><si><t>&a;</t></si></sst>';
    expect(refused(excel("", { "xl/sharedStrings.xml": evil }))).toContain("document type");
  });
});
