// The page as markup, from its state. Every view is a function of the use cases' output: it
// formats, and decides nothing.
import type { InvalidPack } from "./api";
import { telling } from "./flow-story";
import { offered } from "./flow-tasks";
import { html, type Markup, NOTHING } from "./html";
import type { State } from "./state";
import { boardView } from "./view-board";
import { checklistView } from "./view-checklist";
import { connectedView, connectView } from "./view-connect";
import { failureView } from "./view-failure";
import { kindOf, navigator, topbar } from "./view-frame";
import { homeView } from "./view-home";
import { listsView } from "./view-lists";
import { packsView } from "./view-packs";
import { followedInPanel, panelView } from "./view-panel";
import { runView } from "./view-run";
import { settingsView } from "./view-settings";
import { sheetView } from "./view-sheet";
import { tasksView, taskView } from "./view-tasks";
import { workshopView } from "./view-workshop";

// The page's regions. Each is replaced only when its own markup changes, so a run's progress
// never touches a form the person is filling in.
export interface Painted {
  readonly nav: string;
  readonly head: string;
  readonly main: string;
  readonly side: string;
  readonly panel: string;
}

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
      <p>Say which folder on this computer holds the accelerators: every workspace then offers them.</p>
      <button data-do="open-settings" class="primary">Choose the folder</button></section>`;
  }
  if (state.instance === null) return html`<p>Choose an instance, at the side.</p>`;
  if (state.pack === null) return packsView(state);
  return state.failure === null ? html`<p>Reading the accelerator on the instance…</p>` : NOTHING;
}

function screen(state: State): Markup {
  const { screen: shown } = state;
  if (shown.kind === "sheet") return sheetView(state, shown.sheet, shown.from);
  if (shown.kind === "connect") return connectView(state, shown.form);
  if (shown.kind === "connected") return connectedView(state, shown);
  if (shown.kind === "checklist") return checklistView(state, shown.list);
  if (shown.kind === "workshop") return workshopView(state);
  if (shown.kind === "lists") return listsView(state);
  if (shown.kind === "home") return homeView(state);
  if (shown.kind === "tasks") return tasksView(state);
  if (shown.kind === "task") {
    const offer = offered(state, shown.name);
    return offer === undefined ? tasksView(state) : taskView(state, offer, shown);
  }
  if (shown.kind === "settings") return settingsView(state, shown.form, shown.saved);
  const invalid = invalidView(state.invalid, (state.packs ?? []).length > 0);
  return html`${invalid}${state.board === null ? emptyBoard(state) : boardView(state, state.board)}`;
}

const main = (state: State): Markup =>
  state.gone
    ? html`<section class="notice problem" role="alert"><h2>The console has stopped</h2>
        <p>Start it again, from any folder: <code>snagentic ui</code>.</p></section>`
    : html`${state.panel === null ? failureView(state.failure) : NOTHING}${screen(state)}`;

// An install whose panel was closed goes on under the page, with the way back to its panel.
function side(state: State): Markup {
  const { working } = state;
  // These take a moment, and the page itself shows what they give.
  const brief = [
    "choice",
    "workshop",
    "saveWorkshop",
    "finishWorkshop",
    "exportLists",
    "readLists",
    "takeLists",
  ];
  if (working === null || brief.includes(working.asked) || followedInPanel(state)) return NOTHING;
  const back =
    working.asked === "install"
      ? html`<button data-do="show-run" class="primary">Show the install</button>`
      : NOTHING;
  return html`${runView(working)}${back}`;
}

// The kind of the instance in use: what the page is tinted with. A client's story is not tinted.
export function tint(state: State): string {
  if (state.gone) return "none";
  return telling(state) === null ? (kindOf(state) ?? "none") : "story";
}

// While a client is shown a story, nothing of the console is around it (ADR-0093).
export const view = (state: State): Painted => ({
  nav: telling(state) === null ? navigator(state).html : "",
  head: telling(state) === null ? topbar(state).html : "",
  main: main(state).html,
  side: side(state).html,
  panel: panelView(state).html,
});
