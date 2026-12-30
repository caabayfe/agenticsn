import { describe, expect, it } from "bun:test";
import { type AnswersChange, type ClientWorkshop, saveAnswers } from "@snagentic/core";
import * as fc from "fast-check";
import {
  after,
  lengthInWords,
  momentInWords,
} from "../../src/accelerators/workshop/domain/working-time";
import { WORKSHOP, workshopWorld } from "../support/workshop-pack";

// A session told as a story, with this client's answers in it (ADR-0093).

const ACME = { pack: "mini", client: "Acme" };
const TARGET = "P1 (15 min)";
const ticket = (title: string) => ({ kind: "ticket", title });

const SCENES = {
  report: {
    title: "Carmen asks",
    who: "Carmen",
    when: "Tuesday",
    says: "{service} is slow at {client}.",
    text: "She tells {team}.",
    picture: {
      kind: "form",
      title: "Get help",
      rows: [{ name: "About", text: "{service}", mark: true }],
      buttons: ["Send"],
    },
    notes: "Ask the agent",
    built: "ServiceNow's form",
    module: "base",
  },
  clock: {
    title: "The clock",
    who: "Victor",
    when: "Tuesday",
    says: "Solved by {solve}.",
    text: "It runs {opens} to {closes}.",
    picture: {
      kind: "clock",
      title: "Time: {solve.long}",
      note: "Working hours",
      of: "solve",
      rows: [
        { name: "Warning", share: 50 },
        { name: "Late", share: 100 },
      ],
    },
    asks: {
      question: "I5",
      say: "How long?",
      topic: "Time to solve",
      offers: [
        { say: "1 day", row: { Target: TARGET, Hours: "9" } },
        { say: "3 days", accept: true },
      ],
    },
  },
  wait: {
    title: "Waiting",
    who: "Victor",
    when: "Wednesday",
    says: "Back in {hold}.",
    text: "By itself.",
    picture: { kind: "days", title: "Waits", of: "hold", from: "Wednesday" },
    asks: {
      question: "I2",
      say: "When?",
      topic: "Comes back after",
      offers: [
        { say: "1 day", value: "1" },
        { say: "7 days", accept: true },
      ],
    },
  },
  vip: {
    title: "The director",
    who: "Eva",
    when: "Thursday",
    says: "She goes first.",
    text: "At least P3.",
    picture: ticket("P3"),
    asks: {
      question: "I3",
      say: "Does she?",
      topic: "VIP",
      offers: [
        { say: "Yes", accept: true },
        {
          say: "No",
          value: "Off",
          shows: { says: "She waits like all.", text: "As {service}.", picture: ticket("P5") },
        },
      ],
    },
  },
  zone: {
    title: "Elsewhere",
    who: "Eva",
    when: "Friday",
    says: "Same clock.",
    text: "Madrid.",
    picture: ticket("Madrid"),
    asks: {
      question: "I4",
      say: "One zone?",
      topic: "Zone",
      offers: [
        { say: "Yes", accept: true },
        { say: "Several", change: true },
      ],
    },
  },
};

const STORY = {
  title: "Something is broken",
  starts: { day: "Tuesday", at: "09:02" },
  hours: "S3",
  words: {
    service: { say: "A service", example: "Payroll" },
    team: { say: "Its team", example: "Apps", list: "Teams" },
  },
  times: { solve: { hours: 27, list: "Targets", where: { Target: TARGET }, column: "Hours" } },
  counts: { hold: { question: "I2", one: "day", many: "days" } },
  scenes: Object.values(SCENES),
};

const withStory = (story: unknown) => ({
  ...WORKSHOP,
  sessions: WORKSHOP.sessions.map((s) => (s.id === "incident" ? { ...s, story } : s)),
});

async function told(...changes: AnswersChange[]) {
  const { deps, kept } = workshopWorld(withStory(STORY));
  let view = await saveAnswers(deps, ACME, {});
  for (const change of changes) view = await saveAnswers(deps, ACME, change);
  return { view, kept: [...kept.values()][0] };
}

