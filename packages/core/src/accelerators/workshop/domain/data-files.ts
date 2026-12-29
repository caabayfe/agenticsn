// The files an install takes, and the work left to a person, from what the client decided. Each
// file starts from the pack's own rows where every client starts from them. What a load may not do
// (it changes nothing the client's instance already has) is left to an administrator. Pure.
import type { DataEntity } from "../../pack/domain/manifest-types";
import type { ClientAnswers } from "./answers";
import {
  askedOf,
  type CheckedAnswers,
  type CheckedRow,
  type Decision,
  type OpenPoint,
} from "./check-answers";
import { rangeOf } from "./check-values";
import { columnNames } from "./check-workshop";
import {
  type CellSource,
  EXISTING,
  type Question,
  type Workshop,
  type WorkshopList,
  type Write,
} from "./workshop";

type Row = Readonly<Record<string, string>>;

// A data file the pack loads, with the rows every client starts from.
export interface DataFile {
  readonly entity: DataEntity;
  readonly header: readonly string[];
  readonly rows: readonly Row[];
}

export interface HandWork {
  readonly title: string;
  readonly say: readonly string[];
  readonly rows: readonly Row[];
}

export interface Prepared {
  // A name two answers would share once stored: found only here.
  readonly open: readonly OpenPoint[];
  // By file name.
  readonly files: ReadonlyMap<string, string>;
  readonly hand: readonly HandWork[];
}

export const dataFile = (
  entity: DataEntity,
  own: {
    readonly columns: readonly string[];
    readonly rows: readonly (readonly string[])[];
  } | null,
): DataFile => {
  const header = own === null ? columnNames(entity) : own.columns;
  const rows = (own?.rows ?? []).map((cells) =>
    Object.fromEntries(header.map((column, i) => [column, cells[i] ?? ""])),
  );
  return { entity, header, rows };
};

const quoted = (cell: string): string =>
  /[",\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;

const csv = (header: readonly string[], rows: readonly Row[]): string =>
  [header, ...rows.map((row) => header.map((name) => row[name] ?? ""))]
    .map((cells) => `${cells.map(quoted).join(",")}\n`)
    .join("");

// The value a choice is stored with, from the label people see.
export const codeOf = (label: string): string =>
  label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 40);

const inHours = (text: string): number => Number(text.replace(",", "."));

// A target's name with other hours in its brackets: "P3 (4 business hours)" with 6.
function retitled(name: string, hours: number): string {
  const unit = name.includes("business") ? "business hours" : "h";
  const shown = hours < 1 ? `${Math.round(hours * 60)} min` : `${hours} ${unit}`;
  return name.replace(/\([^)]*\)$/, `(${shown})`);
}

// What is being put together.
interface Work {
  readonly workshop: Workshop;
  readonly checked: CheckedAnswers;
  readonly rows: Map<string, Row[]>;
  readonly keys: ReadonlyMap<string, readonly string[]>;
  readonly settings: Row[];
  readonly open: OpenPoint[];
  readonly hand: HandWork[];
  // The label each stored value came from.
  readonly codes: Map<string, string>;
}

// One row by its key: a later one completes it, as a load does.
function put(work: Work, file: string, row: Row): void {
  const rows = work.rows.get(file) ?? [];
  const key = work.keys.get(file) ?? [];
  const at = rows.findIndex((r) => key.every((k) => (r[k] ?? "") === (row[k] ?? "")));
  work.rows.set(file, at < 0 ? [...rows, row] : rows.with(at, { ...rows[at], ...row }));
}

const isThere = ({ workshop, checked }: Work, list: string, name: string): boolean => {
  const first = workshop.lists.find((l) => l.name === list)?.columns[0]?.label ?? "";
  return (checked.lists.get(list) ?? []).some(
    ({ cells }) => cells[first] === name && cells[EXISTING.label] === "Yes",
  );
};

// A row of a list, as a cell is made from it.
interface Place {
  readonly question: string;
  readonly list: WorkshopList;
  readonly row: CheckedRow;
}

// Two labels stored alike are one choice to ServiceNow.
function stored(work: Work, label: string, { question, list, row }: Place): string {
  if (label === "") return "";
  const code = codeOf(label);
  const taken = work.codes.get(code) ?? label.toLowerCase();
  const say = (what: string) =>
    work.open.push({ question, list: list.name, row: row.row, what: `"${label}" ${what}` });
  if (code === "") say("needs a name with letters or digits");
  else if (taken !== label.toLowerCase()) say(`is too close to "${taken}": both would be ${code}`);
  work.codes.set(code, taken);
  return code;
}

function placeIn(work: Work, label: string, { list }: Place): string {
  const labels = (work.checked.lists.get(list.name) ?? []).flatMap((r) => Object.values(r.cells));
  return String(10 * ([...new Set(labels)].indexOf(label) + 1));
}

