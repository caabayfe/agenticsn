import { describe, expect, it } from "bun:test";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import { onBoard, play, result, WORKSPACE } from "./support/samples";
import { ACME, GUIDE, inSession, kept, MADE, onWorkshop } from "./support/workshop";

const press = (name: string, value: string | object = ""): Action =>
  clicked(name, typeof value === "string" ? value : JSON.stringify(value)) ?? { type: "clear" };
const type = (name: string, value: string): Action =>
  changed({ name, value, checked: false }) ?? { type: "clear" };
const FAILED = {
  type: "error",
  code: "x",
  message: "disk full",
  hint: "free some",
  exitCode: 1,
} as const;

describe("the workshop", () => {
  it("is read when it opens, and found as it was left", () => {
    const { state, last } = play([press("workshop")], onBoard());
    expect(state.screen).toEqual({ kind: "workshop" });
    expect(last).toMatchObject({ useCase: "workshop show", input: { pack: "itsm" } });
    const left = play([press("workshop-session", "incident")], onWorkshop()).state;
    const back = play([{ type: "board" }, press("workshop")], left);
    expect(back.effects.map((e) => e.kind === "run" && e.asked)).toEqual(["board"]);
    expect(back.state.workshop.session).toBe("incident");
  });

  it("starts a client by a name, and opens one there is", () => {
    const from = onWorkshop(null);
    expect(play([{ type: "workshop-start" }], from).effects).toEqual([]);
    const started = play([type("workshop-name", " Acme "), { type: "workshop-start" }], from);
    expect(started.last).toEqual({
      kind: "run",
      asked: "saveWorkshop",
      useCase: "workshop save",
      input: { pack: "itsm", client: "Acme" },
      workspace: WORKSPACE,
    });
    expect(play([kept()], started.state).state.workshop.client?.client).toBe("Acme");
    expect(play([press("workshop-open", "Acme")], from).last).toMatchObject({
      input: { pack: "itsm", client: "Acme" },
    });
    const all = play([press("workshop-clients")], onWorkshop());
    expect(all.last).toMatchObject({ useCase: "workshop show", input: { pack: "itsm" } });
    expect(all.state.workshop).toMatchObject({ client: null, guide: { pack: GUIDE.pack } });
  });

  it("keeps a plain answer at once", () => {
    const { last } = play(
      [press("workshop-answer", { question: "I1", answer: "accept" })],
      inSession("incident"),
    );
    expect(last).toMatchObject({
      input: { pack: "itsm", client: "Acme", question: "I1", answer: "accept", value: "" },
    });
  });

  it("asks for the client's own value first, and keeps it when they save", () => {
    const opened = play(
      [press("workshop-answer", { question: "I1", answer: "change" })],
      inSession("incident"),
    );
    expect(opened.effects).toEqual([]);
    const saved = play(
      [
        type("workshop-write:value", "10"),
        type("workshop-write:comment", "Audit"),
        { type: "workshop-save" },
      ],
      opened.state,
    );
    expect(saved.last).toMatchObject({
      input: { question: "I1", answer: "change", value: "10", comment: "Audit" },
    });
    expect(play([kept()], saved.state).state.workshop.draft).toBeNull();
  });

  it("keeps what was written when the person picks another answer to it, or cancels", () => {
    const written = play(
      [
        press("workshop-answer", { question: "I1", answer: "change" }),
        type("workshop-write:comment", "Ana decides"),
        press("workshop-answer", { question: "I1", answer: "discuss" }),
      ],
      inSession("incident"),
    );
    expect(written.effects).toEqual([]);
    expect(written.state.workshop.draft).toMatchObject({
      answer: "discuss",
      comment: "Ana decides",
    });
    const gone = play([press("workshop-cancel")], written.state);
    expect(gone.effects).toEqual([]);
    expect(gone.state.workshop.draft).toBeNull();
  });

  it("saves what is being written before it goes on to what was pressed", () => {
    const moving = play(
      [
        press("workshop-answer", { question: "I1", answer: "change" }),
        type("workshop-write:value", "10"),
        press("workshop-session", ""),
      ],
      inSession("incident"),
    );
    expect(moving.last).toMatchObject({ input: { question: "I1", value: "10" } });
    expect(moving.state.workshop.session).toBe("incident");
    expect(play([kept()], moving.state).state.workshop).toMatchObject({
      session: null,
      draft: null,
    });
    // Not kept: it stays written, on its page.
    const failed = play([{ type: "event", asked: "saveWorkshop", event: FAILED }], moving.state);
    expect(failed.state.workshop).toMatchObject({ session: "incident", draft: { value: "10" } });
    expect(failed.state.workshop.after).toBeNull();
    expect(failed.state.failure).not.toBeNull();
  });

  it("goes on at once when nothing new was written", () => {
    const { effects, state } = play(
      [press("workshop-note", "I2"), press("workshop-session", "kickoff")],
      inSession("incident"),
    );
    expect(effects).toEqual([]);
    expect(state.workshop.session).toBe("kickoff");
  });

  it("adds rows one after the other, changes one and removes one", () => {
    const from = inSession("kickoff");
    const added = play(
      [
        press("workshop-row", { list: "Teams" }),
        type("workshop-cell:0", 'The "A" team'),
        type("workshop-cell:1", "ana"),
        { type: "workshop-save" },
      ],
      from,
    );
    expect(added.last).toMatchObject({ input: { list: "Teams", rows: '"The ""A"" team"\tana\t' } });
    expect(play([kept()], added.state).state.workshop.draft).toEqual({
      kind: "row",
      list: "Teams",
      row: null,
      cells: ["", "", ""],
    });
    const changing = play(
      [
        press("workshop-row", { list: "Teams", row: 2 }),
        type("workshop-cell:1", "ana"),
        { type: "workshop-save" },
      ],
      from,
    );
    expect(changing.last).toMatchObject({ input: { list: "Teams", row: 2, rows: "Net\tana\t" } });
    expect(play([kept()], changing.state).state.workshop.draft).toBeNull();
    const removed = play([press("workshop-remove", { list: "Teams", row: 2 })], from);
    expect(removed.last).toMatchObject({
      input: { pack: "itsm", client: "Acme", list: "Teams", row: 2 },
    });
    // An empty form is no row.
    const empty = [press("workshop-row", { list: "Teams" }), { type: "workshop-save" } as const];
    expect(play(empty, from).effects).toEqual([]);
  });

  it("takes rows copied from a spreadsheet, added or in place of the list", () => {
    const from = play([press("workshop-paste", "Teams")], inSession("kickoff")).state;
    expect(play([{ type: "workshop-save" }], from).effects).toEqual([]);
    const pasted = [type("workshop-write:text", "Desk\tana\tNo\n")];
    // Added ones are read first: the person matches their columns before any is taken.
    expect(play([...pasted, { type: "workshop-save" }], from).last).toMatchObject({
      useCase: "workshop import",
      input: { list: "Teams", rows: "Desk\tana\tNo\n" },
    });
    expect(play([...pasted, press("workshop-replace")], from).last).toMatchObject({
      input: { replace: true },
    });
  });

  it("leaves a session out and brings it back", () => {
    expect(play([press("workshop-leave-out", "incident")], onWorkshop()).last).toMatchObject({
      input: { leaveOut: "incident" },
    });
    expect(play([press("workshop-bring-back", "incident")], onWorkshop()).last).toMatchObject({
      input: { bringBack: "incident" },
    });
  });

  it("makes the files, and forgets them once an answer changes", () => {
    const ticked = changed({ name: "workshop-defaults", value: "on", checked: true });
    const { state, last } = play(
      [ticked ?? { type: "clear" }, press("workshop-finish")],
      onWorkshop(),
    );
    expect(last).toMatchObject({
      useCase: "workshop finish",
      input: { pack: "itsm", client: "Acme", acceptDefaults: true },
    });
    const made = play([{ type: "event", asked: "finishWorkshop", event: result(MADE) }], state);
    expect(made.state.workshop.made).toEqual(MADE);
    const after = play([press("workshop-leave-out", "incident")], made.state);
    expect(after.state.workshop.made).toBeNull();
  });

  it("opens how a module is built, and comes back to the session", () => {
    const asked = play([press("about", "incident")], inSession("incident"));
    expect(asked.last).toMatchObject({ useCase: "accelerator describe" });
    const sheet = play([{ type: "event", asked: "sheet", event: result({}) }], asked.state).state;
    const deeper = play(
      [press("about", "foundation"), { type: "event", asked: "sheet", event: result({}) }],
      sheet,
    ).state;
    const { state } = play([press("close")], deeper);
    expect(state.screen).toEqual({ kind: "workshop" });
    expect(state.workshop.session).toBe("incident");
  });

  it("does nothing for a control it does not know, or with no workshop read", () => {
    const strange: [string, string][] = [
      ["workshop-nothing", "x"],
      ["workshop-answer", "not json"],
      ["workshop-answer", '{"question":"I1","answer":"maybe"}'],
      ["workshop-remove", '{"list":"Teams"}'],
      ["workshop-row", "{}"],
    ];
    for (const [name, value] of strange) expect(clicked(name, value)).toBeNull();
    for (const name of ["workshop-other", "workshop-write:row"]) {
      expect(changed({ name, value: "", checked: false })).toBeNull();
    }
    const early = [
      press("workshop-answer", { question: "I1", answer: "accept" }),
      press("workshop-note", "I1"),
      press("workshop-row", { list: "Teams" }),
      press("workshop-finish"),
      press("workshop-leave-out", "incident"),
      { type: "workshop-save" } as const,
      type("workshop-write:value", "x"),
    ];
    expect(play(early, onBoard()).effects).toEqual([]);
    const missing = [press("workshop-note", "I1"), press("workshop-row", { list: "Other" })];
    expect(play(missing, inSession("incident", ACME)).state.workshop.draft).toBeNull();
  });
});
