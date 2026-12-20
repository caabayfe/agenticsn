import { describe, expect, it } from "bun:test";
import type { RunEvent } from "../src/api";
import { type Action, step } from "../src/flow";
import { INITIAL } from "../src/state";
import {
  BOARD,
  DEMO_BOARD,
  DEMO_NEEDS,
  module,
  NEEDS,
  onBoard,
  onEnable,
  PLAN,
  play,
  RAN,
  result,
  STOPPED,
  WORKSPACE,
} from "./support/samples";

const instance = (name: string, kind: "development" | "test" | "production") => ({
  name,
  url: `https://${name}.service-now.com`,
  kind,
  username: "admin",
  usernameSource: "instance.yaml",
});

const pack = (id: string) => ({ id, version: "1.0.0", modules: [], profiles: {} });

const FAILED: RunEvent = {
  type: "error",
  code: "credentials-missing",
  message: 'no credentials stored for instance "pdi"',
  hint: "run: snagentic auth login pdi",
  exitCode: 3,
};

describe("the page's flow (ADR-0071): the board", () => {
  it("starts by asking what the console offers, then the workspace's instances and accelerators", () => {
    expect(step(INITIAL, { type: "start" }).effects).toEqual([{ kind: "catalog" }]);
    const served = { type: "catalog", version: "2.36.0", installOn: [], workspace: WORKSPACE };
    expect(play([{ type: "start" }, served as Action]).effects.slice(1)).toEqual([
      {
        kind: "run",
        asked: "instances",
        useCase: "instance list",
        input: {},
        workspace: WORKSPACE,
      },
      { kind: "run", asked: "packs", useCase: "accelerator list", input: {}, workspace: WORKSPACE },
    ]);
  });

  it("chooses the only instance and the only accelerator, and reads the board", () => {
    const { state, last } = play([
      { type: "start" },
      {
        type: "event",
        asked: "instances",
        event: result({ instances: [instance("pdi", "test")] }),
      },
      { type: "event", asked: "packs", event: result({ packs: [pack("itsm")], invalid: [] }) },
    ]);
    expect(state).toMatchObject({ instance: "pdi", pack: "itsm", working: { asked: "board" } });
    expect(last).toEqual({
      kind: "run",
      asked: "board",
      useCase: "accelerator status",
      input: { pack: "itsm", instance: "pdi" },
    });
  });

  it("keeps the accelerators it can read when one is not valid, and remembers which", () => {
    const invalid = [{ id: "outcomes", problems: ["module project-order: process request"] }];
    const { state } = play([
      { type: "start" },
      {
        type: "event",
        asked: "instances",
        event: result({ instances: [instance("pdi", "development")] }),
      },
      { type: "event", asked: "packs", event: result({ packs: [pack("itsm")], invalid }) },
    ]);
    expect(state).toMatchObject({ pack: "itsm", invalid, working: { asked: "board" } });
  });

  it("chooses the only development instance among several, and no accelerator among several", () => {
    const instances = [instance("prod", "production"), instance("pdi", "development")];
    const { state, effects } = play([
      { type: "event", asked: "instances", event: result({ instances }) },
      {
        type: "event",
        asked: "packs",
        event: result({ packs: [pack("itsm"), pack("hr")], invalid: [] }),
      },
    ]);
    expect(state).toMatchObject({ instance: "pdi", pack: null, working: null });
    expect(effects).toEqual([]);
    const two = [instance("pdi", "development"), instance("pdi2", "development")];
    const undecided = play([
      { type: "event", asked: "instances", event: result({ instances: two }) },
    ]);
    expect(undecided.state.instance).toBeNull();
  });

  it("reads the board again when the person chooses another instance or accelerator", () => {
    const from = { ...onBoard(), ticked: ["incident"] };
    const { state, last } = play([{ type: "choose", instance: "pdi2" }], from);
    expect(state).toMatchObject({ instance: "pdi2", pack: "itsm", board: null, ticked: [] });
    expect(last).toMatchObject({ asked: "board", input: { pack: "itsm", instance: "pdi2" } });
  });

  it("ticks only a module that is not installed and can be installed", () => {
    const { state } = play(
      [
        { type: "tick", module: "incident", on: true },
        { type: "tick", module: "foundation", on: true },
        { type: "tick", module: "predictive", on: true },
        { type: "tick", module: "nope", on: true },
        { type: "tick", module: "on-call", on: true },
        { type: "tick", module: "on-call", on: false },
      ],
      onBoard(),
    );
    expect(state.ticked).toEqual(["incident"]);
  });

  it("ticks nothing on an instance the console does not install on", () => {
    const test = onBoard({ ...BOARD, kind: "test" }, []);
    const { state, effects } = play(
      [
        { type: "tick", module: "incident", on: true },
        { type: "profile", profile: "core" },
        { type: "enable" },
      ],
      test,
    );
    expect(state.ticked).toEqual([]);
    expect(effects).toEqual([]);
  });

  it("ticks a profile's modules that can be installed, and clears them", () => {
    const { state } = play([{ type: "profile", profile: "all" }], onBoard());
    expect(state.ticked).toEqual(["incident", "on-call"]);
    expect(
      play([{ type: "profile", profile: "all" }, { type: "clear" }], onBoard()).state.ticked,
    ).toEqual([]);
    expect(play([{ type: "profile", profile: "nope" }], onBoard()).state.ticked).toEqual([]);
  });

  it("keeps the ticks a board read again still offers", () => {
    const installed = {
      ...BOARD,
      modules: [module("foundation", { installed: true }), module("incident", { installed: true })],
    };
    const { state } = play(
      [
        { type: "tick", module: "incident", on: true },
        { type: "tick", module: "on-call", on: true },
        { type: "refresh" },
        { type: "event", asked: "pull", event: result({}) },
        { type: "event", asked: "board", event: result(installed) },
      ],
      onBoard(),
    );
    expect(state.ticked).toEqual([]);
    expect(state.board?.modules).toHaveLength(2);
  });

  it("reads the instance, then the board, when asked to refresh", () => {
    const { effects } = play(
      [{ type: "refresh" }, { type: "event", asked: "pull", event: result({}) }],
      onBoard(),
    );
    expect(effects.map((e) => (e.kind === "run" ? [e.useCase, e.input] : e.kind))).toEqual([
      ["pull", { instance: "pdi" }],
      ["accelerator status", { pack: "itsm", instance: "pdi" }],
    ]);
  });
});

