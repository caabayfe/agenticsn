// The run the page follows: its steps as they end, a password when it asks for one, a way to
// stop it. In the install panel while that is open, and under the page otherwise.
import type { Progress, RunName } from "./api";
import { flag, html, type Markup, NOTHING } from "./html";
import type { Working } from "./state";

const TITLES: Readonly<Record<RunName, string>> = {
  instances: "Reading the instances",
  packs: "Reading the accelerators",
  board: "Reading the accelerator on the instance",
  needs: "Checking what the install needs",
  signIn: "Signing in",
  pull: "Reading the instance",
  plan: "Planning the install",
  install: "Installing",
  sheet: "Opening the sheet",
  how: "Opening the sheet",
  connect: "Connecting the instance",
  places: "Looking for your instances",
  settings: "Reading your settings",
  saveSettings: "Saving your settings",
  keepLicences: "Saving the licences",
  task: "Running",
};

const MARKS = { done: "✓", skipped: "–", stopped: "✗", running: "…" } as const;

function line(progress: Progress): Markup {
  const outcome = progress.outcome ?? "running";
  const count =
    progress.completed === undefined
      ? ""
      : ` (${progress.completed}${progress.total === undefined ? "" : `/${progress.total}`})`;
  const depth = Math.min(Math.max(progress.depth ?? 0, 0), 3);
  return html`<li class="depth-${depth} ${outcome}"><span class="mark">${MARKS[outcome]}</span> ${progress.message}${count}</li>`;
}

// The password field of the run that asked. What is typed goes to that run only: it is never
// in the page's state.
const secretForm = (prompt: string): Markup =>
  html`<form data-form="secret" class="secret">
    <label for="secret">${prompt}</label>
    <input id="secret" name="secret" type="password" autocomplete="off" required autofocus>
    <button type="submit" class="primary">Send</button>
    <p class="hint">It goes to this run only, and from there to this computer's keychain. The page does not keep it.</p>
  </form>`;

export const runView = (working: Working): Markup =>
  html`<section class="run">
    <h3><span class="spin"></span>${TITLES[working.asked]}…</h3>
    <ol class="lines">${working.lines.map(line)}</ol>
    ${working.secret === null ? NOTHING : secretForm(working.secret)}
    <button data-do="stop"${flag("disabled", working.stopping)}>${working.stopping ? "Stopping…" : "Stop"}</button>
  </section>`;
