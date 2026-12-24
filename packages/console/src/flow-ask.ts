// What the install panel asks (ADR-0077): which modules, and the person's answers. Which questions
// there are is `accelerator status`' to say.
import type { Answers } from "./answers";
import { remembered } from "./flow-settings";
import { groupsOf } from "./groups";
import type { Panel } from "./panel";
import {
  canInstall,
  only,
  run,
  type State,
  type Step,
  selectable,
  tickedWithOthers,
  whole,
} from "./state";

// Asks what the install of these modules needs, keeping the answers given so far: at first, the
// ones this computer remembers (ADR-0076).
export function ask(
  state: State,
  chosen: readonly string[],
  answers: Answers = remembered(state),
): Step {
  const { pack, instance } = state;
  if (chosen.length === 0 || !canInstall(state)) return only(state);
  const panel: Panel = { kind: "asking", chosen, answers };
  // Licences answered with the processes are not asked again (ADR-0080).
  const licences = answers.picks === null ? {} : { licences: [...answers.licences] };
  const input = { pack, instance, modules: [...chosen], ...licences };
  return run({ ...state, panel, how: null }, "needs", input);
}

export function installOne(state: State, id: string): Step {
  const module = state.board?.modules.find((m) => m.id === id);
  return module === undefined || !selectable(state, module) ? only(state) : ask(state, [id]);
}

// Everything the instance can take now, its demo modules left out: the whole accelerator.
export const installAll = (state: State): Step =>
  ask(
    state,
    whole(state).map((m) => m.id),
  );

export function installGroup(state: State, key: string): Step {
  const { board } = state;
  if (board === null) return only(state);
  const group = groupsOf(board, state.groupBy).find((g) => g.key === key);
  const ids = (group?.modules ?? []).filter((m) => tickedWithOthers(state, m)).map((m) => m.id);
  return ask(state, ids);
}

// An answer. Choosing the data source asks again whose instance it is: saying so for one choice
// says nothing for the next. A client with none of the licences has no licence ticked.
export const answered = (answers: Answers, given: Partial<Answers>): Answers => ({
  ...answers,
  ...(given.data === undefined ? {} : { notClient: false }),
  ...(given.noLicences === true ? { licences: [] } : {}),
  ...given,
});

export const toggled = (list: readonly string[], value: string, on: boolean): string[] => [
  ...list.filter((v) => v !== value),
  ...(on ? [value] : []),
];

export function answer(state: State, change: (answers: Answers) => Answers): Step {
  const { panel } = state;
  return panel?.kind === "needs" || panel?.kind === "pick"
    ? only({ ...state, panel: { ...panel, answers: change(panel.answers) } })
    : only(state);
}

// Every licence the install asks about, ticked: a licence that includes others is ticked with them.
export function allLicences(state: State): Step {
  const { panel } = state;
  if (panel?.kind !== "needs" && panel?.kind !== "pick") return only(state);
  const asked =
    panel.kind === "pick"
      ? (state.board?.licences ?? [])
      : panel.status.needs.flatMap((n) => n.licences ?? []);
  const licences = asked.map((l) => l.id);
  return answer(state, (answers) => ({ ...answers, licences, noLicences: false }));
}
