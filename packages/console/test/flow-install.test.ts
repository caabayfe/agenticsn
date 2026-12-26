import { describe, expect, it } from "bun:test";
import type { RunEvent } from "../src/api";
import type { Action } from "../src/flow";
import {
  BOARD,
  DEMO_NEEDS,
  NEEDS,
  onBoard,
  onNeeds,
  onPlan,
  PLAN,
  play,
  RAN,
  result,
  STOPPED,
  WORKSPACE,
} from "./support/samples";

const event = (
  asked: "choice" | "plan" | "install" | "signIn" | "how" | "board",
  e: RunEvent,
): Action => ({
  type: "event",
  asked,
  event: e,
});
const NOTHING_ASKED = { ...NEEDS, needs: [] };
const ANSWERED: Action = {
  type: "answer",
  answers: { noLicences: true, data: "demo", notClient: true, domain: "TOP" },
};
const CANCELLED: RunEvent = {
  type: "error",
  code: "cancelled",
  message: "stopped",
  hint: "run it again",
  exitCode: 1,
};
const FAILED: RunEvent = { ...CANCELLED, code: "http", message: "no answer" };
const running = () => play([{ type: "approve" }], onPlan()).state;

describe("installing from the page (ADR-0077): one button, one panel", () => {
  it("opens the panel on one module and asks what its install needs", () => {
    const { state, last } = play([{ type: "install", module: "incident" }], onBoard());
    expect(state.panel).toMatchObject({ kind: "form", chosen: ["incident"] });
    expect(last).toEqual({
      kind: "run",
      asked: "choice",
      useCase: "accelerator status",
      input: { pack: "itsm", instance: "pdi", modules: ["incident"] },
      workspace: WORKSPACE,
    });
  });

  it("installs only a module that can be installed, on an instance that can be changed", () => {
    for (const module of ["foundation", "predictive", "nope"]) {
      expect(play([{ type: "install", module }], onBoard()).effects).toEqual([]);
    }
    const readOnly = onBoard({ ...BOARD, kind: "production" }, []);
    expect(play([{ type: "install", module: "incident" }], readOnly).state.panel).toBeNull();
  });

  it("plans by itself when the install needs nothing from the person", () => {
    const { state, last } = play(
      [{ type: "install", module: "incident" }, event("choice", result(NOTHING_ASKED))],
      onBoard(),
    );
    expect(state.panel).toMatchObject({ kind: "planning", chosen: ["incident"] });
    expect(last).toMatchObject({
      useCase: "accelerator install",
      input: { pack: "itsm", instance: "pdi", modules: ["incident"], sync: true },
    });
    expect(last).not.toMatchObject({ input: { licences: expect.anything() } });
  });

  it("asks the person only what status says, and waits for it", () => {
    const asked = onNeeds();
    expect(asked.panel).toMatchObject({
      kind: "form",
      asks: { needs: NEEDS.needs, selected: NEEDS.selected },
      answers: { licences: [], data: null, folder: "", domain: "" },
    });
    expect(play([{ type: "pick-done" }], asked).effects).toEqual([]);
    expect(play([ANSWERED, { type: "pick-done" }], asked).last).toMatchObject({
      input: { licences: [], demo: true, domain: "TOP", sync: true },
    });
  });

  it("does not plan a selection the pack does not know", () => {
    const { state, effects } = play(
      [
        { type: "install", module: "incident" },
        event("choice", result({ ...NOTHING_ASKED, unknown: ["incident"] })),
      ],
      onBoard(),
    );
    expect(state.panel?.kind).toBe("form");
    expect(effects).toHaveLength(1);
  });

  it("does not plan the demo data until the person says whose instance it is", () => {
    const from = onNeeds(DEMO_NEEDS);
    const plans = (answers: Extract<Action, { type: "answer" }>["answers"]) =>
      play([{ type: "answer", answers }, { type: "pick-done" }], from).effects.length;
    expect(plans({ data: "demo" })).toBe(0);
    expect(plans({ data: "demo", notClient: true })).toBe(1);
  });

  it("asks again whose instance it is each time the data source is chosen", () => {
    const { state } = play(
      [
        { type: "answer", answers: { data: "demo" } },
        { type: "answer", answers: { notClient: true } },
        { type: "answer", answers: { data: "folder" } },
        { type: "answer", answers: { data: "demo" } },
      ],
      onNeeds(),
    );
    expect(state.panel).toMatchObject({ answers: { data: "demo", notClient: false } });
  });

  it("does not plan with the client's own data while the selection holds a demo module", () => {
    const folder: Action = { type: "answer", answers: { data: "folder", folder: "/clients/acme" } };
    expect(play([folder, { type: "pick-done" }], onNeeds(DEMO_NEEDS)).effects).toEqual([]);
  });

  it("does not plan with the client's own data before its folder is named", () => {
    for (const folder of ["", "  "]) {
      const answers = { noLicences: true, data: "folder", folder, domain: "TOP" } as const;
      expect(play([{ type: "answer", answers }, { type: "pick-done" }], onNeeds()).effects).toEqual(
        [],
      );
    }
    const answers = {
      noLicences: true,
      data: "folder",
      folder: " /clients/acme ",
      domain: "TOP",
    } as const;
    expect(
      play([{ type: "answer", answers }, { type: "pick-done" }], onNeeds()).last,
    ).toMatchObject({
      input: { data: "/clients/acme", domain: "TOP" },
    });
  });

  it("does not plan before the person has signed in", () => {
    const from = onNeeds({ ...NEEDS, needs: [{ kind: "sign-in" }] });
    expect(play([{ type: "pick-done" }], from).effects).toEqual([]);
  });

  it("waits for the licences: no tick is a question not answered, not a client with none", () => {
    const rest: Action = {
      type: "answer",
      answers: { data: "demo", notClient: true, domain: "TOP" },
    };
    expect(play([rest, { type: "pick-done" }], onNeeds()).effects).toEqual([]);
    const none: Action = { type: "answer", answers: { noLicences: true } };
    expect(play([rest, none, { type: "pick-done" }], onNeeds()).last).toMatchObject({
      input: { licences: [] },
    });
  });

  it("ticks every licence asked about at once, and unticks them for a client with none", () => {
    const all = play([{ type: "all-licences" }], onNeeds()).state;
    expect(all.panel).toMatchObject({ answers: { licences: ["itsm-pro"], noLicences: false } });
    const none = play([{ type: "answer", answers: { noLicences: true } }], all).state;
    expect(none.panel).toMatchObject({ answers: { licences: [], noLicences: true } });
    const one = play([{ type: "licence", licence: "itsm-pro", on: true }], none).state;
    expect(one.panel).toMatchObject({ answers: { licences: ["itsm-pro"], noLicences: false } });
    expect(play([{ type: "all-licences" }], onBoard()).state.panel).toBeNull();
  });

  it("states the licences the client has, or that it has none", () => {
    const tick = (on: boolean): Action => ({ type: "licence", licence: "itsm-pro", on });
    const plans = (ticks: Action[]) =>
      play([ANSWERED, ...ticks, { type: "pick-done" }], onNeeds()).last;
    expect(plans([tick(true)])).toMatchObject({ input: { licences: ["itsm-pro"] } });
    expect(plans([])).toMatchObject({ input: { licences: [] } });
    expect(plans([tick(true), tick(false)])).toBeUndefined();
  });

  it("goes back from the plan to the answers, and keeps them", () => {
    const { state } = play([{ type: "pick-again" }], onPlan());
    expect(state.panel).toMatchObject({ kind: "form", answers: { data: "demo", domain: "TOP" } });
  });

  it("asks again after a sign-in, and keeps the answers", () => {
    const { state, last } = play(
      [
        { type: "answer", answers: { data: "demo" } },
        { type: "sign-in" },
        event("signIn", result({ stored: "keychain" })),
      ],
      onNeeds(),
    );
    expect(last).toMatchObject({ asked: "choice", input: { modules: ["incident"] } });
    expect(state.panel).toMatchObject({ kind: "form", answers: { data: "demo" } });
  });

  it("installs every module of a group that can be, its demo modules left out", () => {
    const { state } = play([{ type: "install-group", group: "process:incident" }], onBoard());
    expect(state.panel).toMatchObject({ chosen: ["incident", "on-call"] });
    expect(
      play([{ type: "install-group", group: "process:shared" }], onBoard()).state.panel,
    ).toBeNull();
  });

  it("installs what is ticked while several are being chosen", () => {
    const { state } = play(
      [
        { type: "select", on: true },
        { type: "tick", module: "on-call", on: true },
        { type: "install-ticked" },
      ],
      onBoard(),
    );
    expect(state.panel).toMatchObject({ chosen: ["on-call"] });
    expect(play([{ type: "install-ticked" }], onBoard()).effects).toEqual([]);
  });

  it("forgets the ticks when the person stops choosing several", () => {
    const { state } = play(
      [
        { type: "select", on: true },
        { type: "tick", module: "on-call", on: true },
        { type: "select", on: false },
      ],
      onBoard(),
    );
    expect(state).toMatchObject({ selecting: false, ticked: [] });
  });
});