describe("the page's flow (ADR-0071): enabling", () => {
  it("asks what the ticked modules' install needs, and asks the person only that", () => {
    const { state, last } = play(
      [{ type: "tick", module: "incident", on: true }, { type: "enable" }],
      onBoard(),
    );
    expect(last).toEqual({
      kind: "run",
      asked: "needs",
      useCase: "accelerator status",
      input: { pack: "itsm", instance: "pdi", modules: ["incident"] },
      workspace: WORKSPACE,
    });
    const asked = step(state, { type: "event", asked: "needs", event: result(NEEDS) }).state;
    expect(asked.screen).toMatchObject({
      kind: "enable",
      status: { needs: NEEDS.needs },
      answers: { licences: [], data: null, folder: "", domain: "" },
    });
    expect(play([{ type: "enable" }], onBoard()).effects).toEqual([]);
  });

  it("does not plan while a need is unanswered", () => {
    const plans = (actions: Parameters<typeof play>[0]) =>
      play([...actions, { type: "plan" }], onEnable()).effects.length;
    expect(plans([])).toBe(0);
    expect(plans([{ type: "answer", answers: { data: "demo" } }])).toBe(0);
    expect(plans([{ type: "answer", answers: { data: "folder", domain: "TOP" } }])).toBe(0);
    expect(
      plans([{ type: "answer", answers: { data: "folder", folder: "  ", domain: "TOP" } }]),
    ).toBe(0);
    expect(
      plans([{ type: "answer", answers: { data: "demo", notClient: true, domain: "TOP" } }]),
    ).toBe(1);
    const signIn = onEnable({ ...NEEDS, needs: [{ kind: "sign-in" }] });
    expect(play([{ type: "plan" }], signIn).effects).toEqual([]);
  });

  it("plans from the instance as it is now, with the answers and nothing else", () => {
    const { last, state } = play(
      [
        { type: "licence", licence: "itsm-pro", on: true },
        { type: "answer", answers: { data: "folder" } },
        { type: "answer", answers: { folder: " /clients/acme/data " } },
        { type: "answer", answers: { domain: "TOP/Acme" } },
        { type: "plan" },
      ],
      onEnable(),
    );
    expect(last).toEqual({
      kind: "run",
      asked: "plan",
      useCase: "accelerator install",
      input: {
        pack: "itsm",
        instance: "pdi",
        modules: ["incident"],
        licences: ["itsm-pro"],
        data: "/clients/acme/data",
        domain: "TOP/Acme",
        sync: true,
      },
      workspace: WORKSPACE,
    });
    expect(state.working).toMatchObject({ asked: "plan" });
  });

  it("states the licences even when the client has none, and asks nothing status did not", () => {
    const none = play(
      [
        { type: "licence", licence: "itsm-pro", on: true },
        { type: "licence", licence: "itsm-pro", on: false },
        { type: "answer", answers: { data: "demo", notClient: true, domain: "TOP" } },
        { type: "plan" },
      ],
      onEnable(),
    );
    expect(none.last).toMatchObject({ input: { licences: [], demo: true, domain: "TOP" } });
    const plain = play([{ type: "plan" }], onEnable({ ...NEEDS, needs: [] }));
    expect(plain.last).toMatchObject({
      input: { pack: "itsm", instance: "pdi", modules: ["incident"], sync: true },
    });
    expect(plain.last).not.toMatchObject({ input: { licences: expect.anything() } });
  });

  it("asks again what the install needs after a sign-in, and keeps the answers", () => {
    const { state, effects } = play(
      [
        { type: "answer", answers: { data: "demo" } },
        { type: "sign-in" },
        {
          type: "event",
          asked: "signIn",
          event: { type: "secret", prompt: "password for admin: " },
        },
        { type: "secret", secret: "pw" },
        { type: "event", asked: "signIn", event: result({ stored: "keychain" }) },
        {
          type: "event",
          asked: "needs",
          event: result({ ...NEEDS, needs: [{ kind: "data-source" }] }),
        },
      ],
      onEnable(),
    );
    expect(effects.map((e) => (e.kind === "run" ? e.useCase : e.kind))).toEqual([
      "auth login",
      "secret",
      "accelerator status",
    ]);
    expect(state.screen).toMatchObject({ kind: "enable", answers: { data: "demo" } });
    expect(state.working).toBeNull();
  });

  it("goes back to the board, and reads it again", () => {
    const { state, last } = play([{ type: "board" }], onEnable());
    expect(state).toMatchObject({ screen: { kind: "board" }, ticked: [] });
    expect(last).toMatchObject({ asked: "board" });
  });
});

