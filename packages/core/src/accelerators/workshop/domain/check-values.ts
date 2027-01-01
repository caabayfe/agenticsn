// Whether what a client wrote can be used, and as what. Pure: nothing is guessed, and a name that
// is nearly another is named, not corrected.
import { type Length, lengthFrom } from "./length";
import type { Choices, ListColumn, QuestionSetting, WorkshopList } from "./workshop";

export type Checked =
  { readonly ok: true; readonly value: string } | { readonly ok: false; readonly why: string };

const good = (value: string): Checked => ({ ok: true, value });
const wrong = (why: string): Checked => ({ ok: false, why });

export const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

// "A", "A or B", "A, B or C".
const inWords = (names: readonly string[], last: "and" | "or"): string =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} ${last} ${names.at(-1) ?? ""}`;

// "the list People", "the lists People and Teams".
export const listsInWords = (names: readonly string[]): string =>
  `the list${names.length === 1 ? "" : "s"} ${inWords(names, "and")}`;

// How many letters apart two names are.
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, other] of [...b].entries()) {
      const swapped = (row[j] ?? 0) + (letter === other ? 0 : 1);
      next.push(Math.min((row[j + 1] ?? 0) + 1, (next[j] ?? 0) + 1, swapped));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
}

function nearest(name: string, names: readonly string[]): string {
  const [best] = names
    .map((n) => ({ n, apart: distance(name.toLowerCase(), n.toLowerCase()) }))
    .sort((a, b) => a.apart - b.apart);
  return best !== undefined && best.apart <= Math.max(1, name.length / 3)
    ? `. Did you mean "${best.n}"?`
    : "";
}

// A name of a list, written as it is there.
export function named(value: string, list: string, names: readonly string[]): Checked {
  const found = names.find((name) => same(name, value));
  return found === undefined
    ? wrong(`"${value}" is not on the list ${list}${nearest(value, names)}`)
    : good(found);
}

const chosen = (choices: Choices, value: string): string | undefined =>
  Object.keys(choices).find((label) => same(label, value));

const HOURS = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;

// The two ends of a range of hours.
export function rangeOf(text: string): readonly [opens: string, closes: string] | null {
  const [opens = "", closes = ""] = HOURS.test(text) ? text.split("-") : [];
  return opens < closes ? [opens, closes] : null;
}

export const HOURS_HINT = "hours such as 08:00-17:00";

export function settingValue(
  setting: QuestionSetting,
  value: string,
  names: (list: string) => readonly string[],
): Checked {
  const { answers, number, timeZone } = setting;
  if (answers !== null) {
    const label = chosen(answers, value);
    return label === undefined
      ? wrong(`must be ${inWords(Object.keys(answers), "or")}`)
      : good(answers[label] ?? "");
  }
  if (number !== null) {
    const said = /^\d+$/.test(value) ? Number(value) : Number.NaN;
    return said >= number.least && said <= number.most
      ? good(String(said * number.times))
      : wrong(`must be a whole number from ${number.least} to ${number.most}, without the unit`);
  }
  if (setting.in !== null) return named(value, setting.in, names(setting.in));
  return timeZone && !Intl.supportedValuesOf("timeZone").includes(value)
    ? wrong("must be a time zone such as Europe/Lisbon")
    : good(value);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function isDay(text: string): boolean {
  const date = new Date(DAY.test(text) ? `${text}T00:00:00Z` : Number.NaN);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text);
}

// A year of hours is more than any target.
const MOST_HOURS = 8_760;

const isLong = (length: Length | null, days: boolean): boolean => {
  if (length === null || (length.unit === "day" && !days)) return false;
  return length.count * 60 >= 1 && length.count <= MOST_HOURS;
};

const HOURS_ONLY = "must be a number of hours, such as 4 or 0.5";

// A row whose length is in working days, for a target that counts every hour.
export function notInDays({ columns }: WorkshopList, cells: Readonly<Record<string, string>>) {
  const target = cells[columns[0]?.label ?? ""] ?? "";
  return columns.flatMap(({ label, days }) =>
    days === null || days[target] !== undefined || lengthFrom(cells[label] ?? "")?.unit !== "day"
      ? []
      : [`${target} does not count working days: write hours`],
  );
}

const SHAPES = {
  date: { fits: isDay, why: "must be a date such as 2027-05-01" },
  email: {
    fits: (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text),
    why: "is not an email address",
  },
} as const;

// A cell of a list by its own column, before the names of other lists are looked up.
export function cellValue(column: ListColumn, text: string): Checked {
  if (text === "") return column.required ? wrong("is missing") : good("");
  if (column.answers !== null) {
    const label = chosen(column.answers, text);
    return label === undefined
      ? wrong(`must be ${inWords(Object.keys(column.answers), "or")}`)
      : good(label);
  }
  if (column.is === "hours") {
    const days = column.days !== null;
    const why = days ? `${HOURS_ONLY}, or of working days, such as 2 days` : HOURS_ONLY;
    return isLong(lengthFrom(text), days) ? good(text) : wrong(why);
  }
  const shape = column.is === null ? null : SHAPES[column.is];
  return shape === null || shape.fits(text) ? good(text) : wrong(shape.why);
}