const storyOf = (view: ClientWorkshop) => {
  const story = view.sessions.find((s) => s.id === "incident")?.story;
  if (story == null) throw new Error("no story");
  return story;
};
const scene = (view: ClientWorkshop, title: string) => {
  const found = storyOf(view).scenes.find((s) => s.title === title);
  if (found === undefined) throw new Error(`no scene ${title}`);
  return found;
};
const take = (question: string, say: string): AnswersChange => ({ offer: { question, say } });
const answer = (id: string, said: "accept" | "change" | "discuss", value = "") => ({
  question: { id, answer: said, value, comment: "" },
});
const targets = (...table: string[][]): AnswersChange => ({
  list: { name: "Targets", table, row: null, replace: false },
});
const chosen = (view: ClientWorkshop, title: string) => {
  const asks = scene(view, title).asks;
  return [asks?.state, asks?.offers.find((o) => o.chosen)?.say ?? asks?.own ?? null];
};

describe("a session told as a story", () => {
  it("uses the pack's words until the client gives theirs", async () => {
    const { view } = await told();
    expect(scene(view, "Carmen asks")).toMatchObject({
      says: "Payroll is slow at Acme.",
      text: "She tells Apps.",
      picture: { rows: [{ name: "About", text: "Payroll", mark: true }], buttons: ["Send"] },
      asks: null,
      module: "base",
    });
    const named = await told(
      { list: { name: "Teams", table: [["Desk", "ana", ""]], row: null, replace: false } },
      { words: { service: " Email ", team: "Desk" } },
    );
    expect(scene(named.view, "Carmen asks").says).toBe("Email is slow at Acme.");
    expect(storyOf(named.view).words).toEqual([
      { id: "service", say: "A service", value: "Email", choices: [] },
      { id: "team", say: "Its team", value: "Desk", choices: ["Desk"] },
    ]);
    expect(named.kept).toMatchObject({ words: { service: "Email", team: "Desk" } });
    const back = await told({ words: { service: "Email" } }, { words: { service: "" } });
    expect(scene(back.view, "Carmen asks").says).toBe("Payroll is slow at Acme.");
  });

  it("calls a team by its new name once it is renamed", async () => {
    const { view } = await told(
      { list: { name: "Teams", table: [["Desk", "ana", ""]], row: null, replace: false } },
      { words: { team: "Desk", service: "Desk" } },
      { rename: { list: "Teams", from: "Desk", to: "Service Desk" } },
    );
    expect(scene(view, "Carmen asks")).toMatchObject({
      says: "Desk is slow at Acme.",
      text: "She tells Service Desk.",
    });
  });

  it("shows our answer until they give one, and says nobody answered", async () => {
    const { view } = await told();
    expect(chosen(view, "The clock")).toEqual(["open", null]);
    expect(scene(view, "The clock")).toMatchObject({
      says: "Solved by Friday at 09:02.",
      text: "It runs 09:00 to 18:00.",
      picture: {
        title: "Time: 3 working days",
        rows: [{ text: "Wednesday at 13:32" }, { text: "Friday at 09:02" }],
        days: [],
      },
    });
    expect(scene(view, "Waiting").picture.days).toHaveLength(8);
    expect(scene(view, "Waiting").picture.days[0]).toBe("Wednesday");
  });

  it("works the times out again from their answers, their working hours included", async () => {
    const day = await told(take("I5", "1 day"));
    expect(chosen(day.view, "The clock")).toEqual(["theirs", "1 day"]);
    expect(scene(day.view, "The clock").says).toBe("Solved by Wednesday at 09:02.");
    const hours = { question: { id: "S3", answer: "change", value: "08:00-14:00", comment: "" } };
    const { view } = await told(hours as AnswersChange, take("I2", "1 day"));
    expect(scene(view, "The clock")).toMatchObject({
      says: "Solved by Monday next week at 12:02.",
      text: "It runs 08:00 to 14:00.",
      picture: { title: "Time: 27 working hours" },
    });
    expect(scene(view, "Waiting").says).toBe("Back in 1 day.");
  });

  it("keeps an offer as the answer the question takes", async () => {
    const { view, kept } = await told(take("I5", "1 day"), take("I2", "1 day"), take("I3", "no"));
    expect(kept).toMatchObject({
      answers: {
        I5: { answer: "change", value: "" },
        I2: { answer: "change", value: "1" },
        I3: { answer: "change", value: "Off" },
      },
      lists: { Targets: [{ Target: TARGET, Hours: "9" }] },
    });
    expect(scene(view, "The director")).toMatchObject({
      says: "She waits like all.",
      text: "As Payroll.",
      picture: { title: "P5" },
    });
    const ours = await told(take("I5", "1 day"), take("I5", "3 days"), take("I2", "7 days"));
    expect(ours.kept).toMatchObject({
      answers: { I5: { answer: "accept" }, I2: { answer: "accept", value: "" } },
      lists: { Targets: [] },
    });
    expect(chosen(ours.view, "The clock")).toEqual(["ours", "3 days"]);
  });

  it("shows an answer of their own that no offer says, and what is to settle", async () => {
    const own = await told(targets([TARGET, "36"]), answer("I2", "change", "10"));
    expect(chosen(own.view, "The clock")).toEqual(["theirs", "Hours: 36"]);
    expect(scene(own.view, "The clock").picture.title).toBe("Time: 4 working days");
    expect(chosen(own.view, "Waiting")).toEqual(["theirs", "10"]);
    const later = await told(answer("I2", "discuss"), take("I4", "Several"));
    expect(chosen(later.view, "Waiting")).toEqual(["later", null]);
    expect(chosen(later.view, "Elsewhere")).toEqual(["theirs", "Several"]);
  });

  it("refuses an offer, a word or a question the stories do not have", async () => {
    const wrong = async (change: AnswersChange) =>
      told(change).then(
        () => "",
        (error: Error) => error.message,
      );
    expect(await wrong(take("I5", "2 days"))).toBe("I5 is offered as: 1 day, 3 days");
    expect(await wrong(take("I8", "Yes"))).toBe("no story asks I8");
    expect(await wrong({ words: { place: "Lisbon" } })).toContain("no story uses the word place");
  });
});

