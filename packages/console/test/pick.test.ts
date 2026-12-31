import { describe, expect, it } from "bun:test";
import type { Choice, RunEvent, Settings, Status } from "../src/api";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import type { State } from "../src/state";
import { view } from "../src/view";
import { NO_WORKSHOP } from "../src/workshop";
import { module, NEEDS, onBoard, PLAN, play, result, STOPPED } from "./support/samples";
import { GUIDE, MADE } from "./support/workshop";

// Choosing what to install by process (ADR-0080): what the page asks the console, and how it words
// the answer. What a choice comes to is the core's (ADR-0084; core/test/.../choice-rows.test.ts).

type Asked = "choice" | "plan" | "install" | "signIn" | "madeFiles";
const event = (asked: Asked, e: RunEvent): Action => ({
  type: "event",
  asked,
  event: e,
});
const panel = (state: State) => view(state).panel;
const words = (markup: string) =>
  markup
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const rowOf = (state: State, process: string) =>
  words(
    panel(state)
      .split('<li class="pick-row')
      .find((r) => r.includes(`id="pick-${process}"`)) ?? "",
  );
const tickOf = (state: State, id: string) =>
  new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(panel(state))?.[0] ?? "";

const PRO = "itsm-pro";
const PROCESSES: Status = {
  ...NEEDS,
  needs: [],
  selected: [],
  processes: [
    { id: "shared", label: "The shared" },
    { id: "incident", label: "The incident", when: "Every client" },
    { id: "major", label: "The major" },
    { id: "change", label: "The change" },
    { id: "reports", label: "The reports", follows: true },
  ],
  licences: [{ id: PRO, label: "ITSM Professional: change" }],
  modules: [
    module("base", { process: "shared" }),
    module("core", { process: "incident" }),
    module("quality", { process: "incident" }),
    module("mim", { process: "major" }),
    module("risk", { process: "change", licences: [PRO] }),
    module("incident-report", { process: "reports" }),
    module("change-report", { process: "reports", licences: [PRO] }),
    module("tour", { process: "shared", demo: true }),
  ],
};

type Row = Choice["processes"][number];
const one = (id: string, more: Partial<Row["modules"][number]> = {}) => ({
  id,
  on: false,
  waitsOn: [],
  waits: null,
  ...more,
});
const row = (id: string, more: Partial<Row> = {}): Row => ({
  id,
  installed: 0,
  modules: [],
  unlicensed: 0,
  count: 0,
  brings: [],
  neededBy: [],
  ...more,
});
// Nothing picked yet, without the licence.
const NOTHING_PICKED: Choice = {
  processes: [
    row("shared", { modules: [one("base")] }),
    row("incident", { modules: [one("core"), one("quality")] }),
    row("major", { modules: [one("mim")] }),
    row("change", { unlicensed: 1 }),
    row("reports", { modules: [one("incident-report")], unlicensed: 1 }),
  ],
  modules: [],
  total: 0,
  selected: [],
  needs: [],
};
// Major incident picked, which needs one of incident's.
const MAJOR: Choice = {
  ...NOTHING_PICKED,
  processes: NOTHING_PICKED.processes.map((r) => {
    if (r.id === "major") {
      const modules = [one("mim", { on: true })];
      return { ...r, count: 1, modules, brings: [{ id: "incident", count: 1 }] };
    }
    return r.id === "incident" ? { ...r, count: 1, neededBy: ["major"] } : r;
  }),
  modules: ["mim"],
  total: 3,
  selected: ["base", "quality", "mim"],
};
const said = (choice: Choice): Action => event("choice", result({ ...PROCESSES, choice }));
const open = (...actions: Action[]) =>
  play([{ type: "choose-install" }, said(NOTHING_PICKED), ...actions], onBoard(PROCESSES));
const pick = (process: string, on = true): Action => ({ type: "pick", process, on });
const none: Action = { type: "answer", answers: { noLicences: true } };
const pro: Action = { type: "licence", licence: PRO, on: true };
const done: Action = { type: "pick-done" };
const chosen = (state: State) => state.panel?.chosen;
// Major incident picked and answered, by a client with the licence.
const majorPicked = () => open(pro, said(NOTHING_PICKED), pick("major"), said(MAJOR)).state;

