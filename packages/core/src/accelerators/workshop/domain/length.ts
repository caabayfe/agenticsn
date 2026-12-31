// A length of time as a person writes it in a list: "4" or "0,5" hours, "2 days". A day is a working
// day, as long as the client's own (ADR-0094). Pure.

export interface Length {
  readonly count: number;
  readonly unit: "hour" | "day";
}

const WRITTEN = /^(\d*[.,]?\d+)(\s*days?)?$/i;

export function lengthFrom(text: string): Length | null {
  const [, count = "", days] = WRITTEN.exec(text) ?? [];
  if (count === "") return null;
  return { count: Number(count.replace(",", ".")), unit: days === undefined ? "hour" : "day" };
}

// `day`: how many minutes a working day has.
export const minutesIn = ({ count, unit }: Length, day: number): number =>
  Math.round(count * (unit === "day" ? day : 60));

export const NO_TIME: Length = { count: 0, unit: "hour" };

function inName({ count, unit }: Length, business: boolean): string {
  if (unit === "day") return `${count} business day${count === 1 ? "" : "s"}`;
  if (count < 1) return `${Math.round(count * 60)} min`;
  return `${count} ${business ? "business hours" : "h"}`;
}

// A target's name with another length in its brackets: "P3 (4 business hours)" with 6.
export const retitled = (name: string, length: Length): string =>
  name.replace(/\([^)]*\)$/, `(${inName(length, name.includes("business"))})`);
