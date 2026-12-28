// The page of a command and the list of them all (ADR-0071, phase 3): the words are the
// command's own help, the fields its own options.

import { flag, html, type Markup, NOTHING } from "./html";
import { whileWorking } from "./in-use";
import type { State } from "./state";
import { bringsDemo, type Field, type Offer, OWN_SCREENS, type Values } from "./tasks";
import { resultOf } from "./view-task-results";

// The everyday reads, which the navigator names and which show something as soon as they open.
export const EVERYDAY = [
  { name: "update-sets list", title: "Update sets", icon: "sets", run: true, values: {} },
  {
    name: "plugins list",
    title: "Plugins",
    icon: "plugin",
    run: true,
    values: { state: "active" },
  },
  { name: "find", title: "Search", icon: "search", run: false, values: {} },
  { name: "doctor", title: "Health check", icon: "health", run: true, values: {} },
] as const;

const titleOf = (offer: Offer): string =>
  EVERYDAY.find((e) => e.name === offer.name)?.title ?? offer.summary;

// `demoData` as words: "Demo data".
const labelOf = (name: string): string => {
  const words = name.replace(/([A-Z])/g, " $1").toLowerCase();
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
};

type TaskScreen = Extract<State["screen"], { readonly kind: "task" }>;

// The options the workspace holds, for the two the page knows.
const choicesOf = (state: State, field: Field): readonly string[] => {
  if (field.options.length > 0) return field.options;
  if (field.name === "instance") return (state.instances ?? []).map((i) => i.name);
  return field.name === "pack" ? (state.packs ?? []).map((p) => p.id) : [];
};

function choice(id: string, field: Field, options: readonly string[], value: string): Markup {
  return html`<select id="${id}" data-set="task:${field.name}"${field.required ? " required" : ""}>
    ${field.required && value !== "" ? NOTHING : html`<option value=""${flag("selected", value === "")}>${field.required ? "Choose…" : "Not given"}</option>`}
    ${options.map((o) => html`<option value="${o}"${flag("selected", o === value)}>${o}</option>`)}</select>`;
}

function control(state: State, field: Field, value: string | boolean): Markup {
  const id = `task-${field.name}`;
  const hint = field.hint === "" ? NOTHING : html`<p class="hint">${field.hint}</p>`;
  if (field.kind === "tick") {
    return html`<label class="choice"><input type="checkbox" id="${id}" data-set="task-tick:${field.name}"${flag("checked", value === true)}> ${labelOf(field.name)}</label>${hint}`;
  }
  const typed = typeof value === "string" ? value : "";
  const options = choicesOf(state, field);
  const required = field.required ? " required" : "";
  const input =
    options.length > 0
      ? choice(id, field, options, typed)
      : field.kind === "list"
        ? html`<textarea id="${id}" data-set="task:${field.name}" rows="3" spellcheck="false"${required}>${typed}</textarea><p class="hint">One on each line.</p>`
        : html`<input type="text" id="${id}" data-set="task:${field.name}" value="${typed}" autocomplete="off" spellcheck="false"${field.kind === "number" ? html` inputmode="numeric" pattern="[0-9]+"` : NOTHING}${required}>`;
  return html`<label class="field" for="${id}">${labelOf(field.name)}</label>${input}${hint}`;
}

const main = (offer: Offer): readonly Field[] =>
  offer.fields.filter(
    (f) => f.required || offer.arguments.includes(f.name) || f.name === "instance",
  );

// What a command that changes something does, in its own words, before it does it.
function asked(state: State, offer: Offer, screen: TaskScreen): Markup {
  const instance = screen.values["instance"];
  const named = typeof instance === "string" && instance !== "" ? instance : null;
  const where = named === null ? "" : ` on ${named}`;
  const demo = bringsDemo(screen.values);
  return html`<section class="notice confirm" role="alert"><h2>Run this${where}?</h2>
    <p>${offer.effects}</p>
    ${demo ? html`<label class="choice"><input type="checkbox" id="task-not-client" data-set="task-not-client"${flag("checked", screen.notClient)}> It brings fictional data: ${named ?? "this"} is not a client's instance</label>` : NOTHING}
    <div class="actions"><button type="button" class="write" data-do="task-confirm"${flag("disabled", state.working !== null || (demo && !screen.notClient))}>Yes, run it</button>
      <button type="button" data-do="task-edit">Change the answers</button></div></section>`;
}

export function taskView(state: State, offer: Offer, screen: TaskScreen): Markup {
  const first = main(offer);
  const more = offer.fields.filter((f) => !first.includes(f));
  const field = (f: Field) => control(state, f, screen.values[f.name] ?? f.initial);
  // What the navigator filled in is not the person's: only their own answers open the rest.
  const preset: Values = EVERYDAY.find((e) => e.name === offer.name)?.values ?? {};
  const changed = more.some(
    (f) => (screen.values[f.name] ?? f.initial) !== (preset[f.name] ?? f.initial),
  );
  const held = flag("disabled", state.working !== null || screen.confirming);
  return html`<form data-form="task" class="connect task">
      <h1>${titleOf(offer)}</h1><p>${offer.details}</p>
      ${
        offer.fields.length === 0
          ? NOTHING
          : html`<fieldset${held}><legend>What it needs</legend>${first.map(field)}${
              more.length === 0
                ? NOTHING
                : html`<details${flag("open", changed || first.length === 0)}><summary>More options</summary>${more.map(field)}</details>`
            }</fieldset>`
      }
      ${screen.confirming ? asked(state, offer, screen) : html`<div class="actions"><button type="submit" class="primary"${held}>Run</button><span class="hint">${offer.effects}</span></div>`}
    </form>
    ${screen.result === null ? NOTHING : html`<section class="result" aria-label="Result">${resultOf(state, offer.name, screen.result)}</section>`}`;
}

const button = (state: State, offer: Offer): Markup => {
  const own = Object.hasOwn(OWN_SCREENS, offer.name) ? OWN_SCREENS[offer.name] : undefined;
  const held = whileWorking(state);
  return own === undefined
    ? html`<button class="link" data-do="task" data-value="${JSON.stringify({ name: offer.name, values: {}, run: false })}"${held}>${offer.summary}</button>`
    : html`<button class="link" data-do="${own.action}"${held}>${own.title}</button>`;
};

export function tasksView(state: State): Markup {
  const sections = [...new Set(state.offers.map((o) => o.section))];
  return html`<h1>All tasks</h1>
    <p>Everything snagentic does here, one form for each command. What changes something says so and asks first.</p>
    ${sections.map(
      (section) =>
        html`<section class="part"><h2>${section}</h2><ul class="tasks">${state.offers
          .filter((o) => o.section === section)
          .map(
            (o) =>
              html`<li>${button(state, o)} <code>${o.name}</code>${o.readOnly ? NOTHING : html` <span class="tag">changes something</span>`}</li>`,
          )}</ul></section>`,
    )}`;
}
