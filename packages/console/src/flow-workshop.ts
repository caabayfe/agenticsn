// Leading a client through an accelerator (ADR-0091): `workshop show` says what to show and ask,
// `workshop save` keeps each answer and says what is still open, and `workshop finish` makes the
// files an install takes.

import { outputOf, type WorkshopSaveInput } from "./api";
import { listsStep, readRows } from "./flow-lists";
import { isStoryAction, storyStep, wordsKept } from "./flow-story";
import { only, run, type State, type Step } from "./state";
import {
  type AnswerWord,
  copied,
  type Draft,
  listIn,
  NO_WORKSHOP,
  questionIn,
  type WorkshopAction,
  type WorkshopPlace,
} from "./workshop";

export const isWorkshopAction = <A extends { readonly type: string }>(
  action: A | WorkshopAction,
): action is WorkshopAction => action.type === "workshop" || action.type.startsWith("workshop-");

const place = (state: State): WorkshopPlace => state.workshop;

const at = (state: State, change: Partial<WorkshopPlace>): State => ({
  ...state,
  workshop: { ...place(state), ...change },
});

function open(state: State): Step {
  const { pack } = state;
  if (pack === null) return only(state);
  const shown: State = {
    ...state,
    panel: null,
    how: null,
    failure: null,
    screen: { kind: "workshop" },
  };
  return place(state).client === null ? run(shown, "workshop", { pack }) : only(shown);
}

type Change = Omit<WorkshopSaveInput, "pack" | "client">;

function save(state: State, change: Change, client = place(state).client?.client): Step {
  const { pack } = state;
  if (pack === null || client === undefined) return only(state);
  return run(at(state, { made: null }), "saveWorkshop", { pack, client, ...change });
}

// What the draft comes to: null when it holds nothing the console does not have.
function kept(state: State): Change | null {
  const { client, draft } = place(state);
  if (client === null || draft === null || draft.kind === "paste") return null;
  if (draft.kind === "words") return wordsKept(state, draft);
  if (draft.kind === "row") {
    const { list, row, cells } = draft;
    const before = row === null ? [] : (listIn(client, list)?.rows[row - 1] ?? []);
    if (cells.every((text, i) => text.trim() === (before[i] ?? ""))) return null;
    // A row emptied by hand is not one to remove: that has a button of its own.
    if (cells.every((text) => text.trim() === "")) return null;
    return { list, rows: copied(cells), ...(row === null ? {} : { row }) };
  }
  const { question, answer, value, comment } = draft;
  const said = questionIn(client, question);
  const same = said?.answer === answer && said.value === value && said.comment === comment;
  return same ? null : { question, answer, value, comment };
}

// Goes on to the next thing. What was being written is kept first: nobody loses what a client
// said by pressing another button.
function leaving(state: State, next: WorkshopAction, go: (state: State) => Step): Step {
  const change = kept(state);
  return change === null
    ? go(at(state, { draft: null }))
    : save(at(state, { after: next }), change);
}

function answered(state: State, question: string, answer: AnswerWord): Step {
  const { client, draft } = place(state);
  const said = client === null ? undefined : questionIn(client, question);
  if (said === undefined) return only(state);
  // Another answer to the question being written keeps what was written.
  const { value, comment } = draft?.kind === "answer" ? draft : said;
  const own = answer === "change" || answer === "provided";
  // Settling later and No say who, and what about it.
  const writes = answer === "discuss" || answer === "no" || (own && said.asks !== null);
  return writes
    ? only(at(state, { draft: { kind: "answer", question, answer, value, comment } }))
    : save(state, { question, answer, value: "", comment });
}

function noted(state: State, question: string): Step {
  const { client } = place(state);
  const said = client === null ? undefined : questionIn(client, question);
  if (said === undefined || said.answer === null) return only(state);
  const { answer, value, comment } = said;
  return only(at(state, { draft: { kind: "answer", question, answer, value, comment } }));
}

function row(state: State, list: string, number: number | null): Step {
  const { client } = place(state);
  const shown = client === null ? undefined : listIn(client, list);
  if (shown === undefined) return only(state);
  const cells = number === null ? shown.columns.map(() => "") : (shown.rows[number - 1] ?? []);
  return only(at(state, { draft: { kind: "row", list, row: number, cells } }));
}

function written(draft: Draft | null, action: WorkshopAction): Draft | null {
  if (action.type === "workshop-cell" && draft?.kind === "row") {
    return { ...draft, cells: draft.cells.map((c, i) => (i === action.at ? action.text : c)) };
  }
  if (action.type === "workshop-word" && draft?.kind === "words") {
    return { ...draft, words: { ...draft.words, [action.word]: action.text } };
  }
  if (action.type !== "workshop-write") return draft;
  if (draft?.kind === "paste" && action.at === "text") return { ...draft, text: action.text };
  if (draft?.kind !== "answer" || action.at === "text") return draft;
  return { ...draft, [action.at]: action.text };
}

