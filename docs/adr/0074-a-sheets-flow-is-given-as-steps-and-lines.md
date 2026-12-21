# 0074. A sheet's flow is given as steps and lines; the console draws it

- Status: Accepted (product owner, 2026-12-20, on the console's sheets: "we need to clearly
  show the workflow and the design of the module"; then, on the proposal that draws a module's
  flow from its sheet: "start the build"). The block and what is read of a diagram are this
  ADR's proposal for it.
- Date: 2026-12-20
- Requirements: G1, ASR-10
- Amends: 0073 (decision 4: one more kind of block; decision 5: a flow is drawn, not kept as
  its source text)
- Relates to: 0071 (decision 3: a screen holds no logic), 0026 (accelerators as content packs)
- Evidence: the packs at `sn-accelerators` `33ba54c71` (`itsm` 0.26.0, `ai` 1.2.0), 2026-12-20:
  - 79 of the 92 `itsm` module sheets draw their flow as a Mermaid `flowchart`, under *Data
    flow*: 78 from left to right, 1 from top to bottom. One draws a `sequenceDiagram`, 12 draw
    nothing, and none of the 6 `ai` sheets does;
  - they use a small part of Mermaid. 566 steps: 549 `[ ]`, 17 `{ }`. 496 lines: `-->`, 195
    with a text (written `-->|text|` or `-- text -->`), 3 dotted, some in a chain or joined
    by `&`, one from a step back to itself. No subgraph, style, class or click;
  - the flows are small: 7 steps at the median and 14 at the most, 13 lines at the most;
  - on the page (ADR-0073, decision 5) each of them is a folded *Diagram, as its source text*:
    a person who opens a module to see how it works reads Mermaid;
  - with this ADR built: the reader reads all 79 and leaves the sequence diagram as it is. The
    console's page, in Chrome, draws the 79 with no step or text on another. In a window 1280
    wide (the page's full width), 60 are drawn across and 19 down the page, and none is wider
    than its figure. In a window 900 wide, 41 across, 38 down, and 3 scroll in their figure;
  - the page's script grows from 45.0 to 55.9 KB, its styles from 12.8 to 16.0 KB.

## Context

A module's sheet says how the module works in two ways: prose, and a diagram of what happens
to a record. ADR-0073 put the sheet on the page and kept the diagram as text, because the page
reads no Markdown and draws nothing. The diagram is the part a person understands fastest, and
it is the one part of the sheet the page does not show.

The page never lets data become markup, loads nothing from outside, and allows only its own
script and styles (ADR-0071). A screen decides nothing: what it shows is a use case's output.

## Decision

1. **A flow is a block of its own.** `accelerator describe` gives a sheet's Mermaid flowchart
   as a `diagram` block: the direction its authors drew it in (`right` or `down`), its steps
   (`id`, `text`, and `shape`: `box`, `question` or `round`), its lines (`from`, `to`, `text`,
   `dotted`; a step that leads back to itself has a line from itself to itself), and the
   Mermaid text as written. The Markdown is unchanged, and the terminal still prints it.
2. **What is read, and all of it or none.** A block marked `mermaid` that opens with
   `flowchart` or `graph` and a direction, and holds only:
   - steps: `id`, `id[text]`, `id{text}`, `id(text)`, `id([text])`, `id((text))`, the text in
     quotes or not, `<br>` read as a space;
   - lines: `-->`, `-.->`, `==>`, with a text as `-->|text|`, `-- text -->` or `-. text .->`;
   - several lines in a chain, several steps joined by `&`, comments (`%%`).

   A diagram that says anything else (a subgraph, a style, another shape, another kind of
   diagram), or one over 60 steps or 120 lines, is not read: it stays the `code` block it was,
   and the page shows its source as before. Part of a diagram is never drawn: a drawing with a
   line missing says something its authors did not.
3. **The product reads it, in its domain.** The reader is pure code in `core` beside the
   sheet's other rules. No interface reads Mermaid, and no library is added.
4. **The console draws it.**
   - The steps and what the lines say are elements of the page, with their text put in as
     text. The lines are SVG paths. Nothing a sheet says becomes markup.
   - The browser sets the texts, the page measures them, and the page's own code says where
     each one stands: a step after the ones that lead to it, a line's text on the line, a
     line that passes a step beside it, lines crossing as little as a few sweeps find.
   - It fits the page: across it, with narrower steps while it does not fit, then down it. A
     flow its authors drew down is drawn down. One wider than the page scrolls in its figure.
   - The step a flow starts at is marked, a question is dashed and rounded, and a step that
     leads back to itself says so on the step. A line that closes a loop is drawn back from
     the later step, with its arrow at the earlier one.
   - Pointing at a step lights the lines that reach or leave it and the steps at their ends.
   - *The same flow as a list* says each line in words, for whoever does not see the drawing.
5. **Where a box stands is the page's; which boxes there are is not.** The layout is geometry
   over a use case's output, as a style sheet is. The page adds, removes, names and orders no
   step and no line (ADR-0071, decision 3).
6. **Nothing is refused.** A sheet with no flow, or with one that is not read, installs and
   shows as it did.

## Consequences

- A person sees how a module works where they decide to install it, in its authors' own
  drawing, and it is checked by being seen: a wrong flow is on the page of the people who can
  say so.
- An author sees whether their flow is read by opening the sheet: drawn, or folded as source.
  Nothing else tells them. A pack check that reports a flow that is not read is a later step.
- The 13 `itsm` sheets and the 6 `ai` sheets with no flowchart are their packs' to bring in
  line. `incident-task` keeps its sequence diagram as text until it is drawn as a flowchart.
- `accelerator describe` has one more kind of block. An interface that reads the blocks and
  does not know it loses the diagram it used to get as `code`; the Markdown still holds it.
- The flow stands where its authors put it, under *Data flow*, which in a long sheet is far
  down the page. Opening a module's page with its flow, and showing what the module is made
  of, are the next decisions; this ADR takes neither.

## Alternatives considered

- **Mermaid's own renderer in the page.** A dependency in a page that has none, drawing far
  more than these sheets use, and its SVG would be markup the page did not build.
- **The use case returns the drawing** (SVG, or positions). Where a step stands depends on how
  wide the browser sets its text, which only the browser knows; and the page refuses markup
  from a use case by construction (ADR-0073).
- **A graph layout library** (dagre, ELK). A dependency for flows of 14 steps at the most.
- **The page reads Mermaid.** A parser in the page is logic in a screen, the reason ADR-0073
  gave for Markdown.
- **A file of its own for the flow** (YAML beside the sheet). 79 sheets already draw theirs
  where their authors read and review them; a second text for the same flow drifts.
- **Drawing what can be read of a diagram.** See decision 2: a partial drawing misleads, and
  the source is always there to show.
