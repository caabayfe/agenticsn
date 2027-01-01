// The client workshop (ADR-0091): the clients, then one client's sessions with what is decided and
// what is still open, then a session. What is said here is the accelerator's and the console's.
import type { WorkshopGuide } from "./api";
import { telling } from "./flow-story";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { storyView } from "./view-story";
import { questionOpen, sessionView } from "./view-workshop-session";
import type { WorkshopPlace, WorkshopSession } from "./workshop";

const share = (decided: number, asked: number): number =>
  asked === 0 ? 0 : Math.round((decided / asked) * 100);

const progress = (decided: number, asked: number): Markup =>
  html`<progress max="100" value="${share(decided, asked)}" aria-label="${decided} of ${asked} decided"></progress>`;

// What is for the consultant alone. It is folded, because the page is often on a shared screen.
const forYou = (id: string, title: string, body: Markup): Markup =>
  html`<details class="for-you" id="${id}"><summary>${title} <span class="hint">For you, not for the client</span></summary>${body}</details>`;

const points = (texts: readonly string[], ordered = false): Markup => {
  const items = texts.map((text) => html`<li>${text}</li>`);
  return ordered ? html`<ol>${items}</ol>` : html`<ul>${items}</ul>`;
};

const agenda = (guide: WorkshopGuide): Markup =>
  html`<table><thead><tr><th>Minutes</th><th>What</th><th>How</th></tr></thead><tbody>${guide.agenda.map(
    (part) => html`<tr><td>${part.at}</td><td><b>${part.what}</b></td><td>${part.how}</td></tr>`,
  )}</tbody></table>`;

function howToLead(guide: WorkshopGuide): Markup {
  const { prepare, differently, promise } = guide;
  return html`${prepare.length === 0 ? NOTHING : forYou("ws-prepare", "Before the first session", points(prepare))}
    ${guide.agenda.length === 0 ? NOTHING : forYou("ws-agenda", "How a session runs", agenda(guide))}
    ${differently.length === 0 ? NOTHING : forYou("ws-differently", "When they say “we do it differently”", html`<p>Go down this list and stop at the first one that solves it.</p>${points(differently, true)}`)}
    ${promise.length === 0 ? NOTHING : forYou("ws-promise", "What not to promise", points(promise))}`;
}

function clients(state: State, guide: WorkshopGuide, name: string): Markup {
  const held = whileWorking(state);
  // The same clients, on the way to their data.
  const data = state.screen.kind === "lists";
  return html`<article class="workshop"><h1>${data ? "A client's data" : guide.title}</h1>
    <p class="bridge">${data ? "Take a client's people, teams and services from Excel, compare them with their ServiceNow, and add only what is new." : "Show a client each process as it works, ask what must be different, and keep what they decide. At the end the page makes the files an install takes."}</p>
    ${
      guide.clients.length === 0
        ? NOTHING
        : forYou(
            "ws-others",
            "Go on with a client",
            html`<ul class="bare ws-clients">${guide.clients.map(
              (client, i) =>
                html`<li><button id="ws-client-${i}" data-do="workshop-open" data-value="${client}"${held}>${client}</button></li>`,
            )}</ul>`,
          )
    }
    <form data-form="workshop-start" class="part"><h2>Start with a client</h2>
      <label class="field" for="ws-name">The client's name</label>
      <input type="text" id="ws-name" data-set="workshop-name" value="${name}" autocomplete="off" spellcheck="false">
      <p class="hint">Their answers are kept in a folder of that name, on this computer, in <code>${guide.folder}</code>. You choose where in Settings, under Clients' data.</p>
      <div class="actions"><button type="submit" class="primary"${held}>Start</button></div></form>
    ${data ? NOTHING : howToLead(guide)}</article>`;
}

function sessionRow(state: State, session: WorkshopSession): Markup {
  const busy = whileWorking(state);
  const total = session.questions.length;
  const done = session.decided === total;
  if (!session.held) {
    return html`<li class="ws-session out"><div><h3>${session.title}</h3><p class="hint">Not part of this project</p></div>
      <button id="ws-back-${session.id}" class="quiet" data-do="workshop-bring-back" data-value="${session.id}"${busy}>Bring it back</button></li>`;
  }
  return html`<li class="ws-session"><div><h3>${session.title}</h3><p class="hint">${session.minutes} minutes. ${session.who}</p></div>
    <div class="ws-far">${progress(session.decided, total)}<span class="${done ? "stands installed" : "hint"}">${done ? "All decided" : `${session.decided} of ${total} decided`}</span></div>
    <div class="ws-buttons">${session.always ? NOTHING : html`<button id="ws-out-${session.id}" class="quiet" data-do="workshop-leave-out" data-value="${session.id}"${busy}>Leave it out</button>`}
      <button id="ws-open-${session.id}" class="get" data-do="workshop-session" data-value="${session.id}"${busy}>Open</button></div></li>`;
}

