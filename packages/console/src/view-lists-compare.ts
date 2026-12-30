// What loading a client's lists would do on their instance, and what it did (ADR-0092).
import type { ComparedLists, LoadedLists } from "./api";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import { canInstall, type State } from "./state";

type Compared = ComparedLists["lists"][number];

const back = (state: State): Markup =>
  html`<button id="ls-back" class="quiet" data-do="lists"${whileWorking(state)}>← Their lists</button>`;

const NAMES = new Intl.ListFormat("en-GB");

const NOT_ADDED = {
  later: "Not now: the module that takes them is not installed on this instance",
  install: "An install of the accelerator takes them",
  hand: "An administrator sets them up",
} as const;

const persons = (joins: Compared["joins"]) => [...new Set(joins.map((j) => j.person))];
const asked = (list: Compared) => list.joins.filter((j) => !j.confirmed);

const needsYou = (l: Compared) => l.doubles.length + l.wrong.length + asked(l).length;

const table = (lists: readonly Compared[]): Markup =>
  html`<div class="ws-table"><table><thead><tr><th>List</th><th>New</th><th>Already there</th><th>Needs you</th><th>For an administrator</th></tr></thead><tbody>${lists.map(
    (l) =>
      html`<tr><td><b>${l.name}</b></td><td>${l.adds.length}</td><td>${l.there + l.check}</td><td>${needsYou(l)}</td><td>${l.left.length}</td></tr>`,
  )}</tbody></table></div>`;

// Hundreds of names are folded; a person reads the few that need them.
const fresh = (lists: readonly Compared[]): Markup =>
  html`<details id="ls-new"><summary>The new ones, by name</summary>${lists
    .filter((l) => l.adds.length > 0)
    .map((l) => html`<h4>${l.name}</h4><p>${l.adds.join(", ")}</p>`)}</details>`;

function doubles(state: State, lists: readonly Compared[]): Markup {
  const busy = whileWorking(state);
  const found = lists.flatMap((l) => l.doubles);
  if (found.length === 0) return NOTHING;
  return html`<section class="part"><h2>Is it the same person?</h2>
    <p class="hint">ServiceNow has somebody with the same email under another user ID. They are not added until you say.</p>
    <ul class="bare">${found.map(
      ({ name, other }, i) =>
        html`<li class="ls-list"><div><h4>${name}</h4><p class="hint">In ServiceNow: ${other}</p></div>
          <button id="ls-same-${i}" data-do="lists-same" data-value="${JSON.stringify({ name, other })}"${busy}>Yes, use ${other}</button>
          <button id="ls-other-${i}" class="quiet" data-do="lists-other" data-value="${name}"${busy}>No, add ${name}</button></li>`,
    )}</ul></section>`;
}

// Named one by one, because a yes gives each of them the access of that team.
function joins(state: State, lists: readonly Compared[]): Markup {
  const found = lists.flatMap(asked);
  if (found.length === 0) return NOTHING;
  // Somebody can join two teams: people are counted, and each line is one team.
  const people = persons(found).length;
  const whom = people === 1 ? "this person" : `these ${people} people`;
  const teams = found.length === 1 ? "their new team" : "their new teams";
  return html`<section class="part"><h2>These people are in ServiceNow already</h2>
    <p class="hint">They would join a new team of these lists, and get its access. They are not added to it until you say.</p>
    <ul>${found.map((j) => html`<li><b>${j.person}</b>, ${j.name}</li>`)}</ul>
    <div class="actions"><button id="ls-join" data-do="lists-join"${whileWorking(state)}>Yes, add ${whom} to ${teams}</button></div></section>`;
}

function wrong(state: State, lists: readonly Compared[]): Markup {
  const found = lists.filter((l) => l.wrong.length > 0);
  if (found.length === 0) return NOTHING;
  return html`<section class="part"><h2>To correct</h2><p class="hint">These rows are not added until they are corrected. The others are.</p>${found.map(
    (l) =>
      html`<h4>${l.name} <button class="link" data-do="lists-open" data-value="${l.name}"${whileWorking(state)}>Open the list</button></h4><ul>${l.wrong.map((w) => html`<li>Row ${w.row}, <b>${w.name}</b>: ${w.why}</li>`)}</ul>`,
  )}</section>`;
}

type Left = { readonly name: string; readonly left: readonly { name: string; why: string }[] };

function left(lists: readonly Left[]): Markup {
  const found = lists.filter((l) => l.left.length > 0);
  if (found.length === 0) return NOTHING;
  return html`<section class="part"><h2>For an administrator</h2><p class="hint">Adding these would change something that is already theirs.</p>${found.map(
    (l) =>
      html`<h4>${l.name}</h4><ul>${l.left.map((r) => html`<li><b>${r.name}</b>: ${r.why}</li>`)}</ul>`,
  )}</section>`;
}

