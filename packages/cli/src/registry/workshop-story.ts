import { InvalidInputError, PICTURES } from "@snagentic/core";
import { z } from "zod";

// A session as a client is told it, as `workshop show` and `workshop save` give it (ADR-0093).

const Text = z.string().nullable();

const Picture = z.object({
  kind: z.enum(PICTURES),
  title: z.string(),
  note: Text,
  rows: z
    .array(
      z.object({
        name: z.string(),
        text: z.string().describe("of a clock: when that share of its time has passed"),
        share: z.number().nullable().describe("percent of a clock's time"),
        mark: z.boolean().describe("what the scene is about"),
      }),
    )
    .readonly(),
  buttons: z.array(z.string()).readonly(),
  days: z.array(z.string()).readonly().describe("the weekdays; the last is the day it is about"),
});

const Ask = z.object({
  question: z.string(),
  say: z.string(),
  topic: z.string().describe("what it is called among the decisions"),
  state: z
    .enum(["open", "ours", "theirs", "later"])
    .describe("open: nobody answered; later: to settle"),
  offers: z.array(z.object({ say: z.string(), ours: z.boolean(), chosen: z.boolean() })).readonly(),
  own: Text.describe("their own answer, where no offer says it"),
});

export const StoryView = z.object({
  title: z.string(),
  words: z
    .array(
      z.object({
        id: z.string(),
        say: z.string(),
        value: z.string(),
        choices: z.array(z.string()).readonly(),
      }),
    )
    .readonly()
    .describe("what the client calls the things it names"),
  scenes: z
    .array(
      z.object({
        title: z.string(),
        who: z.string(),
        when: z.string(),
        says: z.string(),
        text: z.string(),
        picture: Picture,
        asks: Ask.nullable(),
        notes: Text.describe("for the consultant alone"),
        built: Text.describe("for the architect: how it is built"),
        module: Text,
      }),
    )
    .readonly(),
});

// "service=Email", as many as are given.
export function wordsOf(
  said: readonly string[] | undefined,
): Readonly<Record<string, string>> | undefined {
  if (said === undefined) return undefined;
  return Object.fromEntries(
    said.map((word) => {
      const at = word.indexOf("=");
      if (at < 1) throw new InvalidInputError(`a word is given as name=text, not ${word}`);
      return [word.slice(0, at), word.slice(at + 1)];
    }),
  );
}
