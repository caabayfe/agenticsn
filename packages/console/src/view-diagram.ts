// A flow a sheet draws (ADR-0074), as markup: its steps and what its lines say are text of the
// page, and each line is a path the page shapes once the browser has set those texts. What a
// flow says is data: it goes through the templates and never becomes markup.
import type { Diagram } from "./api";
import { html, type Markup, NOTHING } from "./html";

type Line = Diagram["lines"][number];

const SHAPE = { box: "", question: " question", round: " round" } as const;

// A step that leads back to itself: said on the step, not drawn.
const again = (line: Line): boolean => line.from === line.to;

// An arrow's head: one in the colour of a line, one in the colour of a lit line.
const tip = (id: string, lit: boolean): Markup =>
  html`<marker id="${id}"${lit ? html` class="lit"` : NOTHING} viewBox="0 0 8 8" refX="1" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M1 1.2 7 4 1 6.8z"></path></marker>`;

function steps(diagram: Diagram): Markup[] {
  const joining = diagram.lines.filter((line) => !again(line));
  const fed = new Set(joining.map((line) => line.to));
  const leads = new Set(joining.map((line) => line.from));
  return diagram.steps.map((step) => {
    // Where the flow starts: a step that leads somewhere and that nothing leads to.
    const start = leads.has(step.id) && !fed.has(step.id) ? " start" : "";
    const repeats = diagram.lines.filter((line) => again(line) && line.from === step.id);
    return html`<div class="step${SHAPE[step.shape]}${start}" data-step="${step.id}">${step.text}${repeats.map(
      (line) => html`<small>↺ ${line.text === "" ? "repeats" : line.text}</small>`,
    )}</div>`;
  });
}

// The flow in words, for whoever does not see the drawing: a line of text for each line drawn.
function words(diagram: Diagram): Markup {
  if (diagram.lines.length === 0) return NOTHING;
  const name = new Map(diagram.steps.map((step) => [step.id, step.text]));
  const said = (line: Line): string => (line.text === "" ? "" : `: ${line.text}`);
  const rows = diagram.lines.map((line) => {
    const from = html`<b>${name.get(line.from) ?? line.from}</b>`;
    if (again(line)) return html`<li>${from} repeats${said(line)}</li>`;
    const to = html`<b>${name.get(line.to) ?? line.to}</b>`;
    return html`<li>${from} leads to ${to}${line.dotted ? " (dotted line)" : ""}${said(line)}</li>`;
  });
  return html`<details class="diagram"><summary>The same flow as a list</summary><ol>${rows}</ol></details>`;
}

// `at` is the block's place in its sheet: it names the flow, so the page finds what to draw.
export function diagramView(diagram: Diagram, at: number): Markup {
  const joining = diagram.lines
    .map((line, place) => ({ line, place }))
    .filter(({ line }) => !again(line));
  const paths = joining.map(
    ({ line, place }) =>
      html`<path data-line="${place}" data-from="${line.from}" data-to="${line.to}"${line.dotted ? html` class="dotted"` : NOTHING}></path>`,
  );
  const said = joining.map(({ line, place }) =>
    line.text === ""
      ? NOTHING
      : html`<span class="said" data-said="${place}" data-from="${line.from}" data-to="${line.to}">${line.text}</span>`,
  );
  return html`<figure class="stage"><div class="flow" data-diagram="${at}"><svg aria-hidden="true"><defs>${tip(`tip-${at}`, false)}${tip(`tip-${at}-lit`, true)}</defs>${paths}</svg>${steps(diagram)}${said}</div>${words(diagram)}</figure>`;
}
