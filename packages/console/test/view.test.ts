import { describe, expect, it } from "bun:test";
import { clicked } from "../src/dom-actions";
import { INITIAL, type State } from "../src/state";
import { tint, view } from "../src/view";
import { BOARD, onBoard, onPlan, play, result } from "./support/samples";

const main = (state: State) => view(state).main;
const buttonOf = (markup: string, action: string) =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*>`).exec(markup)?.[0] ?? "";

describe("the page before the board", () => {
  it("says it is reading, then what the workspace lacks", () => {
    expect(main(INITIAL)).toContain("Reading the workspace");
    expect(main({ ...INITIAL, instances: [], packs: [] })).toContain("no instance yet");
    const instances = onBoard().instances;
    expect(main({ ...INITIAL, instances, packs: [] })).toContain("no accelerator");
    const packs = onBoard().packs;
    expect(main({ ...INITIAL, instances, packs })).toContain("Choose an instance, at the side");
  });

  it("shows the accelerators to choose from, each with what it provides", () => {
    const named = (id: string, summary: string | null) => ({
      id,
      version: "1.0.0",
      summary,
      modules: [],
      processes: [],
      workshop: false,
    });
    const { instances, instance } = onBoard();
    const state = {
      ...INITIAL,
      instances,
      instance,
      packs: [named("itsm", "Incident, problem and <change>."), named("ai", null)],
    };
    const markup = main(state);
    expect(markup).toContain("<h1>Choose an accelerator</h1>");
    expect(markup).toContain("Incident, problem and &lt;change&gt;.");
    expect(buttonOf(markup, "open-pack")).toContain('data-value="itsm"');
    const opened = clicked("open-pack", "ai");
    expect(opened).toEqual({ type: "choose", pack: "ai" });
    expect(play([opened ?? { type: "clear" }], state).last).toMatchObject({
      asked: "board",
      input: { pack: "ai" },
    });
  });

  // Known by its code and never by its words: what a person meets first is said plainly.
  it("says a failure it knows in plain words with what solves it, and keeps the rest folded", () => {
    const failing = (code: string) =>
      main({
        ...onBoard(),
        failure: { type: "error", code, message: "no secret", hint: "set X_PASSWORD", exitCode: 3 },
      });
    const signIn = failing("credentials-missing");
    expect(signIn).toContain("<h2>You are not signed in to this instance</h2>");
    expect(signIn).toContain('class="primary" data-do="sign-in"');
    expect(signIn).toMatch(/<details class="reason">.*set X_PASSWORD.*credentials-missing/s);
    expect(failing("nothing-pulled")).toContain('class="primary" data-do="refresh"');
    expect(failing("instance-hibernating")).toContain("The instance is asleep");
    expect(failing("constructor")).toContain("<h2>no secret</h2>");
  });

  it("names an accelerator that is not valid, and still shows the others", () => {
    const invalid = [{ id: "outcomes", problems: ["module a: process <b> is not named"] }];
    const markup = main({ ...onBoard(), invalid });
    expect(markup).toContain("<h2>The accelerator outcomes cannot be shown</h2>");
    expect(markup).toContain("<li>module a: process &lt;b&gt; is not named</li>");
    expect(markup).toContain("The other accelerators are not affected");
    expect(markup).toContain('<section class="board">');
    expect(main(onBoard())).not.toContain("cannot be shown");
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

describe("what stands around the page (ADR-0077)", () => {
  const two = (state: State): State => ({
    ...state,
    instances: [
      ...(state.instances ?? []),
      {
        name: "prod",
        url: "https://prod.service-now.com",
        kind: "production",
        username: "reader",
        usernameSource: "instance.yaml",
      },
    ],
  });

  it("shows the instance in use, its kind and whom the console acts as", () => {
    const { nav, head } = view(onBoard());
    expect(nav).toContain('class="icard development"');
    expect(nav).toContain("<strong>pdi</strong>");
    expect(nav).toContain("dev1.service-now.com");
    expect(head).toContain('<span class="kpill development">Development</span>');
    expect(head).toContain("acting as <strong>admin</strong>");
    expect(nav).toContain("2.36.0");
  });

  it("tints the page with the kind of the instance in use, and says a read-only one", () => {
    expect(tint(onBoard())).toBe("development");
    const production = onBoard({ ...BOARD, kind: "production" }, []);
    expect(tint(production)).toBe("production");
    expect(view(production).head).toContain("Production, read only");
    expect(tint(INITIAL)).toBe("none");
    expect(tint({ ...onBoard(), screen: { kind: "home" } })).toBe("none");
  });

  it("asks which instance only where there are several, and locks it while a run is followed", () => {
    expect(view(onBoard()).nav).not.toContain('data-set="instance"');
    const several = two(onBoard());
    expect(view(several).nav).toContain('<option value="pdi" selected>pdi (development)</option>');
    expect(view(several).nav).toContain('<option value="prod">prod (production)</option>');
    const running = play([{ type: "refresh" }], several).state;
    expect(view(running).nav).toContain('data-set="instance" disabled');
    expect(buttonOf(view(running).nav, "all-instances")).toContain("disabled");
  });

  it("marks where the person is", () => {
    const here = (state: State, action: string) =>
      buttonOf(view(state).nav, action).includes('aria-current="page"');
    expect(here(onBoard(), "board")).toBe(true);
    expect(here(onBoard(), "all-instances")).toBe(false);
    expect(here({ ...onBoard(), screen: { kind: "home" } }, "all-instances")).toBe(true);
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
  });
});

describe("a run being followed", () => {
  it("shows what runs, its steps as they end, and a way to stop it", () => {
    const line = (message: string, more: object = {}) =>
      ({ type: "event", asked: "pull", event: { type: "progress", message, ...more } }) as const;
    const { side } = view(
      play(
        [
          { type: "refresh" },
          line("reading pdi"),
          line("tables (9 s)", { depth: 1, outcome: "done" }),
          line("records", { completed: 2, total: 5, depth: 9 }),
          line("counting", { completed: 2 }),
        ],
        onBoard(),
      ).state,
    );
    expect(side).toContain("Reading the instance…</h3>");
    expect(side).toContain(
      '<li class="depth-0 running"><span class="mark">…</span> reading pdi</li>',
    );
    expect(side).toContain(
      '<li class="depth-1 done"><span class="mark">✓</span> tables (9 s)</li>',
    );
    expect(side).toContain('<span class="mark">…</span> records (2/5)</li>');
    expect(side).toContain('class="depth-3 running"');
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
    expect(side).toContain("Signing in…</h3>");
    expect(side).toContain('<label for="secret">password for admin@dev1: </label>');
    expect(side).toContain('type="password" autocomplete="off" required autofocus>');
    expect(side).toContain("The page does not keep it.");
    const stopping = play([{ type: "stop" }], asked).state;
    expect(view(stopping).side).toContain('<button data-do="stop" disabled>Stopping…</button>');
  });

  it("follows an install in its panel, and under the page once the panel is closed", () => {
    const installing = play([{ type: "approve" }], onPlan()).state;
    expect(view(installing).side).toBe("");
    expect(view(installing).panel).toContain("Installing…</h3>");
    const closed = play([{ type: "close-panel" }], installing).state;
    expect(view(closed).panel).toBe("");
    expect(view(closed).side).toContain("Installing…</h3>");
    expect(buttonOf(view(closed).side, "show-run")).not.toBe("");
  });

  it("disables what would ask the console while a run is followed, and not the arranging", () => {
    const running = main(play([{ type: "refresh" }], onBoard()).state);
    expect(buttonOf(running, "refresh")).toContain("disabled");
    expect(buttonOf(running, "about")).toContain("disabled");
    expect(buttonOf(running, "group")).not.toContain("disabled");
    expect(buttonOf(running, "fold")).not.toContain("disabled");
  });
});
