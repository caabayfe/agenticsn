# The console: enable accelerator modules from a web page

For people who would rather not use a terminal or a coding agent. The console is a page in your
browser, served by snagentic on your own computer. It runs the same commands as the terminal,
with the same checks. Design decision:
[ADR-0071](../adr/0071-a-local-console-runs-use-cases-for-people-without-a-terminal.md).

## In short

- `snagentic ui` opens the page. `Ctrl-C` in that terminal stops it.
- The page shows an accelerator's modules on an instance, says what each one provides, and
  installs the ones you choose: it asks only what the install lacks, shows the plan, and waits
  for your approval.
- Nothing changes on the instance until you approve a plan. Only development instances can be
  changed; test and production instances can be read.
- Only your computer can open the page, and only the browser you opened it in.

## Before the first time

Someone sets the workspace up once, from a terminal: the instance is connected
([onboarding](onboarding.md)) and the workspace names the folder that holds the accelerator
packs, under `accelerators.paths` in `snagentic.yaml`. The console does not yet add an instance
or fetch a pack (see [what it does not do yet](#what-it-does-not-do-yet)).

## Open it

From the workspace's folder:

```sh
snagentic ui
```

`snagentic ui` is in every snagentic after 2.37.0; `snagentic --version` says which one this
computer has. It prints an address and opens it in your browser:

```text
snagentic console: http://127.0.0.1:52814/?token=…
  workspace: /Users/you/work/acme
  only this computer can open it; the address works until the console stops (Ctrl-C)
```

| Option | Use it when |
|---|---|
| `--no-open` | you want to open the address yourself, or the browser did not open |
| `--port <port>` | you want the same address every time; without it, any free port is taken |
| `--workspace <path>` (before `ui`) | you start it from outside the workspace's folder |

Leave the terminal open: the console runs while it does.

## What you see

1. **The board.** Choose the instance and the accelerator at the top. The board sums the
   accelerator up (how many modules are installed, ready, or lack something), then lists its
   modules in groups:

   - **Group by Process** shows them under the processes the accelerator names: incident,
     change, request. **Group by Licence** shows them under the ServiceNow licence a client
     needs for each, with *No licence needed* first. Each module's tile names the other one.
     An accelerator that does not say which process its modules belong to is shown by licence,
     and **Process** is switched off: a newer version of the pack may name them, so ask
     whoever keeps the workspace whether its copy of the pack is the latest.
   - A group's title says how many of its modules are installed and how many are ready. Click
     the title to fold the group; **Fold all** folds every group.
   - **Not installed** hides what is already there.
   - Each tile says **what the module provides**, in the words its authors opened its sheet
     with. *No description yet* means the pack says nothing about it: ask whoever keeps the
     pack before you enable it.
   - **About** opens the module's sheet, the page its authors keep beside it: its purpose, what
     it delivers on the instance, its switches, how to see it working and what to check when
     it does not. **About this accelerator** opens the accelerator's own. **Back to the board**
     returns with your ticks as you left them.
   - **Details** on a module shows what it needs, what the instance lacks for it, and the
     report that shows it installed.

   Each module has a state:

   | State | Meaning |
   |---|---|
   | Installed | an install report committed in this workspace shows it |
   | Ready | it can be installed now |
   | Ready: the install activates what it needs | it needs a plugin or application the install turns on first; its details name each one |
   | Needs a licensed product | the instance does not have it and the install cannot add it; its details name it |
   | Blocked | its details say what it waits on |
   | Not read yet | the instance has not been read: use **Read the instance again** |

2. **Enable.** Tick modules, a group's **Tick the ready**, or a profile, then **Enable**. The page asks only what this
   install lacks: a sign-in, the client's licences, where the data comes from, a domain. Modules
   the ones you ticked depend on are added and named. Each module the install covers is listed
   with what it provides.

   Demo is asked for, never chosen for you:
   - A profile and **Tick the ready** leave demo modules unticked. A demo module's tile says
     **Demo**: tick it yourself, or tick a profile under **With its demo modules**.
   - **Data** lists the client's own data first, from a folder on this computer, and chooses
     neither. The accelerator's demo data is fictional people, records and history: only for a
     demo instance of your own, never for a client's instance. When you choose it, the page
     names what it brings for this selection (its demo modules, and the ServiceNow applications
     installed with their own demo data) and waits until you tick that the instance is not a
     client's.
   - Demo modules are installed only with the demo data. With the client's own data, go back
     to the board and untick them first.
3. **The plan.** **Make the plan** first reads the instance as it is now, then shows what the
   install would do: what it activates, installs and upgrades, the modules, what it leaves out
   and why, missing fields, the settings it sets, warnings, and the jobs to run once afterwards.
   A plan that uses the demo data says so at its top. When something blocks the install, the
   plan says what, and it cannot be approved.
4. **Approve and install.** Runs exactly the plan on the page. Steps appear as they finish.
   **Stop** cancels the run; what finished is kept.
5. **The result.** Done, with the report's path and the jobs to run once on the instance. Or
   stopped at a step, with the reason and **Continue the install**.

An install that stopped earlier, in the console or in a terminal, shows on the board with
**Continue the install**. You do not retype what it was asked.

Under the plan and the result, "All of it, as the terminal prints it" holds the same text the
command prints in a terminal.

## Signing in

When this computer holds no password for the instance, the page asks for it in a password
field. It goes to the run that asked and from there to this computer's keychain, checked first
as `snagentic auth login` checks it ([credentials](credentials.md)). The page does not keep it,
and it is written to no file or log.

## What keeps it safe

- **Only this computer.** The console listens on `127.0.0.1` and has no option to listen
  anywhere else. Another computer on the network cannot reach it.
- **Only the browser you opened.** The address holds a token made at each start. The first
  request trades it for a cookie the page's scripts cannot read, and takes it out of the
  address. Any request without it is refused, and so is one that comes from another site open
  in your browser.
- **Only development instances can be changed.** As in the terminal, commands that change an
  instance are offered only for development instances, and refused for any other
  ([ADR-0012](../adr/0012-production-read-only-by-construction.md)).
- **The same checks.** The page holds no rules of its own. Each button runs a snagentic command
  through the same path the terminal uses: the plan id as approval, the gate, the workspace
  lock.
- **Nothing lasts.** The token, the cookie and what the page shows end when the console stops.

On a computer that other people sign in to at the same time, the address is briefly visible to
them in the list of running programs while the browser opens. Use `--no-open` there and open
the address yourself.

## When something is not as expected

| You see | Do |
|---|---|
| "The console has stopped" | Start it again: `snagentic ui`. The old address no longer works. |
| The browser shows "refused" | The address is from an earlier start, or was opened in another browser. Use the address the terminal printed last. |
| `port … on this computer is in use` | Run `snagentic ui` without `--port`, or name another port. |
| "The browser did not open" | Open the printed address yourself. |
| `unknown command 'ui'` in the terminal | The snagentic on this computer is 2.37.0 or older. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| `no snagentic workspace contains …` in the terminal | Start it from the workspace's folder, or name it: `snagentic --workspace <path> ui`. |
| "This workspace has no instance yet" | Connect one from a terminal with `snagentic onboard`. |
| "This workspace has no accelerator" | Name the packs' folder under `accelerators.paths` in `snagentic.yaml`. |
| "The accelerator … cannot be shown" | That pack is not valid: the page lists what is wrong with it. Whoever keeps the pack fixes it in the pack's own files; then reload the page. The other accelerators work as usual. |
| "The workspace could not be read" | The error above it says why. Fix that, or ask whoever set the workspace up, then reload the page. |
| *No description yet* on a module | Its pack has no sheet for it, or the sheet has no opening sentence. Whoever keeps the pack writes it in `modules/<module>/README.md`: see [ADR-0073](../adr/0073-a-module-says-what-it-provides-in-its-sheet.md). |
| An error with a `snagentic …` command in its hint | The hint names the terminal command. In the page, use the matching button (**Sign in**, **Read the instance again**), or ask whoever set the workspace up. |

## What it does not do yet

The console is built in phases (ADR-0071). This is phase 1, the accelerator manager.

- It serves the workspace it was started in. Adding an instance, fetching a pack and listing
  every workspace come in phase 2.
- It has screens for accelerators only. Other commands come in phase 3.
- A module already installed cannot be ticked. To install a newer version of one, use
  `snagentic accelerator install` in a terminal.
- "Installed" is what this workspace's committed reports show. It is not checked against the
  instance.
