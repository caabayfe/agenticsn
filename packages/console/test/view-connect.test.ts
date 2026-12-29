import { describe, expect, it } from "bun:test";
import type { Onboarded } from "../src/api";
import type { Action } from "../src/flow";
import { INITIAL, type State } from "../src/state";
import { view } from "../src/view";
import { NO_PLACES, onBoard, places, play, result, WORKSPACE } from "./support/samples";

const main = (state: State) => view(state).main;

const buttonOf = (markup: string, action: string) =>
  new RegExp(`<button[^>]*data-do="${action}"[^>]*>`).exec(markup)?.[0] ?? "";

const fieldOf = (markup: string, id: string) =>
  new RegExp(`<(?:input|select)[^>]*id="${id}"[^>]*>`).exec(markup)?.[0] ?? "";

const CATALOG = { type: "catalog", version: "2.39.0", installOn: [], workspace: null } as const;
const TYPED = { url: "dev12345", name: "dev", username: "ana.ruiz" };

const outside = (...actions: Action[]): State =>
  play([{ type: "start" }, CATALOG, places(NO_PLACES), ...actions]).state;

const DONE: Onboarded = {
  root: "/home/ana/snagentic/dev",
  instance: "dev",
  steps: [
    { step: "workspace", did: "already" },
    { step: "profile", did: "done" },
    { step: "sign-in", did: "done" },
    { step: "doctor", did: "done" },
    { step: "pull", did: "done" },
    { step: "integrate", did: "done" },
  ],
  stoppedAt: null,
  answer: { outcome: "ready" },
  failedChecks: [],
  nextSteps: [],
};

const after = (output: Onboarded, text = "as the terminal prints it"): State =>
  outside(
    { type: "connect-answer", answers: TYPED },
    { type: "connect" },
    { type: "event", asked: "connect", event: result(output, text) },
  );

describe("the page: connecting an instance (ADR-0071, phase 2)", () => {
  it("asks for the instance, who signs in and the folder, where there is no workspace", () => {
    const markup = main(outside());
    expect(markup).toContain("<h1>Connect an instance</h1>");
    expect(markup).toContain('<form data-form="connect"');
    for (const id of ["connect-url", "connect-name", "connect-username"]) {
      expect(fieldOf(markup, id)).toContain("required");
    }
    expect(fieldOf(markup, "connect-path")).not.toContain("required");
    expect(fieldOf(markup, "connect-client")).not.toContain("required");
    expect(markup).toContain("changes nothing on it");
    expect(markup).toContain("<code>~/snagentic</code> under the short name");
    // What few people need is folded, and open once it is used.
    expect(markup).toMatch(/<details id="connect-more"><summary>More options/);
    const oauth = main(outside({ type: "connect-answer", answers: { clientId: "abc" } }));
    expect(oauth).toContain('<details id="connect-more" open>');
    // There is no board to go back to.
    expect(buttonOf(markup, "board")).toBe("");
  });

  it("keeps what was typed, as text and never as markup", () => {
    const markup = main(
      outside({ type: "connect-answer", answers: { ...TYPED, name: '"><script>x</script>' } }),
    );
    expect(fieldOf(markup, "connect-url")).toContain('value="dev12345"');
    expect(markup).not.toContain("<script>");
  });

  it("asks that the user can only read a test or a production instance", () => {
    expect(main(outside())).not.toContain("connect-read-only");
    const production = main(outside({ type: "connect-answer", answers: { kind: "production" } }));
    expect(production).toContain('<option value="production" selected>');
    expect(fieldOf(production, "connect-read-only")).toContain("required");
    expect(production).toContain("only read");
  });

  it("says the instance joins the workspace the console serves, unless a folder is named", () => {
    const markup = main(play([{ type: "add-instance" }], onBoard()).state);
    expect(markup).toContain(`added to this workspace: <code>${WORKSPACE}</code>`);
    expect(buttonOf(markup, "board")).not.toContain("disabled");
  });

  it("holds the form while the instance is being connected", () => {
    const running = outside({ type: "connect-answer", answers: TYPED }, { type: "connect" });
    expect(main(running)).toContain("<fieldset disabled>");
    expect(buttonOf(main(running), "board")).toBe("");
    expect(main(running)).toMatch(/<button type="submit" class="primary" disabled>/);
    expect(view(running).side).toContain("Connecting the instance…");
  });

  it("shows a refusal above the form", () => {
    const refused = {
      type: "error",
      code: "invalid-input",
      message: "a production instance needs the read-only acknowledgement",
      hint: "tick it",
      exitCode: 2,
    } as const;
    const state = outside(
      { type: "connect-answer", answers: TYPED },
      { type: "connect" },
      { type: "event", asked: "connect", event: refused },
    );
    expect(main(state)).toContain("needs the read-only acknowledgement");
    expect(main(state)).toContain("<h1>Connect an instance</h1>");
  });

  it("shows each step, the workspace and the way to the board once it is connected", () => {
    const markup = main(after(DONE));
    expect(markup).toContain("<h1>dev is connected</h1>");
    expect(markup).toContain("<code>/home/ana/snagentic/dev</code>");
    expect(markup).toContain("already there");
    expect(markup.match(/<tr class="done">/g)).toHaveLength(6);
    expect(buttonOf(markup, "board")).toContain('class="primary"');
    expect(buttonOf(markup, "connect")).toBe("");
    expect(markup).toContain("as the terminal prints it");
  });

  it("says why it stopped, in the instance's own words, and offers to continue", () => {
    const asleep: Onboarded = {
      ...DONE,
      steps: DONE.steps.slice(0, 2),
      stoppedAt: "sign-in",
      answer: {
        outcome: "asleep",
        message: "the instance is hibernating",
        hint: "wake it at developer.servicenow.com, then run the command again",
      },
    };
    const markup = main(after(asleep));
    expect(markup).toContain("<h1>Connecting dev stopped at the sign-in</h1>");
    expect(markup).toContain("the instance is hibernating");
    expect(markup).toContain("wake it at developer.servicenow.com");
    expect(buttonOf(markup, "connect")).toContain('class="primary"');
    expect(buttonOf(markup, "connect-edit")).not.toBe("");
  });

  it("names the checks that failed", () => {
    const failed: Onboarded = {
      ...DONE,
      steps: DONE.steps.slice(0, 3),
      stoppedAt: "doctor",
      failedChecks: ["git", "keychain"],
    };
    const markup = main(after(failed));
    expect(markup).toContain("stopped at the checks");
    expect(markup).toContain("<li>git</li><li>keychain</li>");
  });

  it("names the agent files it kept as they were", () => {
    const markup = main(after({ ...DONE, agentWarnings: ["AGENTS.md"] }));
    expect(markup).toContain("<li><code>AGENTS.md</code></li>");
  });
});

describe("the page: where it works (ADR-0071, phase 2)", () => {
  it("names the workspace it serves, once it serves one", () => {
    expect(view(onBoard()).nav).toContain(`<code>${WORKSPACE}</code>`);
    expect(view(outside()).nav).not.toContain("Workspace");
  });

  it("offers to connect an instance in a workspace that has none", () => {
    const empty = main({ ...INITIAL, workspace: WORKSPACE, instances: [], packs: [] });
    expect(empty).toContain("no instance yet");
    expect(buttonOf(empty, "add-instance")).toContain('class="primary"');
    expect(empty).not.toContain("from a terminal");
  });
});
