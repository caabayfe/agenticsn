// The page in the browser: it turns clicks into actions, runs what a step asks of the console
// and paints the state. Everything it decides is in ../src, tested without a browser.

import type { InstallInput } from "../src/api";
import { installAsked } from "../src/asked";
import { LARGEST_FILE, stageOf } from "../src/client-data";
import {
  catalog,
  changed,
  clicked,
  hashFor,
  runEvent,
  runIn,
  workspaceIn,
} from "../src/dom-actions";
import {
  type Action,
  type Effect,
  INITIAL,
  type Painted,
  step,
  storyKey,
  tint,
  view,
} from "../src/index";
import { drawDiagrams, lightOnPointing } from "./diagram";
import { jumpWithinPage, measureHeader } from "./jumps";

let state = INITIAL;
const runs = new Map<string, string>();
const REGIONS = ["nav", "head", "main", "side", "panel"] as const;
const shown: Record<keyof Painted, string> = { nav: "", head: "", main: "", side: "", panel: "" };
// Where the person was on the board when they asked for a sheet: how far down, and on which
// button. Taken at the click: the run that fetches the sheet disables the button meanwhile, and
// not every browser gives a clicked button the keyboard.
let pressed = "";
const left = { sheet: false, at: 0, on: "", stage: stageOf(state.workshop.lists) };

// A sheet and a stage of the client's data are read from their top, and the board is found again
// where the person left it.
function place(): void {
  const stage = stageOf(state.workshop.lists);
  if (state.screen.kind === "lists" && stage !== left.stage) window.scrollTo(0, 0);
  left.stage = stage;
  const sheet = state.screen.kind === "sheet";
  if (sheet === left.sheet) return;
  left.sheet = sheet;
  if (sheet) {
    window.scrollTo(0, 0);
  } else {
    window.scrollTo(0, left.at);
    document.getElementById(left.on)?.focus({ preventScroll: true });
  }
}

// A sheet's flows are drawn where the browser has set their texts (ADR-0074): after the sheet
// is painted, and again when the window gives them another room.
function drawFlows(): void {
  const main = document.getElementById("main");
  if (main !== null && state.screen.kind === "sheet") {
    drawDiagrams(main, state.screen.sheet.blocks);
  }
  const panel = document.getElementById("panel");
  if (panel !== null && state.how !== null) drawDiagrams(panel, state.how.blocks);
}

// While the panel is open the page behind it takes no click and no key; the keyboard goes into
// the panel when it opens, and back to the button that opened it when it closes.
const behind = { open: false, on: "" };
// The field that last asked for the keyboard.
const asking = { field: "" };
function takePanel(): void {
  const open = state.panel !== null && !state.gone;
  for (const id of ["nav", "page"]) document.getElementById(id)?.toggleAttribute("inert", open);
  if (open === behind.open) return;
  behind.open = open;
  document.getElementById(open ? "panel-title" : behind.on)?.focus({ preventScroll: true });
}

// What a region that was just replaced needs: its height measured, its flows drawn, the keyboard
// in a field that asks for it, a run's newest line in sight.
function settle(region: keyof Painted, element: HTMLElement): void {
  if (region === "head") measureHeader();
  if (region === "main" || region === "panel") drawFlows();
  const wanted = element.querySelector("[autofocus]");
  if (wanted instanceof HTMLElement) wanted.focus();
  const lines = element.querySelector(".lines");
  if (lines !== null) lines.scrollTop = lines.scrollHeight;
}

// Replaces a region's markup. What the person had unfolded, where it has a name, stays unfolded.
function replace(element: HTMLElement, markup: string): void {
  const unfolded = [...element.querySelectorAll("details[open][id]")].map((d) => d.id);
  element.innerHTML = markup;
  for (const id of unfolded) document.getElementById(id)?.setAttribute("open", "");
}

// While a button of the mouse or the space bar is down the page is not repainted: the browser
// makes a click only of a press and a release on the same element, and an answer of the console
// that repaints between the two would lose the person's tick.
const press = { down: false, late: false };
function pressing(down: boolean): void {
  press.down = down;
  if (down || !press.late) return;
  press.late = false;
  // The click itself comes after the release.
  setTimeout(paint, 0);
}

// What had the keyboard when the console went to work: it is disabled until the answer is in.
let held = "";

function keyboardOn(): string {
  const { activeElement: on } = document;
  return on === null || on === document.body ? held : on.id;
}

function keepKeyboard(id: string): void {
  const before = id === "" ? null : document.getElementById(id);
  if (before !== document.activeElement) before?.focus();
  held = before === null || before === document.activeElement ? "" : id;
}

