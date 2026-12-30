// When a number of working hours has passed, Monday to Friday, and how a person says it. Pure.
import { WEEKDAYS } from "./story";

export interface WorkingHours {
  // Minutes of the day.
  readonly opens: number;
  readonly closes: number;
}

export interface Moment {
  // Days since a Monday.
  readonly day: number;
  readonly minute: number;
}

const DAY = 24 * 60;

export const minuteOf = (clock: string): number => {
  const [hours = 0, minutes = 0] = clock.split(":").map(Number);
  return hours * 60 + minutes;
};

const isWeekend = (day: number): boolean => day % 7 > 4;

// The first moment, from this one, at which the clock runs.
function running({ day, minute }: Moment, { opens, closes }: WorkingHours): Moment {
  let at =
    minute < closes ? { day, minute: Math.max(minute, opens) } : { day: day + 1, minute: opens };
  while (isWeekend(at.day)) at = { day: at.day + 1, minute: opens };
  return at;
}

export function after(start: Moment, minutes: number, hours: WorkingHours): Moment {
  let left = minutes;
  let at = running(start, hours);
  while (left > hours.closes - at.minute) {
    left -= hours.closes - at.minute;
    at = running({ day: at.day + 1, minute: 0 }, hours);
  }
  return { day: at.day, minute: at.minute + left };
}

const two = (n: number): string => String(n).padStart(2, "0");

const clockOf = (minute: number): string =>
  `${two(Math.floor((minute % DAY) / 60))}:${two(Math.round(minute) % 60)}`;

const weekOf = (day: number): number => Math.floor(day / 7);

// "Friday at 09:02", "Tuesday next week at 09:02".
export function momentInWords({ day, minute }: Moment, start: Moment): string {
  const weeks = weekOf(day) - weekOf(start.day);
  const later = weeks === 0 ? "" : weeks === 1 ? " next week" : ` in ${weeks} weeks`;
  return `${WEEKDAYS[day % 7] ?? ""}${later} at ${clockOf(minute)}`;
}

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? "" : "s"}`;

// "3 working days", "4 working hours", "30 minutes".
export function lengthInWords(minutes: number, { opens, closes }: WorkingHours): string {
  const day = closes - opens;
  if (minutes >= day && minutes % day === 0) return counted(minutes / day, "working day");
  if (minutes < 60) return counted(minutes, "minute");
  return counted(Math.round((minutes / 60) * 100) / 100, "working hour");
}
