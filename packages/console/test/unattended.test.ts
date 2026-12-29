import { describe, expect, it } from "bun:test";
import type { Module, Plan, RunEvent, Settings } from "../src/api";
import { installAsked } from "../src/asked";
import { changed, clicked, hashFor, runIn, workspaceIn } from "../src/dom-actions";
import type { Action } from "../src/flow";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import { storyView } from "../src/view-module";
import {
  BOARD,
  DEMO_BOARD,
  module,
  NEEDS,
  onBoard,
  onPlan,
  PLAN,
  play,
  RAN,
  result,
  STOPPED,
  WORKSPACE,
} from "./support/samples";
import { heading, paragraph, sheetOf } from "./support/sheets";

// Installing a whole accelerator and leaving it alone (ADR-0079).

const event = (
  asked:
    | "choice"
    | "install"
    | "pull"
    | "merge"
    | "board"
    | "settings"
    | "packs"
    | "signIn"
    | "how",
  e: RunEvent,
): Action => ({ type: "event", asked, event: e });
const panel = (state: State) => view(state).panel;
const running = () => play([{ type: "approve" }], onPlan()).state;
const ended = (output: Plan) =>
  play([event("install", result(output)), event("board", result(BOARD))], running()).state;
const say = (message: string, more: object = {}): Action =>
  event("install", { type: "progress", message, ...more });

// An accelerator with many modules, in both processes, one licensed and one for demos.
const MANY: Module[] = [
  ...Array.from({ length: 12 }, (_, i) =>
    module(`m${i}`, { process: i < 5 ? "shared" : "incident" }),
  ),
  module("ai", { process: "incident", state: "not-entitled", installable: false }),
  module("tour", { process: "incident", demo: true }),
];
const LARGE = { ...BOARD, modules: MANY };
const IDS = MANY.slice(0, 12).map((m) => m.id);

describe("one button for the whole accelerator (ADR-0079)", () => {
  it("installs all the instance can take, and never a demo module", () => {
    const board = onBoard(DEMO_BOARD);
    expect(view(board).main).toContain("Choose what to install</button>");
    // Without processes there is nothing to choose by.
    const plain = view(onBoard({ ...DEMO_BOARD, processes: [] })).main;
    expect(plain).toContain("Install the accelerator</button>");
    const { state } = play([{ type: "install-all" }], board);
    expect(state.panel).toMatchObject({ chosen: ["incident", "on-call"] });
  });

  // Found on pdi18, 2026-12-22: the pack's test harness, which is in no process, came with it.
  it("leaves out a module in no process, and says so", () => {
    const board = onBoard({
      ...BOARD,
      modules: [...BOARD.modules, module("harness")],
    });
    const asked = play(
      [
        { type: "install-all" },
        event("choice", result({ ...NEEDS, selected: ["incident", "on-call"] })),
      ],
      board,
    ).state;
    expect(asked.panel).toMatchObject({ chosen: ["incident", "on-call"] });
    expect(panel(asked)).toContain("In no process of the accelerator: installed only by name");
  });

  it("is not offered where nothing can be installed, or an install has not finished", () => {
    const readOnly = onBoard({ ...BOARD, kind: "production" }, []);
    expect(view(readOnly).main).not.toContain("install-all");
    expect(play([{ type: "install-all" }], readOnly).effects).toEqual([]);
  });

  it("counts by process what it covers, and says what stays out and why", () => {
    const { state } = play(
      [
        { type: "install-all" },
        event("choice", result({ ...LARGE, ...{ needs: NEEDS.needs, selected: IDS } })),
      ],
      onBoard(LARGE),
    );
    const markup = panel(state);
    expect(markup).toContain("itsm: 12 modules");
    expect(markup).toContain('Shared foundations <span class="pcount">5</span>');
    expect(markup).toContain('Incident management <span class="pcount">7</span>');
    expect(markup).toContain("What stays out (2)");
    expect(markup).toContain("Need a licensed product the instance does not have");
    expect(markup).toContain("Demo modules: choose them with Select several");
  });

  it("opens on the accelerator used before on the instance, where there are several", () => {
    const packs = event(
      "packs",
      result({
        packs: ["itsm", "ai"].map((id) => ({ id, version: "1", modules: [], profiles: {} })),
        invalid: [],
      }),
    );
    const url = onBoard().instances?.[0]?.url ?? "";
    const settings: Settings = {
      file: "/s.json",
      workspaces: { folder: "/w", from: "default", saved: null },
      accelerators: { saved: null, packs: [] },
      data: null,
      licences: [{ url, pack: "itsm", licences: [] }],
      done: [],
    };
    const none: State = { ...onBoard(), pack: null, packs: null, board: null };
    const read = event("settings", result({ ...settings }));
    expect(play([packs, read], none).state.pack).toBe("itsm");
    expect(play([read, packs], none).last).toMatchObject({ asked: "board" });
    const two = {
      ...settings,
      licences: ["itsm", "ai"].map((pack) => ({ url, pack, licences: [] })),
    };
    expect(play([packs, event("settings", result(two))], none).state.pack).toBeNull();
  });
});