// The person pressed Save: a row that was added leaves the form open for the next one.
function pressed(state: State, replace: boolean): Step {
  const { draft } = place(state);
  if (draft?.kind === "paste") {
    if (draft.text.trim() === "") return only(state);
    // Rows that are added are read first, for the person to match their columns.
    return replace
      ? save(state, { list: draft.list, rows: draft.text, replace })
      : readRows(state, { kind: "rows", list: draft.list, text: draft.text });
  }
  const change = kept(state);
  if (change === null) return only(at(state, { draft: null }));
  return draft?.kind === "row" && draft.row === null
    ? save(at(state, { after: { type: "workshop-row", list: draft.list, row: null } }), change)
    : save(state, change);
}

function finish(state: State): Step {
  const { client, takeDefaults } = place(state);
  if (client === null || state.pack === null) return only(state);
  const input = { pack: state.pack, client: client.client, acceptDefaults: takeDefaults };
  return run(state, "finishWorkshop", input);
}

function start(state: State): Step {
  const name = place(state).name.trim();
  return name === "" ? only(state) : save(state, {}, name);
}

function toClients(state: State): Step {
  const { pack } = state;
  const { guide } = place(state);
  const shown = at(state, { ...NO_WORKSHOP, guide });
  return pack === null ? only(shown) : run(shown, "workshop", { pack });
}

const opened = (state: State, client: string): Step =>
  state.pack === null ? only(state) : run(state, "workshop", { pack: state.pack, client });

// What moves on from the answer being written.
function moved(state: State, action: WorkshopAction): Step {
  if (isStoryAction(action)) return storyStep(state, action, save);
  switch (action.type) {
    case "workshop-clients":
      return toClients(state);
    case "workshop-open":
      return opened(state, action.client);
    case "workshop-session":
      return only(at(state, { session: action.session, scene: null }));
    case "workshop-held":
      return save(
        state,
        action.held ? { bringBack: action.session } : { leaveOut: action.session },
      );
    case "workshop-answer":
      return answered(state, action.question, action.answer);
    case "workshop-note":
      return noted(state, action.question);
    case "workshop-row":
      return row(state, action.list, action.row);
    case "workshop-remove":
      return save(state, { list: action.list, row: action.row });
    case "workshop-paste":
      return only(at(state, { draft: { kind: "paste", list: action.list, text: "" } }));
    case "workshop-finish":
      return finish(state);
    default:
      return only(state);
  }
}

const sameQuestion = ({ draft }: WorkshopPlace, action: WorkshopAction): boolean =>
  action.type === "workshop-answer" &&
  draft?.kind === "answer" &&
  draft.question === action.question;

export function workshopStep(state: State, action: WorkshopAction): Step {
  if (sameQuestion(place(state), action)) return moved(state, action);
  switch (action.type) {
    case "workshop":
      return open(state);
    case "workshop-name":
      return only(at(state, { name: action.name }));
    case "workshop-start":
      return start(state);
    case "workshop-write":
    case "workshop-cell":
    case "workshop-word":
      return only(at(state, { draft: written(place(state).draft, action) }));
    case "workshop-save":
      return pressed(state, action.replace === true);
    case "workshop-cancel":
      return only(at(state, { draft: null }));
    case "workshop-defaults":
      return only(at(state, { takeDefaults: action.on }));
    default:
      return leaving(state, action, (left) => moved(left, action));
  }
}

type Output = Record<string, unknown>;

export function workshopSaid(state: State, output: Output): Step {
  const guide = outputOf("workshop", output);
  return only(at({ ...state, working: null }, { guide, client: guide.client }));
}

// Kept: the page goes on to what the person pressed meanwhile, if anything.
export function workshopSaved(state: State, output: Output): Step {
  const { after } = place(state);
  const client = outputOf("saveWorkshop", output);
  const done = { client, draft: null, name: "", after: null };
  const next = at({ ...state, working: null }, done);
  if (after === null) return only(next);
  return isWorkshopAction(after) ? workshopStep(next, after) : listsStep(next, after);
}

export const workshopMade = (state: State, output: Output): Step =>
  only(at({ ...state, working: null }, { made: outputOf("finishWorkshop", output) }));

// What was being kept was not: it stays written, and the page stays with it.
export const workshopFailed = (state: State): State => at(state, { after: null });
