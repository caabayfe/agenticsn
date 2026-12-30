// Loading a client's lists (ADR-0092): Excel files out and in, the comparison with their
// instance, and the load that only adds. Every step is a use case; the page keeps its place.
import { outputOf } from "./api";
import type { Incoming, ListsAction, ListsPlace, RowsFrom } from "./client-data";
import { counted } from "./html";
import { canInstall, type Effect, only, run, type State, type Step } from "./state";

export const isListsAction = <A extends { readonly type: string }>(
  action: A | ListsAction,
): action is ListsAction => action.type === "lists" || action.type.startsWith("lists-");

const at = (state: State, change: Partial<ListsPlace>): State => ({
  ...state,
  workshop: { ...state.workshop, lists: { ...state.workshop.lists, ...change } },
});

const place = (state: State): ListsPlace => state.workshop.lists;

type ListsRun = "exportLists" | "readLists" | "takeLists" | "compareLists" | "loadLists";

// Runs one of the lists' commands for the client in hand.
function forClient(state: State, asked: ListsRun, input: Record<string, unknown>): Step {
  const { pack } = state;
  const client = state.workshop.client?.client;
  if (pack === null || client === undefined) return only(state);
  return run(state, asked, { pack, client, ...input });
}

const given = (from: RowsFrom): Record<string, unknown> =>
  from.kind === "workbook" ? { content: from.content } : { list: from.list, rows: from.text };

function reading(state: State, incoming: Incoming, asked: "readLists" | "takeLists"): Step {
  const { from, choices } = incoming;
  const match = choices.length === 0 ? {} : { match: JSON.stringify(choices) };
  const take = asked === "takeLists" ? { take: true } : {};
  const next = at(state, { incoming, note: null });
  return forClient(next, asked, { ...given(from), ...match, ...take });
}

// Reads rows and says what they would change; nothing is kept yet.
export const readRows = (state: State, from: RowsFrom): Step =>
  reading(state, { from, sheets: null, choices: [] }, "readLists");

// The person corrects which list a sheet is, or a column: it is read again with that.
function corrected(
  state: State,
  sheet: string,
  change: { readonly list: string | null } | { readonly heading: string; readonly label: string },
): Step {
  const { incoming } = place(state);
  const matched = incoming?.sheets?.find((s) => s.sheet === sheet);
  if (incoming === null || matched === undefined) return only(state);
  const before = incoming.choices.find((c) => c.sheet === sheet);
  const choice =
    "list" in change
      ? { sheet, list: change.list, columns: {} }
      : {
          sheet,
          list: matched.list,
          columns: { ...before?.columns, [change.heading]: change.label },
        };
  const others = incoming.choices.filter((c) => c.sheet !== sheet);
  return reading(state, { ...incoming, choices: [...others, choice] }, "readLists");
}

const screen = (state: State): State => ({
  ...state,
  panel: null,
  how: null,
  failure: null,
  screen: { kind: "lists" },
});

function open(state: State): Step {
  const { pack, workshop } = state;
  if (pack === null) return only(state);
  const shown = at(screen(state), { at: "lists", note: null, compared: null, loaded: null });
  return workshop.client === null ? run(shown, "workshop", { pack }) : only(shown);
}

type Answers = Partial<Pick<ListsPlace, "distinct" | "joins">>;

function compare(state: State, more: Answers = {}): Step {
  const { instance } = state;
  if (instance === null) return only(state);
  const { answeredFor, ...before } = place(state);
  const known = answeredFor === instance ? before : { distinct: [], joins: [] };
  const { distinct, joins } = { ...known, ...more };
  const answers = { distinct, joins, answeredFor: instance };
  const past = { open: null, incoming: null, note: null, compared: null, loaded: null };
  const next = at(state, { ...answers, ...past });
  return forClient(next, "compareLists", { instance, distinct, joins });
}