const planned = () =>
  play(
    [
      { type: "answer", answers: { data: "demo", notClient: true, domain: "TOP" } },
      { type: "plan" },
      { type: "event", asked: "plan", event: { type: "progress", message: "pull and integrate" } },
      { type: "event", asked: "plan", event: result(PLAN, "Install plan 6c3f") },
    ],
    onEnable(),
  ).state;

describe("the page's flow (ADR-0071): the plan and the run", () => {
  it("shows the plan the console made, with the text the terminal would print", () => {
    expect(planned()).toMatchObject({
      working: null,
      screen: { kind: "plan", plan: { planId: PLAN.planId }, text: "Install plan 6c3f" },
    });
  });

  it("approves exactly the plan it shows: its id, and no sync", () => {
    const { last, state } = play([{ type: "approve" }], planned());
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
      },
      workspace: WORKSPACE,
    });
    expect(state.working).toMatchObject({ asked: "install" });
  });

  it("does not approve a plan that has problems, and can plan again", () => {
    const blocked = play(
      [
        { type: "answer", answers: { data: "demo", notClient: true, domain: "TOP" } },
        { type: "plan" },
        {
          type: "event",
          asked: "plan",
          event: result({ ...PLAN, problems: ["a field is missing"] }),
        },
      ],
      onEnable(),
    ).state;
    expect(play([{ type: "approve" }], blocked).effects).toEqual([]);
    expect(play([{ type: "plan" }], blocked).last).toMatchObject({
      asked: "plan",
      input: { sync: true, modules: ["incident"] },
    });
  });

  it("follows the run: each step as it happens, then the result", () => {
    const { state } = play(
      [
        { type: "approve" },
        {
          type: "event",
          asked: "install",
          event: { type: "progress", message: "[1/1] module incident", depth: 1 },
        },
        {
          type: "event",
          asked: "install",
          event: {
            type: "progress",
            message: "[1/1] module incident (95 s): 12 units",
            depth: 1,
            outcome: "done",
          },
        },
      ],
      planned(),
    );
    expect(state.working?.lines.map((l) => l.message)).toEqual([
      "[1/1] module incident",
      "[1/1] module incident (95 s): 12 units",
    ]);
    const done = step(state, {
      type: "event",
      asked: "install",
      event: result(RAN, "report"),
    }).state;
    expect(done).toMatchObject({
      working: null,
      ticked: [],
      screen: { kind: "result", result: { reportPath: RAN.reportPath }, text: "report" },
    });
  });

  it("continues an install that stopped with exactly what it was asked", () => {
    const stopped = play(
      [{ type: "approve" }, { type: "event", asked: "install", event: result(STOPPED) }],
      planned(),
    ).state;
    expect(play([{ type: "continue" }], stopped).last).toMatchObject({
      asked: "install",
      input: { modules: ["incident"], demo: true, sync: false, confirm: PLAN.planId },
    });
    const done = play(
      [{ type: "approve" }, { type: "event", asked: "install", event: result(RAN) }],
      planned(),
    );
    expect(play([{ type: "continue" }], done.state).effects).toEqual([]);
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
      continueWith,
    };
    const board = onBoard({ ...BOARD, unfinished });
    expect(play([{ type: "continue" }], board).last).toEqual({
      kind: "run",
      asked: "install",
      useCase: "accelerator install",
      input: continueWith,
      workspace: WORKSPACE,
    });
    const old = onBoard({ ...BOARD, unfinished: { ...unfinished, continueWith: null } });
    expect(play([{ type: "continue" }], old).effects).toEqual([]);
    expect(play([{ type: "continue" }], onBoard()).effects).toEqual([]);
  });
});

