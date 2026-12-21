// The page as markup, from its state. Every view is a function of the use cases' output: it
// formats, and decides nothing.
import type { Asked, Failure, InvalidPack, Progress } from "./api";
import { flag, html, type Markup, NOTHING } from "./html";
import type { State, Working } from "./state";
import { boardView } from "./view-board";
import { connectedView, connectView } from "./view-connect";
import { enableView } from "./view-enable";
import { homeView } from "./view-home";
import { planView, resultView } from "./view-plan";
import { sheetView } from "./view-sheet";

// The page's regions. Each is replaced only when its own markup changes, so a run's progress
// never touches a form the person is filling in.
export interface Painted {
  readonly head: string;
  readonly main: string;
  readonly side: string;
}

const TITLES: Readonly<Record<keyof Asked, string>> = {
  instances: "Reading the instances",
  packs: "Reading the accelerators",
  board: "Reading the accelerator on the instance",
  needs: "Checking what the install needs",
  signIn: "Signing in",
  pull: "Reading the instance",
  plan: "Planning the install",
  install: "Installing",
  sheet: "Opening the sheet",
  connect: "Connecting the instance",
  places: "Looking for your instances",
};

function options(
  all: readonly { readonly value: string; readonly label: string }[],
  chosen: string | null,
): Markup {
  return html`<option value=""${flag("selected", chosen === null)}>Choose…</option>${all.map(
    (o) =>
      html`<option value="${o.value}"${flag("selected", o.value === chosen)}>${o.label}</option>`,
  )}`;
}

function head(state: State): Markup {
  // The instance and the pack are chosen on the board, and stay while a run is followed.
  const locked = state.working !== null || state.screen.kind !== "board" || state.gone;
  // From the list of every instance, another one can be connected too.
  const listing = state.screen.kind === "home" && state.working === null && !state.gone;
  const instances = (state.instances ?? []).map((i) => ({
    value: i.name,
    label: `${i.name} (${i.kind})`,
  }));
  const packs = (state.packs ?? []).map((p) => ({ value: p.id, label: `${p.id} ${p.version}` }));
  return html`<div class="bar">
    <h1>snagentic console</h1>
    <button id="all-instances" data-do="all-instances"${flag("disabled", state.working !== null || state.gone)}>All instances</button>
    <label>Instance
      <select id="instance" data-set="instance"${flag("disabled", locked)}>${options(instances, state.instance)}</select>
    </label>
    <button id="add-instance" data-do="add-instance"${flag("disabled", locked && !listing)}>Connect an instance</button>
    <label>Accelerator
      <select id="pack" data-set="pack"${flag("disabled", locked)}>${options(packs, state.pack)}</select>
    </label>
    <span class="version">${state.version === null ? "" : `snagentic ${state.version}`}</span>
    ${state.workspace === null ? NOTHING : html`<p class="where">Workspace <code>${state.workspace}</code></p>`}
  </div>`;
}

const failureView = (failure: Failure | null): Markup =>
  failure === null
    ? NOTHING
    : html`<section class="notice problem" role="alert">
        <h2>${failure.message}</h2>
        <p>${failure.hint}</p>
        <p class="code">${failure.code}</p>
      </section>`;

// A pack that is not valid is named, with what is wrong: it is not offered, and whoever keeps
// the pack is the one who can fix it.
const invalidView = (packs: readonly InvalidPack[], others: boolean): Markup =>
  html`${packs.map(
    (pack) => html`<section class="notice problem">
        <h2>The accelerator ${pack.id} cannot be shown</h2>
        <p>Its pack is not valid:</p>
        <ul>${pack.problems.map((problem) => html`<li>${problem}</li>`)}</ul>
        <p class="hint">Whoever keeps the pack fixes it in the pack's own files; then reload this page.${others ? " The other accelerators are not affected." : ""}</p>
      </section>`,
  )}`;

function emptyBoard(state: State): Markup {
  if (state.instances === null || state.packs === null) {
    // What failed is shown above: the page does not keep saying it is reading.
    return state.failure === null
      ? html`<p>Reading the workspace…</p>`
      : html`<p>The workspace could not be read. Reload this page to try again.</p>`;
  }
  if (state.instances.length === 0) {
    return html`<section class="notice"><h2>This workspace has no instance yet</h2>
      <p>Connect one: snagentic signs in, checks that it answers and reads its configuration. Nothing changes on the instance.</p>
      <button data-do="add-instance" class="primary">Connect an instance</button></section>`;
  }
  if (state.packs.length === 0) {
    // The only packs it has are not valid, and each is named above.
    if (state.invalid.length > 0) return NOTHING;
    return html`<section class="notice"><h2>This workspace has no accelerator</h2>
      <p>Name the folder that holds the packs in <code>snagentic.yaml</code>, under <code>accelerators.paths</code>.</p></section>`;
  }
  if (state.instance === null || state.pack === null) {
    return html`<p>Choose an instance and an accelerator.</p>`;
  }
  return state.failure === null ? html`<p>Reading the accelerator on the instance…</p>` : NOTHING;
}

function screen(state: State): Markup {
  const { screen: shown } = state;
  if (shown.kind === "enable") return enableView(state, shown);
  if (shown.kind === "plan") return planView(state, shown);
  if (shown.kind === "result") return resultView(state, shown);
  if (shown.kind === "sheet") return sheetView(shown.sheet);
  if (shown.kind === "connect") return connectView(state, shown.form);
  if (shown.kind === "connected") return connectedView(state, shown);
  if (shown.kind === "home") return homeView(state);
  const invalid = invalidView(state.invalid, (state.packs ?? []).length > 0);
  return html`${invalid}${state.board === null ? emptyBoard(state) : boardView(state, state.board)}`;
}

const main = (state: State): Markup =>
  state.gone
    ? html`<section class="notice problem" role="alert"><h2>The console has stopped</h2>
        <p>Start it again, from any folder: <code>snagentic ui</code>.</p></section>`
    : html`${failureView(state.failure)}${screen(state)}`;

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

function side(working: Working | null): Markup {
  if (working === null) return NOTHING;
  return html`<section class="run">
    <h2>${TITLES[working.asked]}…</h2>
    <ol class="lines">${working.lines.map(line)}</ol>
    ${working.secret === null ? NOTHING : secretForm(working.secret)}
    <button data-do="stop"${flag("disabled", working.stopping)}>${working.stopping ? "Stopping…" : "Stop"}</button>
  </section>`;
}

export function view(state: State): Painted {
  return { head: head(state).html, main: main(state).html, side: side(state.working).html };
}
