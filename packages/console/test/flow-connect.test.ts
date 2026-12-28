import { describe, expect, it } from "bun:test";
import type { Onboarded } from "../src/api";
import { NO_CONNECTION } from "../src/connect";
import { INITIAL, type State } from "../src/state";
import { NO_PLACES, onBoard, places, play, result, WORKSPACE } from "./support/samples";

const CATALOG = { type: "catalog", version: "2.39.0", installOn: [] } as const;

const TYPED = { url: "dev12345", name: "dev", username: "ana.ruiz" };

const ONBOARDED: Onboarded = {
  root: "/home/ana/snagentic/dev",
  instance: "dev",
  steps: [
    { step: "workspace", did: "done" },
    { step: "profile", did: "done" },
    { step: "sign-in", did: "done" },
    { step: "doctor", did: "done" },
    { step: "pull", did: "done" },
    { step: "integrate", did: "done" },
  ],
  stoppedAt: null,
  answer: { outcome: "ready" },
  failedChecks: [],
  nextSteps: ["cd /home/ana/snagentic/dev", "snagentic status"],
};

const ASLEEP: Onboarded = {
  ...ONBOARDED,
  steps: ONBOARDED.steps.slice(0, 2),
  stoppedAt: "sign-in",
  answer: {
    outcome: "asleep",
    message: "the instance is hibernating",
    hint: "wake the instance at developer.servicenow.com, then run the command again",
  },
  nextSteps: [],
};

// A console started outside any workspace, with the form filled in.
const typed = (answers: Record<string, unknown> = TYPED): State =>
  play([
    { type: "start" },
    { ...CATALOG, workspace: null },
    places(NO_PLACES),
    { type: "connect-answer", answers },
  ]).state;

