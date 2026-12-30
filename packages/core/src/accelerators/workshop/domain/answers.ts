// What a client said in a workshop, as it is kept, and the changes a person makes to it. An answer
// that is incomplete is kept too: check-answers.ts says what is still open. Pure.
import { InvalidInputError } from "../../../kernel/errors";
import { fieldsOf, trimmedText } from "../../../kernel/untyped";
import { AnswersUnreadableError } from "./errors";
import { type Question, questionsOf, type Workshop, type WorkshopList } from "./workshop";

const ANSWERS_VERSION = 1;

export const ANSWER_WORDS = [
  "yes",
  "no",
  "accept",
  "change",
  "provided",
  "none",
  "discuss",
] as const;
export type AnswerWord = (typeof ANSWER_WORDS)[number];

export interface Answer {
  readonly answer: AnswerWord;
  // As the client says it.
  readonly value: string;
  readonly comment: string;
}

// A row of a list, by column label.
export type ListRow = Readonly<Record<string, string>>;

export interface ClientAnswers {
  // By question id.
  readonly answers: Readonly<Record<string, Answer>>;
  // By list name.
  readonly lists: Readonly<Record<string, readonly ListRow[]>>;
  // The sessions this client does without.
  readonly without: readonly string[];
  // Names their ServiceNow has and no row gives, by list: rows may name them (ADR-0092).
  readonly known: Readonly<Record<string, readonly string[]>>;
  // What they call the things a story names (ADR-0093), by the word's id.
  readonly words: Readonly<Record<string, string>>;
}

export const NO_ANSWERS: ClientAnswers = {
  answers: {},
  lists: {},
  without: [],
  known: {},
  words: {},
};

export function optionsOf({ kind, none }: Question): readonly AnswerWord[] {
  if (kind === "confirm") return ["yes", "no"];
  if (kind === "standard") return ["accept", "discuss"];
  if (kind === "default") return ["accept", "change", "discuss"];
  return none ? ["provided", "none", "discuss"] : ["provided", "discuss"];
}

const isAnswerWord = (text: string): text is AnswerWord =>
  ANSWER_WORDS.some((word) => word === text);

function answerFrom(value: unknown): Answer | null {
  const fields = fieldsOf(value);
  const answer = trimmedText(fields?.["answer"]);
  if (!isAnswerWord(answer)) return null;
  return {
    answer,
    value: trimmedText(fields?.["value"]),
    comment: trimmedText(fields?.["comment"]),
  };
}

const rowFrom = (value: unknown): ListRow =>
  Object.fromEntries(
    Object.entries(fieldsOf(value) ?? {}).map(([label, cell]) => [label, trimmedText(cell)]),
  );

// The answers as they were kept; null is a client nobody answered for yet.
export function answersFrom(document: unknown, file: string): ClientAnswers {
  if (document === null) return NO_ANSWERS;
  const fields = fieldsOf(document);
  const version = fields?.["version"];
  if (typeof version !== "number") throw new AnswersUnreadableError(file, "it holds no answers");
  if (version > ANSWERS_VERSION) {
    throw new AnswersUnreadableError(file, "a newer snagentic wrote it");
  }
  const answers = Object.entries(fieldsOf(fields?.["answers"]) ?? {}).flatMap(([id, said]) => {
    const answer = answerFrom(said);
    return answer === null ? [] : [[id, answer] as const];
  });
  const lists = Object.entries(fieldsOf(fields?.["lists"]) ?? {}).map(
    ([name, rows]) => [name, Array.isArray(rows) ? rows.map(rowFrom) : []] as const,
  );
  const without = fields?.["without"];
  const known = Object.entries(fieldsOf(fields?.["known"]) ?? {}).map(
    ([name, names]) => [name, Array.isArray(names) ? names.map(trimmedText) : []] as const,
  );
  return {
    answers: Object.fromEntries(answers),
    lists: Object.fromEntries(lists),
    without: Array.isArray(without) ? without.map(trimmedText) : [],
    known: Object.fromEntries(known),
    words: rowFrom(fields?.["words"]),
  };
}

