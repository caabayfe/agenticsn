// Installing from the page (ADR-0077): one button, one panel, one confirm. What an install
// needs, what its plan holds and how it continues are the use cases' to say (ADR-0071).
import type { Answers } from "./answers";
import { type InstallInput, outputOf } from "./api";
import {
  allLicences,
  answer,
  answered,
  ask,
  askChoice,
  installAll,
  installGroup,
  installOne,
  toggled,
} from "./flow-ask";
import { checklistStep } from "./flow-checklist";
import { heldBack } from "./flow-form";
import { askedAgain, found } from "./flow-rejoin";
import type { Panel } from "./panel";
import { asking, canInstall, only, readBoard, run, type State, type Step } from "./state";

export type InstallAction =
  | { readonly type: "install"; readonly module: string }
  // Every module of a group that can be installed, its demo modules left out.
  | { readonly type: "install-group"; readonly group: string }
  // Every module of the accelerator that can be, its demo modules left out (ADR-0079).
  | { readonly type: "install-all" }
  | { readonly type: "install-ticked" }
  | { readonly type: "answer"; readonly answers: Partial<Answers> }
  | { readonly type: "licence"; readonly licence: string; readonly on: boolean }
  // The client has every licence the install asks about.
  | { readonly type: "all-licences" }
  // Checks the install again: makes its plan another time.
  | { readonly type: "plan" }
  | { readonly type: "approve" }
  // Whether the install rests between modules and waits for the instance (ADR-0079).
  | { readonly type: "pace"; readonly gentle: boolean }
  // Does what a stop asks for, where the page can: the instance is read again.
  | { readonly type: "read-again" }
  // The run of the install, to find it again after a reload; and that it could not be.
  | { readonly type: "following"; readonly run: string }
  // What the console says the followed run was asked.
  | { readonly type: "asked"; readonly input: InstallInput }
  | { readonly type: "not-followed" }
  // What the run the address names was asked; null when it is no install, or is held no longer.
  | { readonly type: "found"; readonly input: InstallInput | null }
  | { readonly type: "continue" }
  | { readonly type: "close-panel" }
  // Opens the panel again on the install that is running.
  | { readonly type: "show-run" }
  // A module's sheet beside its install; null closes it.
  | { readonly type: "how"; readonly module: string | null };

const TYPES: readonly string[] = [
  "install",
  "install-group",
  "install-all",
  "install-ticked",
  "answer",
  "licence",
  "all-licences",
  "plan",
  "approve",
  "pace",
  "read-again",
  "following",
  "asked",
  "not-followed",
  "found",
  "continue",
  "close-panel",
  "show-run",
  "how",
];

export const isInstallAction = <A extends { readonly type: string }>(
  action: A | InstallAction,
): action is InstallAction => TYPES.includes(action.type);

type Output = Record<string, unknown>;

// The same plan again.
function plan(state: State): Step {
  const { panel } = state;
  if (panel?.kind !== "planning" && panel?.kind !== "plan") return only(state);
  const { chosen, selected, answers, input } = panel;
  const next: Panel = { kind: "planning", chosen, selected, answers, input };
  return run({ ...state, panel: next }, "plan", input, input);
}

const install = (state: State, chosen: readonly string[], input: InstallInput): Step =>
  run({ ...state, panel: { kind: "running", chosen, input }, how: null }, "install", input, input);

// Runs exactly the plan the panel shows: its id is the approval (ADR-0038).
function approve(state: State): Step {
  const { panel } = state;
  if (panel?.kind !== "plan" || panel.plan.problems.length > 0) return only(state);
  const input = { ...panel.input, sync: false, confirm: panel.plan.planId, pace: panel.pace };
  return install(state, panel.chosen, input);
}

// An install that stopped continues by running it again (ADR-0038): the one the panel holds, or
// the one the board says has not finished.
function continued(state: State): Step {
  const { panel, board } = state;
  const stopped = panel?.kind === "result" && panel.result.stopped !== null;
  if (stopped || panel?.kind === "running") return install(state, panel.chosen, panel.input);
  const unfinished = board?.unfinished ?? null;
  const input = unfinished?.continueWith ?? null;
  return panel === null && unfinished !== null && input !== null && canInstall(state)
    ? install(state, unfinished.modules, input)
    : only(state);
}

