// What a client's answers come to: what was decided, and every point still open, with its question
// and its row. Nothing is guessed. Pure.
import {
  type AnswerWord,
  type ClientAnswers,
  type ListRow,
  optionsOf,
  type Answer as Said,
} from "./answers";
import {
  cellValue,
  HOURS_HINT,
  listsInWords,
  named,
  notInDays,
  rangeOf,
  settingValue,
} from "./check-values";
import type { Question, Workshop, WorkshopList } from "./workshop";

export interface OpenPoint {
  readonly question: string;
  // Where it is in a list; null for the answer itself.
  readonly list: string | null;
  readonly row: number | null;
  readonly what: string;
  // It uses a name that is on no list: ServiceNow may have it.
  readonly unknown?: true;
}

export interface Decision {
  readonly answer: AnswerWord;
  readonly value: string;
  // What the question's setting takes for it; empty where it has none.
  readonly setting: string;
  readonly comment: string;
  // Nobody answered, and the default was taken.
  readonly silent: boolean;
}

export interface CheckedRow {
  readonly row: number;
  readonly cells: ListRow;
}

export interface CheckedAnswers {
  readonly open: readonly OpenPoint[];
  // By question id.
  readonly decided: ReadonlyMap<string, Decision>;
  // The lists that count, by name: each cell written as its choice or its list has it.
  readonly lists: ReadonlyMap<string, readonly CheckedRow[]>;
}

// The questions asked of this client: those of the sessions it does not do without.
export const askedOf = (workshop: Workshop, said: ClientAnswers): readonly Question[] =>
  workshop.sessions.filter((s) => !said.without.includes(s.id)).flatMap((s) => s.questions);

// Why ours does not fit a question, by its id: it needs what the client says they do not have.
export function unfitted(workshop: Workshop, said: ClientAnswers): ReadonlyMap<string, string> {
  return new Map(
    askedOf(workshop, said).flatMap(({ id, topic, ifNone }) =>
      said.answers[id]?.answer === "none"
        ? (ifNone?.rulesOut ?? []).map(
            (other) => [other, `ours does not fit: ${id} (${topic}) was answered None`] as const,
          )
        : [],
    ),
  );
}

interface Reading {
  readonly rows: readonly CheckedRow[];
  readonly wrong: readonly (Pick<OpenPoint, "what" | "unknown"> & { readonly row: number })[];
}

function readRow(list: WorkshopList, row: number, said: ListRow): Reading {
  const checked = list.columns.map((column) => ({
    label: column.label,
    found: cellValue(column, said[column.label] ?? ""),
  }));
  const cells = Object.fromEntries(
    checked.map(({ label, found }) => [label, found.ok ? found.value : ""]),
  );
  const wrong = checked.flatMap(({ label, found }) => (found.ok ? [] : [`${label} ${found.why}`]));
  return {
    rows: [{ row, cells }],
    wrong: [...wrong, ...notInDays(list, cells)].map((what) => ({ row, what })),
  };
}

function repeats(list: WorkshopList, rows: readonly CheckedRow[]) {
  const first = new Map<string, number>();
  return rows.flatMap(({ row, cells }) => {
    const key = list.key.map((label) => (cells[label] ?? "").toLowerCase()).join("\n");
    const before = first.get(key);
    if (before === undefined) first.set(key, row);
    return before === undefined || key.startsWith("\n") || key === ""
      ? []
      : [{ row, what: `repeats row ${before}` }];
  });
}

const namesOf = (list: WorkshopList | undefined, rows: readonly CheckedRow[]) => {
  const first = list?.columns[0]?.label ?? "";
  return [...new Set(rows.map(({ cells }) => cells[first] ?? ""))].filter((name) => name !== "");
};

// Each name a list uses, on that name's own list and written as it is there.
function resolved(
  list: WorkshopList,
  { rows, wrong }: Reading,
  names: (list: string) => readonly string[],
): Reading {
  const more: { row: number; what: string; unknown: true }[] = [];
  const found = rows.map(({ row, cells }) => ({
    row,
    cells: Object.fromEntries(
      Object.entries(cells).map(([label, text]) => {
        const other = list.columns.find((c) => c.label === label)?.in ?? null;
        if (other === null || text === "") return [label, text];
        const name = named(text, other, names(other));
        if (!name.ok) more.push({ row, what: `${label}: ${name.why}`, unknown: true });
        return [label, name.ok ? name.value : text];
      }),
    ),
  }));
  return { rows: found, wrong: [...wrong, ...more, ...repeats(list, found)] };
}

