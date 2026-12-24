// The Modules page: a pack's modules on an instance, as `accelerator status` gives them, read by
// process or by licence (ADR-0072), each with one Install button (ADR-0077).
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
import { icon } from "./icons";
import { canInstall, type State, selectable, whole } from "./state";
import { bar, groupView } from "./view-modules";

// An instant to the minute. The page has no time zone of its own to turn it into.
const when = (instant: string): string =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*Z$/.test(instant)
    ? `${instant.slice(0, 10)} ${instant.slice(11, 16)} UTC`
    : instant;

// An install that has not finished, and the way to continue it where there is one.
function unfinished(state: State, install: Unfinished | null): Markup {
  if (install === null || state.working?.asked === "install") return NOTHING;
  const { last } = install;
  const where =
    last === null
      ? "It has not finished."
      : last.outcome === "stopped"
        ? `It stopped at ${last.step}. ${install.says ?? ""}`
        : `Its last step was ${last.step}.`;
  const can = install.continueWith !== null && canInstall(state);
  const demo = install.continueWith?.demo === true ? " It uses the demo data." : "";
  return html`<section class="notice unfinished">
    <h2>An install has not finished</h2>
    <p>${install.pack ?? "A pack"} (${install.modules.join(", ")}), started ${when(install.startedAt)}, plan <code>${install.planId}</code>. ${where}${demo}</p>
    ${last?.outcome === "stopped" ? html`<details class="reason"><summary>Details</summary><p class="stop-detail">${last.detail}</p></details>` : NOTHING}
    ${
      can
        ? html`<button data-do="continue" class="primary"${flag("disabled", state.working !== null)}>Continue the install</button>`
        : html`<p class="hint">Continue it from a terminal: run the same accelerator install again.</p>`
    }
  </section>`;
}

// The whole accelerator, or some of its processes, from one button (ADR-0079, ADR-0080).
function wholeButton(state: State, board: Status): Markup {
  const count = whole(state).length;
  if (count < 2 || state.selecting || board.unfinished !== null) return NOTHING;
  const busy = flag("disabled", state.working !== null);
  if (namesProcesses(board)) {
    return html`<p class="whole"><button id="choose-install" class="primary big" data-do="choose-install"${busy}>Choose what to install</button>
    <span class="hint">By process, all ${count} modules this instance can take or only some, in one run you can leave alone.</span></p>`;
  }
  return html`<p class="whole"><button id="install-all" class="primary big" data-do="install-all"${busy}>Install the accelerator</button>
    <span class="hint">All ${count} modules this instance can take, in one run you can leave alone.</span></p>`;
}

// Where the instance stands with the whole pack.
function standing(state: State, board: Status): Markup {
  const counts = tally(board.modules);
  const key = (kind: string, count: number, text: string) =>
    count === 0 ? NOTHING : html`<li class="${kind}"><b>${count}</b> ${text}</li>`;
  return html`<section class="hero">
    <p class="hstat"><strong>${counts.installed}</strong> of ${counted(counts.total, "module")} installed on ${board.instance}</p>
    ${bar(counts)}
    <ul class="legend">
      ${key("in", counts.installed, "installed")}
      ${key("can", counts.ready, canInstall(state) ? "can be installed" : "not installed")}
      ${key("no", counts.licensed, "need a licensed product the instance does not have")}
      ${key("rest", counts.blocked, "blocked")}
      ${key("rest", counts.unread, "not read yet")}
    </ul>
    ${wholeButton(state, board)}
  </section>`;
}

const choice = (
  action: "group" | "show",
  value: string,
  on: boolean,
  text: string,
  off = false,
): Markup =>
  html`<button id="${action}-${value}" data-do="${action}" data-value="${value}" aria-pressed="${String(on)}"${flag("disabled", off)}>${text}</button>`;

