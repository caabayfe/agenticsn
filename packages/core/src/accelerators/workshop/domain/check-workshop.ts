// Whether a workshop fits its own pack: everything it names exists, so that an answer never goes
// nowhere. Pure.
import type { DataEntity, Manifest } from "../../pack/domain/manifest-types";
import { storyProblems } from "./check-story";
import {
  type Question,
  questionsOf,
  type Workshop,
  type WorkshopList,
  type Write,
} from "./workshop";

const repeated = (what: string, names: readonly string[]): string[] =>
  [...new Set(names.filter((name, i) => names.indexOf(name) !== i))].map(
    (name) => `${what} ${name} is there twice`,
  );

// Every column a row of the file may fill.
export const columnNames = (entity: DataEntity): readonly string[] => [
  ...new Set([
    ...entity.key,
    ...entity.columns.map((c) => c.name),
    ...(entity.anchors ? ["sys_id"] : []),
  ]),
];

function writeProblems(
  write: Write,
  entities: ReadonlyMap<string, DataEntity>,
  // The columns a cell can be read from.
  from: readonly string[],
  // Whether the write makes the whole row, not only part of one of the pack's.
  whole: boolean,
): string[] {
  const entity = entities.get(write.file);
  if (entity === undefined) return [`the pack loads no ${write.file}.csv`];
  const has = columnNames(entity);
  const required = entity.columns.filter((c) => c.required).map((c) => c.name);
  // A key's column may be empty where it is not required.
  const must = whole ? required : entity.key;
  const cells = Object.values(write.columns).filter((cell) => typeof cell !== "string");
  const read = [
    ...cells.flatMap((cell) => (cell.by === null ? [cell.from] : [cell.from, cell.by])),
    ...(write.when === null ? [] : [write.when]),
  ];
  return [
    ...Object.keys(write.columns)
      .filter((column) => !has.includes(column))
      .map((column) => `${write.file}.csv has no column ${column}`),
    ...must
      .filter((column) => write.columns[column] === undefined)
      .map((column) => `${write.file}.csv needs ${column}`),
    ...read.filter((label) => !from.includes(label)).map((label) => `there is no ${label} to read`),
  ];
}

function placeProblems(question: Question): string[] {
  const { kind, setting, hand, marks, lists, writes } = question;
  const place = setting !== null || hand !== null || marks !== null;
  const goes = place || lists.length > 0 || writes.length > 0;
  if (kind === "confirm") return [];
  if (kind === "provide") {
    return [
      ...(question.default === null ? [] : ["a provide question has no default"]),
      ...(goes ? [] : ["its answer goes nowhere"]),
    ];
  }
  return [
    ...(question.default === null ? ["needs default, how it works in words"] : []),
    ...(kind === "default" && !goes ? ["its answer goes nowhere"] : []),
  ];
}

// None brings something only where it is an answer, and rules out only answers of ours.
function noneProblems({ none, ifNone }: Question, all: readonly Question[]): string[] {
  if (ifNone === null) return [];
  return [
    ...(none ? [] : ["it does not take None"]),
    ...ifNone.rulesOut.flatMap((id) => {
      const other = all.find((q) => q.id === id);
      if (other === undefined) return [`there is no question ${id} for None to rule out`];
      return other.default === null ? [`${id} has no answer of ours for None to rule out`] : [];
    }),
  ];
}

function questionProblems(
  question: Question,
  manifest: Manifest,
  lists: ReadonlyMap<string, WorkshopList>,
  entities: ReadonlyMap<string, DataEntity>,
  all: readonly Question[],
): string[] {
  const { setting, marks } = question;
  const module = manifest.capabilities.find((c) => c.id === question.module);
  const named = [...question.lists, setting?.in ?? "", marks?.list ?? ""].filter((n) => n !== "");
  const declared = module?.settings?.some((s) => s.property === setting?.property) ?? false;
  const column = lists.get(marks?.list ?? "")?.columns.find((c) => c.label === marks?.column);
  return [
    ...(question.module !== null && module === undefined
      ? [`the pack has no module ${question.module}`]
      : []),
    ...(setting !== null && !declared
      ? [`its module declares no setting ${setting.property}, so an install would not set it`]
      : []),
    ...named.filter((name) => !lists.has(name)).map((name) => `there is no list ${name}`),
    ...(marks !== null && column?.answers?.[marks.is] === undefined
      ? [`${marks.list} has no ${marks.column} that can be ${marks.is}`]
      : []),
    ...placeProblems(question),
    ...noneProblems(question, all),
    ...question.writes.flatMap((write) => writeProblems(write, entities, ["answer"], false)),
  ].map((problem) => `${question.id}: ${problem}`);
}

// Working days are hours, of targets the list has, and as long as the hours a question asks for.
function daysProblems(list: WorkshopList, hours: boolean): string[] {
  const [target] = list.columns;
  return list.columns.flatMap(({ label, is, days }) => {
    if (days === null) return [];
    return [
      ...(is === "hours" ? [] : ["only hours can be days"]),
      ...(hours ? [] : ["no question asks for the working hours"]),
      ...Object.keys(days)
        .filter((name) => target?.answers?.[name] === undefined)
        .map((name) => `${target?.label ?? ""} cannot be ${name}`),
    ].map((problem) => `${label}: ${problem}`);
  });
}

function listProblems(
  list: WorkshopList,
  names: readonly string[],
  asked: readonly string[],
  entities: ReadonlyMap<string, DataEntity>,
  hours: boolean,
): string[] {
  const labels = list.columns.map((c) => c.label);
  return [
    ...(asked.includes(list.name) ? [] : ["no question asks for it"]),
    ...repeated("column", labels),
    ...daysProblems(list, hours),
    ...list.key.filter((k) => !labels.includes(k)).map((k) => `it has no column ${k}`),
    ...list.columns.flatMap((c) =>
      c.in === null || names.includes(c.in) ? [] : [`${c.label}: there is no list ${c.in}`],
    ),
    ...(list.replaces === null || entities.has(list.replaces.file)
      ? []
      : [`the pack loads no ${list.replaces.file}.csv`]),
    ...list.writes.flatMap((write) => writeProblems(write, entities, labels, true)),
  ].map((problem) => `list ${list.name}: ${problem}`);
}

export function workshopProblems(workshop: Workshop, manifest: Manifest): readonly string[] {
  const questions = questionsOf(workshop);
  const lists = new Map(workshop.lists.map((list) => [list.name, list]));
  const entities = new Map(
    manifest.capabilities.flatMap((c) => c.data.map((entity) => [entity.entity, entity])),
  );
  const asked = questions.flatMap((q) => q.lists);
  const hours = questions.some((q) => q.hours);
  const modules = manifest.capabilities.map((c) => c.id);
  return [
    ...repeated(
      "session",
      workshop.sessions.map((s) => s.id),
    ),
    ...repeated(
      "question",
      questions.map((q) => q.id),
    ),
    ...repeated(
      "list",
      workshop.lists.map((l) => l.name),
    ),
    ...repeated("the question for the list", asked),
    ...workshop.sessions.flatMap((s) =>
      s.built === null || modules.includes(s.built)
        ? []
        : [`session ${s.id}: the pack has no module ${s.built}`],
    ),
    ...workshop.sessions.flatMap((s) => storyProblems(s, workshop, modules)),
    ...questions.flatMap((q) => questionProblems(q, manifest, lists, entities, questions)),
    ...workshop.lists.flatMap((l) => listProblems(l, [...lists.keys()], asked, entities, hours)),
  ];
}
