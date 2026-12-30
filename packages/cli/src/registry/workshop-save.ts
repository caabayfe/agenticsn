import { ANSWER_WORDS, type AnswersChange, InvalidInputError, saveAnswers } from "@snagentic/core";
import { z } from "zod";
import { defineUseCase, type UseCaseContext } from "./use-case";
import { HELP_GROUPS } from "./use-case-help";
import { wordsOf } from "./workshop-story";
import { ClientWorkshopView, renderClient, workshopDependencies } from "./workshop-view";

const Input = z.object({
  pack: z.string().describe("the accelerator"),
  client: z.string().describe("the client's name: their folder's name too"),
  question: z.string().optional().describe("the question answered, by its id"),
  answer: z.enum(ANSWER_WORDS).optional().describe("the answer, of those the question takes"),
  value: z.string().optional().describe("the client's own value, with change or provided"),
  comment: z.string().optional().describe("what they said; with discuss, who settles it and when"),
  offer: z
    .string()
    .optional()
    .describe("the answer as a story offers it, in its words; in the place of --answer"),
  words: z
    .array(z.string())
    .optional()
    .describe("what the client calls the things a story names, such as service=Email"),
  list: z.string().optional().describe("the list the rows are for, by its name"),
  rows: z
    .string()
    .optional()
    .describe("rows copied from a spreadsheet, with or without the list's headings"),
  row: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .describe("the row the rows take the place of, from 1; no rows removes it"),
  replace: z.boolean().optional().describe("the rows take the place of the whole list"),
  rename: z
    .string()
    .optional()
    .describe("a name of the --list that ServiceNow has otherwise, such as a user ID"),
  to: z.string().optional().describe("that name in ServiceNow: every row then uses it"),
  leaveOut: z.string().optional().describe("a session this client does without, by its id"),
  bringBack: z.string().optional().describe("a session left out before, by its id"),
});

type Input = z.output<typeof Input>;

function questionOf(input: Input): AnswersChange["question"] {
  const { question: id, answer, value = "", comment = "" } = input;
  if (input.offer !== undefined) return undefined;
  if (id === undefined && answer === undefined) return undefined;
  if (id === undefined || answer === undefined) {
    throw new InvalidInputError("an answer is saved with its --question and its --answer");
  }
  return { id, answer, value, comment };
}

function offerOf({ question, answer, offer: say }: Input): AnswersChange["offer"] {
  if (say === undefined) return undefined;
  if (question === undefined || answer !== undefined) {
    throw new InvalidInputError("an --offer is saved with its --question, and no --answer");
  }
  return { question, say };
}

function renameOf({ rename: from, to, list }: Input): AnswersChange["rename"] {
  if (from === undefined && to === undefined) return undefined;
  if (from === undefined || to === undefined || list === undefined) {
    throw new InvalidInputError("a name changes with its --list, --rename and --to");
  }
  return { list, from, to };
}

function listOf(input: Input, context: UseCaseContext): AnswersChange["list"] {
  const { list: name, rows, row = null, replace = false } = input;
  if (input.rename !== undefined) return undefined;
  if (name === undefined && rows === undefined) return undefined;
  if (name === undefined || (rows === undefined && row === null && !replace)) {
    throw new InvalidInputError("rows are saved with their --list and the --rows");
  }
  if (row !== null && replace) throw new InvalidInputError("name --row or --replace, not both");
  return { name, table: context.workshop.copiedCells(rows ?? ""), row, replace };
}

function sessionOf({ leaveOut, bringBack }: Input): AnswersChange["session"] {
  if (leaveOut !== undefined && bringBack !== undefined) {
    throw new InvalidInputError("name --leave-out or --bring-back, not both");
  }
  if (leaveOut !== undefined) return { id: leaveOut, held: false };
  return bringBack === undefined ? undefined : { id: bringBack, held: true };
}

export const workshopSave = defineUseCase({
  help: {
    summary: "Keep a client's answer from a workshop",
    section: "Additional workflows",
    group: HELP_GROUPS.workshop,
    details:
      "Start a workshop with a client, or keep one answer, rows of a list or a session the client " +
      "does without. An incomplete answer is kept too, and shows as open. The answers are in the " +
      "clients' data folder (settings save --data), else in ~/snagentic-clients.",
    effects:
      "Writes the client's answers on this computer, outside git; does not call an instance.",
    examples: [
      ["workshop", "save", "itsm", "Acme"],
      [
        "workshop",
        "save",
        "itsm",
        "Acme",
        "--question",
        "I4",
        "--answer",
        "change",
        "--value",
        "10",
      ],
    ],
  },
  group: "workshop",
  name: "save",
  description:
    "Keep what a client said in a workshop (ADR-0091): an answer, rows of a list, or a session " +
    "they do without. It gives the workshop as it then is.",
  input: Input,
  output: ClientWorkshopView,
  // It writes no workspace and no instance.
  flags: {
    readOnly: false,
    destructive: false,
    requiresDevelopmentInstance: false,
    lock: "none",
  },
  mcp: false,
  arguments: ["pack", "client"],
  async handle(input, context) {
    const [question, list, session] = [questionOf(input), listOf(input, context), sessionOf(input)];
    const [rename, offer, words] = [renameOf(input), offerOf(input), wordsOf(input.words)];
    const deps = await workshopDependencies(context);
    return saveAnswers(deps, input, {
      ...(question === undefined ? {} : { question }),
      ...(list === undefined ? {} : { list }),
      ...(session === undefined ? {} : { session }),
      ...(rename === undefined ? {} : { rename }),
      ...(offer === undefined ? {} : { offer }),
      ...(words === undefined ? {} : { words }),
    });
  },
  render: renderClient,
  exitCode: () => 0,
});
