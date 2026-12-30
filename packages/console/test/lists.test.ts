import { describe, expect, it } from "bun:test";
import { stageOf } from "../src/client-data";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import { view } from "../src/view";
import { COMPARED, FILE, LOADED, onLists, said } from "./support/lists";
import { onBoard, play } from "./support/samples";
import { ACME, GUIDE, kept, onWorkshop } from "./support/workshop";

// Loading a client's lists from the page (ADR-0092).

const press = (name: string, value: string | object = ""): Action =>
  clicked(name, typeof value === "string" ? value : JSON.stringify(value)) ?? { type: "clear" };
const set = (name: string, value: string): Action =>
  changed({ name, value, checked: false }) ?? { type: "clear" };
const words = (markup: string) =>
  markup
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll("&#39;", "'")
    .replaceAll(/\s+/g, " ");
const main = (state: ReturnType<typeof onLists>) => view(state).main;
const ACME_IN = { pack: "itsm", client: "Acme" };
const SAME = { name: "leo.m", other: "leo" };

const compared = (from = onLists()) =>
  play(
    [
      press("lists-compare"),
      said("compareLists", COMPARED),
      said("workshop", { ...GUIDE, client: ACME }),
    ],
    from,
  ).state;

describe("a client's data", () => {
  it("opens from the navigator or the workshop, on the clients first", () => {
    const packs = (onBoard().packs ?? []).map((p) => ({ ...p, workshop: true }));
    expect(view({ ...onBoard(), packs }).nav).toContain('data-do="lists"');
    const { state, last } = play([press("lists")], onBoard());
    expect(last).toMatchObject({ useCase: "workshop show", input: { pack: "itsm" } });
    const clients = play([said("workshop", GUIDE)], state).state;
    expect(words(main(clients))).toContain("A client's data");
    expect(main(onWorkshop())).toContain('id="ws-lists"');
    expect(play([press("lists")], onWorkshop()).effects).toEqual([]);
  });

  it("shows the lists by what happens to them, and one with its rows", () => {
    const mine = ACME.lists.flatMap((l) => [
      { ...l, open: [{ row: 2, what: "Manager is missing", unknown: false }] },
      { ...l, name: "Holidays", kind: "install" as const, rows: [], open: [] },
    ]);
    const from = onLists({ ...ACME, lists: mine });
    const shown = words(main(from));
    expect(shown).toContain("Added to ServiceNow");
    expect(shown).toContain("1 row to correct");
    expect(shown).toContain("Our settings");
    expect(shown).not.toContain("For an administrator");
    const open = play([press("lists-open", "Teams")], from).state;
    expect(main(open)).toContain('id="ws-add-Teams"');
    expect(main(open)).toContain('data-do="lists-download" data-value="Teams"');
    expect(main(play([press("lists-open")], open).state)).toContain("Excel files for the client");
    // A name ServiceNow may have is no mistake before the comparison.
    expect(words(main(onLists()))).not.toContain("to correct");
  });
});