describe("choosing what to install by process (ADR-0080)", () => {
  it("opens from the Modules page with nothing chosen, and no demo module anywhere", () => {
    expect(view(onBoard(PROCESSES)).main).toContain('data-do="choose-install"');
    const asked = play([{ type: "choose-install" }], onBoard(PROCESSES));
    expect(asked.last).toMatchObject({
      asked: "choice",
      useCase: "accelerator status",
      input: { pack: "itsm", instance: "pdi", processes: [], without: [], licences: [] },
    });
    // It takes a moment: the page does not show it as a run of its own.
    expect(view(asked.state).side).toBe("");
    const { state } = open();
    expect(words(panel(state))).toContain("Choose what to install");
    expect(words(panel(state))).toContain("Nothing is chosen yet");
    expect(panel(state)).not.toContain("tour");
    expect(rowOf(state, "incident")).toContain("The incident Every client 2 modules");
  });

  it("asks what the picks come to each time they change, and words the answer", () => {
    const asked = open(none, said(NOTHING_PICKED), pick("major"));
    expect(asked.last).toMatchObject({ asked: "choice", input: { processes: ["major"] } });
    expect(tickOf(asked.state, "pick-major")).toContain("checked");
    const { state } = play([said(MAJOR)], asked.state);
    expect(rowOf(state, "major")).toContain("1 of 1 module ");
    expect(rowOf(state, "major")).toContain("Also brings 1 from The incident");
    expect(rowOf(state, "incident")).toContain("1 module comes along: The major needs it");
    expect(rowOf(state, "change")).toContain("Needs a licence that is not ticked");
    expect(tickOf(state, "pick-change")).toContain("disabled");
    expect(rowOf(state, "reports")).toContain("1 needs a licence that is not ticked");
    expect(words(panel(state))).toContain("3 modules to install");
    expect(chosen(play([done], state).state)).toEqual(["mim"]);
    expect(play([none], state).effects).toEqual([]);
  });

  it("goes on being picked while it is worked out, and asks once more for the last pick", () => {
    const quick = open(none, pick("major"), pick("incident"));
    // Opened, and the licences answered: the two picks wait for that answer.
    expect(quick.effects).toHaveLength(2);
    expect(quick.state.panel).toMatchObject({ again: true });
    expect(panel(quick.state)).toMatch(/data-do="pick-done" disabled/);
    expect(play([done], quick.state).effects).toEqual([]);
    const { state, last, effects } = play([said(NOTHING_PICKED)], quick.state);
    expect(effects).toHaveLength(1);
    expect(last).toMatchObject({ input: { processes: ["major", "incident"] } });
    expect(play([said(MAJOR)], state).effects).toEqual([]);
  });

  it("forgets an answer that comes after the panel was closed", () => {
    const { state } = play([{ type: "close-panel" }, said(MAJOR)], open(pick("major")).state);
    expect(state).toMatchObject({ panel: null, working: null });
  });

  it("does not go on with a choice the console could not work out", () => {
    const failed = event("choice", {
      type: "error",
      code: "x",
      message: "no",
      hint: "again",
      exitCode: 1,
    });
    const { state } = play([pick("incident"), failed], majorPicked());
    expect(panel(state)).toMatch(/data-do="pick-done" disabled/);
    expect(play([done], state).effects).toEqual([]);
    expect(play([pick("incident")], state).last).toMatchObject({ asked: "choice" });
  });

  it("waits for the licences", () => {
    const { state } = open(pick("major"), said(MAJOR));
    expect(panel(state)).toMatch(/data-do="pick-done" disabled/);
    expect(words(panel(state))).toContain("To go on, answer the licences");
    expect(play([done], state).effects).toEqual([]);
    expect(play([pro], state).last).toMatchObject({ input: { licences: [PRO] } });
  });

  it("leaves out one module, and brings back with another what it needs", () => {
    const at = play([{ type: "pick-open", process: "major" }], majorPicked()).state;
    expect(tickOf(at, "pick-module-mim")).toContain("checked");
    const out = play([{ type: "pick-module", module: "quality", on: false }], at);
    expect(out.last).toMatchObject({ input: { processes: ["major"], without: ["quality"] } });
    const waits: Choice = {
      ...MAJOR,
      processes: [row("major", { modules: [one("mim", { waitsOn: ["quality"] })] })],
      modules: [],
      total: 0,
    };
    const left = play([said(waits)], out.state).state;
    expect(rowOf(left, "major")).toContain("Left out: it needs Quality");
    const back = play([{ type: "pick-module", module: "mim", on: true }], left);
    expect(back.last).toMatchObject({ input: { processes: ["major"], without: [] } });
  });

  // ADR-0084: a process that follows adds what fits, and says what the rest waits for.
  it("says which modules of a process that follows wait for another", () => {
    const modules = [
      one("incident-report", { on: true }),
      one("change-report", { waits: "waits for risk (The change): neither picked nor installed" }),
    ];
    const follows: Choice = {
      ...NOTHING_PICKED,
      processes: [row("reports", { modules, count: 1 })],
      modules: ["incident-report"],
      total: 2,
    };
    const { state } = open(pick("reports"), said(follows), {
      type: "pick-open",
      process: "reports",
    });
    expect(rowOf(state, "reports")).toContain("1 of 2 modules");
    expect(rowOf(state, "reports")).toContain(
      "1 module left out until what it needs is picked or installed.",
    );
    expect(rowOf(state, "reports")).toContain("Left out: it waits for risk (The change)");
    expect(tickOf(state, "pick-module-change-report")).toContain("disabled");
  });

  it("picks every process, or none", () => {
    const all = open({ type: "pick-all", on: true });
    expect(all.last).toMatchObject({
      input: { processes: ["shared", "incident", "major", "change", "reports"] },
    });
    const cleared = play([said(MAJOR), { type: "pick-all", on: false }], all.state);
    expect(cleared.last).toMatchObject({ input: { processes: [], without: [] } });
  });

  it("plans what is picked with the answers of the form, and asks nothing more", () => {
    const { state, last, effects } = play([done], majorPicked());
    expect(effects.map((e) => "asked" in e && e.asked)).toEqual(["keepLicences", "plan"]);
    expect(last).toMatchObject({
      input: { modules: ["mim"], licences: [PRO], sync: true },
    });
    expect(last).not.toHaveProperty("input.allow");
    expect(state.panel).toMatchObject({ kind: "planning", selected: ["base", "quality", "mim"] });
  });

  it("goes back to the choice with everything as it was", () => {
    const planned = play([done, event("plan", result({ ...PLAN }))], majorPicked()).state;
    expect(panel(planned)).toContain('data-do="pick-again"');
    const back = play([{ type: "pick-again" }], planned);
    expect(back.last).toMatchObject({ asked: "choice", input: { processes: ["major"] } });
    const again = play([said(MAJOR)], back.state).state;
    expect(tickOf(again, "pick-major")).toContain("checked");
    expect(tickOf(again, `licence-${PRO}`)).toContain("checked");
  });

  // ADR-0089: the console says what a licence includes; the page shows it ticked with it.
  it("shows a licence that another one includes as ticked with it", () => {
    const tiers = [
      { id: "base", label: "Foundation: incident" },
      { id: PRO, label: "Professional: change", includes: ["base"] },
    ];
    const asked = play(
      [{ type: "choose-install" }, said(NOTHING_PICKED)],
      onBoard({ ...PROCESSES, licences: tiers }),
    ).state;
    expect(words(panel(asked))).toContain("Tick what the client bought.");
    expect(tickOf(asked, "licence-base")).not.toContain("checked");
    const { state, last } = play([pro], asked);
    expect(last).toMatchObject({ input: { licences: [PRO] } });
    expect(tickOf(state, "licence-base")).toContain("checked disabled");
    expect(words(panel(state))).toContain("Included in Professional");
  });

  it("says why a process is not ready, and offers nothing of it", () => {
    const processes = PROCESSES.processes.map((p) =>
      p.id === "change" ? { ...p, notReady: "It is still being tested" } : p,
    );
    const modules = PROCESSES.modules.map((m) =>
      m.id === "risk" ? { ...m, state: "not-ready" as const, installable: false } : m,
    );
    const board = onBoard({ ...PROCESSES, processes, modules });
    expect(view(board).main).toContain("<b>1</b> not ready yet");
    const { state } = play([{ type: "choose-install" }, said(NOTHING_PICKED)], board);
    expect(rowOf(state, "change")).toContain("Not ready yet: It is still being tested");
    expect(tickOf(state, "pick-change")).toContain("disabled");
  });

  it("reads its ticks and buttons from the page", () => {
    const tick = (name: string, value: string) => changed({ name, value, checked: true });
    expect(tick("pick", "major")).toEqual(pick("major"));
    expect(tick("pick-module", "mim")).toEqual({ type: "pick-module", module: "mim", on: true });
    expect(clicked("choose-install", "")).toEqual({ type: "choose-install" });
    expect(clicked("pick-all", "off")).toEqual({ type: "pick-all", on: false });
    expect(clicked("pick-open", "major")).toEqual({ type: "pick-open", process: "major" });
  });

  it("is not offered on an instance that cannot be changed, nor acts without its panel", () => {
    const readOnly = onBoard({ ...PROCESSES, kind: "production" }, []);
    expect(view(readOnly).main).not.toContain("choose-install");
    expect(play([{ type: "choose-install" }], readOnly).state.panel).toBeNull();
    expect(play([pick("major"), done, { type: "pick-again" }], onBoard()).state.panel).toBeNull();
  });
});

