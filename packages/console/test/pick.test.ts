import { describe, expect, it } from "bun:test";
import type { Choice, RunEvent, Status } from "../src/api";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import type { State } from "../src/state";
import { view } from "../src/view";
import { module, NEEDS, onBoard, PLAN, play, result } from "./support/samples";

// Choosing what to install by process (ADR-0080): what the page asks the console, and how it words
// the answer. What a choice comes to is the core's (ADR-0084; core/test/.../choice-rows.test.ts).

const event = (asked: "choice" | "needs" | "plan", e: RunEvent): Action => ({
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
    expect(words(panel(state))).toContain("Answer the licences first");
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

  it("asks the licences once: what the install lacks is asked with them, and planned with them", () => {
    const asked = play([done], majorPicked());
    expect(asked.last).toMatchObject({
      asked: "needs",
      input: { modules: ["mim"], licences: [PRO] },
    });
    const planning = play(
      [event("needs", result({ ...PROCESSES, selected: ["base", "quality", "mim"] }))],
      asked.state,
    );
    expect(planning.last).toMatchObject({
      asked: "plan",
      input: { modules: ["mim"], licences: [PRO] },
    });
  });

  it("goes back to the choice with everything as it was", () => {
    const planned = play(
      [
        done,
        event("needs", result({ ...PROCESSES, selected: ["mim"] })),
        event("plan", result({ ...PLAN })),
      ],
      majorPicked(),
    ).state;
    expect(panel(planned)).toContain('data-do="pick-again"');
    const back = play([{ type: "pick-again" }], planned);
    expect(back.last).toMatchObject({ asked: "choice", input: { processes: ["major"] } });
    const again = play([said(MAJOR)], back.state).state;
    expect(tickOf(again, "pick-major")).toContain("checked");
    expect(tickOf(again, `licence-${PRO}`)).toContain("checked");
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