// Replaces only the regions whose markup changed, and keeps the keyboard where it was.
function paint(): void {
  if (press.down) {
    press.late = true;
    return;
  }
  const next = view(state);
  const focused = keyboardOn();
  // How far the person had read in the panel: its next stage may repaint what they read.
  const read = document.querySelector(".dbody")?.scrollTop ?? 0;
  // The panel slides in when it opens and not at each repaint: a click would miss what moves.
  const opens = state.panel !== null && !behind.open;
  document.getElementById("panel")?.classList.toggle("opening", opens);
  for (const region of REGIONS) {
    const element = document.getElementById(region);
    if (element === null || shown[region] === next[region]) continue;
    replace(element, next[region]);
    shown[region] = next[region];
    settle(region, element);
  }
  document.querySelector(".dbody")?.scrollTo(0, read);
  document.body.dataset["kind"] = tint(state);
  takePanel();
  // A field that has just appeared for the person to fill keeps the keyboard.
  const wanted = document.querySelector("[autofocus]")?.id ?? "";
  const appeared = wanted !== "" && wanted !== asking.field;
  asking.field = wanted;
  keepKeyboard(appeared ? "" : focused);
  place();
}

// The workspace the page serves stays in its address, so a reload finds it again.
function address(): void {
  const wanted = hashFor(state.workspace, state.following);
  if (window.location.hash === wanted) return;
  window.history.replaceState(null, "", wanted === "" ? window.location.pathname : wanted);
}

function dispatch(action: Action): void {
  if (action.type === "about") {
    left.at = window.scrollY;
    left.on = pressed;
  }
  if (!behind.open) behind.on = pressed;
  const next = step(state, action);
  state = next.state;
  paint();
  address();
  for (const effect of next.effects) void perform(effect);
}

const post = (path: string, body: unknown): Promise<Response> =>
  fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

// Follows a run's events until its result or its error. `lost`: what a run the console does not
// hold means.
function follow(
  asked: Extract<Effect, { kind: "run" }>["asked"],
  id: string,
  lost: Action = { type: "gone" },
): void {
  const source = new EventSource(`/api/runs/${id}/events`);
  source.onmessage = (message) => {
    const event = runEvent(String(message.data));
    if (event === null) return;
    if (event.type === "result" || event.type === "error") source.close();
    dispatch({ type: "event", asked, event });
  };
  source.addEventListener("asked", (message) => {
    const input = asked === "install" ? installAsked(String(message.data)) : null;
    if (input !== null) dispatch({ type: "asked", input });
  });
  source.onerror = () => {
    // The browser reconnects by itself and the console resumes after the last event it sent.
    // A stream it refuses is closed for good: the console stopped, or no longer holds the run.
    if (source.readyState === EventSource.CLOSED) dispatch(lost);
  };
}

// Reads what a run was asked, the first thing its events say, and stops there.
function look(run: string): void {
  const source = new EventSource(`/api/runs/${run}/events`);
  const said = (input: InstallInput | null) => {
    source.close();
    dispatch({ type: "found", input });
  };
  source.addEventListener("asked", (message) => said(installAsked(String(message.data))));
  source.onerror = () => said(null);
}

// Asks the console what it offers, in the workspace the page serves when it has one.
async function ask(workspace: string | undefined): Promise<void> {
  const asked = workspace === undefined ? "" : `?workspace=${encodeURIComponent(workspace)}`;
  const response = await fetch(`/api/use-cases${asked}`);
  const action = response.ok ? catalog(await response.json()) : null;
  dispatch(action ?? { type: "gone" });
}

// Starts a use case and follows it.
async function start(effect: Extract<Effect, { kind: "run" }>): Promise<void> {
  const { asked, useCase, input, workspace } = effect;
  const response = await post("/api/runs", { useCase, input, workspace });
  const id: unknown = response.ok ? Reflect.get(await response.json(), "id") : null;
  if (typeof id !== "string") return dispatch({ type: "gone" });
  runs.set(asked, id);
  if (asked === "install") dispatch({ type: "following", run: id });
  follow(asked, id);
}

// Gives the person a file, as if they had pressed a link to it.
function download(name: string, content: string): void {
  const bytes = Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0));
  const address = URL.createObjectURL(new Blob([bytes]));
  const link = Object.assign(document.createElement("a"), { href: address, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 10_000);
}

// Reads the file a person chose, for the console to say what is in it.
function chosen(field: HTMLInputElement): void {
  const file = field.files?.[0];
  if (file === undefined) return;
  const { name } = file;
  if (file.size > LARGEST_FILE) {
    dispatch({ type: "lists-file", name, content: null });
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    const [, content = ""] = String(reader.result).split(",");
    dispatch({ type: "lists-file", name, content });
  };
  reader.readAsDataURL(file);
}