// How the modules are read: by process or by licence, all of them or what is left.
function arrangement(state: State, board: Status): Markup {
  const named = namesProcesses(board);
  const shown = groupingOf(board, state.groupBy);
  const by = (value: GroupBy, text: string) =>
    choice("group", value, shown === value, text, value === "process" && !named);
  const show = (value: Show, text: string) => choice("show", value, state.show === value, text);
  const open = groupsOf(board, state.groupBy).every((g) => state.unfolded.includes(g.key));
  const busy = state.working !== null;
  const several = board.modules.filter((m) => selectable(state, m)).length > 1;
  return html`<div class="tools">
    <input type="search" id="query" data-search aria-label="Search modules" placeholder="Search modules" value="${state.query}">
    <span class="chips" role="group" aria-label="Group by">${by("process", "By process")}${by("licence", "By licence")}</span>
    <span class="chips" role="group" aria-label="Show">${show("all", "All")}${show("left", "Not installed")}</span>
    <button id="unfold-all" class="quiet" data-do="unfold-all" data-value="${open ? "off" : "on"}">${open ? "Close all" : "Open all"}</button>
    ${
      several
        ? html`<button id="select" class="quiet" data-do="select" data-value="${state.selecting ? "off" : "on"}"${flag("disabled", busy)}>${state.selecting ? "Stop selecting" : "Select several"}</button>`
        : NOTHING
    }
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
  return html`<p class="profiles">Select a profile: ${profiles.map((p) => button("profile", p))}</p>
    ${
      withDemo.length === 0
        ? NOTHING
        : html`<p class="profiles demo">With its demo modules, for a demo instance of your own only: ${withDemo.map(
            (p) => button("profile-demo", p),
          )}</p>`
    }`;
}

function dock(state: State): Markup {
  if (!state.selecting) return NOTHING;
  const none = flag("disabled", state.working !== null || state.ticked.length === 0);
  const count = state.ticked.length;
  return html`<div class="dock"><b>${count === 0 ? "Nothing selected" : `${count} selected`}</b>
    <span>What they need is added for you.</span>
    <button data-do="clear"${none}>Clear</button>
    <button data-do="install-ticked" class="primary"${none}>Install ${counted(count, "module")}</button></div>`;
}

const readOnly = (state: State, board: Status): Markup =>
  canInstall(state)
    ? NOTHING
    : html`<p class="readonly">${icon("lock")}<span>Only a development instance can be changed. This one is ${board.kind}: its modules can be read here, not installed.</span></p>`;

export function boardView(state: State, board: Status): Markup {
  const busy = state.working !== null;
  const lines = {
    state,
    board,
    name: namer(board.modules),
    tag: tagger(board, state.groupBy),
  };
  const groups = groupsOf(board, state.groupBy).map((g) => groupView(lines, g));
  const nothing =
    state.query.trim() === ""
      ? "Every module is installed."
      : `No module matches “${state.query}”.`;
  return html`<section class="board">
    <div class="title"><h1>Modules</h1>
      <button data-do="sign-in" class="quiet"${flag("disabled", busy)}>Sign in</button>
      <button data-do="refresh" class="quiet"${flag("disabled", busy)}>Read the instance again</button>
    </div>
    <p class="bridge">${board.summary ?? ""} <button id="about-pack" class="link" data-do="about" data-value=""${flag("disabled", busy)}>About ${board.pack} ${board.version}</button></p>
    ${readOnly(state, board)}
    ${unfinished(state, board.unfinished)}
    ${
      board.pulled
        ? NOTHING
        : html`<p class="notice">The instance has not been read yet, so the modules' states are not known. Use “Read the instance again”.</p>`
    }
    ${standing(state, board)}
    ${arrangement(state, board)}
    ${state.selecting ? profileButtons(board, busy) : NOTHING}
    ${groups.every((g) => g === NOTHING) ? html`<p class="hint">${nothing}</p>` : html`<div class="groups">${groups}</div>`}
    <p class="hint">“Installed” is what the install reports committed in this workspace show.</p>
    ${dock(state)}
  </section>`;
}
