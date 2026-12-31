// The two pages an install's files come with: what the client signs, and what is left to a person.
import { table } from "../../plan/domain/markdown-table";
import type { ClientAnswers } from "./answers";
import { askedOf, type CheckedAnswers, type Decision } from "./check-answers";
import { listsInWords } from "./check-values";
import type { HandWork } from "./data-files";
import type { Question, Workshop } from "./workshop";

const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

const rowsTable = (rows: readonly Readonly<Record<string, string>>[]): string[] => {
  const labels = Object.keys(rows[0] ?? {});
  if (labels.length === 0) return [];
  return [
    "",
    ...table(
      labels,
      rows.map((row) => labels.map((label) => oneLine(row[label] ?? ""))),
    ),
  ];
};

export const handWorkPage = (hand: readonly HandWork[]): string =>
  [
    "# What is left to do by hand",
    "",
    hand.length === 0
      ? "Nothing."
      : "After the install, in ServiceNow. Tick each one when it is done.",
    ...hand.flatMap(({ title, say, rows }) => [
      "",
      `## [ ] ${title}`,
      "",
      ...say.map(oneLine),
      ...rowsTable(rows),
    ]),
    "",
  ].join("\n");

function howDecided(question: Question, { answer, value, silent }: Decision): [string, string] {
  if (answer === "accept") {
    return [question.default ?? "", silent ? "Our default, by silence" : "Our default, accepted"];
  }
  if (answer === "yes") return ["Yes", "The client's"];
  if (answer === "no") return ["No", "The client's"];
  if (answer === "none") return ["None", "The client's"];
  const lists = [...question.lists, ...(question.marks === null ? [] : [question.marks.list])];
  const elsewhere = lists.length > 0 ? `See ${listsInWords(lists)}` : "See the comment";
  return [value === "" ? elsewhere : value, "The client's"];
}

export function decisionsPage(
  workshop: Workshop,
  client: string,
  said: ClientAnswers,
  { decided, lists }: CheckedAnswers,
): string {
  const rows = askedOf(workshop, said).flatMap((question) => {
    const decision = decided.get(question.id);
    if (decision === undefined) return [];
    const [what, how] = howDecided(question, decision);
    const cells = [question.id, question.topic, question.question, what, how, decision.comment];
    return [cells.map(oneLine)];
  });
  const without = workshop.sessions.filter((s) => said.without.includes(s.id));
  return [
    `# ${workshop.title}: what ${client} decided`,
    "",
    ...(without.length === 0
      ? []
      : [`Not part of this project: ${without.map((s) => s.title).join(", ")}.`, ""]),
    ...table(["No.", "Topic", "Question", "Decision", "How", "Comment"], rows),
    ...[...lists].flatMap(([name, all]) =>
      all.length === 0 ? [] : ["", `## ${name}`, ...rowsTable(all.map(({ cells }) => cells))],
    ),
    "",
  ].join("\n");
}
