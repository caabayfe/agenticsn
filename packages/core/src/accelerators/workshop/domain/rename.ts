// The same person, or the same team, under the name ServiceNow has (ADR-0092). Pure.

import { InvalidInputError } from "../../../kernel/errors";
import type { AnswersChange, ClientAnswers, ListRow } from "./answers";
import { questionsOf, type Workshop, type WorkshopList } from "./workshop";

type Rename = NonNullable<AnswersChange["rename"]>;

const same = (cell: string | undefined, name: string): boolean =>
  cell?.toLowerCase() === name.toLowerCase();

const keyOf = (list: WorkshopList, row: ListRow): string =>
  list.key.map((label) => (row[label] ?? "").toLowerCase()).join("\n");

// The rows with the new name where these columns held the old one. A row that then repeats another
// goes: a person who was in a team under both names is in it once.
function renamedRows(
  list: WorkshopList,
  labels: readonly string[],
  rows: readonly ListRow[],
  { from, to }: Rename,
): readonly ListRow[] {
  const old = (row: ListRow) => labels.filter((label) => same(row[label], from));
  const keys = new Set(rows.filter((row) => old(row).length === 0).map((row) => keyOf(list, row)));
  return rows.flatMap((row) => {
    const cells = old(row);
    const next = { ...row, ...Object.fromEntries(cells.map((label) => [label, to])) };
    if (!cells.some((label) => list.key.includes(label))) return [next];
    const key = keyOf(list, next);
    if (keys.has(key)) return [];
    keys.add(key);
    return [next];
  });
}

export function renamed(workshop: Workshop, said: ClientAnswers, change: Rename): ClientAnswers {
  const { list: name, from, to } = change;
  const first = workshop.lists.find((l) => l.name === name)?.columns[0]?.label;
  const known = (said.lists[name] ?? []).some((row) => same(row[first ?? ""], from));
  if (first === undefined || to === "" || !known) {
    throw new InvalidInputError(`${name} has no row for ${from}`);
  }
  const lists = workshop.lists.map((list) => {
    const labels = list.columns
      .filter((c) => c.in === name || (list.name === name && c.label === first))
      .map((c) => c.label);
    return [list.name, renamedRows(list, labels, said.lists[list.name] ?? [], change)] as const;
  });
  // An answer that is the name, such as the team that gets what nobody routes.
  const answers = questionsOf(workshop).flatMap(({ id, setting }) => {
    const answer = said.answers[id];
    return setting?.in === name && answer !== undefined && same(answer.value, from)
      ? [[id, { ...answer, value: to }] as const]
      : [];
  });
  // What a story calls it (ADR-0093).
  const words = workshop.sessions
    .flatMap((session) => session.story?.words ?? [])
    .filter((word) => word.list === name && same(said.words[word.id], from))
    .map((word) => [word.id, to] as const);
  return {
    ...said,
    words: { ...said.words, ...Object.fromEntries(words) },
    answers: { ...said.answers, ...Object.fromEntries(answers) },
    lists: { ...said.lists, ...Object.fromEntries(lists) },
  };
}