function cell(
  work: Work,
  { from, as, by }: CellSource,
  value: (from: string) => string,
  place: Place | null,
): string {
  const text = value(from);
  if (as === "opens" || as === "closes") {
    // A Monday: the pack's own working hours start there, and repeat on weekdays.
    return `2026-01-05 ${rangeOf(text)?.[as === "opens" ? 0 : 1] ?? ""}:00`;
  }
  if (as === "dayStart") return `${text} 00:00:00`;
  if (as === "dayEnd") return `${text} 23:59:59`;
  if (as === "minutes") return String(Math.round(inHours(text) * 60));
  if (as === "retitled") return retitled(text, inHours(value(by ?? "")));
  if (as === null || place === null) return text;
  return as === "code" ? stored(work, text, place) : placeIn(work, text, place);
}

const rowFor = (
  work: Work,
  write: Write,
  value: (from: string) => string,
  place: Place | null,
): Row =>
  Object.fromEntries(
    Object.entries(write.columns).map(([column, source]) => [
      column,
      typeof source === "string" ? source : cell(work, source, value, place),
    ]),
  );

const LEFT =
  "ServiceNow already has these, and an install changes nothing there. Add this by hand.";

// The client's rows take the place of the pack's own ones, where the list says so.
function clear(work: Work, { replaces }: WorkshopList): void {
  if (replaces === null) return;
  const theirs = Object.entries(replaces.where);
  const kept = (work.rows.get(replaces.file) ?? []).filter(
    (row) => !theirs.every(([column, is]) => row[column] === is),
  );
  work.rows.set(replaces.file, kept);
}

// Writes one row of a list, and gives what only a person can add.
function writeRow(work: Work, place: Place): readonly Row[] {
  const { list, row } = place;
  const column = (label: string) => list.columns.find((c) => c.label === label);
  const value = (label: string): string => {
    const text = row.cells[label] ?? "";
    return column(label)?.answers?.[text] ?? text;
  };
  const wanted = list.writes.filter((w) => w.when === null || value(w.when) !== "");
  return wanted.flatMap((write) => {
    const made = rowFor(work, write, value, place);
    const there = write.notExisting.some((label) =>
      isThere(work, column(label)?.in ?? list.name, row.cells[label] ?? ""),
    );
    if (there) return [made];
    put(work, write.file, made);
    return [];
  });
}

function writeList(work: Work, list: WorkshopList, question: string): void {
  const rows = work.checked.lists.get(list.name) ?? [];
  if (rows.length === 0) return;
  clear(work, list);
  const left = rows.flatMap((row) => writeRow(work, { question, list, row }));
  if (left.length > 0) work.hand.push({ title: list.name, say: [LEFT], rows: left });
}

function writeAnswer(work: Work, question: Question, decision: Decision): void {
  if (decision.answer !== "change" && decision.answer !== "provided") return;
  const { setting, id, topic, hand } = question;
  if (setting !== null && decision.setting !== setting.shipped) {
    work.settings.push({ property: setting.property, value: decision.setting });
  }
  const value = setting === null ? decision.value : decision.setting;
  const title = `${id} ${topic}`;
  for (const write of question.writes) {
    const row = rowFor(work, write, () => value, null);
    if (setting?.in != null && isThere(work, setting.in, value)) {
      work.hand.push({ title, say: [LEFT], rows: [row] });
    } else put(work, write.file, row);
  }
  if (hand === null) return;
  const said = [decision.value, decision.comment].filter((text) => text !== "");
  work.hand.push({
    title,
    say: [`${hand}.`, ...said.map((text) => `The client says: ${text}`)],
    rows: question.lists.flatMap((name) =>
      (work.checked.lists.get(name) ?? []).map(({ cells }) => cells),
    ),
  });
}

export function prepareFiles(
  workshop: Workshop,
  said: ClientAnswers,
  checked: CheckedAnswers,
  files: readonly DataFile[],
): Prepared {
  const work: Work = {
    workshop,
    checked,
    rows: new Map(files.map((f) => [f.entity.entity, [...f.rows]])),
    keys: new Map(files.map((f) => [f.entity.entity, f.entity.key])),
    settings: [],
    open: [],
    hand: [],
    codes: new Map(),
  };
  const asked = askedOf(workshop, said);
  for (const list of workshop.lists) {
    const question = asked.find((q) => q.lists.includes(list.name));
    if (question !== undefined) writeList(work, list, question.id);
  }
  for (const question of asked) {
    const decision = checked.decided.get(question.id);
    if (decision !== undefined) writeAnswer(work, question, decision);
  }
  const made = files.map(
    ({ entity, header }) => [entity.file, csv(header, work.rows.get(entity.entity) ?? [])] as const,
  );
  const settings = csv(["property", "value"], work.settings);
  return {
    open: work.open,
    hand: work.hand,
    files: new Map([...made, ["settings.csv", settings] as const]),
  };
}