async function perform(effect: Effect): Promise<void> {
  try {
    if (effect.kind === "catalog") {
      await ask(effect.workspace);
    } else if (effect.kind === "run") {
      await start(effect);
    } else if (effect.kind === "download") {
      download(effect.name, effect.content);
    } else if (effect.kind === "look") {
      look(effect.run);
    } else if (effect.kind === "follow") {
      runs.set(effect.asked, effect.run);
      follow(effect.asked, effect.run, { type: "not-followed" });
    } else {
      const id = runs.get(effect.asked) ?? "";
      const body = effect.kind === "secret" ? { secret: effect.secret } : {};
      await post(`/api/runs/${id}/${effect.kind}`, body);
    }
  } catch {
    dispatch({ type: "gone" });
  }
}

// What is typed in a text field reaches the state when the person acts, not at each key: the
// page never repaints a field while it is being typed in.
function takeTyped(): void {
  const typed = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input[type="text"][data-set], textarea[data-set]',
  );
  for (const field of typed) {
    const action = changed({
      name: field.dataset["set"] ?? "",
      value: field.value,
      checked: false,
    });
    if (action !== null) dispatch(action);
  }
}

document.addEventListener("change", (event) => {
  const control = event.target;
  const known = control instanceof HTMLInputElement || control instanceof HTMLSelectElement;
  if (!known || control.type === "text" || control.type === "password") return;
  takeTyped();
  if (control instanceof HTMLInputElement && control.type === "file") {
    chosen(control);
    return;
  }
  const action = changed({
    name: control.dataset["set"] ?? "",
    value: control.value,
    checked: control instanceof HTMLInputElement && control.checked,
  });
  if (action !== null) dispatch(action);
});

document.addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.matches(".scrim")) {
    return dispatch({ type: "close-panel" });
  }
  const button = event.target instanceof Element ? event.target.closest("button[data-do]") : null;
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  takeTyped();
  pressed = button.id;
  const action = clicked(button.dataset["do"] ?? "", button.dataset["value"] ?? "");
  if (action !== null) dispatch(action);
});

// What is searched for filters at each key; the field keeps its caret when the page repaints.
document.addEventListener("input", (event) => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement) || field.dataset["search"] === undefined) return;
  const at = field.selectionStart;
  dispatch({ type: "search", text: field.value });
  const again = document.getElementById(field.id);
  if (again instanceof HTMLInputElement) again.setSelectionRange(at, at);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && state.panel !== null) return dispatch({ type: "close-panel" });
  const led = event.target instanceof HTMLInputElement ? null : storyKey(state, event.key);
  if (led !== null) dispatch(led);
});

type Submitted =
  "plan" | "connect" | "save-settings" | "task-run" | "workshop-start" | "workshop-save";

// What pressing a form's own button does. The password's form is apart: it is never in the state.
const SUBMITS: Readonly<Record<string, Submitted>> = {
  plan: "plan",
  connect: "connect",
  settings: "save-settings",
  task: "task-run",
  "workshop-start": "workshop-start",
  "workshop-save": "workshop-save",
};

document.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const asked = form.dataset["form"];
  const submitted =
    asked === undefined || !Object.hasOwn(SUBMITS, asked) ? undefined : SUBMITS[asked];
  if (submitted !== undefined) {
    takeTyped();
    dispatch({ type: submitted });
  }
  const field = form.elements.namedItem("secret");
  if (form.dataset["form"] === "secret" && field instanceof HTMLInputElement) {
    const secret = field.value;
    field.value = "";
    dispatch({ type: "secret", secret });
  }
});

document.addEventListener("pointerdown", () => pressing(true), true);
for (const released of ["pointerup", "pointercancel", "dragend"]) {
  document.addEventListener(released, () => pressing(false), true);
}
// The space bar presses a tick or a button; in a text field it types.
const pressesIt = (target: EventTarget | null): boolean =>
  target instanceof Element && target.matches("button, input[type=checkbox], input[type=radio]");
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key === " " && pressesIt(event.target)) pressing(true);
  },
  true,
);
document.addEventListener(
  "keyup",
  (event) => {
    if (event.key === " ") pressing(false);
  },
  true,
);
window.addEventListener("blur", () => pressing(false));

let redraw = 0;
window.addEventListener("resize", () => {
  cancelAnimationFrame(redraw);
  redraw = requestAnimationFrame(() => {
    measureHeader();
    drawFlows();
  });
});
lightOnPointing();
jumpWithinPage();

const { hash } = window.location;
const named = workspaceIn(hash);
const followed = runIn(hash);
dispatch({
  type: "start",
  ...(named === undefined ? {} : { workspace: named }),
  ...(followed === undefined ? {} : { run: followed }),
});