// The lists that count: a list whose question was answered with our own value, or with None, is
// kept and not used.
function readLists(workshop: Workshop, said: ClientAnswers, asked: readonly Question[]) {
  const counts = workshop.lists.flatMap((list) => {
    const question = asked.find((q) => q.lists.includes(list.name));
    const answer = said.answers[question?.id ?? ""]?.answer;
    return question === undefined || answer === "accept" || answer === "none"
      ? []
      : [{ list, question: question.id }];
  });
  const read = new Map(
    counts.map(({ list }) => {
      const each = (said.lists[list.name] ?? []).map((row, i) => readRow(list, i + 1, row));
      const reading = { rows: each.flatMap((r) => r.rows), wrong: each.flatMap((r) => r.wrong) };
      return [list.name, reading] as const;
    }),
  );
  const names = (name: string) => [
    ...namesOf(
      workshop.lists.find((l) => l.name === name),
      read.get(name)?.rows ?? [],
    ),
    ...(said.known[name] ?? []),
  ];
  const lists = new Map<string, readonly CheckedRow[]>();
  const open: OpenPoint[] = [];
  for (const { list, question } of counts) {
    const done = resolved(list, read.get(list.name) ?? { rows: [], wrong: [] }, names);
    lists.set(list.name, done.rows);
    const sorted = done.wrong.toSorted((a, b) => a.row - b.row);
    open.push(...sorted.map((w) => ({ question, list: list.name, ...w })));
  }
  return { lists, open, names };
}

type Lists = ReturnType<typeof readLists>;

const markedRows = (question: Question, { lists }: Lists): number =>
  question.marks === null
    ? 0
    : (lists.get(question.marks.list) ?? []).filter(
        ({ cells }) => cells[question.marks?.column ?? ""] === question.marks?.is,
      ).length;

// Why the lists that hold the answer do not: null when they do.
function unlisted(question: Question, lists: Lists): string | null {
  const { marks } = question;
  if (marks !== null) {
    return markedRows(question, lists) > 0
      ? null
      : `no row of the list ${marks.list} says ${marks.is} under ${marks.column}`;
  }
  const empty = question.lists.filter((name) => (lists.lists.get(name) ?? []).length === 0);
  if (empty.length === 0) return null;
  return `${listsInWords(empty)} ${empty.length === 1 ? "is" : "are"} empty`;
}

// The client's own value, or why it cannot be used.
function given(question: Question, said: Said, lists: Lists): Decision | string {
  const { setting } = question;
  const { answer, value, comment } = said;
  const plainly = { answer, value, comment, setting: "", silent: false };
  if (question.marks !== null || question.lists.length > 0) {
    return unlisted(question, lists) ?? plainly;
  }
  if (question.hours) return rangeOf(value) === null ? `must be ${HOURS_HINT}` : plainly;
  if (setting === null)
    return value === "" && comment === "" ? "what they said is missing" : plainly;
  if (value === "") return "the value is missing";
  const taken = settingValue(setting, value, lists.names);
  return taken.ok ? { ...plainly, setting: taken.value } : taken.why;
}

// Nobody answered: ours is taken only when it is told to, and never where it does not fit.
function unanswered(
  { kind }: Question,
  acceptDefaults: boolean,
  unfit: string | null,
): Decision | string {
  if (unfit !== null) return unfit;
  const ours = kind === "default" || kind === "standard";
  return ours && acceptDefaults
    ? { answer: "accept", value: "", setting: "", comment: "", silent: true }
    : "not answered";
}

// Why an answer that brings no value of the client's leaves the question open; null when it settles
// it.
function unsettled(
  question: Question,
  { answer, comment }: Said,
  lists: Lists,
  unfit: string | null,
): string | null {
  if (answer === "discuss") return comment === "" ? "to settle" : `to settle: ${comment}`;
  if (answer === "accept") return unfit;
  if (answer === "no" && comment === "") {
    return "answered No: write who assessed it and what they decided";
  }
  const marked = answer === "none" ? markedRows(question, lists) : 0;
  return marked > 0
    ? `says None, but ${marked} of the list ${question.marks?.list} say ${question.marks?.is}`
    : null;
}

function decide(
  question: Question,
  said: Said,
  lists: Lists,
  unfit: string | null,
): Decision | string {
  const { answer, comment } = said;
  if (!optionsOf(question).includes(answer)) return "answered before the question changed";
  if (answer === "change" || answer === "provided") return given(question, said, lists);
  return (
    unsettled(question, said, lists, unfit) ?? {
      ...{ answer, value: "", setting: "", comment },
      silent: false,
    }
  );
}

export function checkAnswers(
  workshop: Workshop,
  said: ClientAnswers,
  // A default nobody answered is taken, after the date agreed with the client.
  acceptDefaults: boolean,
): CheckedAnswers {
  const asked = askedOf(workshop, said);
  const lists = readLists(workshop, said, asked);
  const unfit = unfitted(workshop, said);
  const decided = new Map<string, Decision>();
  const open: OpenPoint[] = [];
  for (const question of asked) {
    const answer = said.answers[question.id];
    const why = unfit.get(question.id) ?? null;
    const found =
      answer === undefined
        ? unanswered(question, acceptDefaults, why)
        : decide(question, answer, lists, why);
    if (typeof found === "string") {
      open.push({ question: question.id, list: null, row: null, what: found });
    } else decided.set(question.id, found);
    open.push(...lists.open.filter((point) => point.question === question.id));
  }
  return { open, decided, lists: lists.lists };
}
