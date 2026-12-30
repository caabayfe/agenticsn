import { describe, expect, it } from "bun:test";
import { changed, clicked } from "../src/dom-actions";
import type { Action } from "../src/flow";
import { storyKey } from "../src/flow-story";
import type { State } from "../src/state";
import { tint, view } from "../src/view";
import type { WorkshopSession } from "../src/workshop";
import { onBoard, play, result } from "./support/samples";
import { inSession, kept, STORY, WITH_STORY } from "./support/workshop";

// Showing a client a session's story (ADR-0093).

const press = (name: string, value: string | object = ""): Action =>
  clicked(name, typeof value === "string" ? value : JSON.stringify(value)) ?? { type: "clear" };
const type = (name: string, value: string): Action =>
  changed({ name, value, checked: false }) ?? { type: "clear" };

const shown = (at = 0): State =>
  play(
    [press("workshop-story", "incident"), press("workshop-story-scene", String(at))],
    inSession("incident", WITH_STORY),
  ).state;
const main = (state: State): string => view(state).main;

type Ask = NonNullable<NonNullable<WorkshopSession["story"]>["scenes"][number]["asks"]>;
const answered = (change: Partial<Ask>): State => {
  const scenes = STORY.scenes.map((s) =>
    s.asks?.question === "I1" ? { ...s, asks: { ...s.asks, ...change } } : s,
  );
  const sessions = WITH_STORY.sessions.map((s) =>
    s.id === "incident" ? { ...s, story: { ...STORY, scenes } } : s,
  );
  const from = play([press("workshop-session", "incident")], shown()).state;
  return play([kept({ ...WITH_STORY, sessions }), press("workshop-story", "incident")], from).state;
};

describe("showing a client the story of a session", () => {
  it("is offered where there is one", () => {
    expect(main(inSession("incident", WITH_STORY))).toContain("Show it to the client");
    expect(main(inSession("incident"))).not.toContain("Show it to the client");
  });

  it("leaves nothing of the console on the screen", () => {
    const state = shown();
    const { nav, head, main: page } = view(state);
    expect([nav, head, tint(state)]).toEqual(["", "", "story"]);
    expect(page).toContain("Something is broken");
    expect(page).not.toContain("/data/Acme");
    const closed = play([press("workshop-story-close")], state).state;
    expect(view(closed).nav).not.toBe("");
    expect(tint(closed)).not.toBe("story");
    expect(main(closed)).toContain("Show it to the client");
  });

  it("goes from scene to scene, and ends with what they decided", () => {
    expect(main(shown())).toContain("What happens next");
    expect(main(shown())).not.toContain('id="st-back"');
    expect(main(shown(5))).toContain("See what you decided");
    const end = main(shown(6));
    expect(end).toContain("What Acme decided");
    expect(end).toContain("3 questions of this session are still to answer.");
    expect(end).toContain("Your choice");
    expect(end).toContain("Not answered yet");
    expect(end).toContain("To settle");
    expect(shown(40).workshop.scene).toBe(6);
  });

  it("draws the six pictures, and escapes what the client said", () => {
    expect(main(shown(0))).toContain("Pay &lt;roll&gt;");
    expect(main(shown(1))).toContain('class="st-route"');
    expect(main(shown(2))).toContain('x1="50%"');
    expect(main(shown(2))).toContain('x1="100%"');
    expect(main(shown(3))).toContain('class="st-box marked"');
    expect(main(shown(4))).toContain('<li class="marked">Th</li>');
    expect(main(shown(5))).toContain("<span>Accept</span>");
    for (const at of [0, 1, 2, 3, 4, 5, 6]) expect(main(shown(at))).not.toContain("style=");
  });

  it("folds what is for the consultant and the architect, and opens the module's page", () => {
    const page = main(shown());
    expect(page).toContain("For you, not for the client");
    expect(page).toContain("Ask the agent");
    expect(page).toContain("For the architect: how it is built");
    expect(main(shown(1))).not.toContain("<details");
    // The page keeps a fold open by its id: each scene has its own, so none opens before a client.
    expect(page).toContain('id="st-notes-0"');
    const sheet = { type: "event", asked: "sheet", event: result({}) } as const;
    const about = play([press("about", "incident"), sheet], shown()).state;
    expect(tint(about)).not.toBe("story");
    expect(tint(play([press("close")], about).state)).toBe("story");
  });

  it("keeps the answer they give in the scene", () => {
    const { last } = play(
      [press("workshop-story-offer", { question: "I1", offer: "1 day" })],
      shown(2),
    );
    expect(last).toMatchObject({
      useCase: "workshop save",
      input: { pack: "itsm", client: "Acme", question: "I1", offer: "1 day" },
    });
    expect(main(shown(2))).toContain("Our suggestion");
    const pressed = main(answered({ state: "ours", offers: STORY.scenes[2]?.asks?.offers ?? [] }));
    expect(pressed).toContain("Something is broken");
    expect(clicked("workshop-story-offer", "{}")).toBeNull();
  });

  it("leaves one to settle later, and keeps what was noted with it", () => {
    const { last } = play([press("workshop-story-later", "I2")], shown(4));
    expect(last).toMatchObject({
      input: { question: "I2", answer: "discuss", comment: "Their <rule>" },
    });
    expect(main(shown(5))).toContain("To settle later");
  });

  it("shows an answer of their own that is not among those offered", () => {
    const state = answered({ state: "theirs", own: "36 h" });
    const page = main(play([press("workshop-story-scene", "2")], state).state);
    expect(page).toContain('<span class="st-own">36 h</span>');
    const end = main(play([press("workshop-story-scene", "6")], state).state);
    expect(end).toContain("<b>36 h</b>");
  });

  it("uses the client's own words, and saves those that changed", () => {
    const open = play([press("workshop-story-words")], shown()).state;
    expect(main(open)).toContain('<option value="Email">');
    const { last } = play(
      [type("workshop-word:service", "Email"), { type: "workshop-save" }],
      open,
    );
    expect(last).toMatchObject({ useCase: "workshop save", input: { words: ["service=Email"] } });
    const same = play([{ type: "workshop-save" }], open);
    expect(same.last).toBeUndefined();
    expect(same.state.workshop.draft).toBeNull();
    expect(play([press("workshop-cancel")], open).state.workshop.draft).toBeNull();
  });

  it("follows the arrow keys, and leaves with Escape", () => {
    const state = shown(1);
    expect(storyKey(state, "ArrowRight")).toEqual({ type: "workshop-story-scene", at: 2 });
    expect(storyKey(state, "ArrowLeft")).toEqual({ type: "workshop-story-scene", at: 0 });
    expect(storyKey(state, "Escape")).toEqual({ type: "workshop-story-close" });
    expect(storyKey(state, "a")).toBeNull();
    expect(storyKey(play([press("workshop-story-words")], state).state, "ArrowRight")).toBeNull();
    expect(storyKey(onBoard(), "ArrowRight")).toBeNull();
  });

  it("does nothing for a story that is not on the screen", () => {
    const state = inSession("incident");
    expect(play([press("workshop-story-scene", "2")], state).state).toEqual(state);
    expect(main(play([press("workshop-story", "incident")], state).state)).toContain("Show");
  });
});