describe("another target of the client's", () => {
  const other = "P2 (30 min)";
  const lists = WORKSHOP.lists.map((list) =>
    list.name === "Targets"
      ? {
          ...list,
          columns: list.columns.map((c) =>
            c.label === "Target" ? { ...c, answers: { [TARGET]: "a", [other]: "b" } } : c,
          ),
        }
      : list,
  );

  it("stays theirs when they take ours for the one in the story", async () => {
    const { deps, kept } = workshopWorld({ ...withStory(STORY), lists });
    await saveAnswers(deps, ACME, targets([other, "2"], [TARGET, "9"]));
    const view = await saveAnswers(deps, ACME, take("I5", "3 days"));
    expect([...kept.values()][0]).toMatchObject({
      answers: { I5: { answer: "change" } },
      lists: { Targets: [{ Target: other, Hours: "2" }] },
    });
    expect(chosen(view, "The clock")).toEqual(["ours", "3 days"]);
  });
});

describe("a story that does not fit its workshop", () => {
  const problems = async (story: unknown): Promise<string> => {
    const { deps } = workshopWorld(withStory(story));
    return saveAnswers(deps, ACME, {}).then(
      () => "",
      (error: Error) => error.message,
    );
  };
  const withScene = (change: object) => ({ ...STORY, scenes: [{ ...SCENES.clock, ...change }] });
  const asking = (change: object) => withScene({ asks: { ...SCENES.clock.asks, ...change } });
  const offers = (...more: object[]) =>
    asking({ offers: [{ say: "3 days", accept: true }, ...more] });

  const WRONG: readonly (readonly [string, unknown, string])[] = [
    ["no scenes", { ...STORY, scenes: [] }, "needs scenes"],
    ["a weekend start", { ...STORY, starts: { day: "Sunday", at: "09:00" } }, "a working day"],
    ["hours nobody asks", { ...STORY, hours: "I2" }, "no question I2 asks for hours"],
    ["a time of no length", { ...STORY, times: { solve: { hours: 0 } } }, "needs hours"],
    [
      "a time from no column",
      { ...STORY, times: { solve: { ...STORY.times.solve, column: "Days" } } },
      "Targets has no Days",
    ],
    [
      "a count of no number",
      { ...STORY, counts: { hold: { question: "I3", one: "a", many: "b" } } },
      "I3 asks for no number",
    ],
    [
      "a word from no list",
      { ...STORY, words: { service: { say: "a", example: "b", list: "Places" } } },
      "there is no list Places",
    ],
    [
      "two of a name",
      { ...STORY, words: { ...STORY.words, solve: { say: "a", example: "b" } } },
      "two things are called solve",
    ],
    ["a question twice", { ...STORY, scenes: [SCENES.wait, SCENES.wait] }, "it asks I2 twice"],
    ["a word nothing gives", withScene({ says: "By {deadline}" }), "nothing gives {deadline}"],
    ["no module", withScene({ module: "gone" }), "the pack has no module gone"],
    ["an unknown picture", withScene({ picture: { kind: "map", title: "x" } }), "a picture is"],
    [
      "a clock of nothing",
      withScene({ picture: { kind: "clock", title: "x" } }),
      "its clock has no of to count",
    ],
    [
      "a ticket that counts",
      withScene({ picture: { ...ticket("x"), of: "solve" } }),
      "a ticket counts nothing",
    ],
    [
      "days from a weekend",
      withScene({ picture: { ...SCENES.wait.picture, from: "Sunday" } }),
      "starts from a working day",
    ],
    ["another session's question", asking({ question: "K1" }), "the session has no question K1"],
    ["one offer", offers(), "fewer than two answers"],
    ["an offer of two things", offers({ say: "x", value: "1", change: true }), "gives one of"],
    ["a value with no setting", offers({ say: "x", value: "1" }), "the question has no setting"],
    ["a row of no column", offers({ say: "x", row: { Days: "1" } }), "which Targets has not"],
    ["a row that is wrong", offers({ say: "x", row: { Target: "P9", Hours: "1" } }), "must be P1"],
    [
      "a value out of range",
      {
        ...STORY,
        scenes: [
          {
            ...SCENES.wait,
            asks: {
              ...SCENES.wait.asks,
              offers: [
                { say: "a", accept: true },
                { say: "b", value: "90" },
              ],
            },
          },
        ],
      },
      "whole number from 1 to 60",
    ],
    [
      "a row where the question has no list",
      {
        ...STORY,
        scenes: [
          {
            ...SCENES.wait,
            asks: {
              ...SCENES.wait.asks,
              offers: [
                { say: "a", accept: true },
                { say: "b", row: { A: "1" } },
              ],
            },
          },
        ],
      },
      "the question has no list",
    ],
    [
      "an answer the question does not take",
      { ...STORY, scenes: [{ ...SCENES.wait, asks: { ...SCENES.wait.asks, question: "I6" } }] },
      "gives change, which I6 does not take",
    ],
  ];

  for (const [what, story, says] of WRONG) {
    it(`is refused: ${what}`, async () => {
      expect(await problems(story)).toContain(says);
    });
  }

  it("is accepted when it does", async () => {
    expect(await problems(STORY)).toBe("");
    expect(await problems(undefined)).toBe("");
  });
});