// Closing the panel stops a check, which is only for the panel, and never an install.
function close(state: State): Step {
  const { working } = state;
  const closed: State = { ...state, panel: null, how: null, failure: null };
  const checking = working !== null && ["choice", "plan", "signIn", "how"].includes(working.asked);
  if (state.panel === null || !checking || working.stopping) return only(closed);
  return {
    state: { ...closed, working: { ...working, stopping: true } },
    effects: [{ kind: "cancel", asked: working.asked }],
  };
}

function showRun(state: State): Step {
  const { working, panel } = state;
  const input = working?.input ?? null;
  if (panel !== null || working?.asked !== "install" || input === null) return only(state);
  return only({ ...state, panel: { kind: "running", chosen: input.modules ?? [], input } });
}

function how(state: State, module: string | null): Step {
  const { pack, panel } = state;
  if (module === null) return only({ ...state, how: null });
  return pack === null || panel === null ? only(state) : run(state, "how", { pack, module });
}

export function installStep(state: State, action: InstallAction): Step {
  switch (action.type) {
    case "install":
      return installOne(state, action.module);
    case "install-group":
      return installGroup(state, action.group);
    case "install-all":
      return installAll(state);
    case "install-ticked":
      return ask(state, state.ticked);
    case "answer":
      return answer(state, (answers) => answered(answers, action.answers));
    case "licence":
      return answer(state, (answers) => ({
        ...answers,
        licences: toggled(answers.licences, action.licence, action.on),
        ...(action.on ? { noLicences: false } : {}),
      }));
    case "all-licences":
      return allLicences(state);
    case "plan":
      return plan(state);
    case "approve":
      return approve(state);
    case "pace":
      return state.panel?.kind === "plan"
        ? only({ ...state, panel: { ...state.panel, pace: action.gentle ? "gentle" : "steady" } })
        : only(state);
    case "read-again":
      return state.instance === null
        ? only(state)
        : run(state, "pull", { instance: state.instance });
    case "following":
      return only({ ...state, following: action.run });
    case "asked":
      return askedAgain(state, action.input);
    case "found":
      return found(state, action.input);
    case "not-followed":
      return only({ ...state, working: null, panel: null, following: null });
    case "continue":
      return continued(state);
    case "close-panel":
      return close(state);
    case "show-run":
      return showRun(state);
    case "how":
      return how(state, action.module);
  }
}

export function planned(state: State, output: Output, text: string): Step {
  const { panel } = state;
  const next: State = { ...state, working: null };
  if (panel?.kind !== "planning") return only(next);
  const plan = outputOf("plan", output);
  return only({ ...next, panel: { ...panel, kind: "plan", plan, text, pace: plan.pace } });
}

// The install ended, or it waits for the person to approve its plan (ADR-0082); whether its panel is open or not. The modules are read again: the list
// shows what the reports now say.
export function installed(state: State, output: Output, text: string): Step {
  const input = state.working?.input ?? null;
  if (input === null) return only({ ...state, working: null });
  const held = heldBack(state, output, text);
  if (held !== null) return held;
  const chosen = state.panel?.chosen ?? input.modules ?? [];
  const panel: Panel = {
    kind: "result",
    chosen,
    input,
    result: outputOf("install", output),
    text,
  };
  const ended = { ...state, working: null, panel, following: null };
  return readBoard({ ...ended, ticked: [], selecting: false });
}

// An install whose run was lost may have changed the instance: the modules are read again, and
// what went wrong stays said.
export function lost(state: State): Step {
  const { pack, instance, failure } = state;
  if (pack === null || instance === null) return only(state);
  const working = {
    asked: "board",
    lines: [],
    secret: null,
    stopping: false,
    input: null,
  } as const;
  return {
    state: { ...state, failure, working, following: null },
    effects: [asking(state, "board", { pack, instance })],
  };
}

// What was read of the instance is brought into the workspace too, where a stop asked for it.
export function pulled(state: State): Step {
  const { panel, instance } = state;
  const next: State = { ...state, working: null };
  const asked = panel?.kind === "result" && panel.result.stop?.action === "read-again";
  return asked && instance !== null ? run(next, "merge", { instance }) : readBoard(next);
}

export const howSaid = (state: State, output: Output): Step =>
  only({
    ...state,
    working: null,
    how: state.panel === null ? null : outputOf("how", output),
  });

// After a sign-in the page asks again what it was showing: the form, or the board.
export function signedIn(state: State): Step {
  const { panel } = state;
  const next: State = { ...state, working: null };
  if (panel?.kind === "form") return askChoice(next, panel.answers);
  // Signed in to have the checklist's settings read: they are.
  return state.screen.kind === "checklist"
    ? checklistStep(next, { type: "checklist" })
    : readBoard(next);
}
