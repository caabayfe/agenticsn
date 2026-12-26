// The one form of an install (ADR-0082): the licences, the processes, the data and what
// the set-up may do are answered together. With something allowed it installs at once, and the
// console asks again only for what the plan does past that; with nothing allowed it shows the plan.
import { type Answers, installInput, NO_ANSWERS, unanswered } from "./answers";
import { type InstallInput, outputOf } from "./api";
import { choiceKnown } from "./flow-ask";
import { keepLicences } from "./flow-settings";
import type { Panel } from "./panel";
import { only, run, type State, type Step } from "./state";

type Form = Extract<Panel, { readonly kind: "form" }>;

const WORDS = {
  "sign-in": "sign in",
  licences: "answer the licences",
  "data-source": "finish the questions about the data",
  domain: "choose the domain",
} as const;

// What the form still waits for, in the order it asks. The folder's text reaches the state only
// when the person acts, so the view asks with `folderGiven` true whether the button works.
export function missing(state: State, { answers, asks }: Form, folderGiven?: boolean): string[] {
  const { needs = [], modules = [], unknown = [] } = asks ?? {};
  const open = unanswered({ needs }, answers, folderGiven);
  // By process the licences decide what can be picked: they are asked before anything needs one.
  const byProcess = answers.picks !== null && (state.board?.licences.length ?? 0) > 0;
  const licences = byProcess && answers.licences.length === 0 && !answers.noLicences;
  return [
    ...(open.includes("sign-in") ? [WORDS["sign-in"]] : []),
    ...(licences ? [WORDS.licences] : []),
    ...(modules.length === 0 || unknown.length > 0 ? ["pick what to install"] : []),
    ...open.filter((kind) => kind !== "sign-in").map((kind) => WORDS[kind]),
  ];
}

export function formDone(state: State): Step {
  const { panel, board, pack, instance } = state;
  if (panel?.kind !== "form" || board === null || pack === null || instance === null) {
    return only(state);
  }
  const { answers, asks } = panel;
  if (asks === null || !choiceKnown(state) || missing(state, panel).length > 0) {
    return only(state);
  }
  const chosen = asks.modules;
  const asked = { needs: asks.needs, licences: board.licences };
  const input = installInput({ pack, instance, modules: chosen }, { status: asked, answers });
  const { selected } = asks;
  const started =
    answers.allow.length === 0
      ? planning(state, { chosen, selected, answers, input })
      : atOnce(state, { chosen, answers, selected, input });
  const kept = input.licences === undefined ? [] : keepLicences(state, input.licences);
  return { ...started, effects: [...kept, ...started.effects] };
}

type Planning = Extract<Panel, { readonly kind: "planning" }>;
const planning = (state: State, asked: Omit<Planning, "kind">): Step =>
  run(
    { ...state, how: null, panel: { kind: "planning", ...asked } },
    "plan",
    asked.input,
    asked.input,
  );

function atOnce(
  state: State,
  form: {
    readonly chosen: readonly string[];
    readonly answers: Answers;
    readonly selected: readonly string[];
    readonly input: InstallInput;
  },
): Step {
  const { chosen, answers, selected } = form;
  const input = { ...form.input, allow: [...answers.allow] };
  const panel: Panel = { kind: "running", chosen, input, form: { answers, selected } };
  return run({ ...state, how: null, panel }, "install", input, input);
}

// An install that changed nothing, because its plan does more than was allowed or is blocked: the
// person reads the plan and approves it by its id, as they do without limits (ADR-0038).
export function heldBack(state: State, output: Record<string, unknown>, text: string): Step | null {
  const plan = outputOf("install", output);
  const { panel } = state;
  const asked = state.working?.input ?? null;
  if (plan.reportPath !== null || plan.stopped !== null) return null;
  if (asked === null) return null;
  const { allow: _, ...input } = asked;
  const form = panel?.kind === "running" ? panel.form : undefined;
  return only({
    ...state,
    working: null,
    following: null,
    panel: {
      kind: "plan",
      chosen: panel?.chosen ?? input.modules ?? [],
      selected: form?.selected ?? plan.modules,
      answers: form?.answers ?? NO_ANSWERS,
      input,
      plan,
      text,
      pace: plan.pace,
    },
  });
}