function stillOpen(place: WorkshopPlace): Markup {
  const { client } = place;
  if (client === null || client.open === 0) return NOTHING;
  const sessions = client.sessions.filter((s) => s.held && s.decided < s.questions.length);
  return html`<section class="part"><details id="ws-open-points"><summary class="ws-fold"><h2>What is still open</h2></summary>
    <p class="hint">Copy this to the people who can answer.</p>
    ${sessions.map(
      (session) =>
        html`<h3>${session.title}</h3><ul>${session.questions
          .filter((q) => !q.decided)
          .map(
            (q) =>
              html`<li><b>${q.id} ${q.topic}.</b> ${q.question}${q.who === null ? NOTHING : html` <i>${q.who}</i>`}${questionOpen(client, q)}</li>`,
          )}</ul>`,
    )}</details></section>`;
}

function made({ made: files }: WorkshopPlace): Markup {
  if (files === null) return NOTHING;
  return html`<div class="notice" role="status"><h3>The files are ready</h3>
    <p>They are in <code>${files.folder}</code></p>
    <ol><li>Have the client sign <code>decisions.md</code>.</li>
      <li>On the client's development instance, choose what to install. The page offers these files as the client's own data.</li>
      <li>${files.hand.length === 0 ? "Nothing is left to do by hand." : html`After the install, do the ${counted(files.hand.length, "thing")} in <code>hand-work.md</code>.`}</li></ol></div>`;
}

function finish(state: State, place: WorkshopPlace): Markup {
  const { client, takeDefaults } = place;
  if (client === null) return NOTHING;
  const left = takeDefaults ? client.openWithDefaults : client.open;
  const busy = whileWorking(state);
  return html`<section class="part"><h2>Make the install's files</h2>
    <p>${
      left === 0
        ? "Nothing is open. The page writes the client's data as an install takes it, what they sign, and what is left to do by hand."
        : `${counted(left, "point is", "points are")} still open. Nothing is written until none is.`
    }</p>
    ${
      client.silent === 0
        ? NOTHING
        : html`<label class="choice"><input type="checkbox" id="ws-defaults" data-set="workshop-defaults"${flag("checked", takeDefaults)}${busy}> The date we agreed has passed: take our default for the ${counted(client.silent, "question")} nobody answered</label>`
    }
    <div class="actions"><button id="ws-finish" class="primary" data-do="workshop-finish"${flag("disabled", left > 0 || state.working !== null)}>Make the files</button></div>
    ${made(place)}</section>`;
}

function overview(state: State, guide: WorkshopGuide, place: WorkshopPlace): Markup {
  const { client } = place;
  if (client === null) return NOTHING;
  return html`<article class="workshop"><p><button id="ws-clients" class="quiet" data-do="workshop-clients"${whileWorking(state)}>← All clients</button></p>
    <h1>${client.client}</h1>
    <p class="bridge">${guide.title}. <b>${client.decided} of ${client.asked} decided.</b></p>
    ${progress(client.decided, client.asked)}
    <ul class="bare ws-sessions">${client.sessions.map((session) => sessionRow(state, session))}</ul>
    <section class="part"><h2>Their lists</h2><p>People, teams, services and the rest: fill them here or in Excel, and add them to their instance.</p>
      <div class="actions"><button id="ws-lists" data-do="lists"${whileWorking(state)}>Open their data</button></div></section>
    ${stillOpen(place)}${finish(state, place)}${howToLead(guide)}
    <p class="hint">Every answer is kept as you give it, in <code>${client.file}</code></p></article>`;
}

export function workshopView(state: State): Markup {
  const { workshop: place } = state;
  const { guide, client, session: id } = place;
  if (guide === null) {
    return html`<h1>Workshop</h1>${state.failure === null ? html`<p>Reading the workshop…</p>` : html`<button data-do="workshop" class="primary">Try again</button>`}`;
  }
  if (client === null) return clients(state, guide, place.name);
  const shown = telling(state);
  if (shown !== null) return storyView(state, client, shown);
  const session = client.sessions.find((s) => s.id === id);
  return session === undefined
    ? overview(state, guide, place)
    : sessionView(state, guide, client, session);
}
