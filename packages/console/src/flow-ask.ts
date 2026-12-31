// What the install panel asks (ADR-0077): which modules, and the person's answers. Which questions
// there are is `accelerator status`' to say.
import type { Answers } from "./answers";
import { outputOf, type Status } from "./api";
import { remembered } from "./flow-settings";
import { groupsOf } from "./groups";
import type { Panel } from "./panel";
import {
  asking,
  canInstall,
  only,
  run,
  type State,
  type Step,
  selectable,
  tickedWithOthers,
  whole,
} from "./state";

// Opens the form of an install, with the answers given so far: at first, the ones this computer
// remembers (ADR-0076). `first`: it goes on by itself when there is nothing to ask.
export function openForm(
  state: State,
  chosen: readonly string[],
  answers: Answers,
  first = false,
): Step {
  const panel: Panel = { kind: "form", chosen, answers, asks: null, again: false, first };
  const step = askChoice({ ...state, failure: null, how: null, panel, madeFiles: [] }, answers);
  const { pack } = state;
  // Which files the workshop made for this accelerator: read beside the rest, never waited for.
  return state.packs?.find((p) => p.id === pack)?.workshop === true
    ? { ...step, effects: [asking(state, "madeFiles", { pack }), ...step.effects] }
    : step;
}

// The files there are to choose from. The folder of all clients is then nobody's data: what the
// person typed, and the files just made, stay.
export function filesListed(state: State, output: Record<string, unknown>): Step {
  const { made } = outputOf("madeFiles", output);
  const next: State = { ...state, madeFiles: made };
  const { panel } = next;
  if (panel?.kind !== "form" || made.length === 0) return only(next);
  const { answers } = panel;
  return answers.folder !== state.settings?.data
    ? only(next)
    : only({ ...next, panel: { ...panel, answers: { ...answers, folder: "" } } });
}

// Installs the modules the person named.
export const ask = (state: State, chosen: readonly string[]): Step =>
  chosen.length === 0 || !canInstall(state)
    ? only(state)
    : openForm(state, chosen, remembered(state), true);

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

export const toggled = <T extends string>(list: readonly T[], value: T, on: boolean): T[] => [
  ...list.filter((v) => v !== value),
  ...(on ? [value] : []),
];

// Asks what the form comes to, with the answers as they are now. While it is being asked, the next
// answer is only noted: the console is asked again once it has replied.
export function askChoice(state: State, answers: Answers): Step {
  const { panel, pack, instance } = state;
  if (panel?.kind !== "form") return only(state);
  const again = state.working?.asked === "choice";
  const next: State = { ...state, panel: { ...panel, answers, again } };
  if (again) return only(next);
  const { picks, licences } = answers;
  const asked =
    picks === null
      ? { modules: [...panel.chosen] }
      : { processes: [...picks.processes], without: [...picks.without], licences: [...licences] };
  return run(next, "choice", { pack, instance, ...asked });
}

// Whether the panel shows what the form comes to as it is now.
export const choiceKnown = (state: State): boolean =>
  state.panel?.kind === "form" &&
  state.panel.asks !== null &&
  state.working === null &&
  state.failure === null;

export function answer(state: State, change: (answers: Answers) => Answers): Step {
  const { panel } = state;
  if (panel?.kind !== "form") return only(state);
  const answers = change(panel.answers);
  // Only the licences change what the picks come to, and they change nothing of modules named.
  const same = answers.picks === null || answers.licences.join() === panel.answers.licences.join();
  return same ? only({ ...state, panel: { ...panel, answers } }) : askChoice(state, answers);
}

// Every licence the install asks about: the accelerator's by process, else those its modules need.
export const licencesAsked = (
  { board }: State,
  { answers, asks }: Extract<Panel, { readonly kind: "form" }>,
): Status["licences"] =>
  answers.picks !== null
    ? (board?.licences ?? [])
    : (asks?.needs.flatMap((n) => n.licences ?? []) ?? []);

// All of them ticked: a licence that includes others is ticked with them.
export function allLicences(state: State): Step {
  const { panel } = state;
  if (panel?.kind !== "form") return only(state);
  const licences = licencesAsked(state, panel).map((l) => l.id);
  return answer(state, (answers) => ({ ...answers, licences, noLicences: false }));
}
