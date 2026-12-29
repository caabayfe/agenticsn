import { describe, expect, it } from "bun:test";
import type { Checklist, RunEvent } from "../src/api";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import type { State } from "../src/state";
import { view } from "../src/view";
import { BOARD, onBoard, onPlan, play, RAN, result } from "./support/samples";
import { item, paragraph } from "./support/sheets";

// What is left to do after an install (ADR-0081).

const event = (
  asked: "checklist" | "saveDone" | "install" | "board" | "signIn",
  e: RunEvent,
): Action => ({
  type: "event",
  asked,
  event: e,
});
const LIST: Checklist = {
  pack: "itsm",
  version: "0.26.0",
  instance: "pdi",
  modules: [{ id: "foundation", label: "ITSM: foundation" }],
  settings: [
    {
      property: "group.x",
      module: "foundation",
      note: "the group candidates go to",
      fact: "unset",
    },
    { property: "zone", module: "foundation", note: "the time zone", fact: "held" },
    { property: "gone", module: "foundation", note: "the badge", fact: "missing" },
  ],
  unread: null,
  components: [
    { kind: "plugin", id: "com.on", active: true, modules: ["foundation"] },
    { kind: "app", id: "sn_off", active: false, modules: ["foundation"] },
  ],
  jobs: [
    { id: "job:Train", done: false, job: "Train", note: "Trains it", modules: ["foundation"] },
  ],
  steps: [
    {
      id: "module:foundation",
      done: true,
      module: "foundation",
      blocks: [paragraph("Ask <them>."), item(0, "First")],
    },
  ],
  tries: ["foundation"],
};
const main = (state: State) => view(state).main;
const open = (list: Checklist = LIST) =>
  play([{ type: "checklist" }, event("checklist", result({ ...list }))], onBoard());

describe("the checklist after an install (ADR-0081)", () => {
  it("is in the side once a module is installed, and reads the instance when it opens", () => {
    expect(view(onBoard()).nav).toContain('data-do="checklist"');
    const none = BOARD.modules.map((m) => ({ ...m, installed: false }));
    expect(view(onBoard({ ...BOARD, modules: none })).nav).not.toContain('data-do="checklist"');
    const asked = play([{ type: "checklist" }], onBoard());
    expect(asked.last).toMatchObject({ asked: "checklist", input: { pack: "itsm" } });
    expect(main(asked.state)).toContain("Checking the instance…");
  });

  it("opens with what is left to the person, each with where it is", () => {
    const markup = main(open().state);
    expect(markup).toContain("4 things left for you.");
    expect(markup).toContain("the group candidates go to");
    expect(markup).toContain("sys_properties_list.do?sysparm_query=name%3Dgroup.x");
    expect(markup).toContain("The instance has no such setting");
    expect(markup).not.toContain("the time zone");
    expect(markup).toContain("Application <code>sn_off</code> is not active");
    expect(markup).toContain("Run the job Train once");
    expect(markup).toContain("Ask &lt;them&gt;.");
    expect(markup).toContain("1 of 2 plugins and applications");
    expect(markup).toContain("1 of 3 settings");
  });

  it("says so where nothing is left, or nothing is installed", () => {
    const clear = { ...LIST, settings: [], components: [], jobs: [], steps: [], tries: [] };
    expect(main(open(clear).state)).toContain("Nothing is left for you.");
    expect(main(open(clear).state)).not.toContain("Try it");
    expect(main(open({ ...LIST, modules: [] }).state)).toContain("No module of itsm is installed");
  });

  it("still lists the rest when the instance cannot be read, and never calls it done", () => {
    const settings = LIST.settings.map((s) => ({ ...s, fact: "unread" as const }));
    const unread = { code: "x", message: "the instance is asleep", hint: "wake it" };
    const markup = main(open({ ...LIST, settings, unread, components: null }).state);
    expect(markup).toContain("the instance is asleep");
    expect(markup).toContain("Settings not read");
    expect(markup).toContain("Plugins not known");
    expect(markup).toContain("Run the job Train once");
  });

  it("asks to sign in where it needs to, and goes on with the checklist after it", () => {
    const unread = { code: "credentials-missing", message: "none", hint: "set A_PASSWORD" };
    const asked = open({ ...LIST, unread });
    expect(main(asked.state)).toContain("You are not signed in to this instance");
    expect(main(asked.state)).toContain('data-do="sign-in"');
    const signed = play([{ type: "sign-in" }, event("signIn", result({}))], asked.state);
    expect(signed.last).toMatchObject({ asked: "checklist" });
    expect(signed.state.screen.kind).toBe("checklist");
  });

  it("keeps a tick on this computer, and does not read the instance again for it", () => {
    const ticked = changed({ name: "step-done", value: "job:Train", checked: true });
    expect(ticked).toEqual({ type: "step-done", step: "job:Train", on: true });
    const saving = play([ticked ?? { type: "clear" }], open().state);
    expect(saving.last).toMatchObject({
      asked: "saveDone",
      input: { instance: "pdi", pack: "itsm", done: ["job:Train", "module:foundation"] },
    });
    const url = onBoard().instances?.[0]?.url ?? "";
    const kept = { done: [{ url, pack: "itsm", steps: ["job:Train", "module:foundation"] }] };
    const after = play([event("saveDone", result(kept))], saving.state);
    expect(after.effects).toEqual([]);
    expect(main(after.state)).toContain("3 things left for you.");
  });

  it("checks again, opens what to try, and leads to the update sets", () => {
    const { state } = open();
    expect(clicked("checklist", "")).toEqual({ type: "checklist" });
    expect(play([{ type: "checklist" }], state).last).toMatchObject({ asked: "checklist" });
    expect(play([{ type: "about", module: "foundation" }], state).last).toMatchObject({
      asked: "sheet",
      input: { module: "foundation" },
    });
    const offer = {
      name: "update-sets list",
      summary: "",
      section: "",
      details: "",
      effects: "",
      arguments: [],
      readOnly: true,
      fields: [],
      confirms: false,
    };
    expect(main({ ...state, offers: [offer] })).toContain("See the update sets");
    expect(main(state)).not.toContain("See the update sets");
  });

  it("is where a finished install leads", () => {
    const running = play([{ type: "approve" }], onPlan()).state;
    const ended = play(
      [event("install", result(RAN)), event("board", result(BOARD))],
      running,
    ).state;
    expect(view(ended).panel).toContain('data-do="checklist"');
    expect(play([{ type: "checklist" }], ended).state.panel).toBeNull();
  });

  it("offers to try again when it could not be read, and does nothing without a list", () => {
    const failed = play(
      [
        { type: "checklist" },
        event("checklist", { type: "error", code: "x", message: "no", hint: "h", exitCode: 1 }),
      ],
      onBoard(),
    ).state;
    expect(main(failed)).toContain("Check again");
    expect(play([{ type: "step-done", step: "a", on: true }], failed).effects).toEqual([]);
    expect(play([{ type: "checklist" }], { ...onBoard(), pack: null }).effects).toEqual([]);
    const left = { ...open().state, screen: { kind: "board" } as const };
    expect(play([event("checklist", result({ ...LIST }))], left).state.screen.kind).toBe("board");
    expect(play([event("saveDone", result({ done: [] }))], left).state.screen.kind).toBe("board");
  });
});
