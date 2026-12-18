# 0073. A module says what it provides in its sheet; the status and the console show it

- Status: Accepted (product owner, 2026-12-17, on the console's board: "the page should include
  explanation of what each module provides, and ideally some documentation on what is this
  going to include"). The convention and the command below are this ADR's proposal for it.
- Date: 2026-12-17
- Requirements: G1, ASR-10
- Amends: 0038 (the pack format names two files an install does not read), 0071 (the board),
  0010 (one more read-only command)
- Relates to: 0026 (accelerators as content packs), 0072 (process and licence)
- Evidence: the board (ADR-0072) and the packs at `sn-accelerators` `f0edb81b1`, 2026-12-17:
  - a tile says a module's label and its state. `Incident core`, `Ready`: nothing says what
    enabling it does;
  - every one of the 90 `itsm` modules and the 6 `ai` modules has a `README.md` beside its
    `module.yaml`, which the pack calls the module's sheet, with the same sections (Purpose,
    Data flow, Switches, Components, Delivered, Data, Demo storyline, Tests, Troubleshooting);
  - the pack's own template for a new module (`modules/_template/README.md`) opens with
    "> One line: what the module gives the people who use it.";
  - 91 of those 96 open with such a quote ("A new incident reaches the team that supports what
    it is about, …"), 3 with a paragraph, 2 with nothing. The quotes are 130 characters at the
    median and 251 at the longest;
  - a pack an agent wrote the same day (`outcomes`, three modules) has a `README.md` in each
    module and an opening in none: nothing told its author there was one to write.

## Context

A person who enables a module from the page decides on its name. The description exists, in
the pack, written by the people who built the module and checked by the pack's own tests; the
page does not show it, and `accelerator status` does not carry it.

ADR-0071 (decision 3) keeps what a screen needs in a use case, and its page never lets data
become markup: a pack's text is data.

## Decision

1. **A module's sheet is `modules/<module>/README.md`; a pack's is its `README.md`.** Markdown.
   Both are optional and an install does not read them: the plan, the selection and the update
   sets are the same with or without. A snagentic released before this ADR ignores them.
2. **A sheet's summary is its opening**: the first paragraph or quote under its title, before
   its first section. It says what a person gets from the module, in one or two sentences. It
   is read as plain text: emphasis, code marks and link targets are dropped.
3. **`accelerator status` carries the summaries**: each module's `summary` and the pack's, null
   where a sheet has no opening or there is no sheet.
4. **`accelerator describe <pack> [module]` gives a sheet**: the module's label, its summary,
   its Markdown, and the same text as blocks (headings, paragraphs, list items, tables, code),
   so an interface shows it without reading Markdown itself. Without a module it gives the
   pack's own. It reads the pack only. In the terminal it prints the Markdown.
5. **The console shows them.** A tile says the module's summary; the step that asks what an
   install needs says it for each module it will install, the ones added as dependencies
   included; *About* opens the module's sheet, and *About this accelerator* the pack's own. A
   module with no summary says so on its tile. The page builds the sheet from the
   blocks with its own templates: a sheet's raw HTML is shown as text, a comment is left out,
   a diagram is kept as its source text, and a link is followed only to an `http` or `https`
   address (a path inside the pack leads nowhere from a browser).

## Consequences

- The description a person reads before enabling a module is the one the module's authors
  maintain, so a wrong one is seen, by the people who can say so.
- A module with no sheet, or a sheet with no opening, reads *No description yet* on the board.
  Nothing refuses it: an install does not depend on prose.
- The first paragraph of a sheet now has a reader. The two `itsm` sheets with no opening
  (`change-assessment`, `change-success-score`) and the three of the `outcomes` pack are their
  packs' to bring in line.
- `accelerator status` reads each module's sheet from the pack's files, which it already
  listed. No instance is called.
- The blocks are a flat list (a list item carries its depth, a quoted paragraph is marked), so
  the output's schema is not recursive.
- Markdown is read by the runtime's own parser, behind a port. No dependency is added.

## Alternatives considered

- **A `summary` key in `module.yaml`.** Checked like any manifest key, but it would repeat the
  sheet's opening in 96 modules, and two texts that say the same thing drift. The sheet is
  where authors already write it.
- **The page reads Markdown.** A parser in the page is logic in a screen (ADR-0071, decision
  3), and a hand-written one renders a real sheet's tables and nested lists wrongly.
- **The use case returns HTML.** The page would have to trust markup it did not build, which
  its templates refuse by construction.
- **A Markdown library.** `marked` and `markdown-it` parse well; the runtime already ships a
  CommonMark parser with tables, so a dependency buys nothing.
- **Every sheet in `accelerator status`.** 96 sheets are over a megabyte on each read of the
  board. The summary is in the status; the sheet is asked for when a person opens it.
- **Counting a module's records from its source for "what it includes".** The sheet's own
  *Delivered* section says it in words and the pack's tests check its numbers; a count by
  snagentic would be a second answer to the same question.