describe("the plan and the run in the panel (ADR-0077)", () => {
  it("approves exactly the plan it shows: its id, and no sync", () => {
    const { last, state } = play([{ type: "approve" }], onPlan());
    expect(last).toEqual({
      kind: "run",
      asked: "install",
      useCase: "accelerator install",
      input: {
        pack: "itsm",
        instance: "pdi",
        modules: ["incident"],
        licences: [],
        demo: true,
        domain: "TOP",
        sync: false,
        confirm: PLAN.planId,
        pace: "gentle",
      },
      workspace: WORKSPACE,
    });
    expect(state.panel?.kind).toBe("running");
  });

  it("does not approve a plan that is blocked, and can check again", () => {
    const blocked = onPlan({ ...PLAN, problems: ["a field is missing"] });
    expect(play([{ type: "approve" }], blocked).effects).toEqual([]);
    expect(play([{ type: "plan" }], blocked).last).toMatchObject({
      asked: "plan",
      input: { sync: true, modules: ["incident"] },
    });
  });

  it("can check again after a check that failed", () => {
    const failed = play(
      [
        { type: "install", module: "incident" },
        event("choice", result(NOTHING_ASKED)),
        event("plan", FAILED),
      ],
      onBoard(),
    ).state;
    expect(failed).toMatchObject({
      panel: { kind: "planning" },
      failure: { message: "no answer" },
    });
    expect(play([{ type: "plan" }], failed).last).toMatchObject({ asked: "plan" });
  });

  it("shows the result, and reads the modules again so the list says it", () => {
    const { state, last } = play([event("install", result(RAN, "report"))], running());
    expect(state.panel).toMatchObject({ kind: "result", text: "report" });
    expect(state).toMatchObject({ ticked: [], selecting: false });
    expect(last).toMatchObject({ asked: "board" });
  });

  it("goes on when the panel is closed, and opens it again on the result", () => {
    const closed = play([{ type: "close-panel" }], running());
    expect(closed.effects).toEqual([]);
    expect(closed.state).toMatchObject({ panel: null, working: { asked: "install" } });
    expect(play([{ type: "show-run" }], closed.state).state.panel?.kind).toBe("running");
    const ended = play([event("install", result(RAN))], closed.state).state;
    expect(ended.panel?.kind).toBe("result");
  });

  it("stops a check when the panel is closed, and takes nothing it still says", () => {
    const planning = play(
      [{ type: "install", module: "incident" }, event("choice", result(NOTHING_ASKED))],
      onBoard(),
    ).state;
    const { state, effects } = play([{ type: "close-panel" }], planning);
    expect(effects).toEqual([{ kind: "cancel", asked: "plan" }]);
    expect(state.panel).toBeNull();
    const ended = play([event("plan", CANCELLED)], state).state;
    expect(ended).toMatchObject({ failure: null, working: null, panel: null });
    expect(play([event("plan", result(PLAN))], state).state.panel).toBeNull();
  });

  it("continues an install that stopped with exactly what it was asked", () => {
    const stopped = play([event("install", result(STOPPED))], running()).state;
    const free = play([event("board", result(BOARD))], stopped).state;
    expect(play([{ type: "continue" }], free).last).toMatchObject({
      asked: "install",
      input: { modules: ["incident"], demo: true, sync: false, confirm: PLAN.planId },
    });
    const done = play([event("install", result(RAN)), event("board", result(BOARD))], running());
    expect(play([{ type: "continue" }], done.state).effects).toEqual([]);
  });

  it("continues an install whose run was lost, and reads what is left of it", () => {
    const lost = play([event("install", FAILED)], running());
    expect(lost.last).toMatchObject({ asked: "board" });
    expect(lost.state.failure).toMatchObject({ message: "no answer" });
    const free = play([event("board", result(BOARD))], lost.state).state;
    expect(free).toMatchObject({ panel: { kind: "running" }, failure: { message: "no answer" } });
    expect(play([{ type: "continue" }], free).last).toMatchObject({
      input: { confirm: PLAN.planId },
    });
  });

  it("continues the install the board says has not finished, with what status gives", () => {
    const continueWith = {
      pack: "itsm",
      instance: "pdi",
      profile: "core",
      demo: true,
      confirm: "abc123",
    };
    const unfinished = {
      planId: "abc123",
      startedAt: "2026-12-13T10:00:00.000Z",
      pack: "itsm",
      modules: ["incident"],
      done: 1,
      last: null,
      says: null,
      continueWith,
    };
    const { state, last } = play([{ type: "continue" }], onBoard({ ...BOARD, unfinished }));
    expect(last).toMatchObject({ asked: "install", input: continueWith });
    expect(state.panel).toMatchObject({ kind: "running", chosen: ["incident"] });
    const old = onBoard({ ...BOARD, unfinished: { ...unfinished, continueWith: null } });
    expect(play([{ type: "continue" }], old).effects).toEqual([]);
    expect(play([{ type: "continue" }], onBoard()).effects).toEqual([]);
  });
});

describe("how a module works, beside its install (ADR-0077)", () => {
  const sheet = { pack: "itsm", module: "incident", label: "Incident", blocks: [], sections: [] };

  it("opens a module's sheet in the panel, and closes it, with the plan untouched", () => {
    const { state, last } = play([{ type: "how", module: "incident" }], onPlan());
    expect(last).toMatchObject({
      asked: "how",
      useCase: "accelerator describe",
      input: { pack: "itsm", module: "incident" },
    });
    const open = play([event("how", result(sheet))], state).state;
    expect(open).toMatchObject({ how: { module: "incident" }, panel: { kind: "plan" } });
    expect(play([{ type: "how", module: null }], open).state).toMatchObject({
      how: null,
      panel: { kind: "plan" },
    });
  });

  it("opens nothing without a panel", () => {
    expect(play([{ type: "how", module: "incident" }], onBoard()).effects).toEqual([]);
  });
});
