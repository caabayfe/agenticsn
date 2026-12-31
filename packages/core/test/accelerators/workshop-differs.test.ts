import { describe, expect, it } from "bun:test";
import {
  type AnswersChange,
  clientWorkshop,
  finishWorkshop,
  saveAnswers,
  workshopSummary,
} from "@snagentic/core";
import { WORKSHOP, workshopWorld } from "../support/workshop-pack";

// A client who is not like the one our answers were written for (ADR-0094): an instance in use, no
// board, other working hours.

const ACME = { pack: "mini", client: "Acme" };
const at = "2026-12-31-101500";
const P3 = "P3 (3 business days)";
const TASK = "task (1 business day)";

const answer = (id: string, said: string, value = "", comment = ""): AnswersChange => ({
  question: { id, answer: said as "accept", value, comment },
});
const rows = (name: string, ...table: string[][]): AnswersChange => ({
  list: { name, table, row: null, replace: false },
});

type Loose = Record<string, unknown>;
const changed = (all: readonly Loose[], key: string, id: string, change: Loose) =>
  all.map((one) => (one[key] === id ? { ...one, ...change } : one));

const withQuestion = (workshop: typeof WORKSHOP, id: string, change: Loose) => ({
  ...workshop,
  sessions: workshop.sessions.map((s) => ({
    ...s,
    questions: changed(s.questions, "id", id, change),
  })),
});

const TARGETS = {
  columns: [
    {
      label: "Target",
      required: true,
      answers: { "P1 (15 min)": "ACC P1 (15 min)", [P3]: `ACC ${P3}`, [TASK]: `ACC ${TASK}` },
    },
    { label: "Hours", required: true, is: "hours", days: { [P3]: 3, [TASK]: 1 } },
  ],
};
const IF_NONE = { hand: "Choose who approves instead", rulesOut: ["I6"] };

const pack = (ifNone: unknown = IF_NONE, targets: Loose = TARGETS) => ({
  ...withQuestion(WORKSHOP, "I8", { ifNone }),
  lists: changed(WORKSHOP.lists, "name", "Targets", targets),
});

const READY: readonly AnswersChange[] = [
  answer("K1", "yes"),
  rows("People", ["ana.ruiz", "ana@example.com"]),
  rows("Teams", ["Desk", "ana.ruiz", "Yes"]),
  answer("S2", "provided", "Desk"),
  rows("Categories", ["Email"]),
  answer("I7", "provided"),
  answer("I8", "provided", "Every Tuesday"),
];

const held = (...more: AnswersChange[]) => heldWith(pack(), ...more);

async function heldWith(workshop: unknown, ...more: AnswersChange[]) {
  const world = workshopWorld(workshop);
  for (const change of [...READY, ...more]) await saveAnswers(world.deps, ACME, change);
  return { ...world, view: await clientWorkshop(world.deps, ACME) };
}

const finished = (...more: AnswersChange[]) => finishedWith(pack(), ...more);

async function finishedWith(workshop: unknown, ...more: AnswersChange[]) {
  const { deps, made } = await heldWith(workshop, ...more);
  const done = await finishWorkshop(deps, { ...ACME, acceptDefaults: true, at });
  const text = (name: string) => made.get(done.folder)?.get(name) ?? "";
  return { done, text, rows: (name: string) => text(name).trimEnd().split("\n").slice(1) };
}

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => "nothing",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

const questionOf = ({ view }: Awaited<ReturnType<typeof held>>, id: string) =>
  view.sessions.flatMap((s) => s.questions).find((q) => q.id === id);

describe("a condition that is not true for the client", () => {
  it("stays open until somebody writes what was decided about it", async () => {
    expect(questionOf(await held(answer("K1", "no")), "K1")).toMatchObject({
      decided: false,
      open: ["answered No: write who assessed it and what they decided"],
    });
  });

  it("is decided with that note, and the client signs it", async () => {
    const { text } = await finished(
      answer("K1", "no", "", "Ana assessed it: add to what is there"),
    );
    expect(text("decisions.md")).toContain(
      "| K1 | New | Is the instance new? | No | The client's | Ana assessed it: add to what is there |",
    );
  });
});

describe("something the client does not have", () => {
  it("leaves its own work to a person, with what the client said", async () => {
    const { done, text } = await finishedWith(
      pack({ hand: IF_NONE.hand }),
      answer("I8", "none", "", "never had one"),
    );
    expect(done.hand).toEqual(["I8 Board"]);
    expect(text("hand-work.md")).toContain(
      "Choose who approves instead.\nThe client says: never had one",
    );
  });

  it("opens the questions whose own answer of ours needs it, answered or not", async () => {
    const why = "ours does not fit: I8 (Board) was answered None";
    for (const more of [[answer("I6", "accept")], []]) {
      const world = await held(answer("I8", "none"), ...more);
      expect(questionOf(world, "I6")).toMatchObject({ decided: false, open: [why], unfit: why });
      expect(world.view.openWithDefaults).toBe(1);
      const finish = finishWorkshop(world.deps, { ...ACME, acceptDefaults: true, at });
      expect(await refusal(finish)).toContain("1 point(s)");
    }
    expect(questionOf(await held(), "I6")?.unfit).toBeNull();
  });
});

