import { describe, expect, it } from "bun:test";
import type { Status } from "../src/api";
import type { State } from "../src/state";
import { view } from "../src/view";
import { BOARD, DEMO_BOARD, module, onBoard, play } from "./support/samples";

const main = (state: State) => view(state).main;

// The markup of one module's tile, and of one group.
const tileOf = (markup: string, id: string) =>
  markup.split('<li class="tile').find((tile) => tile.includes(`data-module="${id}"`)) ?? "";
const groupOf = (markup: string, key: string) =>
  markup.split('<section class="group').find((g) => g.includes(`id="fold-${key}"`)) ?? "";
const titles = (markup: string) =>
  [...markup.matchAll(/class="fold"[^>]*>(?:<span[^>]*>[^<]*<\/span>)? ([^<]*)<\/button>/g)].map(
    (found) => found[1],
  );

const buttonOf = (markup: string, action: string, value = "") =>
  new RegExp(
    `<button[^>]*data-do="${action}"${value === "" ? "" : ` data-value="${value}"`}[^>]*>`,
  ).exec(markup)?.[0] ?? "";

const UNFINISHED: NonNullable<Status["unfinished"]> = {
  planId: "abc123",
  startedAt: "2026-12-13T10:00:00.000Z",
  pack: "itsm",
  modules: ["incident"],
  done: 1,
  last: { step: "module incident", outcome: "stopped", detail: "the gate blocks 1" },
  continueWith: { pack: "itsm", instance: "pdi", demo: true, confirm: "abc123" },
};

const byLicence = () => play([{ type: "group", by: "licence" }], onBoard()).state;

