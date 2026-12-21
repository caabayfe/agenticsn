import { describe, expect, it } from "bun:test";
import type { SheetBlock } from "../src/api";
import { INITIAL, type State } from "../src/state";
import { sheetView } from "../src/view-sheet";
import { BOARD, onBoard, REPORT } from "./support/samples";
import { heading, item, type Parts, paragraph, sheetOf } from "./support/sheets";

// The titles the packs' sheets share, and the part of the module each is about: what the use
// case says for a module's sheet.
const PARTS: Parts = {
  "1. Purpose": "purpose",
  "2. Data flow": "flow",
  "3. Switches": "settings",
  "4. Components": "needs",
  "5. Delivered": "delivered",
  "6. Data": "data",
  "7. Demo storyline": "story",
  "7. Client steps": "steps",
  "8. Tests": "tests",
  "Known limits": "limits",
  Troubleshooting: "troubleshooting",
};

const FLOW: SheetBlock = {
  kind: "diagram",
  direction: "right",
  steps: [
    { id: "I", text: "incident insert", shape: "box" },
    { id: "F", text: "fallback group", shape: "box" },
  ],
  lines: [{ from: "I", to: "F", text: "still no group", dotted: false }],
  text: "flowchart LR",
};

// A module's sheet in the order its authors write it.
const SHEET: readonly SheetBlock[] = [
  heading(1, "incident-core"),
  paragraph("A new incident reaches the right team.", true),
  heading(2, "1. Purpose"),
  paragraph("The base of the incident process."),
  heading(2, "2. Data flow"),
  FLOW,
  heading(2, "3. Switches"),
  paragraph("One property."),
  heading(2, "4. Components"),
  paragraph("The incident plugin."),
  heading(2, "5. Delivered"),
  heading(3, "Global"),
  paragraph("3 business rules."),
  heading(2, "6. Data"),
  paragraph("None."),
  heading(2, "7. Demo storyline"),
  item(0, "Open an incident.", true),
  heading(2, "8. Tests"),
  paragraph("6 tests."),
  heading(2, "Troubleshooting"),
  paragraph("No group: see the fallback rule."),
];

const shown = (blocks: readonly SheetBlock[] = SHEET) =>
  sheetView(INITIAL, sheetOf(blocks, "incident-core", PARTS)).html;

// Where each of these stands in the markup, to compare their order.
const placed = (markup: string, ...found: readonly string[]) =>
  found.map((text) => markup.indexOf(text));
const inOrder = (places: readonly number[]) =>
  places.every((at, index) => at !== -1 && at > (places[index - 1] ?? -1));