export const answersDocument = (pack: string, client: string, answers: ClientAnswers) => ({
  version: ANSWERS_VERSION,
  pack,
  client,
  ...answers,
});

export interface AnswersChange {
  readonly question?: {
    readonly id: string;
    readonly answer: AnswerWord;
    readonly value: string;
    readonly comment: string;
  };
  readonly list?: {
    readonly name: string;
    // The rows, as copied from a spreadsheet.
    readonly table: readonly (readonly string[])[];
    // The row they take the place of, from 1; null adds them after the others.
    readonly row: number | null;
    // They take the place of the whole list.
    readonly replace: boolean;
  };
  readonly session?: { readonly id: string; readonly held: boolean };
  // An answer given inside a story, by the words it is offered in (ADR-0093).
  readonly offer?: { readonly question: string; readonly say: string };
  // What the client calls the things the stories name, by the word's id.
  readonly words?: Readonly<Record<string, string>>;
  // A name of a list as ServiceNow has it: every row that uses the first one then uses it.
  readonly rename?: { readonly list: string; readonly from: string; readonly to: string };
}

const plain = (heading: string): string =>
  heading
    .replace(/\s*\*$/, "")
    .trim()
    .toLowerCase();

// Copied cells as rows of the list. A first line that holds only headings says which column is
// which; without one, the columns are in the list's own order.
export function rowsOf(
  list: WorkshopList,
  table: readonly (readonly string[])[],
): readonly ListRow[] {
  const labels = list.columns.map((c) => c.label);
  const [first = []] = table;
  const heads = first.map((cell) => labels.find((label) => plain(label) === plain(cell)) ?? null);
  const headed = first.some((cell) => cell !== "") && !heads.includes(null);
  const order = headed ? heads : labels;
  return (headed ? table.slice(1) : table).flatMap((cells, i) => {
    const said = cells.map((cell) => cell.trim());
    if (said.every((cell) => cell === "")) return [];
    if (said.slice(order.length).some((cell) => cell !== "")) {
      throw new InvalidInputError(
        `line ${i + (headed ? 2 : 1)} has more cells than the ${order.length} columns of ${list.name}: ${labels.join(", ")}`,
      );
    }
    return [Object.fromEntries(order.map((label, at) => [label ?? "", said[at] ?? ""]))];
  });
}

function withQuestion(
  workshop: Workshop,
  said: ClientAnswers,
  change: NonNullable<AnswersChange["question"]>,
): ClientAnswers {
  const question = questionsOf(workshop).find((q) => q.id === change.id);
  if (question === undefined) throw new InvalidInputError(`there is no question ${change.id}`);
  const options = optionsOf(question);
  if (!options.includes(change.answer)) {
    throw new InvalidInputError(`${change.id} takes ${options.join(", ")}, not ${change.answer}`);
  }
  const { answer, value, comment } = change;
  const kept = { answer, value: value.trim(), comment: comment.trim() };
  return { ...said, answers: { ...said.answers, [change.id]: kept } };
}

function changedRows(
  before: readonly ListRow[],
  rows: readonly ListRow[],
  { name, row, replace }: NonNullable<AnswersChange["list"]>,
): readonly ListRow[] {
  if (replace) return rows;
  if (row === null) return [...before, ...rows];
  if (before[row - 1] === undefined) throw new InvalidInputError(`${name} has no row ${row}`);
  return before.toSpliced(row - 1, 1, ...rows);
}

