import { describe, expect, it } from "bun:test";
import {
  type AnswersChange,
  type ClientWorkshop,
  clientWorkshop,
  finishWorkshop,
  saveAnswers,
  workshopSummary,
} from "@snagentic/core";
import { MODULES, WORKSHOP, workshopWorld } from "../support/workshop-pack";

// A pack's workshop with one client (ADR-0091).

const ACME = { pack: "mini", client: "Acme" };
const at = "2026-12-29-101500";

type Said = readonly [id: string, answer: string, value?: string, comment?: string];

const answer = ([id, said, value = "", comment = ""]: Said): AnswersChange => ({
  question: { id, answer: said as "accept", value, comment },
});
const rows = (name: string, ...table: string[][]): AnswersChange => ({
  list: { name, table, row: null, replace: false },
});

const READY: readonly AnswersChange[] = [
  answer(["K1", "yes"]),
  rows("People", ["ana.ruiz", "ana@example.com"], ["leo.marti", "leo@example.com"]),
  rows("Teams", ["Service Desk", "ana.ruiz", "Yes"], ["Network", "LEO.MARTI", "Yes"]),
  answer(["S2", "provided", "service desk"]),
  answer(["S3", "accept"]),
  answer(["S4", "accept"]),
  rows("Categories", ["Correo electrónico"], ["Network"]),
  ...["I2", "I3", "I4", "I5", "I6"].map((id) => answer([id, "accept"])),
  answer(["I7", "provided"]),
  answer(["I8", "none"]),
];

async function ready(...more: AnswersChange[]) {
  const world = workshopWorld();
  let view: ClientWorkshop | null = null;
  for (const change of [...READY, ...more]) view = await saveAnswers(world.deps, ACME, change);
  if (view === null) throw new Error("nothing was saved");
  return { ...world, view };
}

const openIn = (view: ClientWorkshop): string[] => [
  ...view.sessions.flatMap((s) => s.questions.flatMap((q) => q.open.map((o) => `${q.id}: ${o}`))),
  ...view.lists.flatMap((l) => l.open.map((o) => `${l.name} ${o.row}: ${o.what}`)),
];

async function finished(...more: AnswersChange[]) {
  const { deps, made } = await ready(...more);
  const done = await finishWorkshop(deps, { ...ACME, acceptDefaults: false, at });
  const files = made.get(done.folder) ?? new Map<string, string>();
  const lines = (name: string) => (files.get(name) ?? "").trimEnd().split("\n");
  return { done, files, lines };
}

it("names for an install what the client's instance has and no list gives (ADR-0092)", async () => {
  const { deps, made } = await ready(rows("Teams", ["Lab", "eva.sole", "Yes"]));
  const { clients, folder } = deps;
  const document = await clients.read(folder, "mini", "Acme");
  const known = { People: ["eva.sole"] };
  await clients.write(folder, "mini", "Acme", { ...Object(document), known });
  const done = await finishWorkshop(deps, { ...ACME, acceptDefaults: false, at });
  expect(made.get(done.folder)?.get("already-there.csv")).toBe("entity,name\nuser,eva.sole\n");
});

