// What the workshop's controls mean, by the name and the value the page wrote in them.
import { read } from "./read";
import type { AnswerWord, WorkshopAction } from "./workshop";

const ANSWERS: Readonly<Record<AnswerWord, true>> = {
  yes: true,
  no: true,
  accept: true,
  change: true,
  provided: true,
  none: true,
  discuss: true,
};

const isAnswer = (value: unknown): value is AnswerWord =>
  typeof value === "string" && Object.hasOwn(ANSWERS, value);

function parsed(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

// A field of what is being written, or a tick.
export function noting(touched: {
  readonly name: string;
  readonly value: string;
  readonly checked: boolean;
}): WorkshopAction | null {
  const { name, value, checked } = touched;
  const [kind, at = ""] = name.split(":");
  if (kind === "workshop-name") return { type: kind, name: value };
  if (kind === "workshop-defaults") return { type: kind, on: checked };
  if (kind === "workshop-word") return { type: kind, word: at, text: value };
  if (kind === "workshop-cell") return { type: kind, at: Number(at), text: value };
  if (kind !== "workshop-write" || (at !== "value" && at !== "comment" && at !== "text"))
    return null;
  return { type: kind, at, text: value };
}

// A button about a list: its name, and the row it is for.
function onList(name: string, value: string): WorkshopAction | null {
  if (name === "workshop-paste") return { type: name, list: value };
  const at = parsed(value);
  const list = read(at, "list");
  const row = read(at, "row");
  if (typeof list !== "string") return null;
  if (name === "workshop-row")
    return { type: name, list, row: typeof row === "number" ? row : null };
  return name === "workshop-remove" && typeof row === "number" ? { type: name, list, row } : null;
}

const PLAIN = [
  "workshop-story-close",
  "workshop-story-words",
  "workshop",
  "workshop-clients",
  "workshop-cancel",
  "workshop-finish",
] as const;

// A button of the workshop, by its data-do name.
export function leading(name: string, value: string): WorkshopAction | null {
  if (!name.startsWith("workshop")) return null;
  const plain = PLAIN.find((known) => known === name);
  if (plain !== undefined) return { type: plain };
  switch (name) {
    case "workshop-open":
      return { type: name, client: value };
    case "workshop-session":
      return { type: name, session: value === "" ? null : value };
    case "workshop-leave-out":
      return { type: "workshop-held", session: value, held: false };
    case "workshop-bring-back":
      return { type: "workshop-held", session: value, held: true };
    case "workshop-note":
      return { type: name, question: value };
    case "workshop-replace":
      return { type: "workshop-save", replace: true };
    case "workshop-story":
      return { type: name, session: value };
    case "workshop-story-scene":
      return { type: name, at: Number(value) };
    case "workshop-story-later":
      return { type: name, question: value };
    case "workshop-story-offer": {
      const taken = parsed(value);
      const question = read(taken, "question");
      const offer = read(taken, "offer");
      return typeof question === "string" && typeof offer === "string"
        ? { type: name, question, offer }
        : null;
    }
    case "workshop-answer": {
      const at = parsed(value);
      const question = read(at, "question");
      const answer = read(at, "answer");
      return typeof question === "string" && isAnswer(answer)
        ? { type: name, question, answer }
        : null;
    }
    default:
      return onList(name, value);
  }
}
