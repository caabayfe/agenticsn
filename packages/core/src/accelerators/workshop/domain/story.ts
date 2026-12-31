// A session told as a story (ADR-0093): scenes about people, with the session's own questions asked
// inside the scenes they change. As workshop.yaml says it. Pure data.

import type { Length } from "./length";

export const PICTURES = ["form", "route", "clock", "ticket", "days", "email"] as const;
export type PictureKind = (typeof PICTURES)[number];

export interface PictureRow {
  readonly name: string;
  readonly text: string;
  // Of a clock: how much of its time has passed, in percent.
  readonly share: number | null;
  // What the scene is about.
  readonly mark: boolean;
}

export interface Picture {
  readonly kind: PictureKind;
  readonly title: string;
  readonly note: string | null;
  // The time a clock counts, or the count of the days.
  readonly of: string | null;
  // The weekday the days start on, from 0; null is the day the story starts.
  readonly from: number | null;
  readonly rows: readonly PictureRow[];
  readonly buttons: readonly string[];
}

// What a scene shows; an offer may bring its own.
export interface Shown {
  readonly says: string;
  readonly text: string;
  readonly picture: Picture;
}

// An answer, in plain words.
export interface Offer {
  readonly say: string;
  // Ours; the client's own value; a row of the question's list; or only that it differs.
  readonly gives:
    | { readonly kind: "accept" }
    | { readonly kind: "value"; readonly value: string }
    | { readonly kind: "row"; readonly row: Readonly<Record<string, string>> }
    | { readonly kind: "change" };
  readonly shows: Partial<Shown>;
}

export interface SceneAsk {
  readonly question: string;
  readonly say: string;
  // What it is called among the decisions.
  readonly topic: string;
  readonly offers: readonly Offer[];
}

export interface Scene extends Shown {
  readonly title: string;
  readonly who: string;
  readonly when: string;
  readonly asks: SceneAsk | null;
  // For the consultant alone.
  readonly notes: string | null;
  // For the architect: how it is built, and the module that does it.
  readonly built: string | null;
  readonly module: string | null;
}

// Something the client calls by their own name.
interface StoryWord {
  readonly id: string;
  readonly say: string;
  readonly example: string;
  // The list whose names are offered for it.
  readonly list: string | null;
}

// A time of the client's working hours: ours, unless a row of a list says otherwise.
export interface StoryTime {
  readonly id: string;
  readonly long: Length;
  readonly list: string | null;
  readonly where: Readonly<Record<string, string>>;
  readonly column: string | null;
}

// A number a question gives, with its unit.
interface StoryCount {
  readonly id: string;
  readonly question: string;
  readonly one: string;
  readonly many: string;
}

export interface SessionStory {
  // The moment, as people say it: Something is broken.
  readonly title: string;
  // When the first scene is: a working day and a time.
  readonly starts: { readonly day: number; readonly at: string };
  // The question that says the working hours.
  readonly hours: string;
  readonly words: readonly StoryWord[];
  readonly times: readonly StoryTime[];
  readonly counts: readonly StoryCount[];
  readonly scenes: readonly Scene[];
}

export const WEEKDAYS: readonly string[] = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

// The working days a story can start on, from 0; -1 for any other word.
export const workingDay = (name: string): number => WEEKDAYS.slice(0, 5).indexOf(name);

// The names a text of the story may use, in braces.
export const namesIn = (story: SessionStory): readonly string[] => [
  ...["client", "opens", "closes"],
  ...story.words.map((word) => word.id),
  ...story.times.flatMap(({ id }) => [id, `${id}.long`]),
  ...story.counts.map((count) => count.id),
];

const NAME = /\{([^{}]*)\}/g;

export const namesUsed = (text: string): readonly string[] =>
  [...text.matchAll(NAME)].map(([, name = ""]) => name);

export const filled = (text: string, names: ReadonlyMap<string, string>): string =>
  text.replace(NAME, (said, name: string) => names.get(name) ?? said);
