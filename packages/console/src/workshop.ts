// The workshop as the page holds it (ADR-0091): what the console last said of it, where the person
// is in it, and the one answer being written. Every answer is the use case's to keep and check.
import type { ClientWorkshop, WorkshopFiles, WorkshopGuide } from "./api";
import { type ListsAction, type ListsPlace, NO_LISTS } from "./client-data";

export type WorkshopQuestion = ClientWorkshop["sessions"][number]["questions"][number];
export type WorkshopSession = ClientWorkshop["sessions"][number];
export type WorkshopList = ClientWorkshop["lists"][number];
export type AnswerWord = WorkshopQuestion["options"][number];

export type Draft =
  | {
      readonly kind: "answer";
      readonly question: string;
      readonly answer: AnswerWord;
      readonly value: string;
      readonly comment: string;
    }
  // A row being added (null) or changed.
  | {
      readonly kind: "row";
      readonly list: string;
      readonly row: number | null;
      readonly cells: readonly string[];
    }
  // Rows copied from a spreadsheet.
  | { readonly kind: "paste"; readonly list: string; readonly text: string }
  // What the client calls the things a story names, by the word's id.
  | { readonly kind: "words"; readonly words: Readonly<Record<string, string>> };

// Showing a session to the client as its story (ADR-0093).
export type StoryAction =
  | { readonly type: "workshop-story"; readonly session: string }
  | { readonly type: "workshop-story-close" }
  | { readonly type: "workshop-story-scene"; readonly at: number }
  | {
      readonly type: "workshop-story-offer";
      readonly question: string;
      readonly offer: string;
    }
  | { readonly type: "workshop-story-later"; readonly question: string }
  | { readonly type: "workshop-story-words" };

export type WorkshopAction =
  | StoryAction
  // Opens the workshop where the person left it.
  | { readonly type: "workshop" }
  | { readonly type: "workshop-clients" }
  | { readonly type: "workshop-name"; readonly name: string }
  | { readonly type: "workshop-start" }
  | { readonly type: "workshop-open"; readonly client: string }
  | { readonly type: "workshop-session"; readonly session: string | null }
  | { readonly type: "workshop-held"; readonly session: string; readonly held: boolean }
  | { readonly type: "workshop-answer"; readonly question: string; readonly answer: AnswerWord }
  | { readonly type: "workshop-note"; readonly question: string }
  | { readonly type: "workshop-row"; readonly list: string; readonly row: number | null }
  | { readonly type: "workshop-remove"; readonly list: string; readonly row: number }
  | { readonly type: "workshop-paste"; readonly list: string }
  | {
      readonly type: "workshop-write";
      readonly at: "value" | "comment" | "text";
      readonly text: string;
    }
  | { readonly type: "workshop-cell"; readonly at: number; readonly text: string }
  | { readonly type: "workshop-word"; readonly word: string; readonly text: string }
  | { readonly type: "workshop-save"; readonly replace?: boolean }
  | { readonly type: "workshop-cancel" }
  | { readonly type: "workshop-defaults"; readonly on: boolean }
  | { readonly type: "workshop-finish" };

export interface WorkshopPlace {
  // What the accelerator says of its workshop; null until it is read.
  readonly guide: WorkshopGuide | null;
  readonly client: ClientWorkshop | null;
  // The name being typed for a new client.
  readonly name: string;
  // The session that is open; null for all of them.
  readonly session: string | null;
  // The scene of its story the client is shown; null while they are shown none.
  readonly scene: number | null;
  readonly draft: Draft | null;
  // Whether our defaults stand for what nobody answered.
  readonly takeDefaults: boolean;
  // The files last made, until an answer changes.
  readonly made: WorkshopFiles | null;
  // What the person pressed while an answer was still to keep: done once it is kept.
  readonly after: WorkshopAction | ListsAction | null;
  // The client's lists, and their way to the instance (ADR-0092).
  readonly lists: ListsPlace;
}

export const NO_WORKSHOP: WorkshopPlace = {
  guide: null,
  client: null,
  name: "",
  session: null,
  scene: null,
  draft: null,
  takeDefaults: false,
  made: null,
  after: null,
  lists: NO_LISTS,
};

export const questionIn = (client: ClientWorkshop, id: string): WorkshopQuestion | undefined =>
  client.sessions.flatMap((s) => s.questions).find((q) => q.id === id);

export const listIn = (client: ClientWorkshop, name: string): WorkshopList | undefined =>
  client.lists.find((l) => l.name === name);

const cell = (text: string): string =>
  /["\t\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;

// Cells as a spreadsheet copies them.
export const copied = (cells: readonly string[]): string => cells.map(cell).join("\t");