const others = (lists: readonly Compared[]): Markup => {
  const found = lists.flatMap((l) =>
    l.kind === "add" || l.given === 0 ? [] : [{ ...l, why: NOT_ADDED[l.kind] }],
  );
  return found.length === 0
    ? NOTHING
    : html`<section class="part"><h2>Not added here</h2><ul>${found.map((l) => html`<li><b>${l.name}</b>, ${counted(l.given, "row")}. ${l.why}.</li>`)}</ul></section>`;
};

// Asked only where the instance separates its data by domain, which the console says.
const domain = (state: State): Markup =>
  state.failure?.code === "data-domain"
    ? html`<label class="field" for="ls-domain">The domain the data goes into</label><input type="text" id="ls-domain" data-set="lists-domain" value="${state.workshop.lists.domain}" autocomplete="off" spellcheck="false">`
    : NOTHING;

function add(state: State, instance: string, lists: readonly Compared[]): Markup {
  // A row that is there may still add something the load looks at: the load goes over them all.
  const rows = lists.reduce((sum, l) => sum + l.adds.length, 0);
  if (rows === 0 && lists.some((l) => needsYou(l) > 0)) {
    return html`<section class="part"><h2>Nothing to add yet</h2><p>The rows that need you come first.</p></section>`;
  }
  if (rows === 0) {
    return html`<section class="part"><h2>Nothing to add</h2><p>${instance} has every row that can be added.</p></section>`;
  }
  const allowed = canInstall(state);
  const joining = lists.flatMap((l) => l.joins).filter((j) => j.confirmed);
  const who = persons(joining);
  return html`<section class="part"><h2>Add what is new</h2>
    <p>${allowed ? `${counted(rows, "row")} will be added to ${instance}. No record that is there changes.` : `${instance} is not a development instance, so nothing can be added to it from here.`}</p>
    ${joining.length === 0 ? NOTHING : html`<p>${NAMES.format(who)} ${who.length === 1 ? "gets" : "get"} the access of ${joining.length === 1 ? "their new team" : "their new teams"}, as you said.</p>`}
    ${domain(state)}<div class="actions"><button id="ls-load" class="primary" data-do="lists-load"${flag("disabled", !allowed || state.working !== null)}>Add ${counted(rows, "row")} to ${instance}</button></div></section>`;
}

export function comparedView(state: State, { lists, instance }: ComparedLists): Markup {
  const loading = lists.filter((l) => l.kind === "add" && l.given > 0);
  const some = loading.some((l) => l.adds.length > 0);
  return html`<p>${back(state)}</p><section class="part"><h2>Their lists and ${instance}</h2>${table(loading)}${some ? fresh(loading) : NOTHING}</section>
    ${doubles(state, loading)}${joins(state, loading)}${wrong(state, loading)}${left(loading)}${others(lists)}${add(state, instance, loading)}`;
}

export function loadedView(state: State, loaded: LoadedLists): Markup {
  const { instance, lists, folder, complete } = loaded;
  // The rows the person was asked about: one may make several records, as a team and its role.
  const rows = lists.reduce((sum, l) => sum + l.added.length, 0);
  const waiting = lists.reduce((sum, l) => sum + l.waiting, 0);
  const failed = lists.filter((l) => l.failed.length > 0);
  return html`<p>${back(state)}</p>
    <div class="notice" role="status"><h2>${counted(rows, "row")} added to ${instance}</h2>
      <p>${complete ? "Everything that could be added is in. No record that was there changed." : "ServiceNow did not take every row. The others are in."}</p>
      ${waiting === 0 ? NOTHING : html`<p>${counted(waiting, "row")} still ${waiting === 1 ? "needs" : "need"} you: compare again to see ${waiting === 1 ? "it" : "them"}.</p>`}
      ${folder === null ? NOTHING : html`<p>Each record added, with its id, is in <code>${folder}/added.csv</code></p>`}</div>
    ${lists.filter((l) => l.added.length > 0).map((l) => html`<h4>${l.name}, ${l.added.length}</h4><p>${l.added.join(", ")}</p>`)}
    ${failed.length === 0 ? NOTHING : html`<section class="part"><h2>Not taken</h2>${failed.map((l) => html`<h4>${l.name}</h4><ul>${l.failed.map((f) => html`<li><b>${f.name}</b>: ${f.why}. ${f.action}</li>`)}</ul>`)}</section>`}
    ${left(lists)}
    <div class="actions"><button id="ls-again" data-do="lists-compare"${whileWorking(state)}>Compare again</button></div>`;
}
