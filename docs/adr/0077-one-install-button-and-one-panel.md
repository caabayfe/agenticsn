# 0077. One Install button for each module, one panel, one confirm; the console has a frame

- Status: Accepted (product owner, 2026-12-20, on the fifth proposal: "make suggestions to the
  questions and start the build"; 2026-12-21, on the plan to build it: "for the rest I am ok").
  The wording and the order inside the panel are this ADR's proposal for it.
- Date: 2026-12-21
- Requirements: G1, ASR-03, ASR-08, ASR-10
- Amends: 0071 (decisions 3 and 6: how the accelerator screens are arranged), 0072 (what a
  group of the board looks like), 0075 (a module's page also says where the module stands)
- Relates to: 0012 (production read-only), 0038 (the install plan), 0076 (saved settings)
- Evidence: the console on `itsm` 0.26.0 (92 modules, 11 processes), 2026-12-21:
  - to install one module a person ticked it among 92 tiles, pressed **Enable**, answered a
    page, pressed **Make the plan**, read a page and approved it: four pages, and the board was
    lost behind each;
  - the board drew 92 tiles at once. By process, closed, it is 11 lines;
  - what the product owner asked for: "a smart and simple way to allow installing a capability,
    without making the screen too complex", "something more modern", and "clearly show the
    workflow and the design of the module".

## Context

Most visits install one capability. The board was built for choosing many, so the common case
paid for the rare one. The pages that followed it hid the module the person was reading about.

The install has not become simpler: it still needs a sign-in, the client's licences, a source
of data, a plan made from the instance as it is now, and an approval that names that plan.

## Decision

1. **A module has one button: Install.** It is on the module's line and on its page, wherever
   `accelerator status` says the module can be installed on an instance that can be written.
   Everywhere else the same place says where the module stands: installed, what licence it
   needs, blocked, not read yet.
2. **A process has one too, Install all, where two or more of its modules can be installed.**
   Demo modules are never among them. Choosing several freely, or by profile, is behind
   **Select several**: no tick is on the page until it is asked for.
3. **Installing happens in one panel over the page.** It has three stages, and the page behind
   it stays where it was:
   - what is asked: what the install covers and why each module is in it, what is already there
     and is brought up to this version, and only the questions this install raises;
   - **Check the install** makes the plan. The panel shows what it changes and what is in the
     way;
   - one confirm, which runs exactly that plan by its id. The steps and the result follow in
     the same panel.

   The panel can be closed while a run goes on. The run continues, and the page says so.
4. **Demo data is a deliberate choice**, as before: neither source of data is chosen for the
   person, and the demo data asks for a tick that the instance is not a client's.
5. **The page has a frame.** At the side: the instances, the instance being worked on in the
   colour of its kind, the accelerator, and the pages. The colour is never alone: the kind is
   always written. It follows the computer's light or dark setting.
6. **The Modules page is one line for each process** until one is opened, with the count of
   what is installed and what can be. A search looks in every process.
7. **A module's page says where the module stands**: its state, what the instance lacks for it,
   the modules it needs and the ones that need it, each with its own state and a link.
8. **The page still decides nothing.** Which modules an install covers, what it asks, what is in
   the way and what can be installed are given by `accelerator status` and the plan. The safety
   rules of ADR-0071 are unchanged: the plan id is the approval, and an instance that is not a
   development one has no Install button because no use case that installs is offered for it.

## Consequences

- One module: press, answer what is asked, check, confirm. No page is lost on the way.
- A person who reads how a module works can install it from there.
- An installed module has no button. Bringing one up to a newer version on its own stays in the
  terminal.
- The panel takes the keyboard while it is open; `Escape` or a click beside it closes it.
- The page's styles were written again. They come from the console's own files, as before: no
  library, no font and no request to another host.

## Alternatives considered

- **Installing from the button with no check.** The plan is where a person learns that an
  install activates a plugin, which cannot be undone.
- **A page for each stage, better drawn.** The module and the reason for installing it are out
  of sight at the moment of approval.
- **Ticks always shown.** Two ways to install on every line, for the rarer case.
- **Install all including the demo modules.** Demo data is never a default.
- **A component library.** Weight and a build step for a page of five screens; the page's
  content policy also forbids styles set from script.
