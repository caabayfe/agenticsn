// How the person arranges the board: the grouping, what is shown, what is folded, whose details
// are open. None of it asks the console anything.
import { type GroupBy, groupsOf, type Show } from "./groups";
import { only, type State, type Step, tickedWithOthers } from "./state";

export type BoardAction =
  | { readonly type: "group"; readonly by: GroupBy }
  | { readonly type: "show"; readonly show: Show }
  | { readonly type: "fold"; readonly group: string }
  // Folds every group of the grouping, or none.
  | { readonly type: "fold-all"; readonly on: boolean }
  | { readonly type: "detail"; readonly module: string }
  // Ticks every module of a group that can be ticked, its demo modules left out.
  | { readonly type: "tick-group"; readonly group: string };

const TYPES: readonly string[] = ["group", "show", "fold", "fold-all", "detail", "tick-group"];

export const isBoardAction = <A extends { readonly type: string }>(
  action: A | BoardAction,
): action is BoardAction => TYPES.includes(action.type);

// What a run being followed still lets through: these change nothing but the view.
export const ARRANGING: readonly BoardAction["type"][] = [
  "group",
  "show",
  "fold",
  "fold-all",
  "detail",
];

function tickGroup(state: State, key: string): Step {
  const { board } = state;
  const group =
    board === null ? undefined : groupsOf(board, state.groupBy).find((g) => g.key === key);
  const added = (group?.modules ?? [])
    .filter((m) => tickedWithOthers(state, m) && !state.ticked.includes(m.id))
    .map((m) => m.id);
  return only({ ...state, ticked: [...state.ticked, ...added] });
}

export function boardStep(state: State, action: BoardAction): Step {
  switch (action.type) {
    case "group":
      return only({ ...state, groupBy: action.by, folded: [] });
    case "show":
      return only({ ...state, show: action.show });
    case "fold": {
      const folded = state.folded.includes(action.group)
        ? state.folded.filter((g) => g !== action.group)
        : [...state.folded, action.group];
      return only({ ...state, folded });
    }
    case "fold-all": {
      const all = state.board === null ? [] : groupsOf(state.board, state.groupBy);
      return only({ ...state, folded: action.on ? all.map((g) => g.key) : [] });
    }
    case "detail":
      return only({ ...state, opened: state.opened === action.module ? null : action.module });
    case "tick-group":
      return tickGroup(state, action.group);
  }
}
