// The board: a pack's modules on an instance, as `accelerator status` gives them, read by
// process or by licence (ADR-0072).
import type { Status, Unfinished } from "./api";
import {
  type GroupBy,
  groupingOf,
  groupsOf,
  namer,
  namesProcesses,
  type Show,
  tagger,
  tally,
} from "./groups";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { canInstall, type State } from "./state";
import { groupView, needing } from "./view-modules";

// An instant to the minute. The page has no time zone of its own to turn it into.
const when = (instant: string): string =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*Z$/.test(instant)
    ? `${instant.slice(0, 10)} ${instant.slice(11, 16)} UTC`
    : instant;

// An install that has not finished, and the way to continue it where there is one.
function unfinished(state: State, install: Unfinished | null): Markup {
  if (install === null) return NOTHING;
  const { last } = install;
  const where =
    last === null
      ? "It has not finished."
      : last.outcome === "stopped"
        ? `It stopped at ${last.step}: ${last.detail}`
        : `Its last step was ${last.step}.`;
  const can = install.continueWith !== null && canInstall(state);
  const demo = install.continueWith?.demo === true ? " It uses the demo data." : "";
  return html`<section class="notice unfinished">
    <h3>An install has not finished</h3>
    <p>${install.pack ?? "A pack"} (${install.modules.join(", ")}), started ${when(install.startedAt)}, plan <code>${install.planId}</code>. ${where}${demo}</p>
    ${
      can
        ? html`<button data-do="continue" class="primary"${flag("disabled", state.working !== null)}>Continue the install</button>`
        : html`<p class="hint">Continue it from a terminal: run the same accelerator install again.</p>`
    }
  </section>`;
}

// The whole pack in numbers: what is there, and what is left.
function summary(board: Status): Markup {
  const { total, installed, ready, licensed, blocked, unread } = tally(board.modules);
  const part = (kind: string, count: number, text: string) =>
    count === 0 ? NOTHING : html`<li class="${kind}"><strong>${count}</strong> ${text}</li>`;
  return html`<ul class="tally" aria-label="${counted(total, "module")}">
    ${part("installed", installed, `of ${total} installed`)}
    ${part("ready", ready, "ready to enable")}
    ${part("not-entitled", licensed, `${needing(licensed)} a licensed product the instance does not have`)}
    ${part("blocked", blocked, "blocked")}
    ${part("unknown", unread, "not read yet")}
  </ul>`;
}

const choice = (
  action: "group" | "show",
  value: string,
  on: boolean,
  text: string,
  off = false,
): Markup =>
  html`<button id="${action}-${value}" class="option" data-do="${action}" data-value="${value}" aria-pressed="${String(on)}"${flag("disabled", off)}>${text}</button>`;

// How the modules are read: by process or by licence, all of them or what is left.
function arrangement(state: State, board: Status): Markup {
  const named = namesProcesses(board);
  const shown = groupingOf(board, state.groupBy);
  const by = (value: GroupBy, text: string) =>
    choice("group", value, shown === value, text, value === "process" && !named);
  const show = (value: Show, text: string) => choice("show", value, state.show === value, text);
  const { total, installed } = tally(board.modules);
  const folded = groupsOf(board, state.groupBy).every((g) => state.folded.includes(g.key));
  return html`<div class="arrange">
    <span class="switch" role="group" aria-label="Group by">Group by ${by("process", "Process")}${by("licence", "Licence")}</span>
    <span class="switch" role="group" aria-label="Show">Show ${show("all", `All ${total}`)}${show("left", `Not installed ${total - installed}`)}</span>
    <button id="fold-all" class="quiet" data-do="fold-all" data-value="${folded ? "off" : "on"}">${folded ? "Unfold all" : "Fold all"}</button>
  </div>
  ${
    named
      ? NOTHING
      : html`<p class="hint">This accelerator does not say which process each module belongs to, so its modules are shown by licence.</p>`
  }`;
}

// The profiles, each ticked without its demo modules; and apart, the ones that hold demo
// modules, ticked with them. As `--profile` without and with `--demo` (ADR-0048).
function profileButtons(board: Status, busy: boolean): Markup {
  const profiles = Object.keys(board.profiles);
  if (profiles.length === 0) return NOTHING;
  const demo = new Set(board.modules.filter((m) => m.demo).map((m) => m.id));
  const withDemo = profiles.filter((p) => (board.profiles[p] ?? []).some((id) => demo.has(id)));
  const button = (action: string, profile: string) =>
    html`<button data-do="${action}" data-value="${profile}"${flag("disabled", busy)}>${profile}</button> `;
  return html`<span class="profiles">Tick a profile: ${profiles.map((p) => button("profile", p))}</span>
    ${
      withDemo.length === 0
        ? NOTHING
        : html`<span class="profiles demo">With its demo modules, for a demo instance of your own only: ${withDemo.map(
            (p) => button("profile-demo", p),
          )}</span>`
    }`;
}

function actions(state: State, board: Status): Markup {
  if (!canInstall(state)) {
    return html`<p class="notice">Only a development instance can be changed. This one is ${board.kind}: its modules can be read here, not installed.</p>`;
  }
  const busy = state.working !== null;
  return html`<div class="actions${busy ? "" : " dock"}">
    <button data-do="enable" class="primary"${flag("disabled", busy || state.ticked.length === 0)}>Enable ${counted(state.ticked.length, "module")}…</button>
    <button data-do="clear"${flag("disabled", busy || state.ticked.length === 0)}>Clear</button>
    ${profileButtons(board, busy)}
  </div>`;
}

export function boardView(state: State, board: Status): Markup {
  const busy = state.working !== null;
  const tiles = {
    state,
    board,
    name: namer(board.modules),
    tag: tagger(board, state.groupBy),
  };
  const groups = groupsOf(board, state.groupBy).map((g) => groupView(tiles, g));
  return html`<section class="board">
    <h2>${board.pack} ${board.version} on ${board.instance}</h2>
    ${board.summary === null ? NOTHING : html`<p class="lead">${board.summary}</p>`}
    <p class="who">
      <span class="kind ${board.kind}">${board.kind}</span> acting as <strong>${board.username}</strong>
      <button data-do="sign-in" class="quiet"${flag("disabled", busy)}>Sign in</button>
      <button data-do="refresh" class="quiet"${flag("disabled", busy)}>Read the instance again</button>
      <button id="about-pack" class="quiet" data-do="about" data-value=""${flag("disabled", busy)}>About this accelerator</button>
    </p>
    ${unfinished(state, board.unfinished)}
    ${
      board.pulled
        ? NOTHING
        : html`<p class="notice">The instance has not been read yet, so the modules' states are not known. Use “Read the instance again”.</p>`
    }
    ${summary(board)}
    ${arrangement(state, board)}
    ${groups.every((g) => g === NOTHING) ? html`<p class="hint">Every module is installed.</p>` : groups}
    ${actions(state, board)}
    <p class="hint">“Installed” is what the install reports committed in this workspace show.</p>
  </section>`;
}
