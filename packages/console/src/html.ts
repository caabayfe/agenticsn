// The page's markup, built so that data can never become markup: every value put into a
// template is escaped, unless it is itself markup built here. A pack's labels, an instance's
// names and a step's detail are data the page did not write.

const MARKUP = new WeakSet<object>();

export interface Markup {
  readonly html: string;
}

type Value = Markup | string | number | null | undefined | false | readonly Value[];

const ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeText = (text: string): string =>
  text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character);

function markup(text: string): Markup {
  const made = Object.freeze({ html: text });
  MARKUP.add(made);
  return made;
}

function rendered(value: Value): string {
  if (value === null || value === undefined || value === false) return "";
  if (typeof value === "string") return escapeText(value);
  if (typeof value === "number") return String(value);
  // An object that only looks like markup (parsed from a response, say) is not markup.
  if ("html" in value) return MARKUP.has(value) ? value.html : "";
  return value.map(rendered).join("");
}

export function html(strings: TemplateStringsArray, ...values: readonly Value[]): Markup {
  return markup(strings.reduce((text, part, index) => text + rendered(values[index - 1]) + part));
}

export const NOTHING: Markup = markup("");

// A word and its count: "1 module", "3 modules".
export const counted = (count: number, word: string, many = `${word}s`): string =>
  `${count} ${count === 1 ? word : many}`;

// A boolean attribute, with its leading space: ` disabled`, or nothing.
type Flag = "autofocus" | "checked" | "disabled" | "open" | "selected";
export const flag = (name: Flag, on: boolean): string => (on ? ` ${name}` : "");

// A titled list, left out when it has nothing to show.
export function listed(title: string, items: readonly Markup[], ordered = false): Markup {
  if (items.length === 0) return NOTHING;
  const rows = items.map((item) => html`<li>${item}</li>`);
  return html`<section class="part"><h3>${title} (${items.length})</h3>${
    ordered ? html`<ol>${rows}</ol>` : html`<ul>${rows}</ul>`
  }</section>`;
}

// A time as a person says it: "40 min", "2.5 h".
export function duration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes < 90 ? `${minutes} min` : `${Math.round(minutes / 30) / 2} h`;
}
