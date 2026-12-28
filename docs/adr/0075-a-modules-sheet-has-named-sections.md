# 0075. A module's sheet has named sections; the console arranges them as the module's page

- Status: Accepted (product owner, 2026-12-20, on the console's sheets: "we need to clearly
  show the workflow and the design of the module"; then, on the proposal whose module page
  opens with the flow and what the module is made of, and on its open questions: "make
  suggestions […] and start the build"). The section names, the parts and the page's order
  are this ADR's proposal for it.
- Date: 2026-12-21
- Requirements: G1, ASR-10
- Amends: 0073 (decision 4: a sheet's sections are given; decision 5: a module's sheet is
  arranged as a page)
- Relates to: 0074 (the flow the page opens with), 0071 (decision 3: a screen holds no logic)
- Evidence: the packs at `sn-accelerators` `33ba54c71` (`itsm` 0.26.0, `ai` 1.2.0, `outcomes`
  0.1.1), 2026-12-21:
  - the 101 module sheets (92, 6 and 3) share the titles of their sections. *Purpose*, *Data
    flow*, *Components*, *Delivered*, *Data* and *Tests* are in all 101; *Switches* in 99 and
    *Settings* in the other 2; *Demo storyline* in 84 and *Client steps* in 18; *Troubleshooting*
    in 95; *Known limits* in 33. One section in one sheet has a title of its own. The `itsm`
    sheets number them 1 to 8, in the same order, and the pack's template for a new module
    has them;
  - 43 of the 101 name a section by its number in their prose, 83 times: their own ("its
    admin console (section 1)") or another document's;
  - the flow is in the second section. 2,833 characters of text stand before it at the
    median, 26,261 at the most: on the page (ADR-0074) it is a screen and a half down;
  - the three packs' own sheets share none of those titles;
  - with this ADR built: all 101 are arranged as a page that opens with *How it works*; in the
    79 that draw a flowchart the drawing is the first thing under it; every section of every
    sheet is on its page under its own title; the three packs' own sheets are shown as
    written. The page's script grows from 60.1 to 62.5 KB, its styles from 16.4 to 18.0 KB.

## Context

A person who opens a module asks four things: how it works, what it is made of, what it
needs, and how it is switched. The sheet answers all four, in sections whose titles are the
same in every sheet. The page shows the sheet as one text in the order it was written, which
serves the people who write it: the purpose first, at length, and the flow under it.

The page decides nothing a use case's output does not say (ADR-0071, decision 3). Which
section is the flow is not the page's to work out from a title. And what a module is made of
is said by its sheet, under *Delivered*: ADR-0073 turned down a count from the source as a
second answer to the same question.

## Decision

1. **A sheet's sections are given.** `accelerator describe` gives `sections`: each
   second-level heading, with its `title` as plain text and the run of blocks that is the
   section (`from`, the place of its heading in `blocks`; `to`, the place after its last
   block). What stands before the first section, the title and the opening, is in none. The
   blocks and the Markdown are unchanged.
2. **A module's sheet names its sections by the titles the packs share, and each says what
   part of the module it is about.** The title is read without its number and in any case:

   | Title | `part` |
   |---|---|
   | Purpose | `purpose` |
   | Data flow | `flow` |
   | Switches, Settings | `settings` |
   | Components | `needs` |
   | Delivered | `delivered` |
   | Data | `data` |
   | Demo storyline | `story` |
   | Client steps | `steps` |
   | Tests | `tests` |
   | Known limits | `limits` |
   | Troubleshooting | `troubleshooting` |

   A section with any other title is `other`. A pack's own sheet is written freely: every
   section of it is `other`.
3. **The product reads the titles, in its domain.** Pure code in `core`, beside the sheet's
   other rules. No interface reads a title to know what a section is.
4. **The console arranges a module's sheet as a page.** Under the module's name and the
   sheet's opening, its own headings, in this order, each over the sections it holds:

   | Heading | Sections |
   |---|---|
   | How it works | `flow`, then `purpose` |
   | What it is made of | `delivered`, `data` |
   | What it needs | `needs`, `steps` |
   | Settings | `settings` |
   | See it work | `story` |
   | Tests and troubleshooting | `tests`, `limits`, `troubleshooting` |
   | More from its sheet | `other` |

   A heading the sheet has no section for is left out. The headings are listed under the
   module's name and stay in reach while the page is read; each is a jump.
5. **Every section is shown, whole, under its own title.** The title keeps its number as
   written, so a section a sheet names by number is found. The page orders the sections; it
   adds, removes and rewrites nothing. The long reading is folded until it is asked for: the
   tests, the limits, the troubleshooting, and the purpose where a flow is drawn above it.
   Where no flow is drawn the purpose is what says how the module works, and it stays open.
   A section that draws a flow is never folded.
6. **A sheet with no named section is shown as written**, as before: a pack's own, and a
   module's whose sections follow no shared title.
7. **What a module is made of is what its sheet says** under *Delivered* and *Data*. The page
   counts nothing (ADR-0073).
8. **Nothing is refused.** The titles are a convention, not a rule of the pack format: an
   install reads no sheet, and a sheet that follows none of them shows as it did.

## Consequences

- A person who opens a module sees its flow on the first screen, then what it delivers, what
  it needs and how it is switched, without reading the sheet from its top.
- The titles now have a reader. A section renamed in a sheet (*Switches* to *Options*) moves
  under *More from its sheet*, and nothing tells its author but the page. A pack check that
  reports it, with the one for a flow that is not read (ADR-0074), is a later step.
- A module's page does not follow the sheet's numbers: it reads 2, 1, 5, 6, 4, 3, 7, 8. The
  numbers stay on the titles for that reason.
- *What it is made of* is prose where the sheet writes prose. A pack that writes what it
  delivers as a table, by kind of record, has it shown as a table: the form is the packs'.
- `accelerator describe` has one more key. An interface that does not read it loses nothing.
- The page says what the sheet says, not what the instance holds. Whether the module is
  installed, the button that installs it, and the modules it depends on are on the board;
  bringing them to this page is the next decision, with the install panel.
- A jump within a sheet no longer changes the page's address, which names the workspace, and
  stops under the page's header whatever its height.

## Alternatives considered

- **The page reads the titles.** Logic in a screen (ADR-0071, decision 3), and a second
  interface would read them again, differently.
- **The use case gives the page's headings and their order.** How a page is arranged and
  worded is an interface's; the terminal prints the Markdown. The use case says what each
  section is about, which holds for any interface.
- **Only the drawing moves to the top.** In 71 sheets the flow is alone in its section, which
  would be left empty; in the others it would stand apart from the text that explains it.
- **A tab for each heading.** The browser's search would not find what a closed tab holds,
  and the page would keep which tab is open. One page with jumps is still one document.
- **The sheets are rewritten in the page's order.** 101 sheets and their template, whose
  order serves the people who write them, and whose prose names sections by number.
- **Keys in `module.yaml` for what a section says** (the records delivered, the switches). A
  second text for what the sheet already says, which drifts: the reason ADR-0073 gave for the
  summary.
- **Counting a module's records from its source.** Turned down by ADR-0073; see decision 7.