describe("the page's flow (ADR-0071): a run being followed", () => {
  it("passes a secret to the run that asked, and never keeps it", () => {
    const asked = play(
      [
        { type: "sign-in" },
        {
          type: "event",
          asked: "signIn",
          event: { type: "secret", prompt: "password for admin: " },
        },
      ],
      onBoard(),
    ).state;
    expect(asked.working).toMatchObject({ asked: "signIn", secret: "password for admin: " });
    const { state, effects } = play([{ type: "secret", secret: "hunter2-secret" }], asked);
    expect(effects).toEqual([{ kind: "secret", asked: "signIn", secret: "hunter2-secret" }]);
    expect(JSON.stringify(state)).not.toContain("hunter2");
    expect(play([{ type: "secret", secret: "again" }], state).effects).toEqual([]);
    expect(play([{ type: "secret", secret: "" }], asked).effects).toEqual([]);
    expect(play([{ type: "secret", secret: "x" }], onBoard()).effects).toEqual([]);
  });

  it("reads the board again after a sign-in from the board", () => {
    const { last } = play(
      [{ type: "sign-in" }, { type: "event", asked: "signIn", event: result({}) }],
      onBoard(),
    );
    expect(last).toMatchObject({ asked: "board" });
  });

  it("takes nothing but a stop while a run is followed, and stops it once", () => {
    const running = play([{ type: "refresh" }], onBoard()).state;
    const { state, effects } = play(
      [
        { type: "tick", module: "incident", on: true },
        { type: "choose", instance: "prod" },
        { type: "enable" },
        { type: "stop" },
        { type: "stop" },
      ],
      running,
    );
    expect(effects).toEqual([{ kind: "cancel", asked: "pull" }]);
    expect(state).toMatchObject({ instance: "pdi", ticked: [], working: { stopping: true } });
    expect(play([{ type: "stop" }], onBoard()).effects).toEqual([]);
  });

  it("does not report a run the person stopped as a failure", () => {
    const cancelled: RunEvent = {
      type: "error",
      code: "cancelled",
      message: "the operation was cancelled before it finished",
      hint: "run it again when ready; completed work is kept",
      exitCode: 130,
    };
    const ended: Action = { type: "event", asked: "pull", event: cancelled };
    const stopped = play([{ type: "refresh" }, { type: "stop" }, ended], onBoard()).state;
    expect(stopped).toMatchObject({ working: null, failure: null });
    // Cancelled by something else, as when the console stops: that is said.
    const cut = play([{ type: "refresh" }, ended], onBoard()).state;
    expect(cut).toMatchObject({ working: null, failure: { code: "cancelled" } });
  });

  it("shows an error with its hint, and frees the page", () => {
    const { state } = play(
      [{ type: "refresh" }, { type: "event", asked: "pull", event: FAILED }],
      onBoard(),
    );
    expect(state).toMatchObject({ working: null, failure: { code: "credentials-missing" } });
    const next = play([{ type: "sign-in" }], state).state;
    expect(next.failure).toBeNull();
  });

  it("keeps following its run when another one fails, and ignores another run's lines", () => {
    const { state } = play(
      [
        { type: "refresh" },
        { type: "event", asked: "packs", event: FAILED },
        { type: "event", asked: "packs", event: { type: "progress", message: "not this run" } },
      ],
      onBoard(),
    );
    expect(state).toMatchObject({ working: { asked: "pull", lines: [] }, failure: FAILED });
  });

  it("opens a module's sheet from the board, and comes back with the ticks kept", () => {
    const ticked = play([{ type: "tick", module: "incident", on: true }], onBoard()).state;
    const asked = play([{ type: "about", module: "incident" }], ticked);
    expect(asked.last).toEqual({
      kind: "run",
      asked: "sheet",
      useCase: "accelerator describe",
      input: { pack: "itsm", module: "incident" },
      workspace: WORKSPACE,
    });
    const sheet = { pack: "itsm", version: "0.25.0", module: "incident", label: "Incident" };
    const open = play([{ type: "event", asked: "sheet", event: result(sheet) }], asked.state).state;
    expect(open).toMatchObject({ working: null, screen: { kind: "sheet", sheet } });
    const back = play([{ type: "close" }], open);
    expect(back.state).toMatchObject({ screen: { kind: "board" }, ticked: ["incident"] });
    expect(back.effects).toEqual([]);
  });

  it("opens the accelerator's own sheet without a module, and only from the board", () => {
    expect(play([{ type: "about", module: null }], onBoard()).last).toMatchObject({
      asked: "sheet",
      input: { pack: "itsm" },
    });
    expect(play([{ type: "about", module: "incident" }], onEnable()).effects).toEqual([]);
    expect(play([{ type: "about", module: null }]).effects).toEqual([]);
    expect(play([{ type: "close" }], onEnable()).state.screen.kind).toBe("enable");
  });

  it("drops a plan or a result nobody asked for", () => {
    const { state } = play(
      [
        { type: "event", asked: "plan", event: result(PLAN) },
        { type: "event", asked: "install", event: result(RAN) },
      ],
      onBoard(),
    );
    expect(state.screen).toEqual({ kind: "board" });
  });

  it("goes quiet once the console is gone", () => {
    const gone = play([{ type: "refresh" }, { type: "gone" }], onBoard()).state;
    expect(gone).toMatchObject({ gone: true, working: null });
    expect(play([{ type: "start" }, { type: "board" }], gone).effects).toEqual([]);
  });
});

