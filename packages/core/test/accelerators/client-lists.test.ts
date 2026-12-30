import { describe, expect, it } from "bun:test";
import {
  type AnswersChange,
  exportLists,
  importLists,
  type SheetCells,
  type SheetToWrite,
  saveAnswers,
  workshopSummary,
} from "@snagentic/core";
import { WORKSHOP, workshopWorld } from "../support/workshop-pack";

// A client's lists as Excel workbooks (ADR-0092, decision 8).

const ACME = { pack: "mini", client: "Acme" };

const rows = (name: string, ...table: string[][]): AnswersChange => ({
  list: { name, table, row: null, replace: false },
});

async function acme(...changes: AnswersChange[]) {
  const { deps, ...world } = workshopWorld();
  for (const change of [{}, ...changes]) await saveAnswers(deps, ACME, change);
  const book: { written: readonly SheetToWrite[]; read: readonly SheetCells[] } = {
    written: [],
    read: [],
  };
  const lists = {
    ...deps,
    workbooks: {
      read: () => book.read,
      write: (sheets: readonly SheetToWrite[]) => {
        book.written = sheets;
        return new Uint8Array([1]);
      },
    },
  };
  const give = async (query: object = {}) => {
    const made = await exportLists(lists, { ...ACME, empty: false, ...query });
    return { ...made, sheets: book.written };
  };
  const take = (sheets: readonly SheetCells[], query: object = {}) => {
    book.read = sheets;
    const from = { kind: "workbook", content: new Uint8Array() } as const;
    return importLists(lists, { ...ACME, from, choices: [], take: false, ...query });
  };
  const paste = (list: string, table: string[][], query: object = {}) =>
    importLists(lists, {
      ...ACME,
      from: { kind: "rows", list, table },
      choices: [],
      take: false,
      ...query,
    });
  return { ...world, give, take, paste };
}

const PEOPLE = rows("People", ["ana", "ana@example.com"], ["leo", "leo@example.com"]);

const names = (sheets: readonly SheetToWrite[]) => sheets.map((s) => s.name);

describe("a client's lists as a workbook", () => {
  it("holds every list with the rows so far, and says what each is", async () => {
    const { give } = await acme(PEOPLE);
    const { name, lists, rows: given, sheets } = await give();
    expect(name).toBe("Acme - Everything.xlsx");
    expect(lists).toEqual(["People", "Teams", "Holidays", "Categories", "Targets"]);
    expect(given).toBe(2);
    expect(names(sheets)).toEqual(["Read me", ...lists, "Names"]);
    expect(sheets[0]?.rows[0]).toEqual(["People", "Everyone", "User ID: ana.ruiz"]);
    expect(sheets[0]?.rows.at(-1)?.[1]).toBe("Made for Acme from mini 1.0.0.");
    expect(sheets[1]?.columns.map((c) => c.label)).toEqual(["User ID *", "Email *"]);
    expect(sheets[1]?.rows).toEqual([
      ["ana", "ana@example.com"],
      ["leo", "leo@example.com"],
    ]);
  });

  it("holds one session's lists, one list, or no rows", async () => {
    const { give } = await acme(PEOPLE);
    const incident = await give({ file: "incident" });
    expect(incident).toMatchObject({ name: "Acme - Incident.xlsx", rows: 0 });
    // Teams too: one of its questions is answered by a mark on that list.
    expect(incident.lists).toEqual(["Teams", "Categories", "Targets"]);
    expect((await give({ list: "Teams" })).lists).toEqual(["Teams"]);
    const empty = await give({ empty: true });
    expect(empty).toMatchObject({ name: "Acme - Everything (empty).xlsx", rows: 0 });
    expect(empty.sheets[1]?.rows).toEqual([]);
    await expect(give({ file: "zzz" })).rejects.toThrow("no file zzz: all, kickoff, incident");
    await expect(give({ list: "Shoes" })).rejects.toThrow("no list Shoes: People");
  });

  it("gives a session that only picks a name the list it picks from", async () => {
    const [kickoff, incident] = WORKSHOP.sessions;
    const picks = kickoff?.questions.filter((q) => q.id === "S2");
    const asks = kickoff?.questions.filter((q) => q.id !== "S2");
    const problem = { ...kickoff, id: "problem", title: "Problem", questions: picks };
    const sessions = [{ ...kickoff, questions: asks }, incident, problem];
    const { deps } = workshopWorld({ ...WORKSHOP, sessions });
    const { files } = await workshopSummary(deps, "mini");
    expect(files.at(-1)).toEqual({ id: "problem", title: "Problem", lists: ["Teams"] });
  });

  it("offers the rows of a list beside it, and the names so far of one that is not there", async () => {
    const { give } = await acme(PEOPLE);
    const choices = (sheets: readonly SheetToWrite[], sheet: string) =>
      sheets.find((s) => s.name === sheet)?.columns.map((c) => c.choices);
    expect(choices((await give()).sheets, "Teams")).toEqual([
      null,
      { sheet: "People", column: 0, closed: false },
      { sheet: "Names", column: 0, closed: true },
    ]);
    const { sheets } = await give({ list: "Teams" });
    expect(choices(sheets, "Teams")?.[1]).toEqual({ sheet: "Names", column: 0, closed: false });
    expect(sheets.at(-1)).toMatchObject({
      name: "Names",
      columns: [{ label: "People" }, { label: "Teams: Critical?" }],
      rows: [
        ["ana", "Yes"],
        ["leo", "No"],
      ],
    });
  });
});

