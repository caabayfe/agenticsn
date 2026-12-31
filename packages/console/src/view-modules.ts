// A process, or a licence, of the Modules page and its modules: one line each, with one button.

import type { Module, Status } from "./api";
import { type Group, shownOf, type Tally, tally, titled } from "./groups";
import { flag, html, type Markup, NOTHING } from "./html";
import { icon } from "./icons";
import { whileWorking } from "./in-use";
import { canInstall, type State, selectable, tickedWithOthers } from "./state";

// What a line needs besides its module.
interface Lines {
  readonly state: State;
  readonly board: Status;
  readonly name: (module: Module) => string;
  readonly tag: (module: Module) => string;
}

// The licence's name alone: what it covers is on the module's own page.
const licenceOf = (board: Status, module: Module): string =>
  titled(board.licences.find((l) => l.id === module.licenceGroup)?.label ?? "a licensed product")
    .title;

const said = (mark: Markup, text: string, kind: string): Markup =>
  html`<span class="stands ${kind}">${mark}${text}</span>`;

// What the instance has of a module, in words: where there is nothing to press.
export function standing(state: State, board: Status, module: Module): Markup {
  if (module.installed) return said(icon("check", 15), "Installed", "installed");
  if (module.state === "not-entitled") {
    return said(icon("lock", 14), `Needs ${licenceOf(board, module)}`, "not-entitled");
  }
  if (module.state === "blocked") return said(icon("alert", 14), "Blocked", "blocked");
  if (module.state === "not-ready") return said(NOTHING, "Not ready yet", "unknown");
  if (module.state === "unknown") return said(NOTHING, "Not read yet", "unknown");
  return said(NOTHING, canInstall(state) ? "Can be installed" : "Not installed", "ready");
}

const installing = (state: State, module: Module): boolean =>
  state.working?.asked === "install" && (state.working.input?.modules ?? []).includes(module.id);

// The one thing to do with a module: install it, choose it with others, or read where it stands.
export function doing(state: State, board: Status, module: Module): Markup {
  if (installing(state, module)) {
    return said(html`<span class="spin"></span>`, "Installing", "working");
  }
  if (!selectable(state, module)) return standing(state, board, module);
  const busy = whileWorking(state);
  if (state.selecting) {
    return html`<label class="pick"><input type="checkbox" id="module-${module.id}" data-set="module" value="${module.id}"${flag("checked", state.ticked.includes(module.id))}${busy}> Select</label>`;
  }
  return html`<button id="install-${module.id}" class="get" data-do="install" data-value="${module.id}"${busy}>Install</button>`;
}

function line(lines: Lines, module: Module): Markup {
  const { state, board } = lines;
  const tag = lines.tag(module);
  return html`<li class="cap${module.installed ? " is-in" : ""}" data-module="${module.id}">
    <div>
      <button id="about-${module.id}" class="cname" data-do="about" data-value="${module.id}"${whileWorking(state)}>${lines.name(module)}</button>
      <code>${module.id}</code>${module.demo ? html`<span class="tag demo">Demo data only</span>` : NOTHING}${tag === "" ? NOTHING : html`<span class="tag">${tag}</span>`}
      ${module.summary === null ? html`<p class="summary none">No description yet</p>` : html`<p class="summary">${module.summary}</p>`}
    </div>
    ${doing(state, board, module)}
  </li>`;
}

// Installed, installable and the rest, as one bar. Widths are attributes: the page allows no
// style from markup.
export function bar(counts: Tally): Markup {
  const { total, installed, ready, licensed } = counts;
  const share = (count: number) => (total === 0 ? 0 : (count / total) * 100);
  const part = (kind: string, from: number, count: number) =>
    count === 0
      ? NOTHING
      : html`<rect class="${kind}" x="${share(from)}%" y="0" width="${share(count)}%" height="100%"/>`;
  return html`<svg class="fill" role="img" aria-label="${installed} of ${total} installed">${part("in", 0, installed)}${part("can", installed, ready)}${part("no", installed + ready, licensed)}</svg>`;
}

function left(state: State, counts: Tally): Markup {
  const { total, installed, ready, licensed, unread } = counts;
  if (installed === total)
    return html`<span class="pill all">${icon("check", 14)}All installed</span>`;
  if (ready > 0) {
    return html`<span class="pill can"><b>${ready}</b> ${canInstall(state) ? "can be installed" : "not installed"}</span>`;
  }
  if (unread > 0) return html`<span class="pill">${unread} not read yet</span>`;
  return licensed > 0
    ? html`<span class="pill">${icon("lock", 13)}Needs a licence</span>`
    : html`<span class="pill">${total - installed} not ready</span>`;
}

const found = (query: string, lines: Lines, module: Module): boolean =>
  `${lines.name(module)} ${module.id} ${module.summary ?? ""}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());

function whole(state: State, group: Group): Markup {
  const count = group.modules.filter((m) => tickedWithOthers(state, m)).length;
  if (count < 2 || state.selecting || state.query !== "") return NOTHING;
  return html`<div class="gbar"><span>${count} modules of ${group.title} can be installed.</span>
    <button id="all-${group.key}" data-do="install-group" data-value="${group.key}"${whileWorking(state)}>Install all ${count}</button></div>`;
}

export function groupView(lines: Lines, group: Group): Markup {
  const { state } = lines;
  const shown = shownOf(group.modules, state.show).filter((m) => found(state.query, lines, m));
  if (shown.length === 0) return NOTHING;
  // What a search finds is shown, whatever the person had opened.
  const open = state.unfolded.includes(group.key) || state.query.trim() !== "";
  const counts = tally(group.modules);
  return html`<section class="group${open ? " open" : ""}">
    <h2><button id="fold-${group.key}" class="gh" data-do="fold" data-value="${group.key}" aria-expanded="${String(open)}">
      <span class="ptile">${icon("process", 18)}</span>
      <span class="gt">${group.title}<span class="gsub">${counts.installed} of ${counts.total} installed</span></span>
      ${bar(counts)}
      <span class="gleft">${left(state, counts)}</span>
      ${icon("chevron")}
    </button></h2>
    ${
      open
        ? html`${group.note === "" ? NOTHING : html`<p class="note">${group.note}</p>`}${whole(state, group)}<ul class="caps">${shown.map((m) => line(lines, m))}</ul>`
        : NOTHING
    }
  </section>`;
}
