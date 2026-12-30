import type { ComparedLists, LoadedLists, MatchedLists } from "../../src/api";
import type { Action } from "../../src/flow";
import { onBoard, play, result } from "./samples";
import { ACME, onWorkshop } from "./workshop";

// A client's lists as the console gives them: read from a file, compared, and added.

export const FILE: MatchedLists = {
  sheets: [
    {
      sheet: "Groups",
      list: "Teams",
      columns: [
        { heading: "Group <b>", label: "Manager", sample: "Desk" },
        { heading: "Phone", label: null, sample: "555" },
      ],
      missing: ["Team", "Critical?"],
      ...{ rows: 3, added: 1, changed: 1, same: 1 },
    },
    {
      ...{ sheet: "Notes", list: null, columns: [], missing: [] },
      ...{ rows: 2, added: 0, changed: 0, same: 0 },
    },
  ],
  client: null,
};

const list = (
  name: string,
  change: Partial<ComparedLists["lists"][number]> = {},
): ComparedLists["lists"][number] => ({
  ...{ name, kind: "add", module: "foundation", given: 0 },
  ...{ adds: [], there: 0, check: 0, left: [], doubles: [], joins: [], wrong: [] },
  ...change,
});

export const COMPARED: ComparedLists = {
  client: "Acme",
  instance: "pdi",
  lists: [
    list("People", {
      given: 4,
      adds: ["ana", "eva"],
      there: 1,
      doubles: [{ name: "leo.m", other: "leo" }],
    }),
    list("Teams", {
      given: 2,
      adds: ["Desk"],
      wrong: [{ row: 2, name: "Net", why: "Manager is missing" }],
    }),
    list("Team members", {
      given: 1,
      left: [{ name: "Network, ana", why: "Network is their own team" }],
      joins: [
        { id: "Desk / leo", name: "Desk / leo", person: "Leo Martí", confirmed: false },
        { id: "Desk / mia", name: "Desk / mia", person: "Mia Sol", confirmed: false },
      ],
    }),
    list("Holidays", { kind: "install", given: 2 }),
    list("Categories", { kind: "later", given: 1 }),
    list("Freeze periods", { kind: "hand" }),
  ],
};

// Three rows: the team also got its role, which is a record of its own.
export const LOADED: LoadedLists = {
  ...{ client: "Acme", instance: "pdi", records: 4 },
  lists: [
    { name: "People", added: ["ana", "eva"], left: [], failed: [], waiting: 1 },
    {
      name: "Teams",
      added: ["Desk"],
      left: [],
      failed: [{ name: "Lab", why: "refused", action: "Correct it." }],
      waiting: 1,
    },
  ],
  folder: "/data/Acme/itsm-added-1",
  complete: false,
};

export const said = (
  asked: Extract<Action, { type: "event" }>["asked"],
  output: Record<string, unknown>,
): Action => ({ type: "event", asked, event: result(output) });

// The client's lists, open.
export const onLists = (client = ACME, from = onBoard()) =>
  play([{ type: "lists" }], onWorkshop(client, from)).state;
