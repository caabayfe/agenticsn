import type { ClientWorkshop, WorkshopFiles, WorkshopGuide } from "../../src/api";
import type { State } from "../../src/state";
import type { WorkshopQuestion, WorkshopSession } from "../../src/workshop";
import { onBoard, play, result } from "./samples";

// A client's workshop as `workshop show` gives it: two sessions, and every shape of question.

export const question = (
  id: string,
  overrides: Partial<WorkshopQuestion> = {},
): WorkshopQuestion => ({
  id,
  topic: `Topic ${id}`,
  question: `What about ${id}?`,
  kind: "default",
  default: "Ours",
  why: "A contract says otherwise",
  who: "Owner",
  module: "incident",
  exception: false,
  options: ["accept", "change", "discuss"],
  asks: { hint: "a whole number", choices: [], closed: false },
  lists: [],
  marks: null,
  answer: null,
  value: "",
  comment: "",
  decided: false,
  open: ["not answered"],
  ...overrides,
});

const plain = { hint: null, choices: [], closed: false };

const session = (
  id: string,
  title: string,
  questions: readonly WorkshopQuestion[],
  overrides: Partial<WorkshopSession> = {},
): WorkshopSession => ({
  id,
  title,
  minutes: 90,
  who: "The owner",
  breath: null,
  caution: null,
  listen: null,
  built: null,
  always: false,
  held: true,
  shows: [],
  decided: questions.filter((q) => q.decided).length,
  questions,
  ...overrides,
});

export const ACME: ClientWorkshop = {
  client: "Acme",
  file: "/data/Acme/itsm-workshop.json",
  sessions: [
    session(
      "kickoff",
      "Kick-off",
      [
        question("K1", {
          kind: "confirm",
          default: null,
          options: ["yes", "no"],
          asks: null,
          answer: "yes",
          decided: true,
          open: [],
        }),
        question("S1", {
          kind: "provide",
          default: null,
          options: ["provided", "discuss"],
          asks: null,
          lists: ["Teams"],
          answer: "provided",
          open: [],
        }),
      ],
      { always: true },
    ),
    session(
      "incident",
      "Incident",
      [
        question("I1"),
        question("I2", {
          asks: { hint: null, choices: ["P3", "Off"], closed: true },
          answer: "change",
          value: "P3",
          comment: "Their <rule>",
          decided: true,
          open: [],
        }),
        question("I3", { exception: true, kind: "standard", options: ["accept", "discuss"] }),
        question("I4", {
          kind: "provide",
          default: null,
          options: ["provided", "none", "discuss"],
          asks: null,
          marks: { list: "Teams", column: "Critical?", is: "Yes" },
          answer: "provided",
          open: ["no row of the list Teams says Yes under Critical?"],
        }),
      ],
      {
        breath: "It goes to the right team.",
        caution: "Check the log",
        listen: "Each department",
        built: "incident",
        shows: [{ show: "Payroll is slow", notice: "One ticket" }],
      },
    ),
  ],
  lists: [
    {
      name: "Teams",
      say: "Every team",
      kind: "add",
      columns: [
        { label: "Team", example: "Desk", required: true, asks: plain },
        { label: "Manager", example: null, required: false, asks: { ...plain, choices: ["ana"] } },
        {
          label: "Critical?",
          example: null,
          required: false,
          asks: { hint: null, choices: ["Yes", "No"], closed: true },
        },
      ],
      rows: [
        ["Desk", "ana", "No"],
        ["Net", "x", ""],
      ],
      open: [{ row: 2, what: 'Manager: "x" is not on the list People', unknown: true }],
    },
  ],
  asked: 6,
  decided: 2,
  open: 4,
  silent: 2,
  openWithDefaults: 0,
};

export const GUIDE: WorkshopGuide = {
  pack: "itsm",
  version: "0.30.0",
  title: "ITSM client workshop",
  prepare: ["Walk each story"],
  agenda: [{ at: "0-10", what: "The process", how: "One page" }],
  differently: ["Keep the default"],
  promise: ["A date"],
  folder: "/data",
  clients: ["Acme"],
  files: [
    { id: "all", title: "Everything", lists: ["Teams"] },
    { id: "incident", title: "Incident", lists: ["Teams"] },
  ],
  client: null,
};

export const MADE: WorkshopFiles = {
  pack: "itsm",
  client: "Acme",
  folder: "/data/Acme/itsm-install-1",
  files: 3,
  hand: ["I4 Topic"],
  silent: [],
};

export const kept = (client: ClientWorkshop = ACME) =>
  ({ type: "event", asked: "saveWorkshop", event: result(client) }) as const;

// The board, the workshop opened, and the client's in it.
export const onWorkshop = (client: ClientWorkshop | null = ACME, from: State = onBoard()): State =>
  play(
    [
      { type: "workshop" },
      { type: "event", asked: "workshop", event: result({ ...GUIDE, client }) },
    ],
    from,
  ).state;

export const inSession = (id: string, client: ClientWorkshop = ACME): State =>
  play([{ type: "workshop-session", session: id }], onWorkshop(client)).state;