describe("Excel files of a client's lists", () => {
  it("are made for everything, one process or one list, with the rows or empty", () => {
    const from = play([set("lists-pick", "incident")], onLists()).state;
    expect(words(main(from))).toContain("Download with the 2 rows so far");
    const asked = (action: Action) => play([action], from).last;
    expect(asked(press("lists-download"))).toMatchObject({
      useCase: "workshop export",
      input: { ...ACME_IN, file: "incident", empty: false, inline: true },
    });
    expect(asked(press("lists-download-empty", "Teams"))).toMatchObject({
      input: { ...ACME_IN, list: "Teams", empty: true },
    });
    const file = { name: "Acme - Incident.xlsx", content: "UEs=", path: null, lists: [], rows: 2 };
    const made = play([press("lists-download"), said("exportLists", file)], from);
    expect(made.last).toEqual({ kind: "download", name: file.name, content: "UEs=" });
    expect(words(main(made.state))).toContain("Acme - Incident.xlsx is in your downloads.");
  });

  it("are read, corrected by the person, and only then taken", () => {
    const chosen = { type: "lists-file", name: "theirs.xlsx", content: "UEs=" } as const;
    const first = play([chosen], onLists());
    expect(first.last).toMatchObject({
      useCase: "workshop import",
      input: { ...ACME_IN, content: "UEs=" },
    });
    expect(words(main(first.state))).toContain("theirs.xlsx Reading it");
    const read = play([said("readLists", FILE)], first.state).state;
    expect(words(main(read))).toContain("1 new, 1 changed, 1 the same");
    expect(words(main(read))).toContain("Needed, and not in the file: Team.");
    expect(main(read)).toContain("Group &lt;b&gt;");
    expect(words(main(read))).toContain("2 rows, not taken");

    const column = `lists-column:${JSON.stringify({ sheet: "Groups", heading: "Phone" })}`;
    const matching = play([set(column, "Team")], read);
    const choice = { sheet: "Groups", list: "Teams", columns: { Phone: "Team" } };
    expect(matching.last).toMatchObject({ input: { match: JSON.stringify([choice]) } });
    const again = play(
      [said("readLists", FILE), set("lists-sheet:Notes", "Teams")],
      matching.state,
    );
    const notes = { sheet: "Notes", list: "Teams", columns: {} };
    expect(again.last).toMatchObject({ input: { match: JSON.stringify([choice, notes]) } });
    const out = play([said("readLists", FILE), set("lists-sheet:Groups", "")], again.state);
    const left = { sheet: "Groups", list: null, columns: {} };
    expect(out.last).toMatchObject({ input: { match: JSON.stringify([notes, left]) } });

    const taking = play([press("lists-take")], read);
    expect(taking.last).toMatchObject({ input: { content: "UEs=", take: true } });
    const taken = play([said("takeLists", { ...FILE, client: ACME })], taking.state).state;
    expect(taken.workshop.lists).toMatchObject({
      incoming: null,
      note: "1 new row and 1 changed.",
    });
    expect(play([press("lists-drop")], read).state.workshop.lists.incoming).toBeNull();
    // What was taken is said until the next step, not beside the comparison.
    expect(play([press("lists-compare")], taken).state.workshop.lists.note).toBeNull();
  });

  it("are refused when too big, before they are read", () => {
    const { state, effects } = play(
      [{ type: "lists-file", name: "a.xlsx", content: null }],
      onLists(),
    );
    expect(effects).toEqual([]);
    expect(words(main(state))).toContain("a.xlsx is too big");
  });

  it("say so when they change nothing, or hold nothing", () => {
    const first = play([{ type: "lists-file", name: "a.xlsx", content: "UEs=" }], onLists()).state;
    const same = FILE.sheets.map((s) => ({ ...s, added: 0, changed: 0 }));
    const read = play([said("readLists", { sheets: same, client: null })], first).state;
    expect(main(read)).not.toContain('data-do="lists-take"');
    const none = play([said("readLists", { sheets: [], client: null })], first).state;
    expect(words(main(none))).toContain("It has no rows.");
  });

  it("have pasted rows checked the same way, in their list", () => {
    const typing = play(
      [
        press("lists-open", "Teams"),
        press("workshop-paste", "Teams"),
        set("workshop-write:text", "Desk\tana"),
      ],
      onLists(),
    ).state;
    const reading = play([{ type: "workshop-save" }], typing).state;
    const read = play([said("readLists", { ...FILE, sheets: FILE.sheets.slice(0, 1) })], reading);
    expect(words(main(read.state))).toContain("The rows you pasted");
    expect(main(read.state)).not.toContain("goes to");
    expect(play([press("lists-take")], read.state).last).toMatchObject({
      input: { list: "Teams", rows: "Desk\tana", take: true },
    });
  });
});

