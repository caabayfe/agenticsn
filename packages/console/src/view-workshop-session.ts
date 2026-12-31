// One session of the workshop: what to show, then each question with the client's answer.
import type { ClientWorkshop, WorkshopGuide } from "./api";
import { flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { listEditor } from "./view-workshop-list";
import {
  type AnswerWord,
  type Draft,
  listIn,
  type WorkshopQuestion,
  type WorkshopSession,
} from "./workshop";

const SAYS: Readonly<Record<AnswerWord, string>> = {
  yes: "Yes",
  no: "No",
  accept: "Accept",
  change: "Change",
  provided: "They answered",
  none: "None",
  discuss: "Settle later",
};

// What the note is for, where the answer needs one.
const NOTE: Readonly<Partial<Record<AnswerWord, string>>> = {
  discuss: "Who settles it, and by when?",
  no: "Who assessed it, and what did they decide?",
};

type Answering = Extract<Draft, { readonly kind: "answer" }>;

// Why a question is still open, the rows of its lists too. One nobody answered says nothing: it
// has no answer to look at, unless ours does not fit them.
export function questionOpen(client: ClientWorkshop, question: WorkshopQuestion): Markup {
  const rows = question.lists.flatMap((name) => listIn(client, name)?.open ?? []).length;
  const { unfit } = question;
  const unasked = unfit === null ? [] : [unfit];
  const said = question.answer === null ? unasked : question.open;
  const all = [...said, ...(rows === 0 ? [] : [`${rows} to correct in its list`])];
  return all.length === 0
    ? NOTHING
    : html` <span class="left-to">Still open: ${all.join(". ")}</span>`;
}

function options(state: State, question: WorkshopQuestion, draft: Answering | null): Markup {
  const chosen = draft?.answer ?? question.answer;
  return html`<div class="ws-options" role="group" aria-label="Answer to ${question.id}">${question.options.map(
    (answer) =>
      html`<button type="button" id="ws-${question.id}-${answer}" data-do="workshop-answer" data-value="${JSON.stringify({ question: question.id, answer })}" aria-pressed="${chosen === answer ? "true" : "false"}"${whileWorking(state)}>${SAYS[answer]}</button>`,
  )}</div>`;
}

function valueField(asks: NonNullable<WorkshopQuestion["asks"]>, value: string): Markup {
  const hint = asks.hint === null ? NOTHING : html`<p class="hint">Write ${asks.hint}.</p>`;
  if (asks.closed) {
    return html`<label class="field" for="ws-value">What they want</label>
      <select id="ws-value" autofocus data-set="workshop-write:value"><option value=""${flag("selected", value === "")}>Choose…</option>${asks.choices.map(
        (c) => html`<option value="${c}"${flag("selected", c === value)}>${c}</option>`,
      )}</select>`;
  }
  return html`<label class="field" for="ws-value">What they want</label>
    <input type="text" id="ws-value" autofocus data-set="workshop-write:value" value="${value}" list="ws-choices" autocomplete="off">
    <datalist id="ws-choices">${asks.choices.map((c) => html`<option value="${c}"></option>`)}</datalist>${hint}`;
}

function answerForm(state: State, question: WorkshopQuestion, draft: Answering): Markup {
  const valued = draft.answer !== "discuss" && draft.answer !== "accept" && question.asks !== null;
  const busy = whileWorking(state);
  return html`<form data-form="workshop-save" class="ws-form">
    ${valued && question.asks !== null ? valueField(question.asks, draft.value) : NOTHING}
    <label class="field" for="ws-comment">${NOTE[draft.answer] ?? "Note, in their words"}</label>
    <input type="text" id="ws-comment"${flag("autofocus", !valued)} data-set="workshop-write:comment" value="${draft.comment}" autocomplete="off">
    <div class="actions"><button type="submit" class="primary"${busy}>Save</button>
      <button type="button" class="quiet" data-do="workshop-cancel"${busy}>Cancel</button></div></form>`;
}

function said(state: State, client: ClientWorkshop, question: WorkshopQuestion): Markup {
  const { answer, value, comment, marks } = question;
  if (answer === null) return NOTHING;
  return html`<p class="ws-said">${value === "" ? NOTHING : html`<b>${value}</b> `}${comment === "" ? NOTHING : html`<span>${comment}</span> `}${marks !== null && answer === "provided" ? html`<span>Marked ${marks.is} under ${marks.column}, in the list ${marks.list}.</span> ` : NOTHING}<button type="button" id="ws-${question.id}-note" class="link" data-do="workshop-note" data-value="${question.id}"${whileWorking(state)}>${comment === "" && value === "" ? "Add a note" : "Edit"}</button>${questionOpen(client, question)}</p>`;
}

// The lists that hold the answer: not while our own value, or None, is the answer.
function lists(state: State, client: ClientWorkshop, question: WorkshopQuestion): Markup {
  const { answer, kind } = question;
  const theirs = answer === "change" || answer === "provided" || kind === "provide";
  if (!theirs || answer === "none") return NOTHING;
  return html`${question.lists.map((name) => {
    const list = listIn(client, name);
    return list === undefined ? NOTHING : listEditor(state, list);
  })}`;
}

const REASON: Readonly<Record<WorkshopQuestion["kind"], string>> = {
  confirm: "",
  provide: "",
  standard: "Raise it if: ",
  default: "Change it if: ",
};

// Why a question is asked. Of a condition it is for the consultant: the client reads this page too.
const reason = ({ id, kind, why }: WorkshopQuestion): Markup =>
  why === null
    ? NOTHING
    : kind === "confirm"
      ? html`<details class="for-you" id="ws-${id}-why"><summary>Why we ask <span class="hint">For you, not for the client</span></summary><p>${why}</p></details>`
      : html`<p class="hint">${REASON[kind]}${why}</p>`;

// Ours, and when it does not fit.
function offered(question: WorkshopQuestion): Markup {
  const { kind, default: ours, answer, unfit } = question;
  return html`${ours === null ? NOTHING : html`<p class="ws-ours"><b>${kind === "standard" ? "How it works" : "Our default"}:</b> ${ours}</p>`}
    ${unfit === null || answer !== null ? NOTHING : html`<p class="left-to">Look at this one: ${unfit}.</p>`}${reason(question)}`;
}

function source(state: State, { id, who, module }: WorkshopQuestion): Markup {
  if (who === null && module === null) return NOTHING;
  return html`<p class="hint">${who === null ? NOTHING : html`Answered by: ${who}. `}${module === null ? NOTHING : html`<button type="button" id="ws-${id}-how" class="link" data-do="about" data-value="${module}"${whileWorking(state)}>See how it is built</button>`}</p>`;
}

function questionCard(state: State, client: ClientWorkshop, question: WorkshopQuestion): Markup {
  const { draft: writing } = state.workshop;
  const draft = writing?.kind === "answer" && writing.question === question.id ? writing : null;
  const { id, topic, decided } = question;
  return html`<li class="ws-question" id="ws-q-${id}">
    <p class="ws-topic"><span class="hint">${id}</span> ${topic}${decided ? html` <span class="stands installed">Decided</span>` : NOTHING}</p>
    <h3>${question.question}</h3>${offered(question)}
    ${options(state, question, draft)}
    ${draft === null ? said(state, client, question) : answerForm(state, question, draft)}
    ${lists(state, client, question)}${source(state, question)}</li>`;
}

function stories(state: State, session: WorkshopSession): Markup {
  if (session.shows.length === 0 && session.built === null && session.story === null) {
    return NOTHING;
  }
  return html`<section class="part"><h2>Show</h2>
    ${session.story === null ? NOTHING : html`<p>Start with the story: people, no technical words, and the first questions asked where they matter. Nothing else is on the screen.</p><p><button type="button" id="ws-story" class="primary" data-do="workshop-story" data-value="${session.id}"${whileWorking(state)}>Show it to the client</button></p>`}
    ${
      session.shows.length === 0
        ? NOTHING
        : html`<table><thead><tr><th>Show</th><th>What to notice</th></tr></thead><tbody>${session.shows.map(
            (story) => html`<tr><td><b>${story.show}</b></td><td>${story.notice}</td></tr>`,
          )}</tbody></table>`
    }
    ${session.built === null ? NOTHING : html`<p><button type="button" id="ws-built" data-do="about" data-value="${session.built}"${whileWorking(state)}>Show how it is built</button></p>`}</section>`;
}

function notes(session: WorkshopSession): Markup {
  const { caution, listen } = session;
  if (caution === null && listen === null) return NOTHING;
  return html`<details class="for-you" id="ws-notes"><summary>Notes <span class="hint">For you, not for the client</span></summary>
    ${caution === null ? NOTHING : html`<p><b>Careful:</b> ${caution}</p>`}
    ${listen === null ? NOTHING : html`<p><b>Listen for:</b> ${listen}</p>`}</details>`;
}

function neighbours(state: State, client: ClientWorkshop, session: WorkshopSession): Markup {
  const held = client.sessions.filter((s) => s.held);
  const next = held[held.findIndex((s) => s.id === session.id) + 1];
  const busy = whileWorking(state);
  return html`<div class="actions"><button id="ws-all" data-do="workshop-session" data-value=""${busy}>All sessions</button>
    ${next === undefined ? NOTHING : html`<button id="ws-next" class="primary" data-do="workshop-session" data-value="${next.id}"${busy}>Next: ${next.title}</button>`}</div>`;
}

export function sessionView(
  state: State,
  guide: WorkshopGuide,
  client: ClientWorkshop,
  session: WorkshopSession,
): Markup {
  const card = (q: WorkshopQuestion) => questionCard(state, client, q);
  const first = session.questions.filter((q) => !q.exception);
  const raised = session.questions.filter((q) => q.exception);
  return html`<article class="workshop"><p><button id="ws-up" class="quiet" data-do="workshop-session" data-value=""${whileWorking(state)}>← ${client.client}</button></p>
    <h1>${session.title}</h1>
    <p class="hint">${session.minutes} minutes. ${session.who}. ${session.decided} of ${session.questions.length} decided.</p>
    ${session.breath === null ? NOTHING : html`<p class="ws-breath">${session.breath}</p>`}
    ${notes(session)}${stories(state, session)}
    <section class="part"><h2>Ask</h2><ol class="bare ws-questions">${first.map(card)}</ol></section>
    ${
      raised.length === 0
        ? NOTHING
        : html`<section class="part"><details id="ws-raised"><summary class="ws-fold"><h2>Only if they raise it</h2> <span class="hint">${raised.filter((q) => q.decided).length} of ${raised.length} decided. Our defaults stand for the rest, once you say so at the end.</span></summary><ol class="bare ws-questions">${raised.map(card)}</ol></details></section>`
    }
    ${neighbours(state, client, session)}
    <p class="hint">${guide.pack} ${guide.version}</p></article>`;
}
