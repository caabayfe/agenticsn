// The hours the client works, else ours, and how long that makes a working day. Pure.
import type { CheckedAnswers } from "./check-answers";
import { rangeOf } from "./check-values";
import { minuteOf } from "./working-time";
import { type Question, questionsOf, type Workshop } from "./workshop";

type Range = readonly [opens: string, closes: string];

const ourHours = (question: Question | undefined): Range =>
  rangeOf(question?.default ?? "") ?? ["09:00", "18:00"];

export function openHours(workshop: Workshop, checked: CheckedAnswers, id: string): Range {
  const question = questionsOf(workshop).find((q) => q.id === id);
  return rangeOf(checked.decided.get(id)?.value ?? "") ?? ourHours(question);
}

const minutesOf = ([opens, closes]: Range): number => minuteOf(closes) - minuteOf(opens);

// The minutes of a working day: the client's, and the one our own targets were written for.
export function workingDays(
  workshop: Workshop,
  checked: CheckedAnswers,
): { readonly theirs: number; readonly ours: number } {
  const question = questionsOf(workshop).find((q) => q.hours);
  return {
    theirs: minutesOf(openHours(workshop, checked, question?.id ?? "")),
    ours: minutesOf(ourHours(question)),
  };
}