describe("the page's flow (ADR-0071, phase 2): connecting an instance", () => {
  it("opens on connecting an instance for a person who has no workspace yet", () => {
    const { state, effects } = play([
      { type: "start" },
      { ...CATALOG, workspace: null },
      places(NO_PLACES),
    ]);
    expect(effects).toEqual([
      { kind: "catalog" },
      { kind: "run", asked: "places", useCase: "workspaces", input: {} },
      { kind: "run", asked: "settings", useCase: "settings show", input: {} },
    ]);
    expect(state).toMatchObject({
      workspace: null,
      instances: [],
      packs: [],
      screen: { kind: "connect", form: NO_CONNECTION },
    });
  });

  it("asks about the workspace its address names, and the console's own when that one is gone", () => {
    const named = play([{ type: "start", workspace: "/gone" }]);
    expect(named.effects).toEqual([{ kind: "catalog", workspace: "/gone" }]);
    const gone = play([{ ...CATALOG, workspace: null }], named.state);
    expect(gone.effects).toEqual([{ kind: "catalog" }]);
    expect(gone.state.screen).toEqual({ kind: "board" });
    const own = play([{ ...CATALOG, workspace: WORKSPACE }], gone.state);
    expect(own.state.workspace).toBe(WORKSPACE);
  });

  it("opens the form from the board, and goes back to the board as it was", () => {
    const open = play([{ type: "add-instance" }], onBoard());
    expect(open.state.screen).toEqual({ kind: "connect", form: NO_CONNECTION });
    expect(open.effects).toEqual([]);
    const back = play([{ type: "board" }], open.state);
    expect(back.state).toMatchObject({ screen: { kind: "board" }, instance: "pdi" });
  });

  it("runs onboard with what was typed, and nothing the person left empty", () => {
    const { state, last } = play([{ type: "connect" }], typed());
    expect(last).toEqual({
      kind: "run",
      asked: "connect",
      useCase: "onboard",
      input: { url: "dev12345", name: "dev", username: "ana.ruiz", kind: "development" },
    });
    expect(state.working).toMatchObject({ asked: "connect" });
  });

  it("sends the folder, the OAuth client and the read-only word when they are given", () => {
    const all = {
      ...TYPED,
      url: " https://acme.service-now.com ",
      kind: "production",
      readOnly: true,
      clientId: "abc123",
      path: "~/work/acme",
    };
    expect(play([{ type: "connect" }], typed(all)).last).toMatchObject({
      input: {
        url: "https://acme.service-now.com",
        name: "dev",
        username: "ana.ruiz",
        kind: "production",
        acknowledgeReadOnly: true,
        clientId: "abc123",
        path: "~/work/acme",
      },
    });
  });

  it("waits for the address, the name and the user", () => {
    for (const missing of ["url", "name", "username"]) {
      const { effects } = play([{ type: "connect" }], typed({ ...TYPED, [missing]: " " }));
      expect(effects).toEqual([]);
    }
  });

  it("serves the workspace onboard made, reads it again and chooses the new instance", () => {
    const running = play([{ type: "connect" }], typed());
    const { state, effects } = play(
      [{ type: "event", asked: "connect", event: result(ONBOARDED, "dev is onboarded") }],
      running.state,
    );
    const workspace = "/home/ana/snagentic/dev";
    expect(state).toMatchObject({
      workspace,
      instance: "dev",
      working: null,
      instances: null,
      screen: { kind: "connected", result: ONBOARDED, text: "dev is onboarded", form: TYPED },
    });
    expect(effects).toEqual([
      { kind: "catalog", workspace },
      { kind: "run", asked: "instances", useCase: "instance list", input: {}, workspace },
      { kind: "run", asked: "packs", useCase: "accelerator list", input: {}, workspace },
    ]);
  });

  it("runs everything after that in the new workspace", () => {
    const done = play(
      [
        { type: "connect" },
        { type: "event", asked: "connect", event: result(ONBOARDED) },
        { ...CATALOG, installOn: ["dev"], workspace: "/home/ana/snagentic/dev" },
        { type: "event", asked: "packs", event: result({ packs: [], invalid: [] }) },
        { type: "board" },
        { type: "refresh" },
      ],
      typed(),
    );
    expect(done.state).toMatchObject({ installOn: ["dev"], screen: { kind: "board" } });
    expect(done.last).toEqual({
      kind: "run",
      asked: "pull",
      useCase: "pull",
      input: { instance: "dev" },
      workspace: "/home/ana/snagentic/dev",
    });
  });

  it("does not read the board behind the result of a connection", () => {
    const pack = { id: "itsm", version: "1.0.0", modules: [], profiles: {} };
    const { effects } = play(
      [
        { type: "event", asked: "connect", event: result(ONBOARDED) },
        { type: "event", asked: "packs", event: result({ packs: [pack], invalid: [] }) },
        { type: "event", asked: "instances", event: result({ instances: [] }) },
      ],
      play([{ type: "connect" }], typed()).state,
    );
    expect(effects.filter((effect) => effect.kind === "run").map((e) => e.asked)).toEqual([
      "instances",
      "packs",
    ]);
  });

  it("keeps the answers when it stopped, and continues with the same ones", () => {
    const stopped = play(
      [{ type: "connect" }, { type: "event", asked: "connect", event: result(ASLEEP) }],
      typed(),
    );
    expect(stopped.state).toMatchObject({
      workspace: "/home/ana/snagentic/dev",
      instance: null,
      screen: { kind: "connected", result: { stoppedAt: "sign-in" } },
    });
    const again = play([{ type: "connect" }], stopped.state);
    expect(again.last).toMatchObject({
      asked: "connect",
      input: { name: "dev", url: "dev12345" },
      workspace: "/home/ana/snagentic/dev",
    });
    expect(again.state.screen).toMatchObject({ kind: "connect", form: TYPED });
    const edit = play([{ type: "connect-edit" }], stopped.state);
    expect(edit.state.screen).toMatchObject({ kind: "connect", form: TYPED });
    expect(edit.effects).toEqual([]);
  });

  it("keeps the instance chosen on the board when another one's connection stopped there", () => {
    const { state } = play(
      [
        { type: "add-instance" },
        { type: "connect-answer", answers: TYPED },
        { type: "connect" },
        { type: "event", asked: "connect", event: result({ ...ASLEEP, root: WORKSPACE }) },
      ],
      onBoard(),
    );
    expect(state).toMatchObject({ workspace: WORKSPACE, instance: "pdi", pack: "itsm" });
  });

  it("shows what failed on the form, with the answers as they were", () => {
    const refused = {
      type: "error",
      code: "invalid-input",
      message: 'the profile "dev" already names https://dev999.service-now.com (development)',
      hint: "use another name",
      exitCode: 2,
    } as const;
    const { state } = play(
      [{ type: "connect" }, { type: "event", asked: "connect", event: refused }],
      typed(),
    );
    expect(state).toMatchObject({
      failure: { code: "invalid-input" },
      working: null,
      screen: { kind: "connect", form: TYPED },
    });
  });

  it("passes the password to the run that asked, as for a sign-in", () => {
    const asked = play(
      [
        { type: "connect" },
        {
          type: "event",
          asked: "connect",
          event: { type: "secret", prompt: "password for ana.ruiz: " },
        },
      ],
      typed(),
    );
    expect(asked.state.working?.secret).toBe("password for ana.ruiz: ");
    const sent = play([{ type: "secret", secret: "hunter2" }], asked.state);
    expect(sent.last).toEqual({ kind: "secret", asked: "connect", secret: "hunter2" });
    expect(JSON.stringify(sent.state)).not.toContain("hunter2");
  });

  it("starts with what the console offers; the instances and the accelerators wait for a workspace", () => {
    expect(play([{ type: "start" }]).effects).toEqual([{ kind: "catalog" }]);
    const { effects } = play([{ ...CATALOG, workspace: WORKSPACE }], INITIAL);
    expect(effects).toEqual([
      {
        kind: "run",
        asked: "instances",
        useCase: "instance list",
        input: {},
        workspace: WORKSPACE,
      },
      { kind: "run", asked: "packs", useCase: "accelerator list", input: {}, workspace: WORKSPACE },
      {
        kind: "run",
        asked: "settings",
        useCase: "settings show",
        input: {},
        workspace: WORKSPACE,
      },
    ]);
  });
});