describe("a target in working days", () => {
  it("is as long as the client's own days", async () => {
    const { rows: file, text } = await finished(answer("S3", "change", "09:00-17:00"));
    expect(file("sla.csv")).toEqual([`ACC ${P3},1440,ACC ${P3}`, `ACC ${TASK},480,ACC ${TASK}`]);
    expect(text("decisions.md")).not.toContain("## Targets");
  });

  it("is left as the pack ships it while a day is as long as ours", async () => {
    expect((await finished()).rows("sla.csv")).toEqual([]);
    expect((await finished(answer("S3", "change", "08:00-17:00"))).rows("sla.csv")).toEqual([]);
  });

  it("can be the client's own number of days, and the others still follow", async () => {
    const { rows: file } = await finished(
      answer("S3", "change", "09:00-17:00"),
      rows("Targets", [P3, "1 day"], ["P1 (15 min)", "2"]),
    );
    expect(file("sla.csv")).toEqual([
      `ACC ${P3},480,ACC P3 (1 business day)`,
      "ACC P1 (15 min),120,ACC P1 (2 h)",
      `ACC ${TASK},480,ACC ${TASK}`,
    ]);
  });

  it("follows also when the client accepts our targets", async () => {
    const { rows: file } = await finished(
      answer("S3", "change", "08:00-20:00"),
      answer("I5", "accept"),
    );
    expect(file("sla.csv")).toHaveLength(2);
  });

  it("is not asked for in days where its clock never stops", async () => {
    const { view } = await held(rows("Targets", ["P1 (15 min)", "1 day"], [P3, "soon"]));
    expect(view.lists.find((l) => l.name === "Targets")?.open.map((o) => o.what)).toEqual([
      "P1 (15 min) does not count working days: write hours",
      "Hours must be a number of hours, such as 4 or 0.5, or of working days, such as 2 days",
    ]);
  });
});

describe("a workshop.yaml that says it wrongly", () => {
  const problems = (workshop: unknown) =>
    refusal(workshopSummary(workshopWorld(workshop).deps, "mini"));
  const targets = (hours: Loose) => ({
    columns: [TARGETS.columns[0], { ...TARGETS.columns[1], ...hours }],
  });

  it.each([
    [pack({ rulesOut: ["Z9"] }), "I8: there is no question Z9 for None to rule out"],
    [pack({ rulesOut: ["I1"] }), "I8: I1 has no answer of ours for None to rule out"],
    [pack({ hands: "x" }), "I8: has no key hands"],
    [withQuestion(WORKSHOP, "I7", { none: false, ifNone: {} }), "I7: it does not take None"],
    [pack(IF_NONE, targets({ days: { P9: 3 } })), "list Targets: Hours: Target cannot be P9"],
    [pack(IF_NONE, targets({ days: { [P3]: "x" } })), "list Targets: days names each target"],
    [pack(IF_NONE, targets({ is: "date" })), "list Targets: Hours: only hours can be days"],
    [
      withQuestion(pack() as never, "S3", { hours: false }),
      "list Targets: Hours: no question asks for the working hours",
    ],
  ])("is refused (%#)", async (workshop, why) => {
    expect(await problems(workshop)).toContain(why);
  });
});

describe("a story with a target in working days", () => {
  const OFFERED = "1 day";
  const scene = {
    title: "The clock",
    who: "Victor",
    when: "Tuesday",
    says: "Solved by {solve}.",
    text: "{opens} to {closes}.",
    picture: { kind: "clock", title: "{solve.long}", of: "solve", rows: [{ name: "Late" }] },
    asks: {
      question: "I5",
      say: "How long?",
      topic: "Time to solve",
      offers: [
        { say: OFFERED, row: { Target: P3, Hours: OFFERED } },
        { say: "3 days", accept: true },
      ],
    },
  };
  const time = { days: 3, list: "Targets", where: { Target: P3 }, column: "Hours" };
  const withStory = (solve: Loose = time, offers = scene.asks.offers) => {
    const story = {
      title: "Something is broken",
      starts: { day: "Tuesday", at: "09:02" },
      hours: "S3",
      times: { solve },
      scenes: [{ ...scene, asks: { ...scene.asks, offers } }],
    };
    const { sessions, ...rest } = pack();
    return { ...rest, sessions: changed(sessions, "id", "incident", { story }) };
  };

  async function told(...more: AnswersChange[]) {
    const { deps } = workshopWorld(withStory());
    await saveAnswers(deps, ACME, answer("S3", "change", "09:00-17:00"));
    for (const change of more) await saveAnswers(deps, ACME, change);
    const { sessions } = await clientWorkshop(deps, ACME);
    const shown = sessions.find((s) => s.id === "incident")?.story?.scenes[0];
    return [shown?.says, shown?.picture.title, shown?.asks?.offers.find((o) => o.chosen)?.say];
  }

  it("counts the client's own days, ours and theirs", async () => {
    expect(await told()).toEqual(["Solved by Friday at 09:02.", "3 working days", undefined]);
    expect(await told({ offer: { question: "I5", say: OFFERED } })).toEqual([
      "Solved by Wednesday at 09:02.",
      "1 working day",
      OFFERED,
    ]);
  });

  it("is refused without a length, with two, or with an offer that is none", async () => {
    const why = async (workshop: unknown) =>
      refusal(workshopSummary(workshopWorld(workshop).deps, "mini"));
    const { days: _, ...none } = time;
    expect(await why(withStory(none))).toContain("the time solve needs hours, or days");
    expect(await why(withStory({ ...time, hours: 4 }))).toContain("needs hours, or days");
    const minutes = [{ say: "x", row: { Target: "P1 (15 min)", Hours: "1 day" } }];
    expect(
      await why(withStory(time, [...minutes, { say: "3 days", accept: true }] as never)),
    ).toContain("the offer x P1 (15 min) does not count working days: write hours");
  });
});
