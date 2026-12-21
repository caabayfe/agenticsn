# The console: enable accelerator modules from a web page

For people who would rather not use a terminal or a coding agent. The console is a page in your
browser, served by snagentic on your own computer. It runs the same commands as the terminal,
with the same checks. Design decision:
[ADR-0071](../adr/0071-a-local-console-runs-use-cases-for-people-without-a-terminal.md).

## In short

- `snagentic ui` opens the page, from any folder. `Ctrl-C` in that terminal stops it.
- The page lists your instances: where each one is kept on this computer and whether it is
  connected. Choose one to work on it.
- The page connects a new instance: it asks for its address and your user, makes the
  workspace, signs in and reads the instance's configuration.
- The page shows an accelerator's modules on an instance, says what each one provides, and
  installs the ones you choose: it asks only what the install lacks, shows the plan, and waits
  for your approval.
- Nothing changes on the instance until you approve a plan. Only development instances can be
  changed; test and production instances can be read.
- Only your computer can open the page, and only the browser you opened it in.

## Before the first time

The page connects the instance itself: see [connect an instance](#connect-an-instance).

To install accelerator modules, the workspace must also name the folder that holds the
accelerator packs, under `accelerators.paths` in `snagentic.yaml`. Someone does that once, in a
text editor: the console does not yet fetch a pack (see
[what it does not do yet](#what-it-does-not-do-yet)).

## Open it

From any folder:

```sh
snagentic ui
```

The page opens on **Your instances**. Started from a workspace's folder, it opens in that
workspace instead; **All instances**, at the top, shows the others.

`snagentic ui` is in snagentic 2.38.0 and later; `snagentic --version` says which one this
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

Started outside a workspace, it says so instead of naming one:

```text
snagentic console: http://127.0.0.1:52814/?token=…
  no workspace in this folder: the page lists your instances
```

Leave the terminal open: the console runs while it does.

## Your instances

Each instance has a workspace: a folder on this computer that holds a copy of its
configuration. The list shows every instance of every workspace:

| Column | What it says |
|---|---|
| Instance | Its short name and its kind: development, test or production. |
| Address | The instance's address and the user snagentic signs in as. |
| Where it is | **Connected**, with how long ago it was last read; or what is left of connecting it: not read yet, its first read stopped part way, or read and not in the workspace yet. |
| Its folder on this computer | The workspace's folder. |

- **Open** moves the page to that instance: its workspace is named at the top of the page, and
  in the page's address after `#workspace=`, so reloading the page keeps it.
- **Continue connecting** is on an instance that is not connected. It opens the form with the
  answers the instance's profile holds; **Connect** goes on from where it stopped.
- **All instances**, at the top of the page, brings the list back from anywhere.
- **Connect an instance** adds a new one.

The list is read from this computer only: it does not call an instance. It is the command
`snagentic workspaces`.

Workspaces are looked for in one folder, `~/snagentic`, and a new instance's workspace goes
there. To keep them somewhere else, set `SNAGENTIC_WORKSPACES_DIR` to that folder before
starting the console, for example in your shell's profile:

```sh
export SNAGENTIC_WORKSPACES_DIR=~/work/servicenow
```

The workspace the console is started in is listed too, wherever it is.

## Connect an instance

**Connect an instance**, at the top of the page, takes a new instance from nothing to a
workspace that holds its configuration. It is the command `snagentic onboard`
([onboarding](onboarding.md)), with the same steps and the same checks. It reads the instance
and changes nothing on it. It is in snagentic 2.39.0 and later.

1. **The instance.** Its address: the instance's name, as in `dev12345`, or its whole
   `https://` address. A short name to call it by, such as `dev`. What it is: only a
   development instance can be changed; for a test or a production instance you also tick that
   your user can only read it, and snagentic checks that it is so.
2. **Who signs in.** Your own user on the instance. An OAuth client id only when the instance
   signs in with one.
3. **Where it is kept.** Leave **Folder** empty: in a workspace, the instance is added to it;
   outside one, snagentic makes the workspace in `~/snagentic/`, in a folder with the short
   name. Name a folder to put the workspace somewhere else.
4. **Connect.** The page asks for the password, then shows each step as it runs: the
   workspace, the profile, the sign-in, the checks, and the read of the instance's
   configuration. The first read of a large instance takes a while.

When it is done, the page works in the instance's workspace and **Go to the board** opens it.

When it stops, the page says why in the instance's own words: asleep (wake it in the developer
portal), the user refused (check the password and, on a recent release, the role
`snc_basic_auth_api_access`), not reachable, or a check that failed. **Connect again** goes on
from where it stopped; what is done is not done twice. **Change the answers** goes back to the
form.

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
   - **About** opens the module's page, made from the sheet its authors keep beside it. It
     opens with **How it works**, then **What it is made of** (what it delivers on the
     instance, and its data), **What it needs**, **Settings**, **See it work** and **Tests and
     troubleshooting**. The headings stay at the top while you read: click one to go there.
     Each section keeps the title and the number it has in the sheet, so "section 5" in a text
     is *5. Delivered* on the page. The long reading (the tests, the troubleshooting, and the
     purpose under a drawn flow) opens when you click its title. **Back to the board** returns
     with your ticks as you left them.
   - **About this accelerator** opens the accelerator's own sheet, as its authors wrote it.
   - A module's **flow is drawn**: each step, and on each line what it is taken on. The step it
     starts at carries a dot, and a question is dashed. Point at a step to see what leads to it
     and what follows. *The same flow as a list* under it says each line in words.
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
| The page has no **Connect an instance**, or `snagentic ui` says `no snagentic workspace contains …` | The snagentic on this computer is 2.38.0. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| The page has no **All instances** | The snagentic on this computer is 2.39.0 or older. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| An instance you have is not in the list | Its workspace is not in the folder the list names under it. Move the workspace's folder there, set `SNAGENTIC_WORKSPACES_DIR` to the folder that holds it, or start the console from the workspace's folder. |
| "Cannot be used" on a row of the list | That workspace was made by an older snagentic. The row says why; connect the instance again from the page to make a new workspace. |
| An instance says its first read stopped part way | Click **Continue connecting**, then **Connect**: it goes on from where it stopped. |
| "This workspace has no instance yet" | Use **Connect an instance** on the page. |
| `directory-not-empty` or `nested-repository` when you connect | The folder you named cannot hold a workspace: it has files in it, or it is inside a git repository. Leave **Folder** empty, or name a new one. |
| "This workspace has no accelerator" | Name the packs' folder under `accelerators.paths` in the workspace's `snagentic.yaml`, then reload the page. |
| "The accelerator … cannot be shown" | That pack is not valid: the page lists what is wrong with it. Whoever keeps the pack fixes it in the pack's own files; then reload the page. The other accelerators work as usual. |
| "The workspace could not be read" | The error above it says why. Fix that, or ask whoever set the workspace up, then reload the page. |
| A sheet shows *Diagram, as its source text* | The page draws a Mermaid flowchart of steps and lines, all of it or none. This diagram is another kind, or uses something else of Mermaid (a subgraph, a style). Whoever keeps the pack draws it as a plain flowchart: see [ADR-0074](../adr/0074-a-sheets-flow-is-given-as-steps-and-lines.md). |
| A section of a module is under *More from its sheet* | Its title is not one the packs' sheets share (*Purpose*, *Data flow*, *Switches* or *Settings*, *Components*, *Delivered*, *Data*, *Demo storyline*, *Client steps*, *Tests*, *Known limits*, *Troubleshooting*), so the page does not know what it is about. Nothing is lost: it is shown whole. See [ADR-0075](../adr/0075-a-modules-sheet-has-named-sections.md). |
| *No description yet* on a module | Its pack has no sheet for it, or the sheet has no opening sentence. Whoever keeps the pack writes it in `modules/<module>/README.md`: see [ADR-0073](../adr/0073-a-module-says-what-it-provides-in-its-sheet.md). |
| An error with a `snagentic …` command in its hint | The hint names the terminal command. In the page, use the matching button (**Sign in**, **Read the instance again**), or ask whoever set the workspace up. |

## What it does not do yet

The console is built in phases (ADR-0071). Phase 1, the accelerator manager, is built; of
phase 2, connecting an instance and the list of every instance are.

- Fetching a pack, retiring an instance and starting the console from a shortcut are the rest
  of phase 2. A second `snagentic ui` starts a second console; it does not open the first.
- A workspace made from the page has no accelerator until its `snagentic.yaml` names the
  packs' folder.
- It has screens for accelerators only. Other commands come in phase 3.
- A module already installed cannot be ticked. To install a newer version of one, use
  `snagentic accelerator install` in a terminal.
- "Installed" is what this workspace's committed reports show. It is not checked against the
  instance.
