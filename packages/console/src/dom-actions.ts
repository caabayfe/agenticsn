// What the page's controls mean, and what the console's answers are, read without trusting
// their shape. Kept apart from the browser so it is tested without one.

import type { RunEvent } from "./api";
import type { ConnectForm } from "./connect";
import type { Action } from "./flow";
import { isLimit } from "./limits";
import { listsChanged, listsPressed } from "./lists-actions";
import { read } from "./read";
import { offersIn, type Values } from "./tasks";
import { leading, noting } from "./workshop-actions";

interface Touched {
  // The control's data-set name.
  readonly name: string;
  readonly value: string;
  readonly checked: boolean;
}

// The text fields of the form that connects an instance, by their data-set name.
const CONNECT_TEXT: Readonly<Record<string, keyof ConnectForm>> = {
  "connect-url": "url",
  "connect-name": "name",
  "connect-username": "username",
  "connect-client": "clientId",
  "connect-path": "path",
};

const answered = (answers: Partial<ConnectForm>): Action => ({ type: "connect-answer", answers });

// A control of the form that connects an instance.
function connecting(touched: Touched): Action | null {
  const { name, value, checked } = touched;
  const field = Object.hasOwn(CONNECT_TEXT, name) ? CONNECT_TEXT[name] : undefined;
  if (field !== undefined) return answered({ [field]: value });
  if (name === "connect-read-only") return answered({ readOnly: checked });
  const isKind = value === "development" || value === "test" || value === "production";
  return name === "connect-kind" && isKind ? answered({ kind: value }) : null;
}

// A control of the Settings page.
function remembering(touched: Touched): Action | null {
  const { name, value, checked } = touched;
  if (name === "settings-licence") {
    return { type: "settings-licence", licence: value, on: checked };
  }
  const field = (["workspaces", "accelerators", "data"] as const).find(
    (f) => name === `settings-${f}`,
  );
  return field === undefined ? null : { type: "settings-answer", answers: { [field]: value } };
}

// A field of a command's form: named by its option.
function filling({ name, value, checked }: Touched): Action | null {
  if (name === "task-not-client") return { type: name, on: checked };
  const [kind, field = ""] = name.split(":");
  if (field === "") return null;
  if (kind === "task-tick") return { type: "task-answer", field, value: checked };
  return kind === "task" ? { type: "task-answer", field, value } : null;
}

