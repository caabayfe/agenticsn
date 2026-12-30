// A client's lists as the page holds them (ADR-0092): the Excel file being read, what their
// instance has of them, and what was added. What a row is, and what happens to it, the console says.
import type { ComparedLists, LoadedLists, MatchedLists } from "./api";

// Where rows come from: a workbook as base64, or cells copied from a spreadsheet.
export type RowsFrom =
  | { readonly kind: "workbook"; readonly name: string; readonly content: string }
  | { readonly kind: "rows"; readonly list: string; readonly text: string };

// What the person corrected of a sheet's match.
export interface SheetChoice {
  readonly sheet: string;
  readonly list: string | null;
  readonly columns: Readonly<Record<string, string>>;
}

export interface Incoming {
  readonly from: RowsFrom;
  // What each sheet would change; null until it is read.
  readonly sheets: MatchedLists["sheets"] | null;
  readonly choices: readonly SheetChoice[];
}

export interface ListsPlace {
  readonly at: "lists" | "compare" | "result";
  // The list whose rows are shown; null for all of them.
  readonly open: string | null;
  // The Excel file chosen to download: "all", or a session.
  readonly file: string;
  readonly incoming: Incoming | null;
  // What the last file or paste came to, in a sentence.
  readonly note: string | null;
  readonly compared: ComparedLists | null;
  // The people said to be somebody else than who has their email in ServiceNow.
  readonly distinct: readonly string[];
  // The people the person said may join a new team, each with that team.
  readonly joins: readonly string[];
  // The instance the two answers above are about.
  readonly answeredFor: string | null;
  // The domain the data goes into, on an instance that separates it.
  readonly domain: string;
  readonly loaded: LoadedLists | null;
}

export const NO_LISTS: ListsPlace = {
  at: "lists",
  open: null,
  file: "all",
  incoming: null,
  note: null,
  compared: null,
  distinct: [],
  joins: [],
  answeredFor: null,
  domain: "",
  loaded: null,
};

export type ListsAction =
  | { readonly type: "lists" }
  | { readonly type: "lists-open"; readonly list: string | null }
  | { readonly type: "lists-pick"; readonly file: string }
  | { readonly type: "lists-download"; readonly empty: boolean; readonly list: string | null }
  // A file the person chose; null where it is too big to read.
  | { readonly type: "lists-file"; readonly name: string; readonly content: string | null }
  | { readonly type: "lists-sheet"; readonly sheet: string; readonly list: string | null }
  | {
      readonly type: "lists-column";
      readonly sheet: string;
      readonly heading: string;
      readonly label: string;
    }
  | { readonly type: "lists-take" }
  | { readonly type: "lists-drop" }
  | { readonly type: "lists-compare" }
  | { readonly type: "lists-same"; readonly name: string; readonly other: string }
  | { readonly type: "lists-other"; readonly name: string }
  // Yes to everybody named as joining a new team.
  | { readonly type: "lists-join" }
  | { readonly type: "lists-domain"; readonly domain: string }
  | { readonly type: "lists-load" };

// Where the person is among the lists: each new stage is read from its top.
export const stageOf = ({ at, open }: ListsPlace): string => `${at} ${open ?? ""}`;

// Bigger than any client's lists, and still quick to read.
export const LARGEST_FILE = 10_000_000;
