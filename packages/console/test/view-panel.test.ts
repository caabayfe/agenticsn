import { describe, expect, it } from "bun:test";
import type { Plan } from "../src/api";
import type { State } from "../src/state";
import { view } from "../src/view";
import { notInstalled } from "../src/view-panel-plan";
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
} from "./support/samples";

const panel = (state: State) => view(state).panel;
const buttonOf = (markup: string, action: string) =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*>`).exec(markup)?.[0] ?? "";
const submit = (markup: string) => buttonOf(markup, "pick-done");
const ran = (output = RAN) =>
  play(
    [
      { type: "approve" },
      { type: "event", asked: "install", event: result(output, "the run") },
      { type: "event", asked: "board", event: result(BOARD) },
    ],
    onPlan(),
  ).state;

describe("the install panel (ADR-0077): what it asks", () => {
  it("is a dialog named after the module, over a page that stays as it was", () => {
    expect(view(onBoard()).panel).toBe("");
    const markup = panel(onNeeds());
    expect(markup).toContain('role="dialog" aria-modal="true" aria-labelledby="panel-title"');
    expect(markup).toContain('<h2 id="panel-title" tabindex="-1">Incident</h2>');
    expect(markup).toContain("Install on pdi");
    expect(view(onNeeds()).main).toContain('<section class="board">');
  });

  it("shows the plan's first page before anything else of the plan", () => {
    const markup = panel(onPlan());
    expect(markup).toContain("<h3>Incident, itsm 0.25.0 on pdi (development)</h3>");
    expect(markup).toContain("<b>We change</b> nothing of ServiceNow&#39;s");
    expect(markup).toContain("<li>the rule &quot;Copy the &lt;location&gt;&quot;</li>");
    expect(markup).toContain(
      'name your mail gateway <button type="button" class="link" data-do="how" data-value="incident"',
    );
    expect(markup.indexOf('class="page"')).toBeLessThan(markup.indexOf("Before it installs"));
  });

  it("lists what the install covers: chosen, needed, and what is already there", () => {
    const status = { ...NEEDS, selected: ["foundation", "on-call", "incident"] };
    const markup = panel(onNeeds(status));
    expect(markup).toContain("What it installs (2)");
    expect(markup).toContain("You chose it");
    expect(markup).toContain("Needed by");
    expect(markup).toContain("Already there, and brought up to this version with it: Foundation.");
    expect(buttonOf(markup, "how")).not.toBe("");
  });

  it("asks exactly what status says the install needs", () => {
    const form = panel(onNeeds());
    expect(form).toContain("<legend>The client&#39;s licences</legend>");
    expect(form).toContain("ITSM Professional");
    expect(form).toContain("<legend>Data</legend>");
    expect(form).toContain('<option value="TOP/Acme">TOP/Acme</option>');
    expect(form).not.toContain("<legend>Sign in</legend>");
    const signIn = panel(onNeeds({ ...NEEDS, needs: [{ kind: "sign-in" }] }));
    expect(signIn).toContain("This computer holds no password for pdi.");
    expect(submit(signIn)).toContain("disabled");
  });

  it("asks for the licences until one is ticked, or the client has none", () => {
    const status = { ...NEEDS, needs: NEEDS.needs.slice(0, 1) };
    expect(submit(panel(onNeeds(status)))).toContain("disabled");
    const none = play([{ type: "answer", answers: { noLicences: true } }], onNeeds(status)).state;
    expect(panel(none)).toMatch(/id="no-licences" data-set="no-licences" checked/);
    expect(submit(panel(none))).not.toContain("disabled");
    expect(buttonOf(panel(none), "all-licences")).toBe("");
    const [need] = status.needs;
    const two = [...(need?.licences ?? []), { id: "itsm-prime", label: "ITSM Prime" }];
    const more = panel(onNeeds({ ...status, needs: [{ kind: "licences", licences: two }] }));
    expect(buttonOf(more, "all-licences")).not.toBe("");
  });

  it("asks before it lists what the install covers, which can be long (ADR-0078)", () => {
    const form = panel(onNeeds());
    expect(form.indexOf("<legend>Data</legend>")).toBeLessThan(form.indexOf("What it installs"));
  });

  it("asks for the folder only for the client's own data, and requires it", () => {
    expect(panel(onNeeds())).not.toContain('data-set="folder"');
    const folder = play([{ type: "answer", answers: { data: "folder" } }], onNeeds()).state;
    expect(panel(folder)).toMatch(/id="folder" data-set="folder" value="" size="60" required>/);
  });

  it("checks the install only once every need is answered", () => {
    expect(submit(panel(onNeeds()))).toContain("disabled");
    const answers = {
      noLicences: true,
      data: "demo",
      notClient: true,
      domain: "TOP",
    } as const;
    const answered = play([{ type: "answer", answers }], onNeeds()).state;
    expect(submit(panel(answered))).not.toContain("disabled");
  });

  it("shows a password's field in the panel while it signs in", () => {
    const asked = play(
      [
        { type: "sign-in" },
        { type: "event", asked: "signIn", event: { type: "secret", prompt: "password: " } },
      ],
      onNeeds({ ...NEEDS, needs: [{ kind: "sign-in" }] }),
    ).state;
    expect(panel(asked)).toContain('type="password"');
    expect(view(asked).side).toBe("");
  });
});

describe("the install panel: the demo data is a decision, never a default (owner, 2026-12-20)", () => {
  it("lists the client's own data first, chooses neither, and says who the demo data is for", () => {
    const form = panel(onNeeds());
    expect(form.indexOf('value="folder"')).toBeLessThan(form.indexOf('value="demo"'));
    expect(form).not.toContain('value="folder" checked');
    expect(form).not.toContain('value="demo" checked');
    expect(form).toContain("Only for a demo instance of your own, never for a client's instance.");
    expect(form).not.toContain('id="not-client"');
  });

  it("says what the demo data brings once it is chosen, and waits for whose instance it is", () => {
    const chosen = play([{ type: "answer", answers: { data: "demo" } }], onNeeds(DEMO_NEEDS)).state;
    const form = panel(chosen);
    expect(form).toContain("fictional people, records and history into pdi");
    expect(form).toContain("Demo modules: <code>tour</code>");
    expect(form).toContain(
      "ServiceNow applications installed with their own demo data: <code>sn_dex</code>",
    );
    expect(form).toContain(
      'id="not-client" data-set="not-client" required> pdi is not a client\'s instance',
    );
    expect(submit(form)).toContain("disabled");
    const said = panel(play([{ type: "answer", answers: { notClient: true } }], chosen).state);
    expect(submit(said)).not.toContain("disabled");
  });

  it("names only what the demo data brings for this selection", () => {
    const form = panel(play([{ type: "answer", answers: { data: "demo" } }], onNeeds()).state);
    expect(form).toContain('id="not-client"');
    expect(form).not.toContain("Demo modules:");
    expect(form).not.toContain("ServiceNow applications installed");
    expect(form.replace(/\s+/g, "")).not.toContain("<ul></ul>");
  });

  it("says which demo modules stop an install with the client's own data", () => {
    const answers = { data: "folder", folder: "/clients/acme" } as const;
    const form = panel(play([{ type: "answer", answers }], onNeeds(DEMO_NEEDS)).state);
    expect(form).toContain(
      "Demo modules are installed only with the demo data: <code>tour</code>.",
    );
    expect(submit(form)).toContain("disabled");
  });

  it("says it again where the install is confirmed", () => {
    const demo = panel(onPlan({ ...PLAN, dataSource: "demo" }));
    expect(demo).toContain("This plan puts demo data into pdi");
    expect(demo).toContain("never for a client's instance");
    expect(panel(onPlan())).not.toContain("puts demo data");
  });
});

describe("the install panel: what was chosen and is left out (ADR-0078)", () => {
  const skipped = [
    { id: "incident", reason: "needs a licence" },
    { id: "on-call", reason: "needs a licence" },
  ];

  it("says so first, with each reason once", () => {
    const plan = { ...PLAN, modules: ["foundation"], skipped };
    const markup = panel(onPlan(plan));
    expect(markup).toContain("The module you chose will not be installed");
    expect(markup.indexOf("will not be installed")).toBeLessThan(
      markup.indexOf("What it installs"),
    );
    const several = notInstalled(plan, ["incident", "on-call"]).html;
    expect(several).toContain("None of the 2 modules you chose will be installed");
    expect(several).toContain("<code>incident</code>, <code>on-call</code>: needs a licence");
    const some = notInstalled({ ...plan, modules: ["incident"] }, ["incident", "on-call"]);
    expect(some.html).toContain("1 of the 2 modules you chose will not be installed");
  });

  it("says nothing when all of it is installed", () => {
    expect(panel(onPlan())).not.toContain("you chose will not");
  });
});

describe("the install panel: what it confirms", () => {
  it("shows in the open what cannot be undone, what goes and what is left out", () => {
    const markup = panel(onPlan());
    const open = markup.slice(0, markup.indexOf("<details>"));
    expect(open).toContain("<b>Can&#39;t be undone:</b> the 2 ServiceNow apps we switch on");
    expect(open).toContain("<b>We delete</b> 1 of ours");
    expect(open).toContain("<code>predictive</code>: needs the licence ITSM Professional");
    expect(open).toContain("<code>incident-demo</code>: a demo module");
  });

  it("folds the rest under its count, with all the text the command prints", () => {
    const markup = panel(onPlan());
    expect(markup).toContain(
      "Plugins, store applications, settings, warnings and missing fields (6)",
    );
    expect(markup).toContain("Activates <code>com.snc.incident.mim</code>");
    expect(markup).toContain(
      "Installs <code>sn_dex</code> 5.3.2 from the store with its demo data",
    );
    expect(markup).toContain("<code>sn_ex_sp</code> 44.2.3 to 45.0.1, a major version");
    expect(markup).toContain("<code>incident.problem_id</code>");
    expect(markup).toContain("2 update sets of this pack are still in progress");
    expect(markup).toContain("<code>glide.ui.incident.x</code>");
    expect(markup).toContain("<pre>Install plan &lt;6c3f&gt;</pre>");
    expect(markup).toContain("<code>6c3f87f40b359577</code>");
  });

  it("has one button that writes, named after the instance, and only when nothing blocks", () => {
    const markup = panel(onPlan());
    expect(markup).toContain('data-do="approve">Install on pdi</button>');
    expect(markup.match(/class="write/g)).toHaveLength(1);
    const blocked = panel(onPlan({ ...PLAN, problems: ["incident: a field <x> is missing"] }));
    expect(blocked).toContain("incident: a field &lt;x&gt; is missing");
    expect(blocked).not.toContain("Nothing is in the way");
    expect(buttonOf(blocked, "approve")).toContain("disabled");
    expect(buttonOf(blocked, "plan")).not.toContain("disabled");
  });

  it("says a check that failed in the panel, and offers to check again", () => {
    const failed = play(
      [
        { type: "plan" },
        {
          type: "event",
          asked: "plan",
          event: {
            type: "error",
            code: "http",
            message: "no answer",
            hint: "wake it",
            exitCode: 3,
          },
        },
      ],
      onPlan(),
    ).state;
    expect(panel(failed)).toContain("<h2>no answer</h2>");
    expect(view(failed).main).not.toContain("no answer");
    expect(buttonOf(panel(failed), "plan")).not.toContain("disabled");
  });
});

describe("the install panel: what it came to", () => {
  it("shows a finished install: its steps, its report, and what is left to do by hand", () => {
    const markup = panel(ran());
    expect(markup).toContain("Installed 1 module");
    expect(markup).toContain("12 units delivered");
    expect(markup).toContain(`Report: <code>${RAN.reportPath}</code>`);
    expect(markup).toContain("ITSM: train the model");
    expect(markup).toContain("See it work");
    expect(buttonOf(markup, "continue")).toBe("");
  });

  it("asks once, at the end, about the modules set aside for a record someone changed", () => {
    const reason = "someone changed the business rule Close on the instance";
    const step = { step: "set aside module incident", outcome: "skipped", detail: reason } as const;
    const aside: Plan = {
      ...RAN,
      modules: ["foundation"],
      skipped: [{ id: "incident", reason }],
      steps: [
        { step: "module foundation", outcome: "done", detail: "", seconds: 1 },
        { ...step, seconds: 0 },
      ],
    };
    const markup = panel(ran(aside));
    expect(markup).toContain("For you to decide (1)");
    expect(markup.split(reason)).toHaveLength(3);
    expect(markup).not.toContain("will not be installed");
    expect(markup).toContain("Installed 1 module");
  });

  it("shows where an install stopped and why, and offers to continue it", () => {
    const markup = panel(ran(STOPPED));
    expect(markup).toContain("The install stopped at module incident");
    expect(markup).toContain("the gate blocks 1");
    expect(buttonOf(markup, "continue")).not.toContain("disabled");
    expect(markup).not.toContain("train the model</strong>");
  });

  it("shows how a module works beside its install", () => {
    const sheet = {
      pack: "itsm",
      version: "1",
      module: "incident",
      label: "ITSM: incident",
      summary: null,
      markdown: "",
      blocks: [],
      sections: [],
    };
    const open = play(
      [
        { type: "how", module: "incident" },
        { type: "event", asked: "how", event: result(sheet) },
      ],
      onPlan(),
    ).state;
    expect(panel(open)).toContain('class="drawer wide"');
    expect(panel(open)).toContain("Its sheet does not say how it works.");
    expect(panel(open)).toContain('data-do="approve"');
  });
});
