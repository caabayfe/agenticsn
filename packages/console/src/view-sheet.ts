// A pack's or a module's sheet (ADR-0073), built from its blocks. A module's is arranged as a
// page (ADR-0075); any other is shown as written.
import type { Sheet } from "./api";
import { html, type Markup, NOTHING } from "./html";
import type { State } from "./state";
import { arranged, moduleView } from "./view-module";
import { blocksView, text } from "./view-sheet-blocks";
import { standingOn } from "./view-standing";

type From = Extract<State["screen"], { readonly kind: "sheet" }>["from"];

type Section = Sheet["sections"][number];

const under = (title: Markup): Markup => html`<h4>${title}</h4>`;

// A section's title with the styles it was written in.
function titleOf(sheet: Sheet, section: Section): Markup {
  const head = sheet.blocks[section.from];
  return head?.kind === "heading" ? text(head.spans) : html`${section.title}`;
}

function contents(sections: readonly Section[]): Markup {
  if (sections.length < 2) return NOTHING;
  return html`<nav class="contents" aria-label="In this sheet">${sections.map(
    (section, at) => html`<a href="#sheet-${at + 1}">${section.title}</a>`,
  )}</nav>`;
}

// The sheet from top to bottom, its sections in the order they were written.
function written(sheet: Sheet): Markup {
  const { blocks, sections } = sheet;
  const opening = blocksView(blocks, 0, sections[0]?.from ?? blocks.length, under);
  return html`${contents(sections)}${opening}${sections.map(
    (section, at) =>
      html`<h3 id="sheet-${at + 1}">${titleOf(sheet, section)}</h3>${blocksView(
        blocks,
        section.from + 1,
        section.to,
        under,
      )}`,
  )}`;
}

const where = (sheet: Sheet): string =>
  sheet.module === null ? "README.md" : `modules/${sheet.module}/README.md`;

const back = (from: From): string =>
  from === "workshop" ? "← Back to the workshop" : "← Back to the modules";

function filled(sheet: Sheet, from: From, what: string, standing: Markup): Markup {
  const page = arranged(sheet);
  return html`${page ? moduleView(sheet, standing) : html`${standing}${written(sheet)}`}
    <p class="hint">${
      page
        ? html`This page is the sheet the pack keeps for this module (<code>${where(sheet)}</code>): each section as its authors wrote it, under the page's own headings.`
        : html`This is the sheet the pack keeps for this ${what} (<code>${where(sheet)}</code>), as its authors wrote it.`
    }</p>
    <p><button data-do="close" class="quiet">${back(from)}</button></p>`;
}

export function sheetView(state: State, sheet: Sheet, from: From = "board"): Markup {
  const what = sheet.module === null ? "accelerator" : "module";
  const standing = standingOn(state, sheet.module);
  return html`<article class="sheet">
    <p><button id="close-sheet" data-do="close" class="quiet" autofocus>${back(from)}</button></p>
    <h1>${sheet.label}</h1>
    <p class="who">${
      sheet.module === null
        ? html`The accelerator ${sheet.pack} ${sheet.version}`
        : html`Module <code>${sheet.module}</code> of ${sheet.pack} ${sheet.version}`
    }</p>
    ${
      sheet.blocks.length === 0
        ? html`<p class="notice">Nothing says what this ${what} provides yet: its pack has no <code>${where(sheet)}</code>. Whoever keeps the pack writes it there.</p>${standing}`
        : filled(sheet, from, what, standing)
    }
  </article>`;
}
