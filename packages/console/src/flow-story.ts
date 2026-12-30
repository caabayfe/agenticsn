// Showing a client a session's story (ADR-0093): which scene is on the screen, the answer they give
// in it, and their own words for what it names.
import type { WorkshopSaveInput } from "./api";
import { only, type State, type Step } from "./state";
import type { Draft, StoryAction, WorkshopPlace, WorkshopSession } from "./workshop";

export type Story = NonNullable<WorkshopSession["story"]>;

export interface Telling {
  readonly session: WorkshopSession;
  readonly story: Story;
  // The scene, from 0; the one after the last is what they decided.
  readonly at: number;
}

// What the client is being shown; null while the consultant's own pages are on the screen.
export function telling({ screen, workshop, gone }: State): Telling | null {
  const { client, session: id, scene } = workshop;
  if (gone || screen.kind !== "workshop" || scene === null) return null;
  const session = client?.sessions.find((s) => s.id === id);
  return session?.story == null ? null : { session, story: session.story, at: scene };
}

export const isStoryAction = <A extends { readonly type: string }>(
  action: A | StoryAction,
): action is StoryAction => action.type.startsWith("workshop-story");

const at = (state: State, change: Partial<WorkshopPlace>): Step =>
  only({ ...state, workshop: { ...state.workshop, ...change } });

type Change = Omit<WorkshopSaveInput, "pack" | "client">;

export function storyStep(
  state: State,
  action: StoryAction,
  save: (state: State, change: Change) => Step,
): Step {
  if (action.type === "workshop-story") return at(state, { session: action.session, scene: 0 });
  const shown = telling(state);
  if (shown === null) return only(state);
  const { story } = shown;
  switch (action.type) {
    case "workshop-story-close":
      return at(state, { scene: null });
    case "workshop-story-scene":
      return at(state, { scene: Math.min(Math.max(action.at, 0), story.scenes.length) });
    case "workshop-story-offer":
      return save(state, { question: action.question, offer: action.offer });
    case "workshop-story-later": {
      const said = shown.session.questions.find((q) => q.id === action.question);
      return save(state, {
        question: action.question,
        answer: "discuss",
        value: "",
        comment: said?.comment ?? "",
      });
    }
    default: {
      const words = Object.fromEntries(story.words.map(({ id, value }) => [id, value]));
      return at(state, { draft: { kind: "words", words } });
    }
  }
}

// The words that differ from what the console has.
export function wordsKept(
  state: State,
  { words }: Extract<Draft, { kind: "words" }>,
): Change | null {
  const before = telling(state)?.story.words ?? [];
  const changed = before.filter(({ id, value }) => (words[id] ?? value).trim() !== value);
  return changed.length === 0
    ? null
    : { words: changed.map(({ id }) => `${id}=${(words[id] ?? "").trim()}`) };
}

// The arrows lead through the story, and Escape leaves it.
export function storyKey(state: State, key: string): StoryAction | null {
  const shown = telling(state);
  if (shown === null || state.working !== null || state.workshop.draft !== null) return null;
  if (key === "Escape") return { type: "workshop-story-close" };
  const by = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
  return by === 0 ? null : { type: "workshop-story-scene", at: shown.at + by };
}