describe("a module's page (ADR-0075)", () => {
  it("opens with how the module works: its flow, wherever the sheet has it", () => {
    const markup = shown();
    expect(
      inOrder(
        placed(
          markup,
          "<h1>ITSM accelerator: incident core</h1>",
          '<section class="topic" id="about-works"><h3 tabindex="-1">How it works</h3>',
          // The flow is the sheet's sixth block, and still named by its place.
          '<div class="flow" data-diagram="5">',
          "The base of the incident process.",
          '<section class="topic" id="about-made">',
        ),
      ),
    ).toBe(true);
    expect(markup).toContain("Point at a step to see what leads to it and what follows.");
  });

  it("says nothing of pointing at a step where no flow is drawn", () => {
    const told = [
      heading(2, "2. Data flow"),
      paragraph("None of its own."),
      heading(2, "8. Tests"),
    ];
    const markup = shown(told);
    expect(markup).toContain("<p>None of its own.</p>");
    expect(markup).not.toContain("Point at a step");
  });

  it("arranges the sheet's sections under the page's own headings, in the page's order", () => {
    const markup = shown([...SHEET, heading(2, "7. Client steps"), heading(2, "Known limits")]);
    expect(
      inOrder(
        placed(
          markup,
          '<h3 tabindex="-1">How it works</h3>',
          "2. Data flow",
          "1. Purpose",
          '<h3 tabindex="-1">What it is made of</h3>',
          "5. Delivered",
          "6. Data",
          '<h3 tabindex="-1">What it needs</h3>',
          "4. Components",
          "7. Client steps",
          '<h3 tabindex="-1">Settings</h3>',
          "3. Switches",
          '<h3 tabindex="-1">See it work</h3>',
          "7. Demo storyline",
          '<h3 tabindex="-1">Tests and troubleshooting</h3>',
          "8. Tests",
          "Known limits",
          "Troubleshooting",
        ),
      ),
    ).toBe(true);
  });

  it("keeps each section's own title, so a section the sheet names by its number is found", () => {
    const markup = shown();
    expect(markup).toContain('<h4 class="from">5. Delivered</h4>');
    expect(markup).toContain('<h4 class="from">3. Switches</h4><p>One property.</p>');
    // A heading inside a section stands under its title.
    expect(markup).toContain("<h5>Global</h5><p>3 business rules.</p>");
  });

  it("folds the long reading: the purpose, the tests, the limits and the troubleshooting", () => {
    const markup = shown([...SHEET, heading(2, "Known limits"), paragraph("One a day.")]);
    for (const [title, text] of [
      ["1. Purpose", "The base of the incident process."],
      ["8. Tests", "6 tests."],
      ["Troubleshooting", "No group: see the fallback rule."],
      ["Known limits", "One a day."],
    ]) {
      expect(markup).toContain(
        `<details class="reading"><summary>${title}</summary><p>${text}</p></details>`,
      );
    }
    // What a person decides on is read without opening anything.
    expect(markup.split("<details").length).toBe(4 + 1 + 1);
    expect(markup).toContain("<summary>The same flow as a list</summary>");
  });

  it("leaves the purpose open where no flow is drawn: it is then what says how it works", () => {
    const told = [
      heading(2, "1. Purpose"),
      paragraph("Asks for AI Search once."),
      heading(2, "2. Data flow"),
      paragraph("None of its own."),
      heading(2, "8. Tests"),
      paragraph("1 test."),
    ];
    const markup = shown(told);
    expect(markup).toContain(
      '<h4 class="from">2. Data flow</h4><p>None of its own.</p><h4 class="from">1. Purpose</h4><p>Asks for AI Search once.</p>',
    );
    expect(markup).toContain('<details class="reading"><summary>8. Tests</summary>');
  });

  it("never folds a section that draws a flow: the page measures a flow where it is seen", () => {
    const markup = shown([
      heading(2, "1. Purpose"),
      FLOW,
      heading(2, "2. Data flow"),
      paragraph("See the purpose."),
      heading(2, "Troubleshooting"),
      FLOW,
    ]);
    expect(markup).toContain('<h4 class="from">1. Purpose</h4><figure class="stage">');
    expect(markup).toContain('<h4 class="from">Troubleshooting</h4><figure class="stage">');
    expect(markup).not.toContain('<details class="reading">');
  });

  it("lists the page's headings as places to jump to, and only those the sheet has", () => {
    expect(shown()).toContain(
      '<nav class="contents jumps" aria-label="On this page"><a href="#about-works">How it works</a><a href="#about-made">What it is made of</a><a href="#about-needs">What it needs</a><a href="#about-settings">Settings</a><a href="#about-try">See it work</a><a href="#about-more">Tests and troubleshooting</a></nav>',
    );
    const short = shown([heading(2, "1. Purpose"), heading(2, "8. Tests")]);
    expect(short).toContain(
      '<a href="#about-works">How it works</a><a href="#about-more">Tests and troubleshooting</a></nav>',
    );
    expect(short).not.toContain("about-made");
    // One heading is no list.
    expect(shown([heading(2, "1. Purpose")])).not.toContain("<nav");
  });

  it("shows the sheet's opening under the module's name, before anything else", () => {
    const markup = shown();
    expect(
      inOrder(
        placed(
          markup,
          "Module <code>incident-core</code> of itsm 0.25.0",
          "<blockquote><p>A new incident reaches the right team.</p></blockquote>",
          "<nav",
        ),
      ),
    ).toBe(true);
    // The sheet's own title would say the id twice.
    expect(markup).not.toContain(">incident-core</h");
  });

  it("puts a section of the sheet's own under More from its sheet: nothing it says is left out", () => {
    const own = [heading(2, "Reconcile a dated daily result"), paragraph("Run the job again.")];
    const markup = shown([...SHEET, ...own]);
    expect(markup).toContain(
      '<section class="topic" id="about-rest"><h3 tabindex="-1">More from its sheet</h3><h4 class="from">Reconcile a dated daily result</h4><p>Run the job again.</p></section>',
    );
    for (const said of [
      "A new incident reaches the right team.",
      "The base of the incident process.",
      "One property.",
      "The incident plugin.",
      "3 business rules.",
      "None.",
      "Open an incident.",
      "6 tests.",
      "No group: see the fallback rule.",
      "Run the job again.",
    ]) {
      expect(markup.split(said).length).toBe(2);
    }
  });

  it("says where the sheet is kept, and leads back to the modules at both ends", () => {
    const markup = shown();
    expect(markup).toContain("<code>modules/incident-core/README.md</code>");
    expect(markup.split('data-do="close"').length).toBe(3);
  });

  it("never lets a section's title become markup", () => {
    const markup = sheetView(
      INITIAL,
      sheetOf([heading(2, "<img src=x>"), heading(2, "8. Tests")], "incident-core", {
        "<img src=x>": "tests",
        "8. Tests": "settings",
      }),
    ).html;
    expect(markup).not.toContain("<img");
    expect(markup).toContain("<summary>&lt;img src=x&gt;</summary>");
  });

  it("shows a sheet as written where none of its sections is one the packs share", () => {
    const free = [heading(2, "Processes and modules"), paragraph("a"), heading(2, "Security")];
    for (const markup of [
      sheetView(INITIAL, sheetOf(free, null)).html,
      sheetView(INITIAL, sheetOf(free, "incident-core")).html,
    ]) {
      expect(markup).toContain('<h3 id="sheet-1">Processes and modules</h3><p>a</p>');
      expect(markup).toContain('<a href="#sheet-2">Security</a>');
      expect(markup).not.toContain("How it works");
    }
  });
});