// The list with these rows. Rows are an answer: the question that asks for the list is then the
// client's to change, unless it is still to settle.
function withRows(
  said: ClientAnswers,
  question: Question,
  name: string,
  rows: readonly ListRow[],
): ClientAnswers {
  const next = { ...said, lists: { ...said.lists, [name]: rows } };
  const before = said.answers[question.id];
  if (rows.length === 0 || before?.answer === "discuss") return next;
  const answer = question.kind === "provide" ? "provided" : "change";
  const kept: Answer = { value: "", comment: "", ...before, answer };
  return { ...next, answers: { ...said.answers, [question.id]: kept } };
}

// The answers with the lists as a workbook leaves them.
export const withLists = (
  workshop: Workshop,
  said: ClientAnswers,
  lists: ReadonlyMap<string, readonly ListRow[]>,
): ClientAnswers =>
  [...lists].reduce((answers, [name, rows]) => {
    const question = questionsOf(workshop).find((q) => q.lists.includes(name));
    return question === undefined ? answers : withRows(answers, question, name, rows);
  }, said);

function withList(
  workshop: Workshop,
  said: ClientAnswers,
  change: NonNullable<AnswersChange["list"]>,
): ClientAnswers {
  const list = workshop.lists.find((l) => l.name === change.name);
  const question = questionsOf(workshop).find((q) => q.lists.includes(change.name));
  if (list === undefined || question === undefined) {
    throw new InvalidInputError(
      `there is no list ${change.name}: ${workshop.lists.map((l) => l.name).join(", ")}`,
    );
  }
  const rows = changedRows(said.lists[list.name] ?? [], rowsOf(list, change.table), change);
  return withRows(said, question, list.name, rows);
}
function withSession(
  workshop: Workshop,
  said: ClientAnswers,
  { id, held }: NonNullable<AnswersChange["session"]>,
): ClientAnswers {
  const session = workshop.sessions.find((s) => s.id === id);
  if (session === undefined) {
    const known = workshop.sessions.map((s) => s.id);
    throw new InvalidInputError(`there is no session ${id}: ${known.join(", ")}`);
  }
  if (session.always && !held) throw new InvalidInputError(`the session ${id} is always held`);
  const others = said.without.filter((s) => s !== id);
  return { ...said, without: held ? others : [...others, id] };
}

// The same person, or the same team, under the name ServiceNow has. A row of that name that is
// there already stays the only one.
function withName(
  workshop: Workshop,
  said: ClientAnswers,
  { list: name, from, to }: NonNullable<AnswersChange["rename"]>,
): ClientAnswers {
  const first = workshop.lists.find((l) => l.name === name)?.columns[0]?.label;
  const isFrom = (cell: string | undefined) => cell?.toLowerCase() === from.toLowerCase();
  const has = (wanted: (cell: string | undefined) => boolean) =>
    (said.lists[name] ?? []).some((row) => wanted(row[first ?? ""]));
  if (first === undefined || to === "" || !has(isFrom)) {
    throw new InvalidInputError(`${name} has no row for ${from}`);
  }
  const twice = has((cell) => cell?.toLowerCase() === to.toLowerCase());
  const renamed = workshop.lists.map((list) => {
    const labels = list.columns
      .filter((c) => c.in === name || (list.name === name && c.label === first))
      .map((c) => c.label);
    const rows = (said.lists[list.name] ?? [])
      .filter((row) => !(twice && list.name === name && isFrom(row[first])))
      .map((row) => ({
        ...row,
        ...Object.fromEntries(labels.filter((l) => isFrom(row[l])).map((l) => [l, to])),
      }));
    return [list.name, rows] as const;
  });
  return { ...said, lists: { ...said.lists, ...Object.fromEntries(renamed) } };
}

export function changedAnswers(
  workshop: Workshop,
  before: ClientAnswers,
  change: AnswersChange,
): ClientAnswers {
  const { question, list, session, rename } = change;
  const asked = question === undefined ? before : withQuestion(workshop, before, question);
  const listed = list === undefined ? asked : withList(workshop, asked, list);
  const named = rename === undefined ? listed : withName(workshop, listed, rename);
  return session === undefined ? named : withSession(workshop, named, session);
}