describe("the page's flow: demo is asked for, never a default (owner, 2026-12-20)", () => {
  it("leaves a profile's demo modules unticked, unless they are asked for with it", () => {
    const plain = play([{ type: "profile", profile: "all" }], onBoard(DEMO_BOARD));
    expect(plain.state.ticked).toEqual(["incident", "on-call"]);
    const asked = play([{ type: "profile", profile: "all", demo: true }], onBoard(DEMO_BOARD));
    expect(asked.state.ticked).toEqual(["incident", "on-call", "tour"]);
  });

  it("ticks a demo module the person ticks, and never with its group", () => {
    const group = play([{ type: "tick-group", group: "process:incident" }], onBoard(DEMO_BOARD));
    expect(group.state.ticked).toEqual(["incident", "on-call"]);
    const own = play([{ type: "tick", module: "tour", on: true }], onBoard(DEMO_BOARD));
    expect(own.state.ticked).toEqual(["tour"]);
  });

  it("does not plan with the demo data until the person says the instance is not a client's", () => {
    const demo: Action = { type: "answer", answers: { data: "demo", domain: "TOP" } };
    const said: Action = { type: "answer", answers: { notClient: true } };
    expect(play([demo, { type: "plan" }], onEnable()).effects).toEqual([]);
    const planned = play([demo, said, { type: "plan" }], onEnable());
    expect(planned.last).toMatchObject({ asked: "plan", input: { demo: true } });
    expect(planned.last).not.toMatchObject({ input: { notClient: expect.anything() } });
  });

  it("asks again whose instance it is each time the data source is chosen", () => {
    const { state } = play(
      [
        { type: "answer", answers: { data: "demo" } },
        { type: "answer", answers: { notClient: true } },
        { type: "answer", answers: { data: "folder" } },
        { type: "answer", answers: { data: "demo" } },
      ],
      onEnable(),
    );
    expect(state.screen).toMatchObject({ answers: { data: "demo", notClient: false } });
  });

  it("does not plan with the client's own data while the selection holds a demo module", () => {
    const folder: Action = { type: "answer", answers: { data: "folder", folder: "/clients/acme" } };
    expect(play([folder, { type: "plan" }], onEnable(DEMO_NEEDS)).effects).toEqual([]);
    const demo: Action = { type: "answer", answers: { data: "demo", notClient: true } };
    expect(play([demo, { type: "plan" }], onEnable(DEMO_NEEDS)).last).toMatchObject({
      asked: "plan",
      input: { demo: true },
    });
  });
});