describe("a client's lists and their instance", () => {
  it("are compared, with what is new, there, to correct and for a person", () => {
    const asked = play([press("lists-compare")], onLists());
    expect(asked.last).toMatchObject({
      useCase: "workshop compare",
      input: { ...ACME_IN, instance: "pdi", distinct: [], joins: [] },
    });
    const from = play([said("compareLists", COMPARED)], asked.state);
    // What is still open is read again: the instance has said which names it knows.
    expect(from.last).toMatchObject({ useCase: "workshop show", input: ACME_IN });
    const shown = words(main(compared()));
    expect(shown).toContain("Add 3 rows to pdi");
    expect(shown).toContain("In ServiceNow: leo");
    expect(shown).toContain("Row 2, Net : Manager is missing");
    expect(shown).toContain("Network is their own team");
    expect(shown).toContain("Holidays , 2 rows. An install of the accelerator takes them.");
    expect(shown).toContain("Categories , 1 row. Not now: the module");
    expect(shown).not.toContain("Freeze periods");
  });

  it("ask whether two user IDs are one person, and compare again with the answer", () => {
    const same = play([press("lists-same", SAME)], compared());
    expect(same.last).toMatchObject({
      useCase: "workshop save",
      input: { ...ACME_IN, list: "People", rename: "leo.m", to: "leo" },
    });
    expect(play([kept()], same.state).last).toMatchObject({ useCase: "workshop compare" });
    const other = play([press("lists-other", "leo.m")], compared());
    expect(other.last).toMatchObject({ input: { distinct: ["leo.m"] } });
  });

  it("name who is there already and would join a new team, and take a yes for exactly those", () => {
    const from = compared();
    const shown = words(main(from));
    expect(shown).toContain("These people are in ServiceNow already");
    expect(shown).toContain("Leo Martí , Desk / leo");
    expect(shown).toContain("Yes, add these 2 people to their new team");
    const yes = play([press("lists-join")], from);
    const joins = ["Desk / leo", "Desk / mia"];
    expect(yes.last).toMatchObject({ useCase: "workshop compare", input: { joins } });
    const lists = COMPARED.lists.map((l) => ({
      ...l,
      joins: l.joins.map((j) => ({ ...j, confirmed: true })),
    }));
    const after = play(
      [said("compareLists", { ...COMPARED, lists }), said("workshop", { ...GUIDE, client: ACME })],
      yes.state,
    ).state;
    const then = words(main(after));
    expect(then).not.toContain("Yes, add these");
    expect(then).toContain("Leo Martí and Mia Sol get the access of their new team");
    expect(play([press("lists-load")], after).last).toMatchObject({ input: { joins } });
  });

  it("count somebody who joins two teams as one person", () => {
    const twice = (confirmed: boolean) => {
      const leo = { person: "Leo Martí", confirmed };
      const joins = ["Desk / leo", "Night / leo"].map((id) => ({ ...leo, id, name: id }));
      const lists = COMPARED.lists.map((l) => (l.joins.length === 0 ? l : { ...l, joins }));
      return words(main(play([said("compareLists", { ...COMPARED, lists })], compared()).state));
    };
    expect(twice(false)).toContain("Yes, add this person to their new teams");
    expect(twice(true)).toContain("Leo Martí gets the access of their new teams, as you said.");
  });

  it("do not say there is nothing to add while a question is open", () => {
    const shown = (more: object) => {
      const lists = COMPARED.lists.map((l) => ({
        ...l,
        adds: [],
        doubles: [],
        wrong: [],
        ...more,
      }));
      return words(main(play([said("compareLists", { ...COMPARED, lists })], compared()).state));
    };
    expect(shown({ joins: [] })).toContain("pdi has every row that can be added.");
    expect(shown({})).toContain("Nothing to add yet");
    expect(shown({})).toContain("The rows that need you come first.");
  });

  it("ask again on another instance: an answer is for the one it was given for", () => {
    const told = [said("compareLists", COMPARED), said("workshop", { ...GUIDE, client: ACME })];
    const yes = play([press("lists-join"), ...told], compared()).state;
    const other = play([press("lists-other", "leo.m"), ...told], yes).state;
    const again = play([press("lists-compare")], other).last;
    const joins = ["Desk / leo", "Desk / mia"];
    expect(again).toMatchObject({ input: { distinct: ["leo.m"], joins } });
    const moved = play([press("lists-compare")], { ...other, instance: "dev" }).last;
    expect(moved).toMatchObject({ input: { instance: "dev", distinct: [], joins: [] } });
  });

  it("are added when the person says so, and only on a development instance", () => {
    const { last, state } = play([press("lists-load")], compared());
    expect(last).toMatchObject({
      useCase: "workshop load",
      input: { ...ACME_IN, instance: "pdi", distinct: [], joins: [], confirm: true },
    });
    const result = play([said("loadLists", LOADED)], state).state;
    const shown = words(main(result));
    expect(shown).toContain("3 rows added to pdi");
    expect(shown).toContain("/data/Acme/itsm-added-1/added.csv");
    expect(shown).toContain("Lab : refused. Correct it.");
    expect(shown).toContain("2 rows still need you");
    expect(play([press("lists-compare")], result).last).toMatchObject({
      useCase: "workshop compare",
    });
    const readOnly = { ...compared(), installOn: [] };
    expect(play([press("lists-load")], readOnly).effects).toEqual([]);
    expect(words(main(readOnly))).toContain("is not a development instance");
  });

  it("say so when nothing is new, and ask for the domain when the console does", () => {
    const none = COMPARED.lists.map((l) => ({ ...l, adds: [] }));
    const from = { ...compared(), failure: null };
    const lists = { ...from.workshop.lists, compared: { ...COMPARED, lists: none } };
    const empty = { ...from, workshop: { ...from.workshop, lists } };
    expect(words(main(empty))).toContain("Nothing to add");
    const event = {
      type: "error",
      code: "data-domain",
      message: "m",
      hint: "h",
      exitCode: 4,
    } as const;
    const failed = play([press("lists-load"), { type: "event", asked: "loadLists", event }], from);
    expect(main(failed.state)).toContain('id="ls-domain"');
    const named = play([set("lists-domain", "TOP/Acme"), press("lists-load")], failed.state);
    expect(named.last).toMatchObject({ input: { domain: "TOP/Acme" } });
  });

  it("need an instance and rows", () => {
    const bare = { ...onLists(), instance: null };
    expect(play([press("lists-compare")], bare).effects).toEqual([]);
    expect(words(main(bare))).toContain("Choose their instance first");
    const empty = onLists({
      ...ACME,
      lists: ACME.lists.map((l) => ({ ...l, rows: [], open: [] })),
    });
    expect(words(main(empty))).toContain("There are no rows to add yet.");
  });

  it("is read from the top at each new stage, and stays where it is within one", () => {
    const stage = (state: ReturnType<typeof onLists>) => stageOf(state.workshop.lists);
    const from = onLists();
    const opened = play([press("lists-open", "Teams")], from).state;
    expect(stage(opened)).not.toBe(stage(from));
    const there = compared();
    expect(stage(there)).not.toBe(stage(from));
    expect(stage(play([press("lists-same", SAME)], there).state)).toBe(stage(there));
    expect(stage(play([press("lists-load"), said("loadLists", LOADED)], there).state)).not.toBe(
      stage(there),
    );
  });
});
