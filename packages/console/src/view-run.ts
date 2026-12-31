// The run the page follows: its steps as they end, a password when it asks for one, a way to
// stop it. In the install panel while that is open, and under the page otherwise.
import type { Progress, RunName } from "./api";
import { duration, flag, html, type Markup, NOTHING } from "./html";
import type { Working } from "./state";

const TITLES: Readonly<Record<RunName, string>> = {
  instances: "Reading the instances",
  packs: "Reading the accelerators",
  board: "Reading the accelerator on the instance",
  choice: "Working out the choice",
  signIn: "Signing in",
  pull: "Reading the instance",
  merge: "Bringing it into the workspace",
  plan: "Planning the install",
  install: "Installing",
  sheet: "Opening the sheet",
  how: "Opening the sheet",
  connect: "Connecting the instance",
  places: "Looking for your instances",
  settings: "Reading your settings",
  saveSettings: "Saving your settings",
  keepLicences: "Saving the licences",
  checklist: "Checking what is left to do",
  saveDone: "Saving your ticks",
  workshop: "Reading the workshop",
  madeFiles: "Looking for the files made",
  saveWorkshop: "Keeping the answer",
  finishWorkshop: "Making the files",
  exportLists: "Making the Excel file",
  readLists: "Reading the rows",
  takeLists: "Taking the rows",
  compareLists: "Comparing with the instance",
  loadLists: "Adding what is new",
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

// How far a long run is, as its last line that knows says it (ADR-0079).
function far(working: Working): Markup {
  const overall = working.lines.findLast((l) => l.overall !== undefined)?.overall;
  if (overall === undefined) return NOTHING;
  const { done, total, secondsLeft } = overall;
  const at =
    done < total ? `Module ${done + 1} of ${total}` : `All ${total} modules are in; finishing`;
  const left = secondsLeft === 0 ? "" : `, about ${duration(secondsLeft)} left`;
  return html`<p class="far"><b>${at}</b>${left}</p>
    <svg class="fill" role="img" aria-label="${done} of ${total} modules"><rect class="in" x="0" y="0" width="${(done / total) * 100}%" height="100%"/></svg>`;
}

// An install's steps, which can be a hundred: what it is doing now first, then what has ended,
// the last one first. What an ended step did on the way, and a rest that is over, is no news.
function news(lines: readonly Progress[]): readonly Progress[] {
  const top = (l: Progress) => (l.depth ?? 0) < 2;
  const last = lines.findLastIndex(top);
  const ended = lines.filter((l) => top(l) && l.outcome !== undefined).reverse();
  const now = lines[last]?.outcome === undefined ? lines.slice(Math.max(last, 0)) : [];
  return [...now, ...ended];
}

export const runView = (working: Working): Markup =>
  html`<section class="run">
    <h3><span class="spin"></span>${TITLES[working.asked]}…</h3>
    ${far(working)}
    <ol class="lines">${(working.asked === "install" ? news(working.lines) : working.lines).map(line)}</ol>
    ${working.secret === null ? NOTHING : secretForm(working.secret)}
    <button data-do="stop"${flag("disabled", working.stopping)}>${working.stopping ? "Stopping…" : "Stop"}</button>
  </section>`;
