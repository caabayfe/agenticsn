// An answer given inside a story (ADR-0093): which offer the client's answers come to, and what
// taking one changes. Pure.
import { InvalidInputError } from "../../../kernel/errors";
import type { ClientAnswers, ListRow } from "./answers";
import { same } from "./check-values";
import type { Offer, SceneAsk } from "./story";
import type { Question, Workshop, WorkshopList } from "./workshop";

export interface Asked {
  readonly asks: SceneAsk;
  readonly question: Question;
  // The list that holds the answer; null where a value does.
  readonly list: WorkshopList | null;
}

export function askedIn(workshop: Workshop, id: string): Asked | null {
  for (const { story, questions } of workshop.sessions) {
    const asks = story?.scenes.find((scene) => scene.asks?.question === id)?.asks;
    const question = questions.find((q) => q.id === id);
    if (asks == null || question === undefined) continue;
    const [name] = question.lists;
    return { asks, question, list: workshop.lists.find((l) => l.name === name) ?? null };
  }
  return null;
}

const rowIn = ({ gives }: Offer): ListRow | null => (gives.kind === "row" ? gives.row : null);

// Whether two rows are about the same thing.
const alike = (list: WorkshopList, a: ListRow, b: ListRow): boolean =>
  list.key.every((label) => same(a[label] ?? "", b[label] ?? ""));

// The client's row the offers are about, if they have one.
function ownRow({ asks, list }: Asked, said: ClientAnswers): ListRow | null {
  if (list === null) return null;
  const offered = asks.offers.map(rowIn).filter((row) => row !== null);
  const rows = said.lists[list.name] ?? [];
  return rows.find((row) => offered.some((other) => alike(list, row, other))) ?? null;
}

const equal = (a: ListRow, b: ListRow): boolean =>
  Object.keys(b).every((label) => same(a[label] ?? "", b[label] ?? ""));

export interface Standing {
  // open: nobody answered. later: to settle.
  readonly state: "open" | "ours" | "theirs" | "later";
  // The offer it comes to; null for an answer of their own, or none yet.
  readonly offer: Offer | null;
  // Their own answer, where no offer says it.
  readonly own: string | null;
}

export function standingOf(asked: Asked, said: ClientAnswers): Standing {
  const { offers } = asked.asks;
  const answer = said.answers[asked.question.id];
  const ours = offers.find((offer) => offer.gives.kind === "accept") ?? null;
  if (answer === undefined) return { state: "open", offer: null, own: null };
  if (answer.answer === "discuss") return { state: "later", offer: null, own: null };
  if (answer.answer === "accept") return { state: "ours", offer: ours, own: null };
  if (offers.some((offer) => rowIn(offer) !== null)) {
    const row = ownRow(asked, said);
    // They changed another row of the list: this one is still ours.
    if (row === null) return { state: "ours", offer: ours, own: null };
    const offer =
      offers.find((o) => {
        const offered = rowIn(o);
        return offered !== null && equal(row, offered);
      }) ?? null;
    const other = (asked.list?.columns ?? []).filter((c) => !asked.list?.key.includes(c.label));
    const own = other.map((c) => `${c.label}: ${row[c.label] ?? ""}`).join(", ");
    return { state: "theirs", offer, own: offer === null ? own : null };
  }
  const { value } = answer;
  const offer =
    offers.find(({ gives }) =>
      gives.kind === "value" ? same(gives.value, value) : gives.kind === "change",
    ) ?? null;
  return { state: "theirs", offer, own: offer === null ? value : null };
}

// The list with the offered row in the place of the one it is about, or without that one.
function rowsWith(asked: Asked, said: ClientAnswers, row: ListRow | null): readonly ListRow[] {
  const before = said.lists[asked.list?.name ?? ""] ?? [];
  const own = ownRow(asked, said);
  const others = before.filter((other) => other !== own);
  return row === null ? others : [...others, row];
}

export function withOffer(
  workshop: Workshop,
  said: ClientAnswers,
  { question: id, say }: { readonly question: string; readonly say: string },
): ClientAnswers {
  const asked = askedIn(workshop, id);
  const offer = asked?.asks.offers.find((o) => same(o.say, say));
  if (asked === null || offer === undefined) {
    const offers = asked?.asks.offers.map((o) => o.say).join(", ") ?? "";
    throw new InvalidInputError(
      asked === null ? `no story asks ${id}` : `${id} is offered as: ${offers}`,
    );
  }
  const { gives } = offer;
  const comment = said.answers[id]?.comment ?? "";
  const listed = asked.list !== null && asked.asks.offers.some((o) => rowIn(o) !== null);
  const rows = listed ? rowsWith(asked, said, rowIn(offer)) : [];
  // Another row of theirs is still their answer, when they take ours for this one.
  const ours = gives.kind === "accept" && rows.length === 0;
  const theirs = asked.question.kind === "provide" ? "provided" : "change";
  const answer = ours ? "accept" : theirs;
  const value = gives.kind === "value" ? gives.value : "";
  return {
    ...said,
    answers: { ...said.answers, [id]: { answer, value, comment } },
    lists: listed && asked.list !== null ? { ...said.lists, [asked.list.name]: rows } : said.lists,
  };
}

// What the client calls the things the stories name; an empty text goes back to the example.
export function withWords(
  workshop: Workshop,
  said: ClientAnswers,
  words: Readonly<Record<string, string>>,
): ClientAnswers {
  const known = workshop.sessions.flatMap((s) => s.story?.words.map((word) => word.id) ?? []);
  const unknown = Object.keys(words).find((id) => !known.includes(id));
  if (unknown !== undefined) {
    throw new InvalidInputError(`no story uses the word ${unknown}: ${known.join(", ")}`);
  }
  const all = Object.entries({ ...said.words, ...words }).map(([id, text]) => [id, text.trim()]);
  return { ...said, words: Object.fromEntries(all.filter(([, text]) => text !== "")) };
}
