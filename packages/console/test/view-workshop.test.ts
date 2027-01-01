import { describe, expect, it } from "bun:test";
import type { ClientWorkshop } from "../src/api";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import { onBoard, play, result } from "./support/samples";
import { ACME, GUIDE, inSession, MADE, onWorkshop, question } from "./support/workshop";

const main = (state: State) => view(state).main;
const button = (markup: string, id: string) =>
  new RegExp(`<button[^>]*id="${id}"[^>]*>`).exec(markup)?.[0] ?? "";
const card = (markup: string, id: string) =>
  new RegExp(`<li class="ws-question" id="ws-q-${id}">[\\s\\S]*?</li>`).exec(markup)?.[0] ?? "";

describe("the workshop's entry", () => {
  it("is in the navigator only for an accelerator that has one", () => {
    const packs = (onBoard().packs ?? []).map((p) => ({ ...p, workshop: true }));
    const without = packs.map((p) => ({ ...p, workshop: false }));
    expect(view({ ...onBoard(), packs }).nav).toContain('data-do="workshop"');
    expect(view({ ...onBoard(), packs: without }).nav).not.toContain('data-do="workshop"');
  });
});

describe("the clients of a workshop", () => {
  it("offers those there are, a new one, and folds what is for the consultant", () => {
    const markup = main(onWorkshop(null));
    expect(markup).toContain('<details class="for-you" id="ws-others">');
    expect(markup).toContain("Go on with a client");
    expect(button(markup, "ws-client-0")).toContain('data-value="Acme"');
    expect(markup).toContain('data-form="workshop-start"');
    expect(markup).toContain('<details class="for-you" id="ws-differently">');
    const bare = { ...GUIDE, clients: [], prepare: [], agenda: [], differently: [], promise: [] };
    const event = { type: "event", asked: "workshop", event: result(bare) } as const;
    const first = main(play([event], onWorkshop(null)).state);
    expect(first).not.toContain("Go on with a client");
    expect(first).not.toContain("for-you");
  });

  it("says it is reading, and offers to try again when it could not", () => {
    const reading: State = { ...INITIAL, screen: { kind: "workshop" } };
    expect(main(reading)).toContain("Reading the workshop");
    const failure = { type: "error", code: "x", message: "no", hint: "y", exitCode: 1 } as const;
    expect(main({ ...reading, failure })).toContain("Try again");
  });
});

describe("a client's workshop", () => {
  it("shows each session with what is decided, and what is still open", () => {
    const markup = main(onWorkshop());
    expect(markup).toContain("2 of 6 decided");
    expect(button(markup, "ws-out-incident")).toContain("workshop-leave-out");
    expect(button(markup, "ws-out-kickoff")).toBe("");
    expect(markup).toContain("no row of the list Teams says Yes under Critical?");
    expect(markup).toContain("1 to correct in its list");
    expect(button(markup, "ws-finish")).toContain("disabled");
    const [kickoff, incident] = ACME.sessions;
    if (kickoff === undefined || incident === undefined) throw new Error("two sessions");
    const sessions = [kickoff, { ...incident, held: false }];
    const without = main(onWorkshop({ ...ACME, sessions }));
    expect(without).toContain("Not part of this project");
    expect(button(without, "ws-back-incident")).toContain("workshop-bring-back");
  });

  it("makes the files once nothing is open, or our defaults stand for the rest", () => {
    const ticked = play([{ type: "workshop-defaults", on: true }], onWorkshop()).state;
    expect(button(main(ticked), "ws-finish")).not.toContain("disabled");
    const all: ClientWorkshop = {
      ...ACME,
      open: 0,
      silent: 0,
      sessions: ACME.sessions.map((s) => ({ ...s, decided: s.questions.length })),
    };
    const done = main(onWorkshop(all));
    expect(done).toContain("Nothing is open");
    expect(done).toContain("All decided");
    expect(done).not.toContain("What is still open");
    expect(button(done, "ws-finish")).not.toContain("disabled");
  });

  it("says where the files are and what comes next", () => {
    const made = (files: typeof MADE) =>
      main(
        play([{ type: "event", asked: "finishWorkshop", event: result(files) }], onWorkshop())
          .state,
      );
    expect(made(MADE)).toContain("/data/Acme/itsm-install-1");
    expect(made(MADE)).toContain("do the 1 thing in <code>hand-work.md</code>");
    expect(made({ ...MADE, hand: [] })).toContain("Nothing is left to do by hand");
  });
});

describe("what a client must not read over the consultant's shoulder", () => {
  const only = (q: ReturnType<typeof question>) => {
    const [kickoff] = ACME.sessions;
    if (kickoff === undefined) throw new Error("a session");
    const sessions = [{ ...kickoff, questions: [q] }];
    return card(main(inSession("kickoff", { ...ACME, sessions })), q.id);
  };

  it("is folded: why a condition is asked is for the consultant", () => {
    const why = "Do not give a date";
    const asked = only(question("K1", { kind: "confirm", default: null, why }));
    expect(asked).toMatch(/<details class="for-you" id="ws-K1-why">[\s\S]*Do not give a date/);
    expect(asked.replace(/<details[\s\S]*<\/details>/, "")).not.toContain(why);
  });

  it("says why only they can answer, and not when to change an answer we do not have", () => {
    const asked = only(question("P1", { kind: "provide", default: null, why: "It is theirs" }));
    expect(asked).toContain("It is theirs");
    expect(asked).not.toContain("Change it if");
  });
});