describe("the size of an install, before its detail (ADR-0079)", () => {
  it("opens with the totals: modules, what stays for good, rows and time", () => {
    const markup = panel(onPlan({ ...PLAN, dataSource: "demo" }));
    expect(markup).toContain("<b>1 plugin</b> turned on for good");
    expect(markup).toContain("<b>1 store application</b> installed");
    expect(markup).toContain("<b>1 store application</b> brought to the latest version");
    expect(markup).toContain("<b>120 rows</b> of demo data");
    expect(markup).toContain("<b>2 h to 4.5 h</b>");
    expect(markup.indexOf('class="totals"')).toBeLessThan(markup.indexOf("What it installs"));
  });

  it("rests as the plan says until the person changes it, and runs at the pace shown", () => {
    expect(changed({ name: "gentle", value: "on", checked: false })).toEqual({
      type: "pace",
      gentle: false,
    });
    const steady = play([{ type: "pace", gentle: false }], onPlan());
    expect(panel(steady.state)).toContain("<b>60 min to 3.5 h</b>");
    expect(play([{ type: "approve" }], steady.state).last).toMatchObject({
      input: { pace: "steady" },
    });
    expect(play([{ type: "pace", gentle: true }], onBoard()).state.panel).toBeNull();
  });
});

describe("a run left alone (ADR-0079)", () => {
  it("says how far it is and about how long is left", () => {
    const overall = { done: 13, total: 52, secondsLeft: 5400 };
    const markup = panel(play([say("module a", { depth: 1, overall })], running()).state);
    expect(markup).toContain("<b>Module 14 of 52</b>, about 1.5 h left");
    expect(markup).toContain('width="25%"');
    // Kept awake is not enough on battery: a computer that runs out goes to sleep.
    expect(markup).toContain("Keep this computer plugged in");
    const last = { done: 52, total: 52, secondsLeft: 0 };
    const finishing = panel(play([say("data", { depth: 1, overall: last })], running()).state);
    expect(finishing).toContain("<b>All 52 modules are in; finishing</b></p>");
  });

  it("says first what it is doing now, then the steps that ended, the last one first", () => {
    const { state } = play(
      [
        say("[1/2] module a", { depth: 1 }),
        say("building a", { depth: 2 }),
        say("[1/2] module a (3 s): done", { depth: 1, outcome: "done" }),
        say("letting the instance rest for 1 min", { depth: 1 }),
        say("[1/2] data (3 s): done", { depth: 1, outcome: "done" }),
        say("[2/2] module b", { depth: 1 }),
        say("building b", { depth: 2 }),
      ],
      running(),
    );
    const markup = panel(state);
    expect(markup.match(/module a/g)).toHaveLength(1);
    expect(markup).not.toContain("building a");
    const order = ["module b", "building b", "data (3 s)", "module a"].map((s) =>
      markup.indexOf(s),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    // A rest that is over is no longer said.
    expect(markup).not.toContain("letting the instance rest");
  });

  it("opens on the accelerator and the instance of the run its address names (ADR-0090)", () => {
    const named = { type: "start", workspace: WORKSPACE, run: "r1" } as const;
    const said = {
      type: "catalog",
      version: "2",
      installOn: ["pdi"],
      workspace: WORKSPACE,
    } as const;
    const arrived = play([named, said], INITIAL);
    expect(arrived.effects).toContainEqual({ kind: "look", run: "r1" });
    // Two accelerators in the workspace: the page could not know which one it was.
    const input = { pack: "itsm", instance: "pdi" };
    const { state, effects } = play([{ type: "found", input }], arrived.state);
    expect(state).toMatchObject({ pack: "itsm", instance: "pdi", following: "r1" });
    expect(effects.map((e) => e.kind === "run" && e.asked)).toEqual(["instances", "packs"]);
    // Not an install, or no longer held: the workspace as it is.
    const other = play([{ type: "found", input: null }], arrived.state);
    expect(other.state).toMatchObject({ pack: null, following: null });
    expect(other.effects).toHaveLength(2);
    // Too late: the person is already somewhere.
    expect(play([{ type: "found", input }], onBoard()).effects).toEqual([]);
  });

  it("is found again after a reload, by the run its address keeps", () => {
    const hash = hashFor(WORKSPACE, "run 7");
    expect([workspaceIn(hash), runIn(hash)]).toEqual([WORKSPACE, "run 7"]);
    expect(runIn(hashFor(WORKSPACE))).toBeUndefined();
    expect(play([{ type: "following", run: "r1" }], running()).state.following).toBe("r1");
    expect(play([{ type: "start", run: "r1" }], INITIAL).state.following).toBe("r1");
    // Found on pdi18, 2026-12-22: no step was reported yet, and the page forgot the run.
    const reloaded: State = { ...onBoard(), following: "r1" };
    const { state, last } = play([event("board", result(BOARD))], reloaded);
    expect(last).toEqual({ kind: "follow", asked: "install", run: "r1" });
    expect(state).toMatchObject({ panel: { kind: "running" }, working: { asked: "install" } });
    // The console says what it was asked: the page is as before the reload.
    const input = {
      pack: "itsm",
      instance: "pdi",
      modules: ["incident"],
      licences: ["pro"],
      demo: true,
      keepApps: true,
      domain: "global",
      confirm: "p",
      pace: "gentle" as const,
    };
    const read = installAsked(JSON.stringify({ useCase: "accelerator install", input }));
    expect(read).toEqual(input);
    // What the person allowed is read back too, and nothing they could not have.
    const allowing = { ...input, allow: ["plugins", "anything"] };
    expect(
      installAsked(JSON.stringify({ useCase: "accelerator install", input: allowing })),
    ).toMatchObject({ allow: ["plugins"] });
    const said = { type: "asked", input } as const;
    const again = play([said], state).state;
    expect(again).toMatchObject({ panel: { chosen: ["incident"], input }, working: { input } });
    expect(play([said], onBoard()).state.panel).toBeNull();
    const nameless = '{"useCase":"accelerator install","input":{}}';
    for (const other of ["nonsense", '{"useCase":"pull","input":{}}', nameless]) {
      expect(installAsked(other)).toBeNull();
    }
    // The console no longer holds it: the page is as if it had not looked.
    const gone = play([{ type: "not-followed" }], state).state;
    expect(gone).toMatchObject({ panel: null, working: null, following: null, gone: false });
  });
});

describe("a stop says what to do (ADR-0079)", () => {
  const stop = (action: "sign-in" | "read-again" | null): Plan => ({
    ...STOPPED,
    stop: { kind: "other", says: "The instance is asleep.", next: "Wake it.", action },
  });

  it("in plain words first, with the step and its detail under them", () => {
    const markup = panel(ended(stop(null)));
    expect(markup.indexOf("The instance is asleep.")).toBeLessThan(
      markup.indexOf("the gate blocks 1"),
    );
    expect(markup).toContain("Wake it.");
    expect(markup).not.toMatch(/data-do="(sign-in|read-again)"/);
  });

  it("folds what snagentic said, however long, and opens it only where it is all there is", () => {
    const long = `plan not ready: ${"sla_1: never adopted; ".repeat(60)}`;
    const said = (kind: "not-merged" | "other", detail: string) => {
      const last = { ...STOPPED.steps[0], step: "module b", outcome: "stopped" as const, detail };
      const stopped = { ...last, seconds: 3 };
      const words = { kind, says: "It stopped.", next: "Go on.", action: null };
      return panel(ended({ ...STOPPED, steps: [stopped], stopped, stop: words }));
    };
    expect(said("not-merged", "short")).toContain('<details class="reason"><summary>');
    expect(said("other", "short")).toContain('<details class="reason" open><summary>');
    expect(said("other", long)).toContain('<details class="reason"><summary>');
    expect(said("other", long)).toContain("The install stopped at module b: details");
  });

  it("counts the modules an earlier install had put there", () => {
    const together = { step: "modules already installed: x, y", outcome: "done" as const };
    const steps = [{ ...together, detail: "", seconds: 1 }, ...RAN.steps, ...STOPPED.steps];
    const markup = panel(
      ended({ ...stop(null), modules: ["x", "y", "incident", "on-call"], steps }),
    );
    expect(markup).toContain("3 modules of 4 finished");
  });

  it("never says it lost sight of an install that ended with an error", () => {
    const error = { type: "error", code: "x", message: "It broke.", hint: "Fix it.", exitCode: 1 };
    const failed = play([event("install", error as RunEvent)], running()).state;
    expect(panel(failed)).toContain("It broke.");
    expect(panel(failed)).not.toContain("lost sight");
    expect(panel(failed)).toContain("Continue the install</button>");
    const lost = panel({ ...failed, failure: null });
    expect(lost).toContain("lost sight");
  });

  it("with a button where the page can do it, and keeps the panel meanwhile", () => {
    const signIn = ended(stop("sign-in"));
    expect(panel(signIn)).toContain("Sign in to pdi</button>");
    const signed = play([{ type: "sign-in" }, event("signIn", result({}))], signIn);
    expect(signed.state.panel?.kind).toBe("result");
    const again = ended(stop("read-again"));
    expect(clicked("read-again", "")).toEqual({ type: "read-again" });
    const read = play([{ type: "read-again" }, event("pull", result({}))], again);
    expect(read.effects.map((e) => (e.kind === "run" ? e.useCase : e.kind))).toEqual([
      "pull",
      "integrate",
    ]);
    const merged = play([event("merge", result({}))], read.state);
    expect(merged.last).toMatchObject({ asked: "board" });
    expect(merged.state.panel?.kind).toBe("result");
  });
});

describe("an end that hands over (ADR-0079)", () => {
  it("says what is there by process, what was refused, and what to do by hand", () => {
    const refused = { step: "skip module on-call", outcome: "skipped" as const, seconds: 0 };
    const markup = panel(
      ended({
        ...RAN,
        modules: ["foundation", "incident", "on-call"],
        steps: [...RAN.steps, { ...refused, detail: "the instance refused its plugin" }],
      }),
    );
    expect(markup).toContain("Installed 2 modules");
    expect(markup).toContain('Incident management <span class="pcount">1</span>');
    expect(markup).toContain("<code>on-call</code>: the instance refused its plugin");
    expect(markup.indexOf("After the install, run once")).toBeLessThan(
      markup.indexOf("What is there now"),
    );
    expect(markup).toContain("See it work</button>");
  });

  it("shows beside it what the module's sheet says to try, before how it works", () => {
    const sheet = sheetOf(
      [
        heading(2, "Data flow"),
        paragraph("How it goes."),
        heading(2, "Demo storyline"),
        paragraph("Open the incident."),
      ],
      "incident-core",
      { "Data flow": "flow", "Demo storyline": "story" },
    );
    const markup = storyView(sheet).html;
    expect(markup).toContain("Open the incident.");
    expect(markup).not.toContain("How it goes.");
  });
});