// A select, a tick or a field that changed.
export function changed(touched: Touched): Action | null {
  const { name, value, checked } = touched;
  if (name.startsWith("connect-")) return connecting(touched);
  if (name.startsWith("settings-")) return remembering(touched);
  if (name.startsWith("task")) return filling(touched);
  if (name.startsWith("workshop-")) return noting(touched);
  if (name.startsWith("lists-")) return listsChanged(name, value);
  switch (name) {
    case "instance":
      return value === "" ? null : { type: "choose", instance: value };
    case "pack":
      return value === "" ? null : { type: "choose", pack: value };
    case "module":
      return { type: "tick", module: value, on: checked };
    case "licence":
      return { type: "licence", licence: value, on: checked };
    case "allow":
      return isLimit(value) ? { type: name, limit: value, on: checked } : null;
    case "pick":
      return { type: name, process: value, on: checked };
    case "step-done":
      return { type: name, step: value, on: checked };
    case "pick-module":
      return { type: name, module: value, on: checked };
    case "data":
      return value === "demo" || value === "folder"
        ? { type: "answer", answers: { data: value } }
        : null;
    case "folder":
      return { type: "answer", answers: { folder: value } };
    case "not-client":
      return { type: "answer", answers: { notClient: checked } };
    case "no-licences":
      return { type: "answer", answers: { noLicences: checked } };
    case "gentle":
      return { type: "pace", gentle: checked };
    case "domain":
      return { type: "answer", answers: { domain: value } };
    default:
      return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string => typeof value === "string";

const BUTTONS = [
  "clear",
  "install-all",
  "install-ticked",
  "read-again",
  "all-licences",
  "close-panel",
  "show-run",
  "sign-in",
  "refresh",
  "plan",
  "approve",
  "continue",
  "stop",
  "board",
  "close",
  "add-instance",
  "connect",
  "connect-edit",
  "all-instances",
  "open-settings",
  "tasks",
  "task-confirm",
  "task-edit",
] as const;

// An instance in the list of every instance: its workspace and its name, as the list wrote
// them in the button. A workspace with no instance yet has no name.
function placed(name: string, value: string): Action | null {
  if (name !== "open-instance" && name !== "finish-instance") return null;
  try {
    const at: unknown = JSON.parse(value);
    const workspace = read(at, "workspace");
    const instance = read(at, "instance");
    if (!isText(workspace) || workspace === "") return null;
    if (name === "open-instance") {
      return { type: name, workspace, instance: isText(instance) ? instance : null };
    }
    return isText(instance) ? { type: name, workspace, instance } : null;
  } catch {
    return null;
  }
}

const isValue = (entry: [string, unknown]): entry is [string, string | boolean] =>
  isText(entry[1]) || typeof entry[1] === "boolean";

// A button that opens a command, with what fills it in.
function opening(name: string, value: string): Action | null {
  if (name !== "task") return null;
  try {
    const at: unknown = JSON.parse(value);
    const command = read(at, "name");
    const given = read(at, "values");
    if (!isText(command)) return null;
    const values: Values = Object.fromEntries(
      isRecord(given) ? Object.entries(given).filter(isValue) : [],
    );
    return { type: "task", name: command, values, run: read(at, "run") === true };
  } catch {
    return null;
  }
}

// A button that arranges the board, by its data-do name and its value.
function arranging(name: string, value: string): Action | null {
  if (name === "group") {
    return value === "process" || value === "licence" ? { type: "group", by: value } : null;
  }
  if (name === "show")
    return value === "all" || value === "left" ? { type: "show", show: value } : null;
  if (name === "fold") return { type: "fold", group: value };
  if (name === "select") return { type: "select", on: value === "on" };
  return name === "unfold-all" ? { type: "unfold-all", on: value === "on" } : null;
}

// A button of an install: the accelerator it is from, what it installs, or whose sheet it opens.
function installing(name: string, value: string): Action | null {
  if (name === "how") return { type: "how", module: value === "" ? null : value };
  if (value === "") return null;
  if (name === "open-pack") return { type: "choose", pack: value };
  if (name === "install") return { type: "install", module: value };
  return name === "install-group" ? { type: "install-group", group: value } : null;
}

// A button of the choice by process (ADR-0080), or the checklist's (ADR-0081).
function picking(name: string, value: string): Action | null {
  if (name === "checklist") return { type: name };
  if (name === "choose-install" || name === "pick-done" || name === "pick-again") {
    return { type: name };
  }
  if (name === "pick-all") return { type: name, on: value === "on" };
  return name === "pick-open" ? { type: name, process: value } : null;
}

// A button, by its data-do name.
export function clicked(name: string, value: string): Action | null {
  // A module's sheet by its id; the accelerator's own without one.
  if (name === "about") return { type: "about", module: value === "" ? null : value };
  const arranged =
    arranging(name, value) ??
    installing(name, value) ??
    picking(name, value) ??
    placed(name, value) ??
    leading(name, value) ??
    listsPressed(name, value) ??
    opening(name, value);
  if (arranged !== null) return arranged;
  const known = BUTTONS.find((button) => button === name);
  return known === undefined ? null : { type: known };
}

function isRunEvent(value: unknown): value is RunEvent {
  const type = read(value, "type");
  if (type === "progress") return isText(read(value, "message"));
  if (type === "secret") return isText(read(value, "prompt"));
  if (type === "result") return isRecord(read(value, "output")) && isText(read(value, "text"));
  return type === "error" && ["code", "message", "hint"].every((k) => isText(read(value, k)));
}

// One event of a run's stream; null for anything else.
export function runEvent(data: string): RunEvent | null {
  try {
    const parsed: unknown = JSON.parse(data);
    return isRunEvent(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

// What the console offers, from its list of use cases: its version, the workspace it serves
// for the page, and the instances it offers `accelerator install` for. It offers a use case
// that changes an instance only for development instances (ADR-0012), so the page asks instead
// of deciding.
export function catalog(list: unknown): Action | null {
  const version = read(list, "version");
  const useCases = read(list, "useCases");
  if (!isText(version) || !Array.isArray(useCases)) return null;
  const install = useCases.find((u) => read(u, "name") === "accelerator install");
  const instances = read(read(read(read(install, "input"), "properties"), "instance"), "enum");
  const installOn = Array.isArray(instances) ? instances.filter(isText) : [];
  const served = read(list, "workspace");
  return {
    type: "catalog",
    version,
    installOn,
    offers: offersIn(useCases),
    workspace: isText(served) ? served : null,
  };
}

// The workspace a page's address names after its #, and the address for a workspace. The
// address is what a reload finds it by: which one is open is a tab's, not the person's settings.
const WORKSPACE_MARK = "#workspace=";
const RUN_MARK = "&run=";

function named(hash: string): readonly [workspace: string, run: string] | null {
  if (!hash.startsWith(WORKSPACE_MARK)) return null;
  const [workspace = "", run = ""] = hash.slice(WORKSPACE_MARK.length).split(RUN_MARK);
  try {
    return [decodeURIComponent(workspace), decodeURIComponent(run)];
  } catch {
    return null;
  }
}

export const workspaceIn = (hash: string): string | undefined => named(hash)?.[0] || undefined;

// The install the page was following, to find it again (ADR-0079).
export const runIn = (hash: string): string | undefined => named(hash)?.[1] || undefined;

export const hashFor = (workspace: string | null, run: string | null = null): string =>
  workspace === null
    ? ""
    : `${WORKSPACE_MARK}${encodeURIComponent(workspace)}${run === null ? "" : `${RUN_MARK}${encodeURIComponent(run)}`}`;