describe("where the module stands, on its page (ADR-0077)", () => {
  const page = (id: string, state: State = onBoard()) =>
    sheetView(state, sheetOf(SHEET, id, PARTS)).html;

  it("says its state on the instance, with its Install button where it can be installed", () => {
    const markup = page("incident");
    expect(markup).toContain('data-do="install" data-value="incident">Install<');
    expect(markup.indexOf('class="standing"')).toBeLessThan(markup.indexOf("How it works"));
    const there = page("foundation");
    expect(there).toContain("Installed</span>");
    expect(there).not.toContain('data-do="install"');
    expect(there).toContain(`Report: <code>${REPORT}</code>`);
    const readOnly = page("incident", onBoard({ ...BOARD, kind: "production" }, []));
    expect(readOnly).toContain("Not installed");
    expect(readOnly).not.toContain('data-do="install"');
  });

  it("says what it lacks, what it needs and what needs it, each with its state", () => {
    expect(page("on-call")).toContain("plugin <code>com.snc.on_call_rotation</code>: inactive");
    expect(page("predictive")).toContain("Licence: ITSM Professional");
    const needs = page("incident");
    expect(needs).toContain("<h3>It needs</h3>");
    expect(needs).toMatch(/data-value="foundation">Foundation<\/button>/);
    expect(page("foundation")).toContain("<h3>Needed by</h3>");
  });

  it("keeps the button that installs this one while several are being chosen elsewhere", () => {
    const choosing = { ...onBoard(), selecting: true };
    expect(page("incident", choosing)).toContain('data-do="install"');
  });

  it("says nothing of an instance before one is read", () => {
    expect(page("incident", INITIAL)).not.toContain('class="standing"');
  });
});
