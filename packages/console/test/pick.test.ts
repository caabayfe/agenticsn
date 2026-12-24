import { describe, expect, it } from "bun:test";
import type { RunEvent, Status } from "../src/api";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import type { State } from "../src/state";
import { view } from "../src/view";
import { module, NEEDS, onBoard, PLAN, play, result } from "./support/samples";

// Choosing what to install by process (ADR-0080).

const event = (asked: "needs" | "plan", e: RunEvent): Action => ({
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
      .find((r) => r.includes(`id="pick-process:${process}"`)) ?? "",
  );
const tickOf = (state: State, id: string) =>
  new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(panel(state))?.[0] ?? "";

const PRO = "itsm-pro";
// A shared foundation; incident; major incident, which needs two of incident's; change, which
// needs a licence; and reports, one for incident and one for change.
const PROCESSES: Status = {
  ...NEEDS,
  needs: [],
  selected: [],
  processes: ["shared", "incident", "major", "change", "reports"].map((id) => ({
    id,
    label: `The ${id}`,
  })),
  licences: [{ id: PRO, label: "ITSM Professional: change" }],
  profiles: {},
  modules: [
    module("base", { process: "shared" }),
    module("core", { process: "incident", dependsOn: ["base"] }),
    module("quality", { process: "incident", dependsOn: ["core"] }),
    module("survey", { process: "incident", dependsOn: ["core"] }),
    module("tour", { process: "shared", dependsOn: ["core"], demo: true }),
    module("mim", { process: "major", dependsOn: ["quality"] }),
    module("risk", { process: "change", dependsOn: ["base"], licences: [PRO] }),
    module("incident-report", { process: "reports", dependsOn: ["survey"] }),
    module("change-report", { process: "reports", dependsOn: ["risk"], licences: [PRO] }),
  ],
};
const open = (...actions: Action[]) =>
  play([{ type: "choose-install" }, ...actions], onBoard(PROCESSES));
const pick = (process: string, on = true): Action => ({
  type: "pick",
  process: `process:${process}`,
  on,
});
const none: Action = { type: "answer", answers: { noLicences: true } };
const pro: Action = { type: "licence", licence: PRO, on: true };
const done: Action = { type: "pick-done" };
const chosen = (state: State) => state.panel?.chosen;

describe("choosing what to install by process (ADR-0080)", () => {
  it("opens from the Modules page with nothing chosen, and no demo module anywhere", () => {
    expect(view(onBoard(PROCESSES)).main).toContain('data-do="choose-install"');
    const { state, effects } = open();
    expect(effects).toEqual([]);
    expect(words(panel(state))).toContain("Choose what to install");
    expect(words(panel(state))).toContain("Nothing is chosen yet");
    expect(panel(state)).not.toContain("tour");
    expect(rowOf(state, "incident")).toContain("3 modules");
  });

  it("installs one process, and says what comes along and which process needs it", () => {
    const { state } = open(none, pick("major"));
    expect(rowOf(state, "major")).toContain("1 of 1 module ");
    expect(rowOf(state, "major")).toContain("Also brings 2 from The incident");
    expect(rowOf(state, "incident")).toContain("2 modules come along: The major needs them");
    expect(rowOf(state, "shared")).toContain("1 module comes along: The major needs it");
    expect(words(panel(state))).toContain("4 modules to install");
    expect(chosen(play([done], state).state)).toEqual(["mim"]);
  });

  it("waits for the licences, and leaves out what they do not cover", () => {
    const unanswered = open(pick("reports"));
    expect(panel(unanswered.state)).toMatch(/data-do="pick-done" disabled/);
    expect(play([done], unanswered.state).effects).toEqual([]);
    const { state } = open(none, pick("change"), pick("reports"));
    expect(rowOf(state, "change")).toContain("Needs a licence that is not ticked");
    expect(tickOf(state, "pick-process:change")).toContain("disabled");
    expect(rowOf(state, "reports")).toContain("1 of 1 module");
    expect(rowOf(state, "reports")).toContain("1 needs a licence that is not ticked");
    const licensed = open(pro, pick("change"), pick("reports")).state;
    expect(chosen(play([done], licensed).state)).toEqual([
      "risk",
      "incident-report",
      "change-report",
    ]);
  });

  it("leaves out one module, and with it what needs it; ticking one of those brings it back", () => {
    const at = open(none, pick("incident"), pick("major"), {
      type: "pick-open",
      process: "process:incident",
    }).state;
    const out = play([{ type: "pick-module", module: "quality", on: false }], at).state;
    expect(rowOf(out, "incident")).toContain("2 of 3 modules");
    expect(rowOf(out, "major")).toContain("0 of 1 module");
    expect(tickOf(out, "pick-module-quality")).not.toContain("checked");
    expect(chosen(play([done], out).state)).toEqual(["core", "survey"]);
    const major = play([{ type: "pick-open", process: "process:major" }], out).state;
    expect(rowOf(major, "major")).toContain("Left out: it needs Quality");
    const back = play([{ type: "pick-module", module: "mim", on: true }], major).state;
    expect(chosen(play([done], back).state)).toEqual(["core", "quality", "survey", "mim"]);
  });

  it("keeps a process to the ones ticked, whatever is ticked afterwards", () => {
    const { state } = open(pro, pick("incident"), pick("reports"));
    expect(rowOf(state, "reports")).toContain("Also brings 1 from The change.");
    const kept = play([{ type: "pick-only", process: "process:reports", on: true }], state).state;
    expect(rowOf(kept, "reports")).toContain("1 of 2 modules");
    expect(rowOf(kept, "reports")).not.toContain("Also brings");
    expect(rowOf(kept, "change")).toContain("The change 1 module");
    const change = play([pick("change")], kept).state;
    expect(rowOf(change, "reports")).toContain("2 of 2 modules");
    // Where it would leave nothing, it is not offered.
    expect(rowOf(open(none, pick("major")).state, "major")).not.toContain("Only for");
  });

  it("picks every process, or none", () => {
    const all = open(pro, { type: "pick-all", on: true }).state;
    expect(words(panel(all))).toContain("8 modules to install");
    const cleared = play([{ type: "pick-all", on: false }], all).state;
    expect(words(panel(cleared))).toContain("Nothing is chosen yet");
  });

  it("asks the licences once: what the install lacks is asked with them, and planned with them", () => {
    const asked = open(pro, pick("major"), done);
    expect(asked.last).toMatchObject({
      asked: "needs",
      input: { modules: ["mim"], licences: [PRO] },
    });
    const planning = play(
      [event("needs", result({ ...PROCESSES, selected: ["base", "core", "quality", "mim"] }))],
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
        event("needs", result({ ...PROCESSES, selected: ["mim"] })),
        event("plan", result({ ...PLAN })),
      ],
      open(pro, pick("major"), done).state,
    ).state;
    expect(panel(planned)).toContain('data-do="pick-again"');
    const again = play([{ type: "pick-again" }], planned).state;
    expect(tickOf(again, "pick-process:major")).toContain("checked");
    expect(tickOf(again, `licence-${PRO}`)).toContain("checked");
  });

  it("reads its ticks and buttons from the page", () => {
    const tick = (name: string, value: string) => changed({ name, value, checked: true });
    expect(tick("pick", "process:major")).toEqual(pick("major"));
    expect(tick("pick-module", "mim")).toEqual({ type: "pick-module", module: "mim", on: true });
    expect(clicked("choose-install", "")).toEqual({ type: "choose-install" });
    expect(clicked("pick-all", "off")).toEqual({ type: "pick-all", on: false });
    expect(clicked("pick-open", "process:major")).toEqual({
      type: "pick-open",
      process: "process:major",
    });
    expect(tick("pick-only", "process:major")).toEqual({
      type: "pick-only",
      process: "process:major",
      on: true,
    });
  });

  it("is not offered on an instance that cannot be changed, nor acts without its panel", () => {
    const readOnly = onBoard({ ...PROCESSES, kind: "production" }, []);
    expect(view(readOnly).main).not.toContain("choose-install");
    expect(play([{ type: "choose-install" }], readOnly).state.panel).toBeNull();
    expect(play([pick("major"), done, { type: "pick-again" }], onBoard()).state.panel).toBeNull();
  });
});
