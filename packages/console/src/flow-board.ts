// How the person arranges the board: the grouping, what is shown, what is folded, whose details
// are open. None of it asks the console anything.
import { type GroupBy, groupsOf, type Show } from "./groups";
import { only, type State, type Step } from "./state";

export type BoardAction =
  | { readonly type: "group"; readonly by: GroupBy }
  | { readonly type: "show"; readonly show: Show }
  | { readonly type: "fold"; readonly group: string }
  // Opens every group of the grouping, or none.
  | { readonly type: "unfold-all"; readonly on: boolean }
  | { readonly type: "search"; readonly text: string }
  // Starts or stops choosing several modules; stopping forgets the ones chosen.
  | { readonly type: "select"; readonly on: boolean };

const TYPES: readonly string[] = ["group", "show", "fold", "unfold-all", "search", "select"];

export const isBoardAction = <A extends { readonly type: string }>(
  action: A | BoardAction,
): action is BoardAction => TYPES.includes(action.type);

// What a run being followed still lets through: these change nothing but the view.
export const ARRANGING: readonly BoardAction["type"][] = [
  "group",
  "show",
  "fold",
  "unfold-all",
  "search",
];

export function boardStep(state: State, action: BoardAction): Step {
  switch (action.type) {
    case "group":
      return only({ ...state, groupBy: action.by, unfolded: [] });
    case "show":
      return only({ ...state, show: action.show });
    case "fold": {
      const unfolded = state.unfolded.includes(action.group)
        ? state.unfolded.filter((g) => g !== action.group)
        : [...state.unfolded, action.group];
      return only({ ...state, unfolded });
    }
    case "unfold-all": {
      const all = state.board === null ? [] : groupsOf(state.board, state.groupBy);
      return only({ ...state, unfolded: action.on ? all.map((g) => g.key) : [] });
    }
    case "search":
      return only({ ...state, query: action.text });
    case "select":
      return only({ ...state, selecting: action.on, ticked: [] });
  }
}
