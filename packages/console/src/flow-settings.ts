// What the console remembers for the person (ADR-0076): the folders and the licences they
// answered. `settings show` gives them and `settings save` checks and keeps them; the page holds
// only what is being typed.

import { type Answers, NO_ANSWERS } from "./answers";
import { outputOf, type RunName, type Settings, type SettingsInput } from "./api";
import { instanceInUse } from "./in-use";
import type { SettingsForm } from "./settings-form";
import { asking, type Effect, only, readBoard, reading, run, type State, type Step } from "./state";

export type SettingsAction =
  | { readonly type: "open-settings" }
  | { readonly type: "settings-answer"; readonly answers: Partial<SettingsForm> }
  | { readonly type: "settings-licence"; readonly licence: string; readonly on: boolean }
  | { readonly type: "save-settings" };

const TYPES: readonly string[] = [
  "open-settings",
  "settings-answer",
  "settings-licence",
  "save-settings",
];

export const isSettingsAction = <A extends { readonly type: string }>(
  action: A | SettingsAction,
): action is SettingsAction => TYPES.includes(action.type);

// The licences saved for the instance and accelerator in use; null when none ever were.
function savedLicences(state: State): readonly string[] | null {
  const url = instanceInUse(state)?.url;
  const saved = state.settings?.licences.find((l) => l.url === url && l.pack === state.pack);
  return saved?.licences ?? null;
}

// The one accelerator the person answered for on the instance in use, if there is just one: the
// page opens on it (ADR-0079).
export function usedBefore(state: State): string | null {
  const url = instanceInUse(state)?.url;
  const [only, ...others] = (state.settings?.licences ?? []).filter((l) => l.url === url);
  return only === undefined || others.length > 0 ? null : only.pack;
}

// Opens the page on it once the settings are read, where none is chosen yet.
function opened(state: State): Step {
  const pack = state.packs?.find((p) => p.id === usedBefore(state))?.id;
  const free = state.pack === null && state.working === null && state.screen.kind === "board";
  return pack === undefined || !free ? only(state) : readBoard({ ...state, pack });
}

// What an install's questions start from. They are still asked: the person sees each answer. The
// files the workshop made a moment ago come before the folder of all clients.
export const remembered = (state: State): Answers => ({
  ...NO_ANSWERS,
  licences: savedLicences(state) ?? [],
  folder: state.workshop.made?.folder ?? state.settings?.data ?? "",
});

const formOf = (state: State, settings: Settings): SettingsForm => ({
  workspaces: settings.workspaces.saved ?? "",
  accelerators: settings.accelerators.saved ?? "",
  data: settings.data ?? "",
  licences: (state.board?.licences.length ?? 0) === 0 ? null : (savedLicences(state) ?? []),
});

function open(state: State): Step {
  const { settings } = state;
  const form = settings === null ? null : formOf(state, settings);
  const shown: State = {
    ...state,
    panel: null,
    how: null,
    failure: null,
    screen: { kind: "settings", form, saved: false },
  };
  return { state: shown, effects: [asking(shown, "settings", {})] };
}

function edited(state: State, change: (form: SettingsForm) => SettingsForm): Step {
  const { screen } = state;
  return screen.kind === "settings" && screen.form !== null
    ? only({ ...state, screen: { ...screen, form: change(screen.form), saved: false } })
    : only(state);
}

function save(state: State): Step {
  const { screen, instance, pack } = state;
  if (screen.kind !== "settings" || screen.form === null) return only(state);
  const { workspaces, accelerators, data, licences } = screen.form;
  const input: SettingsInput = {
    workspaces,
    accelerators,
    data,
    ...(licences === null || instance === null || pack === null
      ? {}
      : { instance, pack, licences: [...licences] }),
  };
  return run(state, "saveSettings", { ...input });
}

export function settingsStep(state: State, action: SettingsAction): Step {
  switch (action.type) {
    case "open-settings":
      return open(state);
    case "settings-answer":
      return edited(state, (form) => ({ ...form, ...action.answers }));
    case "settings-licence":
      return edited(state, (form) => ({
        ...form,
        licences: [
          ...(form.licences ?? []).filter((l) => l !== action.licence),
          ...(action.on ? [action.licence] : []),
        ],
      }));
    case "save-settings":
      return save(state);
  }
}

// Keeps the licences an install was just told, when they are not the ones kept already.
export function keepLicences(state: State, given: readonly string[]): readonly Effect[] {
  const { instance, pack } = state;
  const kept = savedLicences(state);
  const same = kept !== null && [...kept].sort().join() === [...given].sort().join();
  if (same || instance === null || pack === null) return [];
  return [asking(state, "keepLicences", { instance, pack, licences: [...given] })];
}

type Output = Record<string, unknown>;
type Kept = "settings" | "saveSettings" | "keepLicences";

const withSettings = (state: State, asked: Kept, output: Output): State => ({
  ...state,
  settings: outputOf(asked satisfies RunName, output),
});

// Read, or kept in passing: an open form is only filled in when it was waiting for them.
export const settingsRead =
  (asked: Kept) =>
  (state: State, output: Output): Step => {
    const next = withSettings(state, asked, output);
    const { screen, settings } = next;
    return screen.kind === "settings" && screen.form === null && settings !== null
      ? only({ ...next, screen: { ...screen, form: formOf(next, settings) } })
      : opened(next);
  };

// Saved: the workspace is read again, as its accelerators may now be others.
export function settingsSaved(state: State, output: Output): Step {
  const next = withSettings({ ...state, working: null }, "saveSettings", output);
  const { screen, settings } = next;
  if (screen.kind !== "settings" || settings === null) return only(next);
  const shown: State = {
    ...next,
    screen: { ...screen, form: formOf(next, settings), saved: true },
  };
  return shown.workspace === null ? only(shown) : reading(shown);
}
