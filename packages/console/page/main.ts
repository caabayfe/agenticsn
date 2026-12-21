// The page in the browser: it turns clicks into actions, runs what a step asks of the console
// and paints the state. Everything it decides is in ../src, tested without a browser.
import { catalog, changed, clicked, hashFor, runEvent, workspaceIn } from "../src/dom-actions";
import { type Action, type Effect, INITIAL, type Painted, step, view } from "../src/index";
import { drawDiagrams, lightOnPointing } from "./diagram";
import { jumpWithinPage, measureHeader } from "./jumps";

let state = INITIAL;
const runs = new Map<string, string>();
const shown: Record<keyof Painted, string> = { head: "", main: "", side: "" };
// Where the person was on the board when they asked for a sheet: how far down, and on which
// button. Taken at the click: the run that fetches the sheet disables the button meanwhile.
const left = { sheet: false, at: 0, on: "" };

// A sheet is read from its top, and the board is found again where the person left it.
function place(): void {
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
  if (main === null || state.screen.kind !== "sheet") return;
  drawDiagrams(main, state.screen.sheet.blocks);
}

// Replaces only the regions whose markup changed, and keeps the keyboard where it was.
function paint(): void {
  const next = view(state);
  const focused = document.activeElement?.id ?? "";
  for (const region of ["head", "main", "side"] as const) {
    const element = document.getElementById(region);
    if (element === null || shown[region] === next[region]) continue;
    element.innerHTML = next[region];
    shown[region] = next[region];
    if (region === "head") measureHeader();
    if (region === "main") drawFlows();
    const wanted = element.querySelector("[autofocus]");
    if (wanted instanceof HTMLElement) wanted.focus();
    // A run's newest line is the one to read.
    const lines = element.querySelector(".lines");
    if (lines !== null) lines.scrollTop = lines.scrollHeight;
  }
  if (focused !== "" && document.activeElement?.id !== focused) {
    document.getElementById(focused)?.focus();
  }
  place();
}

// The workspace the page serves stays in its address, so a reload finds it again.
function address(): void {
  const wanted = hashFor(state.workspace);
  if (window.location.hash === wanted) return;
  window.history.replaceState(null, "", wanted === "" ? window.location.pathname : wanted);
}

function dispatch(action: Action): void {
  if (action.type === "about") {
    left.at = window.scrollY;
    left.on = document.activeElement?.id ?? "";
  }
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

// Follows a run's events until its result or its error.
function follow(asked: Extract<Effect, { kind: "run" }>["asked"], id: string): void {
  const source = new EventSource(`/api/runs/${id}/events`);
  source.onmessage = (message) => {
    const event = runEvent(String(message.data));
    if (event === null) return;
    if (event.type === "result" || event.type === "error") source.close();
    dispatch({ type: "event", asked, event });
  };
  source.onerror = () => {
    // The browser reconnects by itself and the console resumes after the last event it sent.
    // A stream it refuses is closed for good: the console stopped, or no longer holds the run.
    if (source.readyState === EventSource.CLOSED) dispatch({ type: "gone" });
  };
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
  follow(asked, id);
}

async function perform(effect: Effect): Promise<void> {
  try {
    if (effect.kind === "catalog") {
      await ask(effect.workspace);
    } else if (effect.kind === "run") {
      await start(effect);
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
  for (const field of document.querySelectorAll<HTMLInputElement>('input[type="text"][data-set]')) {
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
  const action = changed({
    name: control.dataset["set"] ?? "",
    value: control.value,
    checked: control instanceof HTMLInputElement && control.checked,
  });
  if (action !== null) dispatch(action);
});

document.addEventListener("click", (event) => {
  const button = event.target instanceof Element ? event.target.closest("button[data-do]") : null;
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;
  takeTyped();
  const action = clicked(button.dataset["do"] ?? "", button.dataset["value"] ?? "");
  if (action !== null) dispatch(action);
});

document.addEventListener("submit", (event) => {
  event.preventDefault();
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const asked = form.dataset["form"];
  if (asked === "plan" || asked === "connect") {
    takeTyped();
    dispatch({ type: asked });
  }
  const field = form.elements.namedItem("secret");
  if (form.dataset["form"] === "secret" && field instanceof HTMLInputElement) {
    const secret = field.value;
    field.value = "";
    dispatch({ type: "secret", secret });
  }
});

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

const named = workspaceIn(window.location.hash);
dispatch(named === undefined ? { type: "start" } : { type: "start", workspace: named });