// A yes is for the people the page names now, each in the team it names.
const named = (state: State): readonly string[] =>
  (place(state).compared?.lists ?? []).flatMap((l) => l.joins).map(({ id }) => id);

function load(state: State): Step {
  const { instance } = state;
  const { distinct, joins, domain, compared } = place(state);
  if (instance === null || compared === null || !canInstall(state)) return only(state);
  const into = domain.trim() === "" ? {} : { domain: domain.trim() };
  return forClient(state, "loadLists", { instance, distinct, joins, ...into, confirm: true });
}

// The person says two user IDs are one person: every list then uses the ID ServiceNow has.
function same(state: State, name: string, other: string): Step {
  const { pack } = state;
  const client = state.workshop.client?.client;
  if (pack === null || client === undefined) return only(state);
  const after = { type: "lists-compare" } as const;
  const next = { ...state, workshop: { ...state.workshop, after } };
  return run(next, "saveWorkshop", { pack, client, list: "People", rename: name, to: other });
}

export function listsStep(state: State, action: ListsAction): Step {
  switch (action.type) {
    case "lists":
      return open(state);
    case "lists-open":
      return only(at(state, { at: "lists", open: action.list, note: null, incoming: null }));
    case "lists-pick":
      return only(at(state, { file: action.file }));
    case "lists-download": {
      const what = action.list === null ? { file: place(state).file } : { list: action.list };
      return forClient(state, "exportLists", { ...what, empty: action.empty, inline: true });
    }
    case "lists-file":
      return action.content === null
        ? only(at(state, { note: `${action.name} is too big: 10 MB at most.` }))
        : readRows(state, { kind: "workbook", name: action.name, content: action.content });
    case "lists-sheet":
      return corrected(state, action.sheet, { list: action.list });
    case "lists-column":
      return corrected(state, action.sheet, action);
    case "lists-take": {
      const { incoming } = place(state);
      return incoming === null ? only(state) : reading(state, incoming, "takeLists");
    }
    case "lists-drop":
      return only(at(state, { incoming: null }));
    case "lists-compare":
      return compare(state);
    case "lists-same":
      return same(state, action.name, action.other);
    case "lists-other":
      return compare(state, { distinct: [...place(state).distinct, action.name] });
    case "lists-join":
      return compare(state, { joins: named(state) });
    case "lists-domain":
      return only(at(state, { domain: action.domain }));
    case "lists-load":
      return load(state);
  }
}

type Output = Record<string, unknown>;
const done = (state: State): State => ({ ...state, working: null });

// The workbook goes to the person's downloads.
export function listsMade(state: State, output: Output): Step {
  const { name, content } = outputOf("exportLists", output);
  const effects: readonly Effect[] = content === null ? [] : [{ kind: "download", name, content }];
  return { state: at(done(state), { note: `${name} is in your downloads.` }), effects };
}

export function listsRead(state: State, output: Output): Step {
  const { incoming } = place(state);
  const { sheets } = outputOf("readLists", output);
  return only(at(done(state), { incoming: incoming === null ? null : { ...incoming, sheets } }));
}

export function listsTaken(state: State, output: Output): Step {
  const { sheets, client } = outputOf("takeLists", output);
  const sum = (of: "added" | "changed") => sheets.reduce((total, sheet) => total + sheet[of], 0);
  const note = `${counted(sum("added"), "new row")} and ${sum("changed")} changed.`;
  const next = at(done(state), { incoming: null, note });
  return only({ ...next, workshop: { ...next.workshop, client, draft: null, made: null } });
}

// Compared: what is still open is read again, for the instance now said which names it has.
export function listsCompared(state: State, output: Output): Step {
  const compared = outputOf("compareLists", output);
  const next = at(done(state), { at: "compare", compared });
  return run(next, "workshop", { pack: state.pack, client: compared.client });
}

export const listsLoaded = (state: State, output: Output): Step =>
  only(at(done(state), { at: "result", loaded: outputOf("loadLists", output) }));
