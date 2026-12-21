import { describe, expect, it } from "bun:test";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import {
  DEMO_NEEDS,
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

// The markup of one module's tile.
const tileOf = (markup: string, id: string) =>
  markup.split('<li class="tile').find((tile) => tile.includes(`data-module="${id}"`)) ?? "";

const buttonOf = (markup: string, action: string) =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*>`).exec(markup)?.[0] ?? "";

const planned = (plan = PLAN) =>
  play(
    [
      { type: "answer", answers: { data: "demo", notClient: true, domain: "TOP" } },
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

  it("names an accelerator that is not valid, and still shows the others", () => {
    const invalid = [{ id: "outcomes", problems: ["module a: process <b> is not named"] }];
    const markup = main({ ...onBoard(), invalid });
    expect(markup).toContain("<h2>The accelerator outcomes cannot be shown</h2>");
    expect(markup).toContain("<li>module a: process &lt;b&gt; is not named</li>");
    expect(markup).toContain("The other accelerators are not affected");
    expect(markup).toContain('<section class="board">');
    expect(main(onBoard())).not.toContain("cannot be shown");
    // An install that is being prepared is not the place for it.
    expect(main({ ...onEnable(), invalid })).not.toContain("cannot be shown");
  });

  it("does not say the workspace has no accelerator when its only one is not valid", () => {
    const invalid = [{ id: "outcomes", problems: ["version: x"] }];
    const markup = main({ ...INITIAL, instances: onBoard().instances, packs: [], invalid });
    expect(markup).toContain("The accelerator outcomes cannot be shown");
    expect(markup).not.toContain("no accelerator");
    expect(markup).not.toContain("The other accelerators");
  });

  it("stops saying it is reading when the workspace could not be read", () => {
    const error = { type: "error", code: "invalid-pack", message: "m", hint: "h", exitCode: 2 };
    const failed = play([{ type: "event", asked: "packs", event: { ...error, type: "error" } }]);
    expect(main(failed.state)).not.toContain("Reading the workspace");
    expect(main(failed.state)).toContain("Reload this page to try again");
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

describe("enabling", () => {
  it("lists what the install covers, and what was not ticked but is needed", () => {
    const form = main(onEnable());
    expect(form).toContain("<h2>Enable 2 modules on pdi</h2>");
    expect(form).toContain("<code>foundation</code> (needed by the others)");
    expect(form).toContain("<code>incident</code></li>");
  });

  it("says what each module it will install provides", () => {
    const modules = NEEDS.modules.map((m) =>
      m.id === "foundation" ? { ...m, summary: "Companies, locations and groups." } : m,
    );
    const markup = main(onEnable({ ...NEEDS, modules }));
    expect(markup).toContain('<span class="summary">Companies, locations and groups.</span>');
    expect(markup.split('class="summary"').length).toBe(2);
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

describe("a sheet", () => {
  it("takes the page while it is open, and names the run that opens it", () => {
    const asked = play([{ type: "about", module: "incident" }], onBoard());
    expect(view(asked.state).side).toContain("Opening the sheet");
    const sheet = {
      pack: "itsm",
      version: "0.25.0",
      module: "incident",
      label: "ITSM: incident",
      summary: null,
      markdown: "",
      blocks: [],
      sections: [],
    };
    const open = play([{ type: "event", asked: "sheet", event: result(sheet) }], asked.state);
    expect(main(open.state)).toContain('<article class="sheet">');
    expect(main(open.state)).not.toContain('<section class="board">');
    expect(view(open.state).head).toContain('data-set="pack" disabled');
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
    expect(tileOf(main(running.state), "incident")).toContain('value="incident" checked disabled>');
    // Arranging the board asks the console nothing, so it stays possible.
    expect(buttonOf(main(running.state), "group")).not.toContain("disabled");
  });
});

describe("the demo data is a decision, never a default (owner, 2026-12-20)", () => {
  const submit = (markup: string) => /<button type="submit"[^>]*>/.exec(markup)?.[0] ?? "";
  const answered = (answers: Parameters<typeof play>[0], needs = NEEDS) =>
    play(answers, onEnable(needs)).state;

  it("lists the client's own data first, chooses neither, and says who the demo data is for", () => {
    const form = main(onEnable());
    expect(form.indexOf('value="folder"')).toBeLessThan(form.indexOf('value="demo"'));
    expect(form).not.toContain('value="folder" checked');
    expect(form).not.toContain('value="demo" checked');
    expect(form).toContain("Only for a demo instance of your own, never for a client's instance.");
    expect(form).not.toContain('id="not-client"');
  });

  it("says what the demo data brings once it is chosen, and waits for whose instance it is", () => {
    const chosen = answered([{ type: "answer", answers: { data: "demo" } }], DEMO_NEEDS);
    const form = main(chosen);
    expect(form).toContain("fictional people, records and history into pdi");
    expect(form).toContain("Demo modules: <code>tour</code>");
    expect(form).toContain(
      "ServiceNow applications installed with their own demo data: <code>sn_dex</code>",
    );
    expect(form).toContain(
      'id="not-client" data-set="not-client" required> pdi is not a client\'s instance',
    );
    expect(submit(form)).toContain("disabled");
    const said = main(play([{ type: "answer", answers: { notClient: true } }], chosen).state);
    expect(said).toContain('data-set="not-client" required checked>');
    expect(submit(said)).not.toContain("disabled");
  });

  it("names only what the demo data brings for this selection", () => {
    const form = main(answered([{ type: "answer", answers: { data: "demo" } }]));
    expect(form).toContain('id="not-client"');
    expect(form).not.toContain("Demo modules:");
    expect(form).not.toContain("ServiceNow applications installed");
    expect(form.replace(/\s+/g, "")).not.toContain("<ul></ul>");
  });

  it("says which demo modules stop an install with the client's own data", () => {
    const folder = {
      type: "answer",
      answers: { data: "folder", folder: "/clients/acme" },
    } as const;
    const form = main(answered([folder], DEMO_NEEDS));
    expect(form).toContain(
      "Demo modules are installed only with the demo data: <code>tour</code>.",
    );
    expect(submit(form)).toContain("disabled");
    const plain = main(answered([folder, { type: "answer", answers: { domain: "TOP" } }]));
    expect(plain).not.toContain("Demo modules are installed only");
    expect(submit(plain)).not.toContain("disabled");
  });

  it("says at the top of a plan that it puts demo data into the instance", () => {
    const demo = main(planned({ ...PLAN, dataSource: "demo" }));
    expect(demo).toContain("This plan puts demo data into pdi");
    expect(demo).toContain("never for a client's instance");
    expect(main(planned())).not.toContain("puts demo data");
  });
});
