// A module's page (ADR-0075): its sheet's sections under the page's own headings, how the module
// works first. Which section is about what is the use case's to say; the page only orders them
// and words its headings. Every section is shown, each under its own title.
import type { Sheet } from "./api";
import { html, type Markup, NOTHING } from "./html";
import { blocksView } from "./view-sheet-blocks";

type Section = Sheet["sections"][number];
type Part = Section["part"];

interface Topic {
  readonly id: string;
  readonly title: string;
  // The parts it holds, in the order they are read.
  readonly parts: readonly Part[];
}

const TOPICS: readonly Topic[] = [
  { id: "works", title: "How it works", parts: ["flow", "purpose"] },
  { id: "made", title: "What it is made of", parts: ["delivered", "data"] },
  { id: "needs", title: "What it needs", parts: ["needs", "steps"] },
  { id: "settings", title: "Settings", parts: ["settings"] },
  { id: "try", title: "See it work", parts: ["story"] },
  { id: "more", title: "Tests and troubleshooting", parts: ["tests", "limits", "troubleshooting"] },
  // A section whose title is the sheet's own: nothing a sheet says is left out.
  { id: "rest", title: "More from its sheet", parts: ["other"] },
];

// The long reading is opened when it is wanted. What a person decides on stays open.
const FOLDED: ReadonlySet<Part> = new Set<Part>(["tests", "limits", "troubleshooting"]);

const under = (title: Markup): Markup => html`<h5>${title}</h5>`;

// A section keeps its own title: a sheet names its sections by their number.
function sectionView(sheet: Sheet, section: Section, folded: boolean): Markup {
  const body = blocksView(sheet.blocks, section.from + 1, section.to, under);
  return folded
    ? html`<details class="reading"><summary>${section.title}</summary>${body}</details>`
    : html`<h4 class="from">${section.title}</h4>${body}`;
}

const drawsFlow = (sheet: Sheet, section: Section): boolean =>
  sheet.blocks.some(
    (block, at) => block.kind === "diagram" && at >= section.from && at < section.to,
  );

function topicView(sheet: Sheet, topic: Topic, sections: readonly Section[]): Markup {
  const flow = sections.some((section) => drawsFlow(sheet, section));
  const pointing = flow
    ? html`<p class="hint">Point at a step to see what leads to it and what follows.</p>`
    : NOTHING;
  return html`<section class="topic" id="about-${topic.id}"><h3 tabindex="-1">${topic.title}</h3>${pointing}${sections.map(
    (section) => {
      // Under a drawn flow the purpose is the long reading. Where no flow is drawn, the purpose
      // is what says how the module works, and it stays open.
      const long = section.part === "purpose" ? flow : FOLDED.has(section.part);
      // A flow is never folded away: the page measures it where it is seen (ADR-0074).
      return sectionView(sheet, section, long && !drawsFlow(sheet, section));
    },
  )}</section>`;
}

// Whether a sheet is a module's as the packs write one: a section of it is about a known part.
export const arranged = (sheet: Sheet): boolean =>
  sheet.sections.some((section) => section.part !== "other");

// A module's flow and why it is built so: what is read of it beside its install.
export function flowView(sheet: Sheet): Markup {
  const works = TOPICS.filter((topic) => topic.id === "works").flatMap((topic) =>
    topic.parts.flatMap((part) => sheet.sections.filter((s) => s.part === part)),
  );
  return works.length === 0
    ? html`<p>Its sheet does not say how it works.</p>`
    : html`${works.map((section) => sectionView(sheet, section, false))}`;
}

// What its sheet says to try, read beside an install that ended (ADR-0079).
export function storyView(sheet: Sheet): Markup {
  const story = sheet.sections.filter((section) => section.part === "story");
  return html`${story.map((section) => sectionView(sheet, section, false))}`;
}

// `standing` is what the instance has of the module, put where the person decides.
export function moduleView(sheet: Sheet, standing: Markup = NOTHING): Markup {
  const topics = TOPICS.map((topic) => ({
    topic,
    sections: topic.parts.flatMap((part) => sheet.sections.filter((s) => s.part === part)),
  })).filter(({ sections }) => sections.length > 0);
  const opening = blocksView(sheet.blocks, 0, sheet.sections[0]?.from ?? 0, under);
  const jumps =
    topics.length < 2
      ? NOTHING
      : html`<nav class="contents jumps" aria-label="On this page">${topics.map(
          ({ topic }) => html`<a href="#about-${topic.id}">${topic.title}</a>`,
        )}</nav>`;
  return html`${opening}${standing}${jumps}${topics.map(({ topic, sections }) =>
    topicView(sheet, topic, sections),
  )}`;
}
