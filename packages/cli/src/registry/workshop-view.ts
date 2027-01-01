import {
  ANSWER_WORDS,
  type ClientWorkshop,
  LIST_KINDS,
  readSettings,
  WORKSHOP_KINDS,
  type WorkshopDependencies,
} from "@snagentic/core";
import { z } from "zod";
import { resolvePath } from "./init";
import type { UseCaseContext } from "./use-case";
import { StoryView } from "./workshop-story";

// The workshop with a client, as show and save give it and the console draws it (ADR-0091).

const Text = z.string().nullable();

const ValueAsked = z.object({
  hint: Text,
  choices: z.array(z.string()).readonly(),
  closed: z.boolean().describe("only one of the choices; otherwise they are suggestions"),
});

const Question = z.object({
  id: z.string(),
  topic: z.string(),
  question: z.string(),
  kind: z
    .enum(WORKSHOP_KINDS)
    .describe(
      "confirm: must be true before anything starts; standard: how it works; default: our value, " +
        "which the client may change; provide: only the client knows",
    ),
  default: Text,
  why: Text.describe("when a client changes it, or why it is asked"),
  who: Text,
  module: Text,
  exception: z.boolean().describe("asked only if the client raises it"),
  options: z.array(z.enum(ANSWER_WORDS)).readonly(),
  asks: ValueAsked.nullable().describe("what the client's own value is; null when it is in a list"),
  lists: z.array(z.string()).readonly().describe("the lists that hold the answer"),
  marks: z.object({ list: z.string(), column: z.string(), is: z.string() }).nullable(),
  answer: z.enum(ANSWER_WORDS).nullable(),
  value: z.string(),
  comment: z.string(),
  decided: z.boolean(),
  unfit: Text.describe("why our own answer does not fit this client"),
  open: z.array(z.string()).readonly().describe("why it is still open"),
});

const Session = z.object({
  id: z.string(),
  title: z.string(),
  minutes: z.number(),
  who: z.string(),
  breath: Text.describe("the process in one sentence"),
  caution: Text,
  listen: Text,
  built: Text.describe("the module whose sheet shows how it is built"),
  always: z.boolean(),
  held: z.boolean().describe("whether this client takes it"),
  shows: z.array(z.object({ show: z.string(), notice: z.string() })).readonly(),
  story: StoryView.nullable().describe("the process as a client is shown it (ADR-0093)"),
  decided: z.number(),
  questions: z.array(Question).readonly(),
});

const List = z.object({
  name: z.string(),
  say: z.string(),
  kind: z
    .enum(LIST_KINDS)
    .describe("add: ServiceNow gets its rows; install: a setting of ours; hand: a person's work"),
  columns: z
    .array(z.object({ label: z.string(), example: Text, required: z.boolean(), asks: ValueAsked }))
    .readonly(),
  rows: z.array(z.array(z.string()).readonly()).readonly(),
  open: z
    .array(
      z.object({
        row: z.number(),
        what: z.string(),
        unknown: z.boolean().describe("it uses a name no list has: their ServiceNow may have it"),
      }),
    )
    .readonly(),
});

export const ClientWorkshopView = z.object({
  client: z.string(),
  file: z.string().describe("where the answers are kept, on this computer"),
  sessions: z.array(Session).readonly(),
  lists: z.array(List).readonly(),
  asked: z.number(),
  decided: z.number(),
  open: z.number().describe("points still open: with none, workshop finish makes the files"),
  silent: z.number().describe("our defaults and standards nobody answered"),
  openWithDefaults: z.number().describe("what stays open once those are taken"),
});

// The clients' data folder the person named (ADR-0076), else one beside their workspaces.
export async function workshopDependencies(context: UseCaseContext): Promise<WorkshopDependencies> {
  const saved = (await readSettings(context.settings.store)).folders.data;
  return {
    packs: context.packs,
    templates: context.dataTemplates,
    clients: context.workshop.clients,
    folder: saved ?? resolvePath("~/snagentic-clients", context.host),
  };
}

const twoDigits = (n: number): string => String(n).padStart(2, "0");

// The person's own time, as a folder's name.
export const stamp = (at: Date): string =>
  [
    at.getFullYear(),
    twoDigits(at.getMonth() + 1),
    twoDigits(at.getDate()),
    [at.getHours(), at.getMinutes(), at.getSeconds()].map(twoDigits).join(""),
  ].join("-");

export function renderClient(view: ClientWorkshop): string {
  const lines = view.sessions.flatMap((session) => {
    if (!session.held) return [`${session.title} (${session.id}): not part of this project`];
    const open = session.questions.filter((q) => !q.decided);
    return [
      `${session.title} (${session.id}): ${session.decided} of ${session.questions.length} decided`,
      ...open.flatMap((q) => [
        `  ${q.id} ${q.topic}: ${q.open.join("; ") || "its list is not ready"}`,
        ...view.lists
          .filter((l) => q.lists.includes(l.name))
          .flatMap((l) => l.open.map((o) => `    ${l.name}, row ${o.row}: ${o.what}`)),
      ]),
    ];
  });
  return [
    `${view.client}: ${view.decided} of ${view.asked} decided, ${view.open} open`,
    ...lines,
    `kept in ${view.file}`,
  ].join("\n");
}