describe("the board", () => {
  it("shows the instance, its kind and who the console acts as", () => {
    const board = main(onBoard());
    expect(board).toContain("<h2>itsm 0.25.0 on pdi</h2>");
    expect(board).toContain('<span class="kind development">development</span>');
    expect(board).toContain("acting as <strong>admin</strong>");
    expect(board).toContain("what the install reports committed in this workspace show");
  });

  it("says what the accelerator provides, and offers its sheet", () => {
    const markup = main(onBoard());
    expect(markup).toContain('<p class="lead">A service-centred ITSM implementation.');
    expect(buttonOf(markup, "about")).toContain('id="about-pack"');
    const bare = main(onBoard({ ...BOARD, summary: null }));
    expect(bare).not.toContain('class="lead"');
    expect(buttonOf(bare, "about")).toContain('id="about-pack"');
  });

  it("says what each module provides on its tile, or that nothing says it yet", () => {
    const told = module("incident", { summary: "A new incident reaches the <right> team." });
    const markup = main(onBoard({ ...BOARD, modules: [told, module("on-call")] }));
    expect(tileOf(markup, "incident")).toContain(
      '<p class="summary">A new incident reaches the &lt;right&gt; team.</p>',
    );
    expect(tileOf(markup, "on-call")).toContain('<p class="summary none">No description yet</p>');
    expect(tileOf(markup, "incident")).toContain(
      '<button id="about-incident" class="quiet" data-do="about" data-value="incident">About</button>',
    );
  });

  it("does not open a sheet while a run is followed", () => {
    const running = play([{ type: "refresh" }], onBoard()).state;
    expect(tileOf(main(running), "incident")).toContain('data-value="incident" disabled>About');
    expect(buttonOf(main(running), "about")).toContain("disabled");
  });

  it("sums the pack up: what is installed, and what is left", () => {
    const board = main(onBoard());
    expect(board).toContain('<li class="installed"><strong>1</strong> of 4 installed</li>');
    expect(board).toContain('<li class="ready"><strong>2</strong> ready to enable</li>');
    expect(board).toContain('<li class="blocked"><strong>1</strong> blocked</li>');
    expect(board).not.toContain("need a licensed product");
    expect(board).not.toContain("not read yet</li>");
  });

  it("groups the modules by process, in the pack's order, and says what each group holds", () => {
    const board = main(onBoard());
    expect(titles(board)).toEqual(["Shared foundations", "Incident management", "Other modules"]);
    expect(buttonOf(board, "group", "process")).toContain('aria-pressed="true"');
    const shared = groupOf(board, "process:shared");
    expect(shared).toContain("1 module: 1 installed");
    expect(shared).toContain('<progress max="1" value="1" aria-label="1 of 1 installed">');
    expect(shared).toContain('data-module="foundation"');
    const incident = groupOf(board, "process:incident");
    expect(incident).toContain("2 modules: 2 ready");
    expect(incident).toContain('data-module="incident"');
    expect(incident).toContain('data-module="on-call"');
    expect(groupOf(board, "process:")).toContain("1 module: 1 blocked");
  });

  it("groups them by licence when asked, and names each module's process on its tile", () => {
    const board = main(byLicence());
    expect(titles(board)).toEqual(["No licence needed", "ITSM Professional"]);
    expect(buttonOf(board, "group", "licence")).toContain('aria-pressed="true"');
    expect(groupOf(board, "licence:")).toContain(
      "Nothing these modules need is licensed separately",
    );
    expect(groupOf(board, "licence:itsm-pro")).toContain('data-module="predictive"');
    expect(tileOf(board, "incident")).toContain('<span class="tag">Incident management</span>');
    // By process, the tile names the licence instead.
    expect(tileOf(main(onBoard()), "predictive")).toContain(
      '<span class="tag">ITSM Professional</span>',
    );
    expect(tileOf(main(onBoard()), "incident")).not.toContain('class="tag"');
  });

  it("says what a licence covers under its name", () => {
    const licences = [{ id: "itsm-pro", label: "ITSM Professional: predictive, on-call" }];
    const board = main(
      play([{ type: "group", by: "licence" }], onBoard({ ...BOARD, licences })).state,
    );
    expect(titles(board)).toEqual(["No licence needed", "ITSM Professional"]);
    expect(groupOf(board, "licence:itsm-pro")).toContain('<p class="note">predictive, on-call</p>');
  });

  it("shows a pack that names no process by licence, and says why it is not by process", () => {
    const plain = {
      ...BOARD,
      processes: [],
      modules: BOARD.modules.map((m) => ({ ...m, process: null })),
    };
    const board = main(onBoard(plain));
    expect(titles(board)).toEqual(["No licence needed", "ITSM Professional"]);
    expect(buttonOf(board, "group", "process")).toContain('aria-pressed="false" disabled>');
    expect(buttonOf(board, "group", "licence")).toContain('aria-pressed="true">');
    expect(board).toContain("does not say which process each module belongs to");
  });

  it("offers both groupings, with nothing to explain, when the pack names its processes", () => {
    const board = main(onBoard());
    expect(buttonOf(board, "group", "process")).not.toContain("disabled");
    expect(board).not.toContain("does not say which process");
  });

  it("names a module without what every label of the pack starts with", () => {
    const board = main(onBoard());
    expect(tileOf(board, "incident")).toContain(
      '<label class="name" for="module-incident">Incident</label>',
    );
    expect(tileOf(board, "foundation")).toContain('<span class="name">Foundation</span>');
    const mixed = [module("a", { label: "ITSM: a" }), module("b", { label: "Other thing" })];
    expect(tileOf(main(onBoard({ ...BOARD, modules: mixed })), "a")).toContain(">ITSM: a</label>");
  });

  it("shows each module's state, and lets only an installable one be ticked", () => {
    const board = main(onBoard());
    const installed = tileOf(board, "foundation");
    expect(installed).toContain('<span class="chip">Installed</span>');
    expect(installed).toContain('<span class="sign" aria-hidden="true">✓</span>');
    expect(installed).not.toContain("checkbox");
    expect(tileOf(board, "incident")).toContain('value="incident">');
    expect(tileOf(board, "on-call")).toContain("the install activates what it needs");
    const blocked = tileOf(board, "predictive");
    expect(blocked).toContain('<span class="chip">Blocked</span>');
    expect(blocked).toContain('<span class="sign" aria-hidden="true">·</span>');
    expect(blocked).not.toContain("checkbox");
  });

  it("opens one module's details at a time: what it needs, and the report that shows it", () => {
    expect(main(onBoard())).not.toContain('class="details"');
    const opened = play([{ type: "detail", module: "predictive" }], onBoard()).state;
    const tile = tileOf(main(opened), "predictive");
    expect(tile).toContain(' blocked open" data-module="predictive"');
    expect(tile).toContain("Module <code>predictive</code>");
    expect(tile).toContain("Waits on incident");
    expect(tile).toContain("Licence: ITSM Professional");
    expect(tile).toContain('aria-expanded="true">Hide</button>');
    const other = play([{ type: "detail", module: "on-call" }], opened).state;
    expect(tileOf(main(other), "predictive")).not.toContain('class="details"');
    expect(tileOf(main(other), "on-call")).toContain(
      "plugin <code>com.snc.on_call_rotation</code>: inactive",
    );
    const report = play([{ type: "detail", module: "foundation" }], onBoard()).state;
    expect(tileOf(main(report), "foundation")).toContain(
      "Report: <code>accelerators/installs/pdi/itsm-abc123/report.md</code>",
    );
    const needs = play([{ type: "detail", module: "incident" }], onBoard()).state;
    expect(tileOf(main(needs), "incident")).toContain("Needs foundation");
    const closed = play([{ type: "detail", module: "incident" }], needs).state;
    expect(main(closed)).not.toContain('class="details"');
  });

  it("shows only what is not installed when asked, and no group with nothing left", () => {
    const board = main(onBoard());
    expect(buttonOf(board, "show", "all")).toContain('aria-pressed="true">');
    expect(board).toContain(">All 4</button>");
    expect(board).toContain(">Not installed 3</button>");
    const left = main(play([{ type: "show", show: "left" }], onBoard()).state);
    expect(titles(left)).toEqual(["Incident management", "Other modules"]);
    expect(left).not.toContain('data-module="foundation"');
    const done = BOARD.modules.map((m) => ({ ...m, installed: true }));
    const nothing = play(
      [{ type: "show", show: "left" }],
      onBoard({ ...BOARD, modules: done }),
    ).state;
    expect(main(nothing)).toContain("Every module is installed.");
  });

  it("folds a group to its title and its counts", () => {
    const folded = main(play([{ type: "fold", group: "process:incident" }], onBoard()).state);
    const group = groupOf(folded, "process:incident");
    expect(group).toContain('aria-expanded="false"');
    expect(group).toContain("2 modules: 2 ready");
    expect(group).not.toContain('data-module="incident"');
    expect(groupOf(folded, "process:shared")).toContain('data-module="foundation"');
  });

  it("folds every group at once, then offers to unfold them", () => {
    expect(buttonOf(main(onBoard()), "fold-all", "on")).toContain(">");
    expect(main(onBoard())).toContain(">Fold all</button>");
    const folded = main(play([{ type: "fold-all", on: true }], onBoard()).state);
    expect(folded).not.toContain('class="tiles"');
    expect(folded).toContain(">Unfold all</button>");
    expect(buttonOf(folded, "fold-all", "off")).toContain(">");
  });

  it("counts one module and several in plain words", () => {
    const one = module("dex", { state: "not-entitled", installable: false, process: "incident" });
    const single = main(onBoard({ ...BOARD, modules: [...BOARD.modules, one] }));
    expect(single).toContain(
      "<strong>1</strong> needs a licensed product the instance does not have",
    );
    expect(groupOf(single, "process:incident")).toContain("2 ready, 1 needs a licensed product");
    const two = main(onBoard({ ...BOARD, modules: [...BOARD.modules, one, { ...one, id: "l1" }] }));
    expect(two).toContain("<strong>2</strong> need a licensed product the instance does not have");
    expect(groupOf(two, "process:incident")).toContain("2 ready, 2 need a licensed product");
  });

  it("offers to tick every ready module of a group, while some are not ticked", () => {
    const board = main(onBoard());
    expect(buttonOf(board, "tick-group", "process:incident")).toContain(">");
    expect(groupOf(board, "process:incident")).toContain("Tick the 2 ready");
    expect(groupOf(board, "process:shared")).not.toContain("tick-group");
    const ticked = play([{ type: "tick-group", group: "process:incident" }], onBoard()).state;
    expect(groupOf(main(ticked), "process:incident")).not.toContain("tick-group");
    expect(main(ticked)).toContain("Enable 2 modules…");
  });

  it("enables what is ticked, and offers the profiles", () => {
    expect(buttonOf(main(onBoard()), "enable")).toContain("disabled");
    const ticked = play([{ type: "tick", module: "incident", on: true }], onBoard()).state;
    expect(main(ticked)).toContain('value="incident" checked>');
    expect(buttonOf(main(ticked), "enable")).not.toContain("disabled");
    expect(main(ticked)).toContain("Enable 1 module…");
    expect(main(ticked)).toContain('data-do="profile" data-value="core"');
  });

  it("only reads an instance the console does not install on", () => {
    const board = main(onBoard({ ...BOARD, kind: "production" }, []));
    expect(board).toContain("Only a development instance can be changed. This one is production");
    expect(board).not.toContain('data-do="enable"');
    expect(board).not.toContain("checkbox");
    expect(board).not.toContain("tick-group");
  });

  it("says when the instance has not been read", () => {
    const unread = {
      ...BOARD,
      pulled: false,
      modules: [module("incident", { state: "unknown", installable: false })],
    };
    expect(main(onBoard(unread))).toContain("The instance has not been read yet");
    expect(main(onBoard(unread))).toContain('<span class="chip">Not read yet</span>');
    expect(main(onBoard(unread))).toContain(
      '<li class="unknown"><strong>1</strong> not read yet</li>',
    );
    expect(main(onBoard())).not.toContain("has not been read yet");
  });

  it("names an install that has not finished, and continues it where it can", () => {
    const board = main(onBoard({ ...BOARD, unfinished: UNFINISHED }));
    expect(board).toContain("An install has not finished");
    expect(board).toContain("It stopped at module incident: the gate blocks 1");
    expect(board).toContain("started 2026-12-13 10:00 UTC,");
    expect(board).toContain('data-do="continue"');
    const old = main(
      onBoard({ ...BOARD, unfinished: { ...UNFINISHED, continueWith: null, last: null } }),
    );
    expect(old).toContain("It has not finished.");
    expect(old).toContain("Continue it from a terminal");
    expect(old).not.toContain('data-do="continue"');
    // A start time it cannot read as an instant is shown as it is.
    expect(
      main(onBoard({ ...BOARD, unfinished: { ...UNFINISHED, startedAt: "yesterday" } })),
    ).toContain("started yesterday,");
    const cut = { step: "module incident", outcome: "done" as const, detail: "12 units" };
    expect(main(onBoard({ ...BOARD, unfinished: { ...UNFINISHED, last: cut } }))).toContain(
      "Its last step was module incident.",
    );
  });

  it("never lets a pack's text become markup", () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const board = main(
      onBoard({
        ...BOARD,
        processes: [{ id: "shared", label: hostile }],
        modules: [module("x", { label: hostile, process: "shared" })],
      }),
    );
    expect(board).not.toContain("<img");
    expect(board).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("the board and the demo modules (owner, 2026-12-20)", () => {
  it("marks a demo module on its tile", () => {
    const board = main(onBoard(DEMO_BOARD));
    expect(tileOf(board, "tour")).toContain('<span class="demo">Demo</span>');
    expect(tileOf(board, "incident")).not.toContain('class="demo"');
  });

  it("offers a profile with its demo modules apart, only where it holds some", () => {
    const board = main(onBoard(DEMO_BOARD));
    expect(buttonOf(board, "profile", "all")).not.toBe("");
    expect(buttonOf(board, "profile-demo", "all")).not.toBe("");
    expect(buttonOf(board, "profile-demo", "core")).toBe("");
    expect(board).toContain("for a demo instance of your own only");
    expect(main(onBoard())).not.toContain("profile-demo");
  });

  it("counts no demo module in what a group's tick adds", () => {
    expect(groupOf(main(onBoard(DEMO_BOARD)), "process:incident")).toContain("Tick the 2 ready");
  });

  it("says that an install that has not finished uses the demo data", () => {
    expect(main(onBoard({ ...BOARD, unfinished: UNFINISHED }))).toContain("It uses the demo data.");
    const continueWith = { pack: "itsm", instance: "pdi", demo: false, confirm: "abc123" };
    const client = { ...UNFINISHED, continueWith: { ...continueWith, data: "/clients/acme" } };
    expect(main(onBoard({ ...BOARD, unfinished: client }))).not.toContain("demo data");
  });
});
