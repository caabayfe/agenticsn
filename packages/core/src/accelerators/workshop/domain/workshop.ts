// A pack's client workshop (ADR-0091), as its workshop.yaml says it: the sessions a consultant leads,
// what to show in each, what to ask, and where each answer goes. Pure data.

import type { SessionStory } from "./story";

// How a cell of a data file is made from what the client said.
export const CONVERSIONS = [
  // A choice's stored value, from the label people see.
  "code",
  // Its place among the list's labels.
  "order",
  // The start and the end of a day.
  "dayStart",
  "dayEnd",
  // The two ends of a range of hours, such as 08:00-17:00.
  "opens",
  "closes",
  // Hours, as minutes.
  "minutes",
  // The name of a target with the hours of the column `by` in its brackets.
  "retitled",
] as const;
export type Conversion = (typeof CONVERSIONS)[number];

export interface CellSource {
  // "answer", or a column of the list.
  readonly from: string;
  readonly as: Conversion | null;
  readonly by: string | null;
}

// A row of a data file.
export interface Write {
  readonly file: string;
  // Only for a row of the list that fills this column.
  readonly when: string | null;
  readonly columns: Readonly<Record<string, string | CellSource>>;
}

// The answers a person can choose, by the words they read, with the value each stands for.
export type Choices = Readonly<Record<string, string>>;

// The system property an answer sets, through settings.csv.
export interface QuestionSetting {
  readonly property: string;
  // The value the pack ships: an answer that comes to it writes nothing.
  readonly shipped: string;
  // What the answer may be: one of these, a number, a row of a list, a time zone, or any text.
  readonly answers: Choices | null;
  readonly number: { readonly least: number; readonly most: number; readonly times: number } | null;
  readonly in: string | null;
  readonly timeZone: boolean;
}

export const WORKSHOP_KINDS = ["confirm", "standard", "default", "provide"] as const;
// confirm: true before anything starts. standard: how it works. default: our value, which the
// client may change. provide: only the client knows.
export type QuestionKind = (typeof WORKSHOP_KINDS)[number];

export interface Question {
  readonly id: string;
  readonly topic: string;
  readonly question: string;
  readonly kind: QuestionKind;
  // Our value, in words; null where only the client can answer.
  readonly default: string | null;
  // When a client should change it, or why it is asked.
  readonly why: string | null;
  // Who can answer it.
  readonly who: string | null;
  // The module it is about, whose sheet says more.
  readonly module: string | null;
  // Asked only if the client raises it.
  readonly exception: boolean;
  readonly setting: QuestionSetting | null;
  // The answer is a range of hours, such as 08:00-17:00.
  readonly hours: boolean;
  // The answer is a mark on another question's list: at least one row says this.
  readonly marks: { readonly list: string; readonly column: string; readonly is: string } | null;
  // The lists that hold the answer.
  readonly lists: readonly string[];
  readonly writes: readonly Write[];
  // What an administrator does with the answer by hand.
  readonly hand: string | null;
  // "None" is an answer too.
  readonly none: boolean;
  // What None brings (ADR-0094); null where it brings nothing.
  readonly ifNone: {
    // What an administrator then does by hand.
    readonly hand: string | null;
    // The questions whose own answer of ours needs what the client does not have.
    readonly rulesOut: readonly string[];
  } | null;
}

export interface Story {
  readonly show: string;
  readonly notice: string;
}

export interface Session {
  readonly id: string;
  readonly title: string;
  readonly minutes: number;
  readonly who: string;
  // The process in one sentence.
  readonly breath: string | null;
  // What to be careful of before leading it.
  readonly caution: string | null;
  readonly listen: string | null;
  // The module whose sheet shows how it is built.
  readonly built: string | null;
  // It is always held; a client can do without the others.
  readonly always: boolean;
  readonly shows: readonly Story[];
  // The process as a client is shown it (ADR-0093).
  readonly story: SessionStory | null;
  readonly questions: readonly Question[];
}

export interface ListColumn {
  readonly label: string;
  readonly example: string | null;
  readonly required: boolean;
  readonly answers: Choices | null;
  // A row of this list.
  readonly in: string | null;
  readonly is: "date" | "email" | "hours" | null;
  // Hours that may be working days too: how many our own targets have, by the row's first column
  // (ADR-0094). A row it does not name counts hours only.
  readonly days: Readonly<Record<string, number>> | null;
}

export interface WorkshopList {
  readonly name: string;
  readonly say: string;
  // The columns that name a row.
  readonly key: readonly string[];
  // Its rows take the place of the pack's own rows with these values.
  readonly replaces: { readonly file: string; readonly where: Choices } | null;
  readonly columns: readonly ListColumn[];
  readonly writes: readonly Write[];
}

export interface Workshop {
  readonly title: string;
  // What to have ready before the first session.
  readonly prepare: readonly string[];
  // How each process session runs.
  readonly agenda: readonly { readonly at: string; readonly what: string; readonly how: string }[];
  // What to do, in this order, when the client works differently.
  readonly differently: readonly string[];
  // What nobody should promise.
  readonly promise: readonly string[];
  readonly sessions: readonly Session[];
  readonly lists: readonly WorkshopList[];
}

export const questionsOf = (workshop: Workshop): readonly Question[] =>
  workshop.sessions.flatMap((session) => session.questions);
