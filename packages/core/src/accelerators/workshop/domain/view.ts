// The workshop with one client, as a person follows it: each session's questions with what was
// answered, each list with its rows, and what is still open. Pure.
import type { AnswerWord, ClientAnswers } from "./answers";
import { optionsOf } from "./answers";
import { type CheckedAnswers, type OpenPoint, unfitted } from "./check-answers";
import { HOURS_HINT } from "./check-values";
import type { DataFile } from "./data-files";
import { type ListKind, listKind } from "./list-load";
import { type ToldStory, toldStory } from "./tell-story";
import type {
  ListColumn,
  Question,
  QuestionKind,
  Session,
  Story,
  Workshop,
  WorkshopList,
} from "./workshop";

// What a client's own value may be.
export interface ValueAsked {
  readonly hint: string | null;
  readonly choices: readonly string[];
  // Only one of the choices; otherwise they are suggestions.
  readonly closed: boolean;
}

interface QuestionView {
  readonly id: string;
  readonly topic: string;
  readonly question: string;
  readonly kind: QuestionKind;
  readonly default: string | null;
  readonly why: string | null;
  readonly who: string | null;
  readonly module: string | null;
  readonly exception: boolean;
  readonly options: readonly AnswerWord[];
  // Null where the answer is in a list.
  readonly asks: ValueAsked | null;
  // The lists that hold the answer.
  readonly lists: readonly string[];
  readonly marks: Question["marks"];
  readonly answer: AnswerWord | null;
  readonly value: string;
  readonly comment: string;
  readonly decided: boolean;
  // Why our own answer does not fit this client, from another answer of theirs.
  readonly unfit: string | null;
  // Why it is still open, the rows of its lists apart.
  readonly open: readonly string[];
}

interface SessionView extends Omit<Session, "questions" | "shows" | "story"> {
  readonly shows: readonly Story[];
  readonly story: ToldStory | null;
  // Whether this client takes it.
  readonly held: boolean;
  readonly decided: number;
  readonly questions: readonly QuestionView[];
}

interface ColumnView {
  readonly label: string;
  readonly example: string | null;
  readonly required: boolean;
  readonly asks: ValueAsked;
}

interface ListView {
  readonly name: string;
  readonly say: string;
  // Whether its rows are added to ServiceNow, change a setting of ours, or are a person's work.
  readonly kind: ListKind;
  readonly columns: readonly ColumnView[];
  // As the client gave them, in the columns' order.
  readonly rows: readonly (readonly string[])[];
  // unknown: it uses a name no list has, which their ServiceNow may.
  readonly open: readonly {
    readonly row: number;
    readonly what: string;
    readonly unknown: boolean;
  }[];
}

export interface WorkshopView {
  readonly sessions: readonly SessionView[];
  readonly lists: readonly ListView[];
  readonly asked: number;
  readonly decided: number;
  // The points still open; none is ready for an install.
  readonly open: number;
  // How many defaults nobody answered, and what is open once they are taken.
  readonly silent: number;
  readonly openWithDefaults: number;
}

const SHAPES = {
  date: "a date such as 2027-05-01",
  email: "an email address",
  hours: "a number of hours",
} as const;

type Names = (list: string) => readonly string[];

const asksCell = (column: ListColumn, names: Names): ValueAsked => ({
  hint:
    column.is === null
      ? null
      : `${SHAPES[column.is]}${column.days === null ? "" : ", or of working days, such as 2 days"}`,
  choices:
    column.answers !== null
      ? Object.keys(column.answers)
      : column.in === null
        ? []
        : names(column.in),
  closed: column.answers !== null,
});

function asksValue(question: Question, names: Names): ValueAsked | null {
  const { setting, hours, lists, marks } = question;
  if (hours) return { hint: HOURS_HINT, choices: [], closed: false };
  if (question.kind === "confirm" || lists.length > 0 || marks !== null) return null;
  if (setting?.answers != null) {
    return { hint: null, choices: Object.keys(setting.answers), closed: true };
  }
  if (setting?.number != null) {
    const { least, most } = setting.number;
    return { hint: `a number from ${least} to ${most}`, choices: [], closed: false };
  }
  if (setting?.in != null) {
    return { hint: `from the list ${setting.in}`, choices: names(setting.in), closed: false };
  }
  const hint = setting?.timeZone === true ? "a time zone such as Europe/Lisbon" : null;
  return { hint, choices: [], closed: false };
}

export interface Examined {
  readonly client: string;
  readonly workshop: Workshop;
  readonly files: readonly DataFile[];
  readonly said: ClientAnswers;
  readonly checked: CheckedAnswers;
  readonly open: readonly OpenPoint[];
  readonly withDefaults: CheckedAnswers;
  readonly openWithDefaults: number;
}

function questionView(
  question: Question,
  { workshop, said, checked, open }: Examined,
  names: Names,
) {
  const mine = open.filter((point) => point.question === question.id);
  const answer = said.answers[question.id];
  const { id, topic, kind, why, who, module, exception, lists, marks } = question;
  return {
    ...{ id, topic, kind, why, who, module, exception, lists, marks },
    question: question.question,
    default: question.default,
    options: optionsOf(question),
    asks: asksValue(question, names),
    answer: answer?.answer ?? null,
    value: answer?.value ?? "",
    comment: answer?.comment ?? "",
    decided: checked.decided.has(id) && mine.length === 0,
    unfit: unfitted(workshop, said).get(id) ?? null,
    open: mine.filter((point) => point.list === null).map((point) => point.what),
  };
}

function listView(list: WorkshopList, { said, open, files }: Examined, names: Names): ListView {
  const entities = files.map((f) => f.entity);
  const columns = list.columns;
  return {
    name: list.name,
    say: list.say,
    kind: listKind(list, entities, entities),
    columns: columns.map((column) => ({
      label: column.label,
      example: column.example,
      required: column.required,
      asks: asksCell(column, names),
    })),
    rows: (said.lists[list.name] ?? []).map((row) => columns.map((c) => row[c.label] ?? "")),
    open: open.flatMap((point) =>
      point.list === list.name && point.row !== null
        ? [{ row: point.row, what: point.what, unknown: point.unknown === true }]
        : [],
    ),
  };
}

export function workshopView(examined: Examined): WorkshopView {
  const { workshop, said, open, withDefaults, openWithDefaults } = examined;
  const names: Names = (name) => {
    const first = workshop.lists.find((l) => l.name === name)?.columns[0]?.label ?? "";
    const all = [
      ...(said.lists[name] ?? []).map((row) => row[first] ?? ""),
      ...(said.known[name] ?? []),
    ];
    return [...new Set(all)].filter((n) => n !== "");
  };
  const sessions = workshop.sessions.map((session): SessionView => {
    const questions = session.questions.map((q) => questionView(q, examined, names));
    return {
      ...session,
      story: session.story === null ? null : toldStory(session.story, { ...examined, names }),
      held: !said.without.includes(session.id),
      decided: questions.filter((q) => q.decided).length,
      questions,
    };
  });
  const held = sessions.filter((s) => s.held);
  return {
    sessions,
    lists: workshop.lists.map((list) => listView(list, examined, names)),
    asked: held.reduce((sum, s) => sum + s.questions.length, 0),
    decided: held.reduce((sum, s) => sum + s.decided, 0),
    open: open.length,
    silent: [...withDefaults.decided.values()].filter((d) => d.silent).length,
    openWithDefaults,
  };
}
