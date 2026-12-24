import { describe, expect, it } from "bun:test";
import type { Status } from "../src/api";
import type { State } from "../src/state";
import { view } from "../src/view";
import { BOARD, DEMO_BOARD, module, onBoard, onPlan, play } from "./support/samples";

const main = (state: State) => view(state).main;

// The markup of one module's line, and of one group.
const lineOf = (markup: string, id: string) =>
  markup.split('<li class="cap').find((line) => line.includes(`data-module="${id}"`)) ?? "";
const groupOf = (markup: string, key: string) =>
  markup.split('<section class="group').find((g) => g.includes(`id="fold-${key}"`)) ?? "";
const titles = (markup: string) =>
  [...markup.matchAll(/class="gt">([^<]*)</g)].map((found) => found[1]);
const buttonOf = (markup: string, action: string, value = "") =>
  new RegExp(
    `<button[^>]*data-do="${action}"${value === "" ? "" : ` data-value="${value}"`}[^>]*>`,
  ).exec(markup)?.[0] ?? "";

// The page with every group open, as most of what follows reads the modules' lines.
const opened = (board: Status = BOARD, installOn: readonly string[] = ["pdi"]) =>
  play([{ type: "unfold-all", on: true }], onBoard(board, installOn)).state;
const byLicence = (board: Status = BOARD) =>
  play(
    [
      { type: "group", by: "licence" },
      { type: "unfold-all", on: true },
    ],
    onBoard(board),
  ).state;

const UNFINISHED: NonNullable<Status["unfinished"]> = {
  planId: "abc123",
  startedAt: "2026-12-13T10:00:00.000Z",
  pack: "itsm",
  modules: ["incident"],
  done: 1,
  last: { step: "module incident", outcome: "stopped", detail: "the gate blocks 1" },
  says: "This step did not finish.",
  continueWith: { pack: "itsm", instance: "pdi", demo: true, confirm: "abc123" },
};

describe("the Modules page (ADR-0077)", () => {
  it("opens as one line for each process, in the pack's order, with what each holds", () => {
    const markup = main(onBoard());
    expect(titles(markup)).toEqual(["Shared foundations", "Incident management", "Other modules"]);
    expect(markup).not.toContain('<li class="cap');
    const shared = groupOf(markup, "process:shared");
    expect(shared).toContain('aria-expanded="false"');
    expect(shared).toContain("1 of 1 installed");
    expect(shared).toContain("All installed");
    expect(groupOf(markup, "process:incident")).toContain("<b>2</b> can be installed");
    expect(groupOf(markup, "process:")).toContain("1 not ready");
  });

  it("says where the instance stands with the whole accelerator", () => {
    const markup = main(onBoard());
    expect(markup).toContain("<strong>1</strong> of 4 modules installed on pdi");
    expect(markup).toContain('<li class="can"><b>2</b> can be installed</li>');
    expect(markup).toContain("<b>1</b> blocked");
    expect(markup).not.toContain("not read yet</li>");
  });

  it("gives a module that can be installed one button, and says where any other stands", () => {
    const markup = main(opened());
    expect(lineOf(markup, "incident")).toContain(
      'data-do="install" data-value="incident">Install<',
    );
    expect(lineOf(markup, "on-call")).toContain('data-do="install"');
    expect(lineOf(markup, "foundation")).toContain("Installed</span>");
    expect(lineOf(markup, "predictive")).toContain("Blocked</span>");
    expect(lineOf(markup, "predictive")).not.toContain('data-do="install"');
    const licensed = module("predictive", {
      state: "not-entitled",
      installable: false,
      licenceGroup: "itsm-pro",
    });
    const licences = [{ id: "itsm-pro", label: "ITSM Professional: predictive, on-call" }];
    const needing = main(opened({ ...BOARD, licences, modules: [licensed] }));
    expect(lineOf(needing, "predictive")).toContain("Needs ITSM Professional</span>");
  });

  it("says what each module provides, or that nothing says it yet, and opens its page", () => {
    const modules = [module("sla", { summary: "Targets <b>." }), module("other")];
    const markup = main(opened({ ...BOARD, modules }));
    expect(lineOf(markup, "sla")).toContain("Targets &lt;b&gt;.");
    expect(lineOf(markup, "other")).toContain("No description yet");
    expect(buttonOf(lineOf(markup, "sla"), "about", "sla")).not.toBe("");
  });

  it("installs a whole process with one button, where several of it can be", () => {
    const markup = main(opened());
    expect(groupOf(markup, "process:incident")).toContain("Install all 2</button>");
    expect(groupOf(markup, "process:shared")).not.toContain("Install all");
    const demo = main(opened(DEMO_BOARD));
    expect(groupOf(demo, "process:incident")).toContain("Install all 2</button>");
    expect(lineOf(demo, "tour")).toContain("Demo data only");
  });

  it("finds a module by its name, its id or what it provides, in any process", () => {
    const search = (text: string) => main(play([{ type: "search", text }], onBoard()).state);
    expect(titles(search("On-Call"))).toEqual(["Incident management"]);
    expect(lineOf(search("on-call"), "on-call")).not.toBe("");
    expect(lineOf(search("on-call"), "incident")).toBe("");
    expect(search("<zzz>")).toContain("No module matches “&lt;zzz&gt;”.");
    expect(search("on-call")).not.toContain("Install all");
  });

  it("groups by licence when asked, and names each module's process on its line", () => {
    const licences = [{ id: "itsm-pro", label: "ITSM Professional: predictive, on-call" }];
    const markup = main(byLicence({ ...BOARD, licences }));
    expect(titles(markup)).toEqual(["No licence needed", "ITSM Professional"]);
    expect(buttonOf(markup, "group", "licence")).toContain('aria-pressed="true"');
    expect(groupOf(markup, "licence:itsm-pro")).toContain(
      '<p class="note">predictive, on-call</p>',
    );
    expect(lineOf(markup, "incident")).toContain('<span class="tag">Incident management</span>');
    expect(lineOf(main(opened()), "predictive")).toContain(
      '<span class="tag">ITSM Professional</span>',
    );
  });

  it("shows a pack that names no process by licence, and says why", () => {
    const plain = {
      ...BOARD,
      processes: [],
      modules: BOARD.modules.map((m) => ({ ...m, process: null })),
    };
    const markup = main(onBoard(plain));
    expect(titles(markup)).toEqual(["No licence needed", "ITSM Professional"]);
    expect(buttonOf(markup, "group", "process")).toContain('aria-pressed="false" disabled>');
    expect(markup).toContain("does not say which process each module belongs to");
    expect(main(onBoard())).not.toContain("does not say which process");
  });

  it("names a module without what every label of the pack starts with", () => {
    expect(lineOf(main(opened()), "incident")).toContain(">Incident</button>");
  });

  it("shows only what is not installed when asked", () => {
    const left = main(play([{ type: "show", show: "left" }], opened()).state);
    expect(titles(left)).toEqual(["Incident management", "Other modules"]);
    const all = BOARD.modules.map((m) => ({ ...m, installed: true }));
    const none = play([{ type: "show", show: "left" }], onBoard({ ...BOARD, modules: all }));
    expect(main(none.state)).toContain("Every module is installed.");
  });

  it("only reads an instance the console does not install on", () => {
    const markup = main(opened({ ...BOARD, kind: "production" }, []));
    expect(markup).toContain("Only a development instance can be changed. This one is production");
    expect(markup).not.toContain('data-do="install"');
    expect(markup).not.toContain('data-do="install-group"');
    expect(markup).not.toContain('data-do="select"');
    expect(lineOf(markup, "incident")).toContain("Not installed");
  });

  it("says when the instance has not been read", () => {
    const modules = [module("incident", { state: "unknown", installable: false })];
    const markup = main(opened({ ...BOARD, pulled: false, modules }));
    expect(markup).toContain("has not been read yet");
    expect(lineOf(markup, "incident")).toContain("Not read yet");
  });

  it("says which modules an install is putting in while it runs", () => {
    const running = play([{ type: "approve" }, { type: "unfold-all", on: true }], onPlan()).state;
    expect(lineOf(main(running), "incident")).toContain("Installing</span>");
  });

  it("never lets a pack's text become markup", () => {
    const hostile = {
      ...BOARD,
      summary: "<script>1</script>",
      processes: [{ id: "p", label: "<i>p</i>" }],
      modules: [module('x"><script>', { label: "<script>2</script>", process: "p" })],
    };
    const markup = main(opened(hostile));
    expect(markup).not.toContain("<script>");
    expect(markup).not.toContain("<i>p</i>");
  });
});