const refusal = (work: Promise<unknown>) =>
  work.then(
    () => "nothing",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

describe("the workshop of a pack", () => {
  it("lists the clients it was started with, and keeps each one's answers in their own folder", async () => {
    const { deps, kept } = workshopWorld();
    expect((await workshopSummary(deps, "mini")).clients).toEqual([]);
    const started = await saveAnswers(deps, ACME, {});
    expect(started).toMatchObject({ client: "Acme", asked: 13, decided: 0, open: 13 });
    expect([...kept.keys()]).toEqual(["/clients/Acme/mini-workshop.json"]);
    expect(await workshopSummary(deps, "mini")).toMatchObject({
      version: "1.0.0",
      clients: ["Acme"],
      folder: "/clients",
    });
  });

  it("says so when the pack has none, or the client was never started", async () => {
    expect(await refusal(workshopSummary(workshopWorld(null).deps, "mini"))).toContain(
      "has no client workshop",
    );
    expect(await refusal(clientWorkshop(workshopWorld().deps, ACME))).toContain(
      "no workshop was started for Acme",
    );
  });

  it("refuses a client's name that cannot name a folder", async () => {
    const { deps } = workshopWorld();
    for (const client of ["../up", "a/b", ".hidden", "CON", "", "Acme.", "x".repeat(61)]) {
      expect(await refusal(saveAnswers(deps, { pack: "mini", client }, {}))).toContain(
        "a client's name",
      );
    }
    expect((await saveAnswers(deps, { pack: "mini", client: " Ferrovías S.A" }, {})).client).toBe(
      "Ferrovías S.A",
    );
  });

  it("never keeps a client's answers inside a git repository", async () => {
    const { deps, kept, world } = workshopWorld();
    world.git = true;
    expect(await refusal(saveAnswers(deps, ACME, {}))).toContain("inside a git repository");
    expect(kept.size).toBe(0);
  });

  it("never writes over answers it cannot read", async () => {
    const { deps, kept } = workshopWorld();
    const file = "/clients/Acme/mini-workshop.json";
    for (const [document, why] of [
      [undefined, "not JSON"],
      [{ hello: 1 }, "holds no answers"],
      [{ version: 9 }, "newer snagentic"],
    ] as const) {
      kept.set(file, document);
      expect(await refusal(saveAnswers(deps, ACME, answer(["K1", "yes"])))).toContain(why);
      expect(kept.get(file)).toEqual(document);
    }
  });
});

describe("a workshop.yaml that does not fit its pack", () => {
  const problems = (change: (w: typeof WORKSHOP) => unknown, modules = MODULES) =>
    refusal(
      workshopSummary(workshopWorld(change(structuredClone(WORKSHOP)), modules).deps, "mini"),
    );

  it("is refused, naming what is missing or misspelt", async () => {
    expect(await problems(() => ({ sesions: [] }))).toContain("has no key sesions");
    expect(await problems(() => ({ title: "x" }))).toContain("needs sessions");
    const twice = await problems((w) => ({ ...w, sessions: [...w.sessions, w.sessions[0]] }));
    expect(twice).toContain("session kickoff is there twice");
    expect(twice).toContain("question K1 is there twice");
  });

  const withQuestion = (question: Record<string, unknown>) =>
    problems((w) => ({
      ...w,
      sessions: [
        ...w.sessions,
        {
          id: "x",
          title: "X",
          minutes: 5,
          who: "x",
          questions: [{ id: "X1", topic: "x", question: "x?", ...question }],
        },
      ],
    }));

  it.each([
    [{ kind: "maybe" }, "X1: kind is confirm, standard, default, provide"],
    [{ kind: "provide" }, "X1: its answer goes nowhere"],
    [{ kind: "provide", hand: "x", default: "y" }, "X1: a provide question has no default"],
    [{ kind: "standard" }, "X1: needs default"],
    [{ kind: "provide", hand: "x", module: "none" }, "X1: the pack has no module none"],
    [{ kind: "provide", list: "Nobody" }, "X1: there is no list Nobody"],
    [
      { kind: "provide", module: "hold", setting: { property: "acc.other" } },
      "X1: its module declares no setting acc.other",
    ],
    [
      { kind: "provide", module: "hold", setting: { property: "acc.days", number: 3 } },
      "X1: number is the least and the most",
    ],
    [
      { kind: "provide", marks: { list: "Teams", column: "Critical?", is: "Perhaps" } },
      "X1: Teams has no Critical? that can be Perhaps",
    ],
    [
      { kind: "provide", writes: [{ file: "nothing", columns: {} }] },
      "X1: the pack loads no nothing.csv",
    ],
    [
      { kind: "provide", writes: [{ file: "user", columns: { shoe: { from: "answer" } } }] },
      "X1: user.csv has no column shoe",
    ],
    [
      {
        kind: "provide",
        writes: [{ file: "user", columns: { user_name: { from: "x", as: "magic" } } }],
      },
      "X1: user_name: as is code",
    ],
    [
      { kind: "provide", writes: [{ file: "user", columns: { user_name: { as: "code" } } }] },
      "X1: user_name needs from",
    ],
  ])("refuses the question %j", async (question, why) => {
    expect(await withQuestion(question)).toContain(why);
  });

  const withList = (list: Record<string, unknown>) =>
    problems((w) => ({ ...w, lists: [...w.lists, { name: "L", say: "x", ...list }] }));

  it.each([
    [{ columns: [] }, "list L: needs columns"],
    [{ columns: [{ label: "A" }] }, "list L: no question asks for it"],
    [{ columns: [{ label: "A", is: "colour" }] }, "list L: is is date, email or hours"],
    [{ columns: [{ label: "A", answers: [] }] }, "list L: answers names each choice"],
    [{ columns: [{ label: "A", in: "Z" }] }, "list L: A: there is no list Z"],
    [{ columns: [{ label: "A" }], key: ["B"] }, "list L: it has no column B"],
    [
      { columns: [{ label: "A" }], replaces: { file: "zzz", where: { a: "b" } } },
      "list L: the pack loads no zzz.csv",
    ],
    [
      {
        columns: [{ label: "A" }],
        writes: [{ file: "user", columns: { user_name: { from: "B" } } }],
      },
      "list L: user.csv needs email",
    ],
  ])("refuses the list %j", async (list, why) => {
    expect(await withList(list)).toContain(why);
  });
});

describe("what a client answers", () => {
  it("is ready once every question is answered, and shows each answer as it was given", async () => {
    const { view } = await ready();
    expect(openIn(view)).toEqual([]);
    expect(view).toMatchObject({ asked: 13, decided: 13, open: 0, silent: 0, openWithDefaults: 0 });
    const safetyNet = view.sessions[0]?.questions[2];
    expect(safetyNet).toMatchObject({
      answer: "provided",
      value: "service desk",
      decided: true,
      options: ["provided", "discuss"],
      asks: { choices: ["Service Desk", "Network"], closed: false },
    });
    expect(view.sessions[1]?.questions[2]?.asks).toEqual({
      hint: null,
      choices: ["P3", "Off"],
      closed: true,
    });
  });

  it("is kept while it is incomplete, and says why it is open", async () => {
    const cases: [Said, string][] = [
      [["K1", "no"], "K1: answered No: talk to the architect before anything starts"],
      [["I2", "change", "7 days"], "I2: must be a whole number from 1 to 60, without the unit"],
      [["I2", "change", "61"], "I2: must be a whole number from 1 to 60, without the unit"],
      [["I2", "change"], "I2: the value is missing"],
      [["I3", "change", "P1"], "I3: must be P3 or Off"],
      [["I4", "change", "Lisbon"], "I4: must be a time zone such as Europe/Lisbon"],
      [["S3", "change", "18:00-09:00"], "S3: must be hours such as 08:00-17:00"],
      [["I6", "discuss", "", "the bank"], "I6: to settle: the bank"],
      [["I6", "discuss"], "I6: to settle"],
      [["I8", "provided"], "I8: what they said is missing"],
      [["S4", "change"], "S4: the list Holidays is empty"],
      [["I7", "none"], "I7: says None, but 2 of the list Teams say Yes"],
      [
        ["S2", "provided", "Servce Desk"],
        'S2: "Servce Desk" is not on the list Teams. Did you mean "Service Desk"?',
      ],
      [
        ["S2", "provided", "Finance and Treasury"],
        'S2: "Finance and Treasury" is not on the list Teams',
      ],
    ];
    for (const [said, why] of cases) {
      const { view } = await ready(answer(said));
      expect(openIn(view)).toEqual([why]);
      expect(view.decided).toBe(12);
    }
  });

  it("is refused when the question does not exist or does not take it", async () => {
    const { deps } = workshopWorld();
    const save = (change: AnswersChange) => refusal(saveAnswers(deps, ACME, change));
    expect(await save(answer(["Z9", "accept"]))).toBe("there is no question Z9");
    expect(await save(answer(["I6", "change"]))).toBe("I6 takes accept, discuss, not change");
    expect(await save(rows("Shoes", ["a"]))).toContain("there is no list Shoes: People");
    expect(await save({ session: { id: "zzz", held: true } })).toContain("there is no session zzz");
    expect(await save({ session: { id: "kickoff", held: false } })).toContain("is always held");
  });

  it("takes our defaults for what nobody answered only when it is told to", async () => {
    const { deps } = workshopWorld();
    for (const change of READY.filter((c) => c.question?.answer !== "accept")) {
      await saveAnswers(deps, ACME, change);
    }
    const view = await clientWorkshop(deps, ACME);
    expect(view).toMatchObject({ open: 7, silent: 7, openWithDefaults: 0 });
    expect(await refusal(finishWorkshop(deps, { ...ACME, acceptDefaults: false, at }))).toContain(
      "7 point(s) of Acme's workshop are still open: nothing was written",
    );
    const done = await finishWorkshop(deps, { ...ACME, acceptDefaults: true, at });
    expect(done.silent).toEqual(["S3", "S4", "I2", "I3", "I4", "I5", "I6"]);
  });

  it("asks nothing of a session the client does without", async () => {
    const { deps } = workshopWorld();
    const without = await saveAnswers(deps, ACME, { session: { id: "incident", held: false } });
    expect(without).toMatchObject({ asked: 5, open: 5 });
    expect(without.sessions[1]?.held).toBe(false);
    const back = await saveAnswers(deps, ACME, { session: { id: "incident", held: true } });
    expect(back.asked).toBe(13);
  });
});

describe("a list a client gives", () => {
  const list = (view: ClientWorkshop, name: string) => view.lists.find((l) => l.name === name);

  it("is taken as copied from a spreadsheet, its headings in any order", async () => {
    const { deps } = workshopWorld();
    const view = await saveAnswers(
      deps,
      ACME,
      rows("People", ["email", "User ID *"], ["a@b.co", "ana"], ["", ""]),
    );
    expect(list(view, "People")).toMatchObject({ rows: [["ana", "a@b.co"]], open: [] });
    expect(view.sessions[0]?.questions[1]?.answer).toBe("provided");
    expect(await refusal(saveAnswers(deps, ACME, rows("People", ["a", "b", "c", "d"])))).toContain(
      "line 1 has more cells than the 2 columns of People",
    );
  });

  it("changes, removes and replaces rows", async () => {
    const { deps } = workshopWorld();
    const change = (table: string[][], row: number | null, replace = false) =>
      saveAnswers(deps, ACME, { list: { name: "Categories", table, row, replace } });
    await change([["Email"], ["Network"], ["Laptops"]], null);
    expect(list(await change([["Mail"]], 1), "Categories")?.rows).toEqual([
      ["Mail"],
      ["Network"],
      ["Laptops"],
    ]);
    expect(list(await change([], 2), "Categories")?.rows).toEqual([["Mail"], ["Laptops"]]);
    expect(list(await change([["One"]], null, true), "Categories")?.rows).toEqual([["One"]]);
    expect(await refusal(change([["x"]], 5))).toBe("Categories has no row 5");
  });

  it("says which row is incomplete, repeated or unknown", async () => {
    const { view } = await ready(
      rows(
        "Holidays",
        ["Labour Day", "2027-05-01"],
        ["labour day", "2027-05-01"],
        ["Christmas", "25/12/2027"],
        ["New Year", "2027-02-30"],
        ["Easter", ""],
      ),
      rows("People", ["eva", "nowhere"]),
      rows("Teams", ["Desk", "ana.ruis", ""]),
      rows("Targets", ["P1 (15 min)", "0"]),
    );
    expect(openIn(view)).toEqual([
      "People 3: Email is not an email address",
      'Teams 3: Manager: "ana.ruis" is not on the list People. Did you mean "ana.ruiz"?',
      "Holidays 2: repeats row 1",
      "Holidays 3: Date must be a date such as 2027-05-01",
      "Holidays 4: Date must be a date such as 2027-05-01",
      "Holidays 5: Date is missing",
      "Targets 1: Hours must be a number of hours, such as 4 or 0.5",
    ]);
    expect(view.sessions[0]?.questions[1]?.decided).toBe(false);
  });

  it("names two categories ServiceNow would store as one", async () => {
    const { view } = await ready(rows("Categories", ["E-mail"], ["E mail"], ["¿?"]));
    expect(openIn(view)).toEqual([
      'Categories 4: "E mail" is too close to "e-mail": both would be e_mail',
      'Categories 5: "¿?" needs a name with letters or digits',
    ]);
  });

  it("does not count while our own value is the answer, and is kept", async () => {
    const { view } = await ready(rows("Holidays", ["x", "y"]), answer(["S4", "accept"]));
    expect(openIn(view)).toEqual([]);
    expect(list(view, "Holidays")?.rows).toEqual([["x", "y"]]);
  });
});

describe("a person or a team under the name ServiceNow has (ADR-0092)", () => {
  const renamed = (list: string, from: string, to: string) => ready({ rename: { list, from, to } });
  const cellsOf = (view: ClientWorkshop, name: string, column: number) =>
    view.lists.find((l) => l.name === name)?.rows.map((row) => row[column]);

  it("gets it in every list that names them, however it was written there", async () => {
    const { view } = await renamed("People", "Leo.Marti", "l.marti");
    expect(cellsOf(view, "People", 0)).toEqual(["ana.ruiz", "l.marti"]);
    expect(cellsOf(view, "Teams", 1)).toEqual(["ana.ruiz", "l.marti"]);
    expect(cellsOf(view, "Teams", 0)).toEqual(["Service Desk", "Network"]);
    expect(openIn(view)).toEqual([]);
  });

  it("stays once when a row has that name already", async () => {
    const { view } = await renamed("People", "leo.marti", "ANA.RUIZ");
    expect(cellsOf(view, "People", 0)).toEqual(["ana.ruiz"]);
    expect(cellsOf(view, "Teams", 1)).toEqual(["ana.ruiz", "ANA.RUIZ"]);
    expect(openIn(view)).toEqual([]);
  });

  it("is refused for a name no row has, for no new name and for a list that is not there", async () => {
    expect(await refusal(renamed("People", "nobody", "x"))).toBe("People has no row for nobody");
    expect(await refusal(renamed("People", "leo.marti", ""))).toContain("has no row for leo.marti");
    expect(await refusal(renamed("Nothing", "a", "b"))).toBe("Nothing has no row for a");
  });
});

describe("the files for an install", () => {
  it("are every file the pack loads, and none of its demo modules", async () => {
    const { done, files, lines } = await finished();
    expect(done.folder).toBe("/clients/Acme/mini-install-2026-12-29-101500");
    expect([...files.keys()].sort()).toEqual(
      ["choice", "group", "group_role", "settings", "sla", "span", "user"]
        .map((name) => `${name}.csv`)
        .concat("decisions.md", "hand-work.md")
        .sort(),
    );
    expect(lines("group.csv")).toEqual([
      "name,manager,sys_id",
      "Service Desk,ana.ruiz,",
      "Network,leo.marti,",
    ]);
    expect(lines("choice.csv").slice(1)).toEqual([
      "category,correo_electronico,Correo electrónico,10",
      "category,network,Network,20",
    ]);
    expect(lines("sla.csv")).toEqual(["sla,minutes,name"]);
  });

  it("set only what differs from what the pack ships", async () => {
    expect((await finished()).lines("settings.csv")).toEqual([
      "property,value",
      "acc.fallback,Service Desk",
    ]);
    const { lines, done } = await finished(
      answer(["I2", "change", "3", "contract"]),
      answer(["I3", "change", "off"]),
      answer(["I4", "change", "Europe/Lisbon"]),
    );
    expect(lines("settings.csv").slice(2)).toEqual([
      "acc.days,72",
      "acc.vip,off",
      "acc.zone,Europe/Lisbon",
    ]);
    expect(done.hand).toEqual(["I2 Days"]);
  });

  it("keep the pack's own rows, changed in place or replaced by the client's", async () => {
    const { lines } = await finished(
      answer(["S3", "change", "08:00-17:30"]),
      rows("Holidays", ["Carnation Day", "2027-04-25"]),
    );
    expect(lines("span.csv").slice(1)).toEqual([
      "ACC,Hours,,2026-01-05 08:00:00,2026-01-05 17:30:00",
      "ACC,Carnation Day,exclude,2027-04-25 00:00:00,2027-04-25 23:59:59",
    ]);
  });

  it("say a target's new time in its name", async () => {
    const { lines } = await finished(rows("Targets", ["p1 (15 min)", "0,5"]));
    expect(lines("sla.csv").slice(1)).toEqual(["ACC P1 (15 min),30,ACC P1 (30 min)"]);
    const hours = await finished(rows("Targets", ["P1 (15 min)", "2"]));
    expect(hours.lines("sla.csv").slice(1)).toEqual(["ACC P1 (15 min),120,ACC P1 (2 h)"]);
  });

  it("hold every row, also of a team ServiceNow has: the load leaves that one to a person", async () => {
    const { lines } = await finished(answer(["S2", "provided", "Network"]));
    expect(lines("group_role.csv").slice(1)).toEqual([
      "Service Desk,itil",
      "Network,itil",
      "Network,lead",
    ]);
  });

  it("come with the page the client signs and the client's own words", async () => {
    const { lines } = await finished(
      answer(["I8", "provided", "Every | Tuesday", "with Ana"]),
      answer(["I3", "change", "Off"]),
    );
    const decisions = lines("decisions.md").join("\n");
    expect(decisions).toContain("# Mini workshop: what Acme decided");
    expect(decisions).toContain("| I2 | Days | How long? | 7 days | Our default, accepted |");
    expect(decisions).toContain("| I3 | VIP | Lowest? | Off | The client's |");
    expect(decisions).toContain("| S1 | People | Who? | See the lists People and Teams |");
    expect(decisions).toContain("## Categories");
    const hand = lines("hand-work.md").join("\n");
    expect(hand).toContain(
      "Create it.\nThe client says: Every | Tuesday\nThe client says: with Ana",
    );
  });

  it("say what is not part of the project", async () => {
    const { lines, done } = await finished({ session: { id: "incident", held: false } });
    expect(lines("decisions.md").join("\n")).toContain("Not part of this project: Incident.");
    expect(lines("choice.csv")).toEqual(["element,value,label,sequence"]);
    expect(done.hand).toEqual([]);
  });
});