describe("working time", () => {
  const nine = { opens: 540, closes: 1080 };
  const tuesday = { day: 1, minute: 542 };

  it("skips nights and weekends, and starts when the desk opens", () => {
    const says = (hours: number, from = tuesday) =>
      momentInWords(after(from, hours * 60, nine), from);
    expect(says(4)).toBe("Tuesday at 13:02");
    expect(says(45)).toBe("Tuesday next week at 09:02");
    expect(says(135)).toBe("Tuesday in 3 weeks at 09:02");
    expect(says(1, { day: 1, minute: 300 })).toBe("Tuesday at 10:00");
    expect(says(1, { day: 4, minute: 1100 })).toBe("Monday next week at 10:00");
  });

  it("says a length as people do", () => {
    expect([30, 60, 90, 540, 1080, 1].map((m) => lengthInWords(m, nine))).toEqual([
      "30 minutes",
      "1 working hour",
      "1.5 working hours",
      "1 working day",
      "2 working days",
      "1 minute",
    ]);
  });

  it("always ends in working hours, and later for a longer time", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 60_000 }),
        fc.integer({ min: 0, max: 5_000 }),
        (a, more) => {
          const [first, second] = [after(tuesday, a, nine), after(tuesday, a + more, nine)];
          expect(first.day % 7).toBeLessThan(5);
          expect(first.minute).toBeGreaterThanOrEqual(nine.opens);
          expect(first.minute).toBeLessThanOrEqual(nine.closes);
          expect(second.day * 1440 + second.minute).toBeGreaterThanOrEqual(
            first.day * 1440 + first.minute,
          );
        },
      ),
    );
  });
});
