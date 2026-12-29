// A client's lists as Excel workbooks (ADR-0092, decision 8): given with the rows so far or empty,
// and taken once the person has seen what each sheet would change. Nothing here contacts an
// instance.
import { InvalidInputError } from "../../../kernel/errors";
import { withLists } from "../domain/answers";
import { type ListFile, listFiles, workbookSheets } from "../domain/list-files";
import {
  type MatchedSheet,
  type MatchedWorkbook,
  matchSheets,
  PASTED,
  pastedSheet,
  type SheetChoice,
} from "../domain/match-sheets";
import type { Workbooks } from "../ports";
import {
  type ClientQuery,
  type ClientWorkshop,
  clientAnswers,
  keepAnswers,
  type WorkshopDependencies,
} from "./client-workshop";

export interface ListsDependencies extends WorkshopDependencies {
  readonly workbooks: Workbooks;
}

interface ListsWorkbook {
  // The file's name.
  readonly name: string;
  readonly content: Uint8Array;
  readonly lists: readonly string[];
  readonly rows: number;
}

function chosenLists(files: readonly ListFile[], { file, list }: ExportQuery): ListFile {
  const [all] = files;
  if (list !== undefined) {
    if (all?.lists.includes(list) !== true) {
      throw new InvalidInputError(`there is no list ${list}: ${all?.lists.join(", ") ?? ""}`);
    }
    return { id: list, title: list, lists: [list] };
  }
  const found = files.find((f) => f.id === (file ?? "all"));
  if (found === undefined) {
    throw new InvalidInputError(`there is no file ${file}: ${files.map((f) => f.id).join(", ")}`);
  }
  return found;
}

interface ExportQuery extends ClientQuery {
  // One of the workshop's files; everything without it.
  readonly file?: string | undefined;
  // Only this list.
  readonly list?: string | undefined;
  readonly empty: boolean;
}

export async function exportLists(
  deps: ListsDependencies,
  query: ExportQuery,
): Promise<ListsWorkbook> {
  const { pack, client, said } = await clientAnswers(deps, query);
  const { title, lists } = chosenLists(listFiles(pack.workshop), query);
  const { empty } = query;
  const about = `Made for ${client} from ${pack.pack} ${pack.version}.`;
  const sheets = workbookSheets({ workshop: pack.workshop, said, lists, empty, about });
  const rows = lists.reduce((sum, name) => sum + (said.lists[name]?.length ?? 0), 0);
  return {
    name: `${client} - ${title}${empty ? " (empty)" : ""}.xlsx`.replaceAll(/[/\\:]/g, " "),
    content: deps.workbooks.write(sheets),
    lists,
    rows: empty ? 0 : rows,
  };
}

export interface ImportQuery extends ClientQuery {
  readonly from:
    | { readonly kind: "workbook"; readonly content: Uint8Array }
    // Copied from a spreadsheet, for one list.
    | {
        readonly kind: "rows";
        readonly list: string;
        readonly table: readonly (readonly string[])[];
      };
  readonly choices: readonly SheetChoice[];
  // Takes the rows; otherwise it only says what they would change.
  readonly take: boolean;
}

export interface ListsImport {
  readonly sheets: readonly MatchedSheet[];
  // The client's workshop with the rows taken; null while they are not.
  readonly client: ClientWorkshop | null;
}

export async function importLists(
  deps: ListsDependencies,
  query: ImportQuery,
): Promise<ListsImport> {
  const { from, choices } = query;
  const { pack, client, said } = await clientAnswers(deps, query);
  const { workshop } = pack;
  const read = (): MatchedWorkbook => {
    if (from.kind === "workbook") {
      return matchSheets(workshop, said, deps.workbooks.read(from.content), choices);
    }
    const sheet = pastedSheet(workshop, from.list, from.table);
    // Rows pasted into a list are that list's, whatever they look like.
    return matchSheets(
      workshop,
      said,
      [sheet],
      [{ ...choices[0], sheet: PASTED, list: from.list }],
    );
  };
  const { sheets, lists } = read();
  if (!query.take) return { sheets, client: null };
  const next = withLists(workshop, said, lists);
  return { sheets, client: await keepAnswers(deps, { pack, client, said: next }) };
}