const sheet = (name: string, ...cells: string[][]): SheetCells => ({ name, rows: cells });

describe("a workbook a client gives", () => {
  it("says what each sheet would change, and takes it only when told to", async () => {
    const { take, kept } = await acme(PEOPLE);
    const file = [
      sheet("Read me", ["Sheet"], ["People"]),
      sheet(
        "people",
        ["E-mail", "email", "USER ID *", "Phone"],
        ["x", "ana@example.com", "ANA", "1"],
        ["", "leo@new.example.com", "leo", ""],
        ["", "eva@example.com", "eva", "3"],
      ),
      sheet("Budget", ["Cost"], ["12"]),
      sheet("Names", ["People"], ["ana"]),
    ];
    const before = JSON.stringify([...kept]);
    const seen = await take(file);
    expect(seen.client).toBeNull();
    expect(JSON.stringify([...kept])).toBe(before);
    expect(seen.sheets).toEqual([
      {
        sheet: "people",
        list: "People",
        columns: [
          { heading: "E-mail", label: "Email", sample: "x" },
          { heading: "email", label: null, sample: "ana@example.com" },
          { heading: "USER ID *", label: "User ID", sample: "ANA" },
          { heading: "Phone", label: null, sample: "1" },
        ],
        missing: [],
        rows: 3,
        ...{ added: 1, changed: 2, same: 0 },
      },
      {
        sheet: "Budget",
        list: null,
        columns: [{ heading: "Cost", label: null, sample: "12" }],
        missing: [],
        rows: 1,
        ...{ added: 0, changed: 0, same: 0 },
      },
    ]);
  });

  it("takes the columns the person chose, and keeps what the file does not have", async () => {
    const { take } = await acme(PEOPLE);
    const file = [sheet("Staff", ["Login", "Mail"], ["leo", "leo@new.example.com"], ["eva", ""])];
    expect((await take(file)).sheets[0]).toMatchObject({ list: null });
    const choices = [{ sheet: "Staff", list: "People", columns: { Login: "User ID" } }];
    const { sheets, client } = await take(file, { choices, take: true });
    expect(sheets[0]).toMatchObject({ list: "People", missing: ["Email"], added: 1, same: 1 });
    const people = client?.lists.find((l) => l.name === "People");
    expect(people?.rows).toEqual([
      ["ana", "ana@example.com"],
      ["leo", "leo@example.com"],
      ["eva", ""],
    ]);
    expect(people?.open).toEqual([{ row: 3, what: "Email is missing", unknown: false }]);
    const out = await take(file, { choices: [{ sheet: "Staff", list: null }], take: true });
    expect(out.client?.lists[0]?.rows).toHaveLength(3);
  });

  it("goes to the list most of whose columns it has, when its name says nothing", async () => {
    const { take } = await acme();
    const file = [sheet("Sheet1", ["Holiday", "Date"], ["Labour Day", "2027-05-01"])];
    expect((await take(file)).sheets[0]).toMatchObject({ list: "Holidays", added: 1 });
  });

  it("is the same file again: nothing changes", async () => {
    const { give, take } = await acme(PEOPLE, rows("Categories", ["Mail"]));
    const { sheets } = await give();
    const file = sheets.map((s) => ({
      name: s.name,
      rows: [s.columns.map((c) => c.label), ...s.rows],
    }));
    const { sheets: seen } = await take(file);
    expect(seen.map((s) => [s.list, s.added, s.changed, s.same])).toEqual([
      ["People", 0, 0, 2],
      ["Teams", 0, 0, 0],
      ["Holidays", 0, 0, 0],
      ["Categories", 0, 0, 1],
      ["Targets", 0, 0, 0],
    ]);
  });

  it("refuses a list or a column that does not exist", async () => {
    const { take } = await acme();
    const file = [sheet("Staff", ["Login"], ["leo"])];
    const choose = (list: string, columns = {}) =>
      take(file, { choices: [{ sheet: "Staff", list, columns }] });
    await expect(choose("Shoes")).rejects.toThrow("there is no list Shoes");
    await expect(choose("People", { Login: "Size" })).rejects.toThrow("People has no column Size");
  });
});

describe("rows pasted into a list", () => {
  it("are matched by their own headings, else in the list's order", async () => {
    const { paste } = await acme(PEOPLE);
    const headed = await paste("People", [
      ["Phone", "User ID"],
      ["1", "eva"],
    ]);
    expect(headed.sheets[0]).toMatchObject({ list: "People", added: 1, missing: ["Email"] });
    const plain = await paste("People", [["eva", "eva@example.com"]], { take: true });
    expect(plain.client?.lists[0]?.rows.at(-1)).toEqual(["eva", "eva@example.com"]);
    await expect(paste("Shoes", [["a"]])).rejects.toThrow("there is no list Shoes");
  });

  it("take the columns the person chose", async () => {
    const { paste } = await acme();
    const table = [
      ["Login", "Email"],
      ["eva", "eva@example.com"],
    ];
    const choices = [{ sheet: "Pasted rows", list: "People", columns: { Login: "User ID" } }];
    const { client } = await paste("People", table, { choices, take: true });
    expect(client?.lists[0]?.rows).toEqual([["eva", "eva@example.com"]]);
  });
});