describe("choosing several modules at once (ADR-0077)", () => {
  const several = (board: Status = BOARD) =>
    play(
      [
        { type: "select", on: true },
        { type: "unfold-all", on: true },
      ],
      onBoard(board),
    ).state;

  it("shows no tick until it is asked for", () => {
    expect(main(opened())).not.toContain('type="checkbox"');
    expect(main(opened())).not.toContain("Select a profile");
    const markup = main(several());
    expect(lineOf(markup, "incident")).toContain('data-set="module" value="incident">');
    expect(lineOf(markup, "foundation")).not.toContain('type="checkbox"');
    expect(markup).not.toContain('data-do="install" ');
  });

  it("counts what is selected, and installs it together", () => {
    expect(buttonOf(main(several()), "install-ticked")).toContain("disabled");
    const one = play([{ type: "tick", module: "incident", on: true }], several()).state;
    expect(main(one)).toContain("<b>1 selected</b>");
    expect(main(one)).toContain("Install 1 module</button>");
    expect(buttonOf(main(one), "install-ticked")).not.toContain("disabled");
  });

  it("offers a profile with its demo modules apart, only where it holds some", () => {
    const plain = main(several());
    expect(buttonOf(plain, "profile", "core")).not.toBe("");
    expect(plain).not.toContain("With its demo modules");
    const demo = main(several(DEMO_BOARD));
    expect(buttonOf(demo, "profile-demo", "all")).not.toBe("");
    expect(buttonOf(demo, "profile-demo", "core")).toBe("");
  });
});

describe("an install that has not finished", () => {
  it("is named, says when it uses the demo data, and continues where it can", () => {
    const markup = main(onBoard({ ...BOARD, unfinished: UNFINISHED }));
    expect(markup).toContain("An install has not finished");
    expect(markup).toContain("2026-12-13 10:00 UTC");
    expect(markup).toContain("It stopped at module incident. This step did not finish.");
    expect(markup).toContain(
      '<summary>Details</summary><p class="stop-detail">the gate blocks 1</p>',
    );
    expect(markup).toContain("It uses the demo data.");
    expect(buttonOf(markup, "continue")).not.toBe("");
    const old = main(onBoard({ ...BOARD, unfinished: { ...UNFINISHED, continueWith: null } }));
    expect(buttonOf(old, "continue")).toBe("");
    expect(old).toContain("Continue it from a terminal");
    const readOnly = main(onBoard({ ...BOARD, unfinished: UNFINISHED }, []));
    expect(buttonOf(readOnly, "continue")).toBe("");
  });
});
