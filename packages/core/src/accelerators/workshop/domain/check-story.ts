// Whether a session's story fits its workshop (ADR-0093): it asks only what the session asks, offers
// only what the question takes, and uses only words something gives. Pure.
import { optionsOf } from "./answers";
import { cellValue, notInDays, settingValue } from "./check-values";
import {
  namesIn,
  namesUsed,
  type Offer,
  type Picture,
  type Scene,
  type SceneAsk,
  type SessionStory,
  type Shown,
} from "./story";
import type { Question, Session, Workshop, WorkshopList } from "./workshop";

const pictureTexts = ({ title, note, rows, buttons }: Picture): readonly string[] => [
  ...[title, note ?? ""],
  ...rows.flatMap((row) => [row.name, row.text]),
  ...buttons,
];

const shownTexts = ({ says, text, picture }: Partial<Shown>): readonly string[] => [
  ...[says ?? "", text ?? ""],
  ...(picture === undefined ? [] : pictureTexts(picture)),
];

const textsOf = (scene: Scene): readonly string[] => [
  ...[scene.title, scene.who, scene.when, scene.notes ?? "", scene.built ?? ""],
  ...shownTexts(scene),
  ...(scene.asks === null
    ? []
    : [scene.asks.say, ...scene.asks.offers.flatMap((o) => shownTexts(o.shows))]),
];

// A clock counts one of the story's times, and days one of its counts.
function pictureProblems({ kind, of }: Picture, story: SessionStory): string[] {
  const from = kind === "clock" ? story.times : kind === "days" ? story.counts : null;
  if (from === null) return of === null ? [] : [`a ${kind} counts nothing`];
  return from.some(({ id }) => id === of) ? [] : [`its ${kind} has no ${of ?? "of"} to count`];
}

function rowProblems(list: WorkshopList | undefined, row: Readonly<Record<string, string>>) {
  if (list === undefined) return ["is a row, and the question has no list, or several"];
  const labels = list.columns.map((c) => c.label);
  return [
    ...Object.keys(row)
      .filter((label) => !labels.includes(label))
      .map((label) => `has ${label}, which ${list.name} has not`),
    ...list.columns.flatMap((column) => {
      const cell = cellValue(column, row[column.label] ?? "");
      return cell.ok ? [] : [`${column.label} ${cell.why}`];
    }),
    ...notInDays(list, row),
  ];
}

function offerProblems({ gives }: Offer, question: Question, list: WorkshopList | undefined) {
  const word =
    gives.kind === "accept" ? "accept" : question.kind === "provide" ? "provided" : "change";
  if (!optionsOf(question).includes(word))
    return [`gives ${word}, which ${question.id} does not take`];
  if (gives.kind === "row") return rowProblems(list, gives.row);
  if (gives.kind !== "value") return [];
  if (question.setting === null) return ["is a value, and the question has no setting"];
  const value = settingValue(question.setting, gives.value, () => []);
  return value.ok ? [] : [value.why];
}

function askProblems(asks: SceneAsk, session: Session, workshop: Workshop): string[] {
  const question = session.questions.find((q) => q.id === asks.question);
  if (question === undefined) return [`the session has no question ${asks.question}`];
  const [name, ...others] = question.lists;
  const list = others.length > 0 ? undefined : workshop.lists.find((l) => l.name === name);
  return [
    ...(asks.offers.length < 2 ? ["it offers fewer than two answers"] : []),
    ...asks.offers.flatMap((offer) =>
      offerProblems(offer, question, list).map((problem) => `the offer ${offer.say} ${problem}`),
    ),
  ];
}

function sceneProblems(
  scene: Scene,
  story: SessionStory,
  session: Session,
  workshop: Workshop,
  modules: readonly string[],
): string[] {
  const names = namesIn(story);
  const pictures = [
    scene.picture,
    ...(scene.asks?.offers ?? []).flatMap((o) => o.shows.picture ?? []),
  ];
  const unknown = new Set(textsOf(scene).flatMap(namesUsed));
  return [
    ...pictures.flatMap((picture) => pictureProblems(picture, story)),
    ...[...unknown].filter((n) => !names.includes(n)).map((n) => `nothing gives {${n}}`),
    ...(scene.module === null || modules.includes(scene.module)
      ? []
      : [`the pack has no module ${scene.module}`]),
    ...(scene.asks === null ? [] : askProblems(scene.asks, session, workshop)),
  ].map((problem) => `scene ${scene.title}: ${problem}`);
}

function sourceProblems(story: SessionStory, workshop: Workshop): string[] {
  const questions = workshop.sessions.flatMap((s) => s.questions);
  const list = (name: string | null) => workshop.lists.find((l) => l.name === name);
  const hours = questions.find((q) => q.id === story.hours)?.hours === true;
  return [
    ...(hours ? [] : [`no question ${story.hours} asks for hours`]),
    ...story.words
      .filter((word) => word.list !== null && list(word.list) === undefined)
      .map((word) => `the word ${word.id}: there is no list ${word.list}`),
    ...story.counts
      .filter(({ question }) => questions.find((q) => q.id === question)?.setting?.number == null)
      .map((count) => `the count ${count.id}: ${count.question} asks for no number`),
    ...story.times.flatMap((time) => {
      if (time.list === null) return [];
      const labels = list(time.list)?.columns.map((c) => c.label) ?? [];
      return [...Object.keys(time.where), time.column ?? "column"]
        .filter((label) => !labels.includes(label))
        .map((label) => `the time ${time.id}: ${time.list} has no ${label}`);
    }),
  ];
}

export function storyProblems(
  session: Session,
  workshop: Workshop,
  modules: readonly string[],
): readonly string[] {
  const { story } = session;
  if (story === null) return [];
  const names = namesIn(story);
  const asked = story.scenes.flatMap((scene) => scene.asks?.question ?? []);
  const twice = (all: readonly string[]) => all.filter((name, at) => all.indexOf(name) !== at);
  return [
    ...sourceProblems(story, workshop),
    ...twice(names).map((name) => `two things are called ${name}`),
    ...twice(asked).map((id) => `it asks ${id} twice`),
    ...story.scenes.flatMap((s) => sceneProblems(s, story, session, workshop, modules)),
  ].map((problem) => `the story of ${session.id}: ${problem}`);
}
