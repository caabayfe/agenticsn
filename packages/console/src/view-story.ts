// A session as a client is shown it (ADR-0093): one scene at a time, the question it changes, and
// at the end what they decided. Nothing of the console is on the screen with it.
import type { ClientWorkshop } from "./api";
import type { Story, Telling } from "./flow-story";
import { counted, flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { pictureView } from "./view-story-picture";

type Scene = Story["scenes"][number];
type Ask = NonNullable<Scene["asks"]>;

const go = (at: number, id: string, text: string, state: State, primary = false): Markup =>
  html`<button type="button" id="${id}"${primary ? html` class="primary"` : NOTHING} data-do="workshop-story-scene" data-value="${at}"${whileWorking(state)}>${text}</button>`;

function ask(state: State, asks: Ask): Markup {
  const busy = whileWorking(state);
  const { question, offers, own } = asks;
  const later = asks.state === "later";
  return html`<section class="st-ask" aria-labelledby="st-ask"><h2 id="st-ask">${asks.say}</h2>
    <div class="st-offers">${offers.map(
      (offer, i) =>
        html`<button type="button" id="st-offer-${i}" data-do="workshop-story-offer" data-value="${JSON.stringify({ question, offer: offer.say })}" aria-pressed="${offer.chosen ? "true" : "false"}"${busy}>${offer.say}${offer.ours && asks.state === "open" ? html` <small>Our suggestion</small>` : NOTHING}</button>`,
    )}${own === null ? NOTHING : html`<span class="st-own">${own}</span>`}</div>
    <button type="button" id="st-later" class="link" data-do="workshop-story-later" data-value="${question}" aria-pressed="${later ? "true" : "false"}"${busy}>${later ? "To settle later" : "Settle it later"}</button></section>`;
}

// For the people who lead and build it. Folded in every scene, whatever was opened in the one before:
// the screen is shared.
function behind(state: State, { notes, built, module }: Scene, at: number): Markup {
  return html`${notes === null ? NOTHING : html`<details id="st-notes-${at}"><summary>For you, not for the client</summary><p>${notes}</p></details>`}
    ${
      built === null
        ? NOTHING
        : html`<details id="st-built-${at}"><summary>For the architect: how it is built</summary><p>${built}${module === null ? NOTHING : html` <button type="button" id="st-module" class="link" data-do="about" data-value="${module}"${whileWorking(state)}>Open its page</button>`}</p></details>`
    }`;
}

function sceneView(state: State, story: Story, scene: Scene, at: number): Markup {
  const last = at === story.scenes.length - 1;
  return html`<div class="st-scene"><div class="st-tell">
      <p class="st-who"><i aria-hidden="true">${scene.who.slice(0, 1)}</i>${scene.who}. ${scene.when}</p>
      <h1>${scene.says}</h1><p>${scene.text}</p>
      ${scene.asks === null ? NOTHING : ask(state, scene.asks)}</div>
      ${pictureView(scene.picture)}</div>
    <div class="st-go">${at === 0 ? html`<span></span>` : go(at - 1, "st-back", "Back", state)}${go(at + 1, "st-next", last ? "See what you decided" : "What happens next", state, true)}</div>
    <nav class="st-strip" aria-label="The story">${story.scenes.map(
      (each, i) =>
        html`<button type="button" id="st-at-${i}" data-do="workshop-story-scene" data-value="${i}"${i === at ? html` aria-current="step"` : NOTHING}${whileWorking(state)}>${each.title}</button>`,
    )}</nav>${behind(state, scene, at)}`;
}

const STATES: Readonly<Record<Ask["state"], string>> = {
  open: "Not answered yet",
  ours: "As we suggested",
  theirs: "Your choice",
  later: "To settle",
};

function decidedView(state: State, client: ClientWorkshop, { session, story }: Telling): Markup {
  const left = session.questions.length - session.decided;
  const asked = story.scenes.flatMap((scene) => scene.asks ?? []);
  return html`<h1>What ${client.client} decided</h1>
    <p>${left === 0 ? "Every question of this session is answered." : `${counted(left, "question")} of this session ${left === 1 ? "is" : "are"} still to answer.`}</p>
    <ul class="st-decided">${asked.map((asks) => {
      const said = asks.offers.find((offer) => offer.chosen)?.say ?? asks.own ?? "";
      return html`<li><span>${asks.topic}</span><b>${said}</b><span class="${asks.state === "theirs" ? "marked" : "st-note"}">${STATES[asks.state]}</span></li>`;
    })}</ul>
    <div class="st-go">${go(story.scenes.length - 1, "st-back", "Back to the story", state)}<button type="button" id="st-questions" class="primary" data-do="workshop-story-close"${whileWorking(state)}>Go on with the questions</button></div>`;
}

function wordsForm(state: State, { story }: Telling): Markup {
  const { draft } = state.workshop;
  if (draft?.kind !== "words") return NOTHING;
  const busy = whileWorking(state);
  return html`<form data-form="workshop-save" class="st-words">${story.words.map(
    ({ id, say, choices }, i) =>
      html`<div><label for="st-word-${id}">${say}</label><input type="text" id="st-word-${id}"${flag("autofocus", i === 0)} data-set="workshop-word:${id}" value="${draft.words[id] ?? ""}" list="st-choices-${id}" autocomplete="off"><datalist id="st-choices-${id}">${choices.map((c) => html`<option value="${c}"></option>`)}</datalist></div>`,
  )}<button type="submit" class="primary"${busy}>Use them</button><button type="button" data-do="workshop-cancel"${busy}>Cancel</button></form>`;
}

export function storyView(state: State, client: ClientWorkshop, shown: Telling): Markup {
  const { story, at } = shown;
  const scene = story.scenes[at];
  const busy = whileWorking(state);
  return html`<article class="story"><div class="st-top"><b>${client.client}</b><span>${story.title}</span>
      ${story.words.length === 0 ? NOTHING : html`<button type="button" id="st-words" data-do="workshop-story-words"${busy}>Use your own words</button>`}
      <button type="button" id="st-close" data-do="workshop-story-close"${busy}>Close</button></div>
    ${wordsForm(state, shown)}
    ${scene === undefined ? decidedView(state, client, shown) : sceneView(state, story, scene, at)}</article>`;
}
