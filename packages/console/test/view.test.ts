import { describe, expect, it } from "bun:test";
import type { Status } from "../src/api";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import {
  BOARD,
  module,
  NEEDS,
  onBoard,
  onEnable,
  PLAN,
  play,
  RAN,
  result,
  STOPPED,
} from "./support/samples";

const main = (state: State) => view(state).main;

// The markup of one table row or one element, by something it contains.
const rowOf = (markup: string, containing: string) =>
  markup.split("<tr").find((row) => row.includes(containing)) ?? "";

const buttonOf = (markup: string, action: string) =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*>`).exec(markup)?.[0] ?? "";

const UNFINISHED: NonNullable<Status["unfinished"]> = {
  planId: "abc123",
  startedAt: "2026-12-13T10:00:00.000Z",
  pack: "itsm",
  modules: ["incident"],
  done: 1,
  last: { step: "module incident", outcome: "stopped", detail: "the gate blocks 1" },
  continueWith: { pack: "itsm", instance: "pdi", demo: true, confirm: "abc123" },
};

const planned = (plan = PLAN) =>
  play(
    [
      { type: "answer", answers: { data: "demo", domain: "TOP" } },
      { type: "plan" },
      { type: "event", asked: "plan", event: result(plan, "Install plan <6c3f>") },
    ],
    onEnable(),
  ).state;

const ran = (output = RAN) =>
  play(
    [{ type: "approve" }, { type: "event", asked: "install", event: result(output, "the run") }],
    planned(),
  ).state;

describe("the page before the board", () => {
  it("says it is reading, then what the workspace lacks", () => {
    expect(main(INITIAL)).toContain("Reading the workspace");
    expect(main({ ...INITIAL, instances: [], packs: [] })).toContain("no instance yet");
    const instances = onBoard().instances;
    expect(main({ ...INITIAL, instances, packs: [] })).toContain("no accelerator");
    expect(main({ ...INITIAL, instances, packs: onBoard().packs })).toContain(
      "Choose an instance and an accelerator",
    );
  });

  it("offers the instances with their kind and the accelerators with their version", () => {
    const { head } = view(onBoard());
    expect(head).toContain('<option value="pdi" selected>pdi (development)</option>');
    expect(head).toContain('<option value="itsm" selected>itsm 0.25.0</option>');
    expect(head).toContain("snagentic 2.36.0");
    expect(head).toContain('<select id="instance" data-set="instance">');
  });

  it("locks the choice off the board and while a run is followed", () => {
    expect(view(onEnable()).head).toContain('data-set="instance" disabled');
    const running = play([{ type: "refresh" }], onBoard()).state;
    expect(view(running).head).toContain('data-set="pack" disabled');
  });

  it("shows an error's message, hint and code, and that the console has stopped", () => {
    const failed = play(
      [
        { type: "refresh" },
        {
          type: "event",
          asked: "pull",
          event: { type: "error", code: "stale", message: "m <b>", hint: "do this", exitCode: 3 },
        },
      ],
      onBoard(),
    ).state;
    expect(main(failed)).toContain('role="alert"');
    expect(main(failed)).toContain("<h2>m &lt;b&gt;</h2>");
    expect(main(failed)).toContain("<p>do this</p>");
    expect(main({ ...onBoard(), gone: true })).toContain("The console has stopped");
    expect(main({ ...onBoard(), gone: true })).not.toContain("<table");
  });
});

describe("the board", () => {
  it("shows the instance, its kind and who the console acts as", () => {
    const board = main(onBoard());
    expect(board).toContain("<h2>itsm 0.25.0 on pdi</h2>");
    expect(board).toContain('<span class="kind development">development</span>');
    expect(board).toContain("acting as <strong>admin</strong>");
    expect(board).toContain("what the install reports committed in this workspace show");
  });

  it("shows each module's state and why, and lets only an installable one be ticked", () => {
    const board = main(onBoard());
    const installed = rowOf(board, "module-foundation");
    expect(installed).toContain("Installed");
    expect(installed).toContain("accelerators/installs/pdi/itsm-abc123/report.md");
    expect(installed).toContain('value="foundation" disabled');
    const ready = rowOf(board, "module-incident");
    expect(ready).toContain('value="incident">');
    expect(ready).toContain("Needs foundation");
    const activates = rowOf(board, "module-on-call");
    expect(activates).toContain("the install activates what it needs");
    expect(activates).toContain("plugin <code>com.snc.on_call_rotation</code>: inactive");
    const blocked = rowOf(board, "module-predictive");
    expect(blocked).toContain("Blocked");
    expect(blocked).toContain("Waits on incident");
    expect(blocked).toContain("Licence: ITSM Professional");
    expect(blocked).toContain('value="predictive" disabled');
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
    expect(rowOf(board, "module-incident")).toContain("disabled");
  });

  it("says when the instance has not been read", () => {
    const unread = {
      ...BOARD,
      pulled: false,
      modules: [module("incident", { state: "unknown", installable: false })],
    };
    expect(main(onBoard(unread))).toContain("The instance has not been read yet");
    expect(main(onBoard(unread))).toContain("Not read yet");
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
    const hostile = module("x", { label: '<img src=x onerror="alert(1)">' });
    const board = main(onBoard({ ...BOARD, modules: [hostile] }));
    expect(board).not.toContain("<img");
    expect(board).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });
});

describe("enabling", () => {
  it("lists what the install covers, and what was not ticked but is needed", () => {
    const form = main(onEnable());
    expect(form).toContain("<h2>Enable 2 modules on pdi</h2>");
    expect(form).toContain("<code>foundation</code> (needed by the others)");
    expect(form).toContain("<code>incident</code></li>");
  });

  it("holds the questions while a run is followed", () => {
    const asking = onEnable({ ...NEEDS, needs: [{ kind: "sign-in" }, { kind: "data-source" }] });
    expect(main(asking)).not.toContain("<fieldset disabled>");
    const signingIn = main(play([{ type: "sign-in" }], asking).state);
    expect(signingIn.match(/<fieldset disabled>/g)).toHaveLength(2);
    expect(signingIn).not.toContain("<fieldset>");
  });

  it("asks exactly what status says the install needs", () => {
    const form = main(onEnable());
    expect(form).toContain("<legend>The client&#39;s licences</legend>");
    expect(form).toContain('data-set="licence" value="itsm-pro"> ITSM Professional');
    expect(form).toContain('data-set="data" value="demo"');
    expect(form).toContain('<option value="TOP/Acme">TOP/Acme</option>');
    expect(form).not.toContain("Sign in to");
    expect(form).not.toContain('data-set="folder"');
    const none = main(onEnable({ ...NEEDS, needs: [] }));
    expect(none).toContain("The install needs nothing more from you.");
    expect(none).not.toContain("<fieldset>");
    const signIn = main(onEnable({ ...NEEDS, needs: [{ kind: "sign-in" }] }));
    expect(signIn).toContain('data-do="sign-in">Sign in to pdi</button>');
  });

  it("asks for the folder only for the client's own data, and requires it", () => {
    const folder = play(
      [{ type: "answer", answers: { data: "folder", folder: "/a b" } }],
      onEnable(),
    );
    expect(main(folder.state)).toContain('data-set="folder" value="/a b" size="60" required>');
    expect(main(folder.state)).toContain('value="folder" checked>');
  });

  it("makes the plan only once every need is answered", () => {
    const submit = (state: State) => /<button type="submit"[^>]*>/.exec(main(state))?.[0] ?? "";
    expect(submit(onEnable())).toContain("disabled");
    const answered = play(
      [{ type: "answer", answers: { data: "folder", domain: "TOP" } }],
      onEnable(),
    ).state;
    expect(submit(answered)).not.toContain("disabled");
    expect(submit(onEnable({ ...NEEDS, needs: [{ kind: "sign-in" }] }))).toContain("disabled");
    const unknown = onEnable({ ...NEEDS, needs: [], unknown: ["nope"] });
    expect(submit(unknown)).toContain("disabled");
    expect(main(unknown)).toContain("no module named nope");
  });
});

describe("the plan and the result", () => {
  it("shows the plan in the output's own sections, and all of the text under them", () => {
    const plan = main(planned());
    expect(plan).toContain("<h2>Install plan: itsm 0.25.0 on pdi</h2>");
    expect(plan).toContain("Plan <code>6c3f87f40b359577</code>");
    expect(plan).toContain("<h3>Modules (1)</h3>");
    expect(plan).toContain("<code>com.snc.incident.mim</code> for incident");
    expect(plan).toContain("<code>sn_dex</code> 5.3.2 with its demo data for incident");
    expect(plan).toContain("<code>sn_ex_sp</code> 44.2.3 to 44.4.4 for incident");
    expect(plan).toContain("<code>predictive</code>: needs the licence ITSM Professional");
    expect(plan).toContain("<code>incident.problem_id</code> (ships with com.snc.problem)");
    expect(plan).toContain("incident: the related problem is not shown");
    expect(plan).toContain(
      "<strong>ITSM: train the model</strong> for incident<br>Trains it once.",
    );
    expect(plan).toContain("2 update sets of this pack are still in progress");
    expect(plan).toContain("<pre>Install plan &lt;6c3f&gt;</pre>");
    expect(plan).toContain("Approving runs exactly this plan. It changes pdi.");
    expect(buttonOf(plan, "approve")).not.toContain("disabled");
  });

  it("does not offer to approve a plan that is blocked", () => {
    const field = {
      field: "incident.problem_id",
      from: null,
      blocking: true,
      modules: [{ module: "incident", effect: null }],
    };
    const plan = main(
      planned({
        ...PLAN,
        problems: ["incident needs incident.problem_id"],
        missingFields: [field],
      }),
    );
    expect(plan).toContain("<h3>Blocked (1)</h3>");
    expect(plan).toContain("<strong>blocks the install</strong>");
    expect(buttonOf(plan, "approve")).toContain("disabled");
    expect(buttonOf(plan, "plan")).not.toContain("disabled");
  });

  it("leaves out the sections a plan has nothing for", () => {
    const bare = main(
      planned({
        ...PLAN,
        activates: [],
        installs: [],
        upgrades: [],
        demoOnly: [],
        skipped: [],
        missingFields: [],
        notes: [],
        setup: [],
        settings: [],
      }),
    );
    expect(bare).toContain("<h3>Modules (1)</h3>");
    expect(bare.match(/<h3>/g)).toHaveLength(1);
  });

  it("shows a finished install: its steps, its report, and what is left to do by hand", () => {
    const done = main(ran());
    expect(done).toContain("<h2>Installed 1 module on pdi</h2>");
    expect(done).toContain("<td>module incident</td>");
    expect(done).toContain('<td class="seconds">42 s</td>');
    expect(done).toContain("Report: <code>accelerators/installs/pdi/itsm-abc123/report.md</code>");
    expect(done).toContain("After the install, run once on the instance");
    expect(done).not.toContain('data-do="continue"');
    expect(done).toContain("<pre>the run</pre>");
  });

  it("shows where an install stopped and why, and offers to continue it", () => {
    const stopped = main(ran(STOPPED));
    expect(stopped).toContain("<h2>The install stopped at module incident</h2>");
    expect(stopped).toContain("the gate blocks 1");
    expect(stopped).toContain('data-do="continue"');
    expect(stopped).not.toContain("After the install, run once");
  });
});

describe("a run being followed", () => {
  it("shows what runs, its steps as they end, and a way to stop it", () => {
    const { side } = view(
      play(
        [
          { type: "approve" },
          {
            type: "event",
            asked: "install",
            event: { type: "progress", message: "installing itsm" },
          },
          {
            type: "event",
            asked: "install",
            event: { type: "progress", message: "module incident", depth: 1 },
          },
          {
            type: "event",
            asked: "install",
            event: {
              type: "progress",
              message: "module incident (9 s)",
              depth: 1,
              outcome: "done",
            },
          },
          {
            type: "event",
            asked: "install",
            event: { type: "progress", message: "reading", completed: 2, total: 5, depth: 9 },
          },
          {
            type: "event",
            asked: "install",
            event: { type: "progress", message: "counting", completed: 2 },
          },
        ],
        planned(),
      ).state,
    );
    expect(side).toContain("<h2>Installing…</h2>");
    expect(side).toContain(
      '<li class="depth-0 running"><span class="mark">…</span> installing itsm</li>',
    );
    expect(side).toContain(
      '<li class="depth-1 done"><span class="mark">✓</span> module incident (9 s)</li>',
    );
    expect(side).toContain(
      '<li class="depth-3 running"><span class="mark">…</span> reading (2/5)</li>',
    );
    expect(side).toContain("counting (2)</li>");
    expect(side).toContain('<button data-do="stop">Stop</button>');
    expect(view(onBoard()).side).toBe("");
  });

  it("asks for a secret on the page of the run that wants it, and says where it goes", () => {
    const asked = play(
      [
        { type: "sign-in" },
        {
          type: "event",
          asked: "signIn",
          event: { type: "secret", prompt: "password for admin@dev1: " },
        },
      ],
      onBoard(),
    ).state;
    const { side } = view(asked);
    expect(side).toContain("<h2>Signing in…</h2>");
    expect(side).toContain('<label for="secret">password for admin@dev1: </label>');
    expect(side).toContain('type="password" autocomplete="off" required autofocus>');
    expect(side).toContain("The page does not keep it.");
    const stopping = play([{ type: "stop" }], asked).state;
    expect(view(stopping).side).toContain('<button data-do="stop" disabled>Stopping…</button>');
  });

  it("disables the board's buttons while a run is followed", () => {
    const running = play(
      [{ type: "tick", module: "incident", on: true }, { type: "refresh" }],
      onBoard(),
    );
    expect(buttonOf(main(running.state), "enable")).toContain("disabled");
    expect(buttonOf(main(running.state), "refresh")).toContain("disabled");
    expect(rowOf(main(running.state), "module-incident")).toContain("disabled");
  });
});