describe("a client who is not like the one we expect", () => {
  it("answers No with a note of what was decided about it", () => {
    const [kickoff, incident] = ACME.sessions;
    if (kickoff === undefined || incident === undefined) throw new Error("two sessions");
    const { state, effects } = play(
      [{ type: "workshop-answer", question: "K1", answer: "no" }],
      inSession("kickoff"),
    );
    expect(effects).toEqual([]);
    expect(card(main(state), "K1")).toContain("Who assessed it, and what did they decide?");
  });

  it("sees that ours does not fit before it is answered, there and among what is open", () => {
    const unfit = "ours does not fit: C1 (Board) was answered None";
    const sessions = ACME.sessions.map((s) => ({
      ...s,
      questions: s.questions.map((q) => (q.id === "I1" ? { ...q, unfit } : q)),
    }));
    const client = { ...ACME, sessions };
    expect(card(main(inSession("incident", client)), "I1")).toContain(unfit);
    expect(main(onWorkshop(client))).toContain(unfit);
  });
});

describe("a session", () => {
  it("shows the stories, folds the notes and what is only raised by the client", () => {
    const markup = main(inSession("incident"));
    expect(markup).toContain("It goes to the right team.");
    expect(markup).toContain("Payroll is slow");
    expect(button(markup, "ws-built")).toContain('data-value="incident"');
    expect(markup).toContain('<details class="for-you" id="ws-notes">');
    const raised = markup.slice(markup.indexOf("Only if they raise it"));
    expect(raised).toContain("What about I3?");
    expect(raised).toContain("Raise it if:");
    expect(raised).not.toContain("What about I1?");
    expect(button(main(inSession("kickoff")), "ws-next")).toContain('data-value="incident"');
    expect(button(markup, "ws-next")).toBe("");
  });

  it("shows each answer, and escapes what the client said", () => {
    const markup = main(inSession("incident"));
    const changed = card(markup, "I2");
    expect(button(changed, "ws-I2-change")).toContain('aria-pressed="true"');
    expect(changed).toContain("Their &lt;rule&gt;");
    expect(changed).toContain("Decided");
    expect(card(markup, "I1")).not.toContain("Still open");
    expect(card(markup, "I4")).toContain("Marked Yes under Critical?, in the list Teams");
  });

  it("asks for the value it takes, as a choice or as a text", () => {
    const writing = (id: string, answer: "change" | "discuss") =>
      card(
        main(
          play([{ type: "workshop-answer", question: id, answer }], inSession("incident")).state,
        ),
        id,
      );
    expect(writing("I1", "change")).toContain('<input type="text" id="ws-value" autofocus');
    expect(writing("I1", "change")).toContain("Write a whole number.");
    expect(writing("I2", "change")).toContain('<option value="P3" selected>');
    expect(writing("I1", "discuss")).toContain("Who settles it, and by when?");
    expect(writing("I1", "discuss")).not.toContain("ws-value");
  });

  it("shows a question nobody has to answer, and one without a module", () => {
    const [kickoff] = ACME.sessions;
    if (kickoff === undefined) throw new Error("a session");
    const bare = question("K9", { who: null, module: null, why: null });
    const sessions = [{ ...kickoff, questions: [bare] }];
    const markup = main(inSession("kickoff", { ...ACME, sessions }));
    expect(markup).not.toContain("Answered by");
    expect(markup).not.toContain("Change it if");
  });

  it("shows a list with what is wrong in it, and how to fill it", () => {
    const from = inSession("kickoff");
    const markup = main(from);
    // A name no list has is not a mistake yet: their ServiceNow may have it.
    expect(markup).not.toContain('<tr class="wrong">');
    expect(markup).toContain("The comparison looks for it in their ServiceNow");
    const wrong = [{ row: 2, what: "Manager is missing", unknown: false }];
    const lists = ACME.lists.map((l) => ({ ...l, open: wrong }));
    expect(main(inSession("kickoff", { ...ACME, lists }))).toContain('<tr class="wrong">');
    expect(markup).toContain("&quot;x&quot; is not on the list People.");
    expect(button(markup, "ws-add-Teams")).toContain("workshop-row");
    const adding = play([{ type: "workshop-row", list: "Teams", row: null }], from).state;
    expect(main(adding)).toContain('id="ws-row-3-0" autofocus');
    expect(main(adding)).toContain("such as Desk");
    const changing = play([{ type: "workshop-row", list: "Teams", row: 2 }], from).state;
    expect(main(changing)).toContain('value="Net"');
    const pasting = play([{ type: "workshop-paste", list: "Teams" }], from).state;
    expect(main(pasting)).toContain("<pre>Team *\tManager\tCritical?</pre>");
    expect(main(pasting)).toContain("instead of the 2 rows");
  });
});