// ADR-0082: everything is asked together, with what it may do without asking again.
describe("the one form of an install", () => {
  const ASKS: Choice = {
    ...MAJOR,
    needs: [
      { kind: "sign-in" },
      { kind: "data-source", demo: { modules: [], applications: [] } },
      { kind: "domain", domains: ["TOP"] },
    ],
  };
  const SIGNED: Choice = { ...ASKS, needs: ASKS.needs.slice(1) };
  const allow = (limit: "plugins" | "settings", on = true): Action => ({
    type: "allow",
    limit,
    on,
  });
  const data = (answers: Extract<Action, { type: "answer" }>["answers"]): Action => ({
    type: "answer",
    answers,
  });
  const asked = (choice: Choice) => play([pick("major"), said(choice)], majorPicked()).state;
  const demo = data({ data: "demo" });
  const answered = [demo, data({ notClient: true, domain: "TOP" })];
  const installing = (...more: Action[]) =>
    play([...answered, allow("plugins"), done, ...more], asked(SIGNED));
  const HELD = { ...PLAN, outside: ["installs the store application sn_dex for mim"] };

  it("asks the sign-in, the data and the domain where the processes are picked", () => {
    const state = asked(ASKS);
    const text = words(panel(state));
    const at = ["Sign in to pdi", "s licences", "Processes", "Data", "Domain"];
    const places = at.map((t) => text.indexOf(t));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(places).not.toContain(-1);
    expect(text).toContain("To go on, sign in");
    const signing = play([{ type: "sign-in" }], state);
    expect(signing.last).toMatchObject({ asked: "signIn" });
    const back = play([event("signIn", result({}))], signing.state);
    expect(back.last).toMatchObject({ asked: "choice", input: { processes: ["major"] } });
    expect(words(panel(play([said(SIGNED)], back.state).state))).toContain(
      "To go on, finish the questions about the data",
    );
  });

  it("asks nothing of the console while the data and the limits are answered", () => {
    const { state, effects } = play([...answered, allow("plugins")], asked(SIGNED));
    expect(effects).toEqual([]);
    expect(tickOf(state, "allow-plugins")).toContain("checked");
    const off = play([allow("plugins", false)], state).state;
    expect(tickOf(off, "allow-plugins")).not.toContain("checked");
  });

  it("does not go on before every question is answered, demo data's own included", () => {
    expect(play([done], asked(SIGNED)).effects).toEqual([]);
    expect(play([demo, data({ domain: "TOP" }), done], asked(SIGNED)).effects).toEqual([]);
    // The folder is typed: the button works, and says what is missing.
    const folder = play([data({ data: "folder", domain: "TOP" })], asked(SIGNED)).state;
    expect(panel(folder)).not.toMatch(/data-do="pick-done" disabled/);
    expect(words(panel(folder))).toContain("To go on, finish the questions about the data");
    expect(play([done], folder).effects).toEqual([]);
    expect(play([data({ folder: "/data/acme" }), done], folder).last).toMatchObject({
      input: { data: "/data/acme", domain: "TOP" },
    });
  });

  describe("the client's own data", () => {
    const FILES = [
      { client: "Acme", at: "2027-01-05 09:08", folder: "/clients/Acme/itsm-install-2" },
      { client: "Bolt", at: "2027-01-04 10:00", folder: "/clients/Bolt/itsm-install-1" },
    ];
    const made = (files: typeof FILES) => event("madeFiles", result({ ...GUIDE, made: files }));
    const parent = data({ data: "folder", folder: "/clients" });
    const settings: Settings = {
      file: "/settings.json",
      workspaces: { folder: "/snagentic", from: "default", saved: null },
      accelerators: { saved: null, packs: [] },
      data: "/clients",
      licences: [],
      done: [],
    };
    const asking = () => ({ ...asked(SIGNED), settings });
    const folderOf = (state: State) =>
      state.panel?.kind === "form" ? state.panel.answers.folder : null;

    it("asks which files the workshop made, and offers them by client and day", () => {
      const packs = (onBoard().packs ?? []).map((p) => ({ ...p, workshop: true }));
      const opened = play([{ type: "choose-install" }], { ...onBoard(), packs });
      expect(opened.effects).toMatchObject([
        { asked: "madeFiles", useCase: "workshop show", input: { pack: "itsm" } },
        { asked: "choice" },
      ]);
      const { state } = play([parent, made(FILES)], asking());
      // The folder of all clients is nobody's data: the person chooses one of them.
      expect(folderOf(state)).toBe("");
      expect(panel(state)).toContain(
        '<option value="/clients/Acme/itsm-install-2">Acme, 2027-01-05 09:08</option>',
      );
      const chosen = play([data({ folder: FILES[1]?.folder ?? "" })], state).state;
      expect(panel(chosen)).toContain('<option value="/clients/Bolt/itsm-install-1" selected>');
    });

    it("keeps what the person typed, and the saved folder where no files were made", () => {
      const typed = play([data({ data: "folder", folder: "/mine" }), made(FILES)], asking()).state;
      expect(folderOf(typed)).toBe("/mine");
      const none = play([parent, made([])], asking()).state;
      expect(folderOf(none)).toBe("/clients");
      expect(panel(none)).not.toContain("made-files");
    });

    it("starts from the files made a moment ago", () => {
      const state = { ...onBoard(), settings, workshop: { ...NO_WORKSHOP, made: MADE } };
      expect(folderOf(play([{ type: "choose-install" }], state).state)).toBe(MADE.folder);
    });

    it("does not stop an install when the workshop cannot be read", () => {
      const failed = { type: "error", code: "x", message: "no", hint: "", exitCode: 1 } as const;
      expect(play([event("madeFiles", failed)], asking()).state.failure).toBeNull();
    });
  });

  it("allows nothing by itself, and then shows the plan first", () => {
    const { state, last } = play([...answered, done], asked(SIGNED));
    expect(panel(asked(SIGNED))).not.toMatch(/data-set="allow"[^>]* checked/);
    expect(last).toMatchObject({ asked: "plan", input: { demo: true, domain: "TOP" } });
    expect(state.panel?.kind).toBe("planning");
  });

  it("installs at once inside what the person allowed", () => {
    const ready = play([...answered, allow("plugins")], asked(SIGNED)).state;
    expect(words(panel(ready))).toContain("Install on pdi It reads the instance first");
    const { state, last } = installing();
    expect(last).toMatchObject({
      asked: "install",
      input: { modules: ["mim"], allow: ["plugins"], sync: true, demo: true },
    });
    expect(last).not.toHaveProperty("input.confirm");
    expect(words(panel(state))).toContain("it changes nothing and asks you");
  });

  it("installs by a button only, never by Enter in a field of the form", () => {
    const ready = play([...answered, allow("plugins")], asked(SIGNED)).state;
    expect(panel(ready)).not.toContain('type="submit"');
    expect(play([{ type: "plan" }], ready).effects).toEqual([]);
  });

  it("shows a plan that does more than was allowed, and approves it by its id alone", () => {
    const { state } = installing(event("install", result(HELD, "the plan")));
    expect(state.panel).toMatchObject({ kind: "plan", chosen: ["mim"], text: "the plan" });
    expect(words(panel(state))).toContain("It needs your approval (1)");
    expect(words(panel(state))).toContain("installs the store application sn_dex for mim");
    const { last } = play([{ type: "approve" }], state);
    expect(last).toMatchObject({ asked: "install", input: { confirm: PLAN.planId, sync: false } });
    expect(last).not.toHaveProperty("input.allow");
    const again = play([{ type: "pick-again" }, said(SIGNED)], state).state;
    expect(tickOf(again, "allow-plugins")).toContain("checked");
    // Another set-up starts with nothing allowed.
    const other = play([{ type: "close-panel" }, { type: "choose-install" }], state).state;
    expect(tickOf(other, "allow-plugins")).not.toContain("checked");
  });

  it("asks for the approval too when the panel was closed meanwhile", () => {
    const { state } = installing({ type: "close-panel" }, event("install", result(HELD)));
    expect(state.panel).toMatchObject({ kind: "plan", chosen: ["mim"] });
    expect(play([{ type: "approve" }], state).last).toMatchObject({
      input: { confirm: PLAN.planId, modules: ["mim"] },
    });
  });

  it("shows a stop as a stop, and a blocked plan as one to fix", () => {
    const stopped = installing(event("install", result(STOPPED))).state;
    expect(stopped.panel?.kind).toBe("result");
    const blocked = { ...PLAN, problems: ["a field is missing"] };
    const { state } = installing(event("install", result(blocked)));
    expect(state.panel?.kind).toBe("plan");
    expect(play([{ type: "approve" }], state).effects).toEqual([]);
  });

  it("is the same form for one module, and goes back to it with something to allow", () => {
    const one = play([{ type: "install", module: "mim" }], onBoard(PROCESSES));
    expect(one.last).toMatchObject({ input: { modules: ["mim"] } });
    // Nothing to ask: it goes on to the plan by itself.
    const needs = result({ ...PROCESSES, needs: [], selected: ["base", "mim"] });
    const planning = play([event("choice", needs)], one.state);
    expect(planning.last).toMatchObject({ asked: "plan", input: { modules: ["mim"] } });
    const planned = play([event("plan", result({ ...PLAN }))], planning.state).state;
    expect(words(panel(planned))).toContain("Change the answers");
    const back = play([{ type: "pick-again" }, event("choice", needs)], planned).state;
    expect(back.panel).toMatchObject({ kind: "form", chosen: ["mim"] });
    expect(panel(back)).not.toContain("Processes");
    expect(play([allow("settings"), done], back).last).toMatchObject({
      asked: "install",
      input: { modules: ["mim"], allow: ["settings"] },
    });
  });

  it("reads its limits from the page, and only those there are", () => {
    const tick = (value: string) => changed({ name: "allow", value, checked: true });
    expect(tick("plugins")).toEqual(allow("plugins"));
    expect(tick("everything")).toBeNull();
  });
});
