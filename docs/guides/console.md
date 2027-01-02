# The console: enable accelerator modules from a web page

For people who would rather not use a terminal or a coding agent. The console is a page in your
browser, served by snagentic on your own computer. It runs the same commands as the terminal,
with the same checks. Design decision:
[ADR-0071](../adr/0071-a-local-console-runs-use-cases-for-people-without-a-terminal.md).

## In short

- `snagentic ui` opens the page, from any folder. It goes on when you close the page or the
  terminal; `snagentic ui --stop` stops it.
- The page lists your instances: where each one is kept on this computer and whether it is
  connected. Choose one to work on it.
- The page connects a new instance: it asks for its address and your user, makes the
  workspace, signs in and reads the instance's configuration.
- The page shows an accelerator's modules on an instance, says what each one provides, and
  installs the ones you choose: it asks only what the install lacks, shows the plan, and waits
  for your approval.
- The page leads a workshop with a client: what to show, what to ask, and the install's files
  from their answers.
- Nothing changes on the instance until you approve a plan. Only development instances can be
  changed; test and production instances can be read.
- Only your computer can open the page, and only the browser you opened it in.

## Before the first time

The page connects the instance itself: see [connect an instance](#connect-an-instance).

To install accelerator modules, the page must know which folder on this computer holds the
accelerators: say it once, in [Settings](#settings). The console does not yet fetch a pack (see
[what it does not do yet](#what-it-does-not-do-yet)).

## Open it

From any folder:

```sh
snagentic ui
```

Your browser opens on **Instances**. Started from a workspace's folder, it opens in that
workspace instead; **Instances**, at the side, shows the others. The terminal says:

```text
snagentic console: open in your browser
  it goes on when you close the page or this terminal; snagentic ui --stop stops it
```

To open it from now on without a terminal, put a shortcut on your desktop, once:

```sh
snagentic ui --shortcut
```

| Option | Use it when |
|---|---|
| `--stop` | you want the console to stop, and what it is running |
| `--shortcut` | you want an icon on your desktop that opens it |
| `--no-open` | you want to open the address yourself, or the browser did not open |
| `--port <port>` | you want the same address every time; without it, any free port is taken |
| `--foreground` | you want it to stay in the terminal and stop with `Ctrl-C` |
| `--workspace <path>` (before `ui`) | you start it from outside the workspace's folder |

`snagentic ui` is in snagentic 2.38.0 and later. Running in the background, `--stop`,
`--shortcut` and `--foreground` are in 2.42.0 and later: before that, the console stops when its
terminal closes. `snagentic --version` says which one this computer has.

### It works in the background

- **Close the page or the terminal whenever you like.** What is running goes on.
- **Open it again** with `snagentic ui` or the shortcut. There is one console per person: it opens
  the one that runs, on the install that is going on.
- **Your computer tells you** when something that took a minute or more is done, stopped and needs
  you, or waits for your password.
- **It needs the computer on.** Shut down or asleep, the work stops. An install continues from
  where it stopped: open the console and choose **Continue the install**.
- **It stops by itself** after 12 hours in which you did not use it and nothing ran.

Design decision:
[ADR-0090](../adr/0090-the-console-runs-in-the-background-one-per-person.md).

## Instances

Each instance has a workspace: a folder on this computer that holds a copy of its
configuration. The list shows every instance of every workspace:

| Column | What it says |
|---|---|
| Instance | Its short name and its kind: development, test or production. |
| Address | The instance's address and the user snagentic signs in as. |
| Where it is | **Connected**, with how long ago it was last read; or what is left of connecting it: not read yet, its first read stopped part way, or read and not in the workspace yet. |
| Its folder on this computer | The workspace's folder. |

- **Open** moves the page to that instance: its workspace is named at the foot of the side, and
  in the page's address after `#workspace=`, so reloading the page keeps it.
- **Continue connecting** is on an instance that is not connected. It opens the form with the
  answers the instance's profile holds; **Connect** goes on from where it stopped.
- **Instances**, at the side, brings the list back from anywhere.
- **Connect an instance** adds a new one.

The list is read from this computer only: it does not call an instance. It is the command
`snagentic workspaces`.

Workspaces are looked for in one folder, `~/snagentic`, and a new instance's workspace goes
there. To keep them somewhere else, name the folder in [Settings](#settings), or set
`SNAGENTIC_WORKSPACES_DIR`, which wins over it:

```sh
export SNAGENTIC_WORKSPACES_DIR=~/work/servicenow
```

The workspace the console is started in is listed too, wherever it is.

## Connect an instance

**Connect an instance**, on the Instances page, takes a new instance from nothing to a
workspace that holds its configuration. It is the command `snagentic onboard`
([onboarding](onboarding.md)), with the same steps and the same checks. It reads the instance
and changes nothing on it. It is in snagentic 2.39.0 and later.

1. **The instance.** Its address: the instance's name, as in `dev12345`, or its whole
   `https://` address. A short name to call it by, such as `dev`. What it is: only a
   development instance can be changed; for a test or a production instance you also tick that
   your user can only read it, and snagentic checks that it is so.
2. **Who signs in.** Your own user on the instance.
3. **Connect.** The page asks for the password, then shows each step as it runs: the
   workspace, the profile, the sign-in, the checks, and the read of the instance's
   configuration. The first read of a large instance takes a while.

The instance is added to the workspace you are in. Outside one, snagentic makes a workspace in your
workspaces folder, in a folder with the short name. **More options** holds what few people need: a
folder of its own for the workspace, and an OAuth client id when the instance signs in with one.

When it is done, the page works in the instance's workspace and **Go to its modules** opens it.

When it stops, the page says why in the instance's own words: asleep (wake it in the developer
portal), the user refused (check the password and, on a recent release, the role
`snc_basic_auth_api_access`), not reachable, or a check that failed. **Connect again** goes on
from where it stopped; what is done is not done twice. **Change the answers** goes back to the
form.

## The Modules page

At the side: **Instances**, the instance you work on in the colour of its kind (green for
development, amber for test, red for production, always with the word), the **Accelerator**, and
**Modules**. The page follows your computer's light or dark setting.

Choose the accelerator: where there are several, the page lists them with what each one provides.
The page then says how many of its modules the instance has, then shows one
line for each process the accelerator names: incident, change, request. Each line says how many
of its modules are installed and how many can be. Click a line to open it; **Open all** opens
every one.

- **Search modules** looks at the name and at what each module provides, in every process.
- **By licence** lists the modules under the ServiceNow licence a client needs for each, with
  *No licence needed* first. An accelerator that names no process is always shown this way.
- **Not installed** hides what is already there.

Each module says **what it provides**, in the words its authors opened its sheet with, and at the
end of its line, one of:

| You see | Meaning |
|---|---|
| **Install** | It can be installed now. The install turns on the plugins it needs. |
| Installed | An install report committed in this workspace shows it. |
| Needs *a licence* | The instance does not have a licensed product the module needs. |
| Blocked | Something else is missing: the module's page says what. |
| Not ready yet | Whoever keeps the accelerator is still finishing its process. It is not offered. |
| Not read yet | Use **Read the instance again**. |
| Not installed | The instance is a test or a production one: the page only reads it. |

### A module's page

Click a module's name. The page says where the module stands on the instance, what it needs and
what needs it, with the same **Install** button. Then, from the sheet its authors keep beside it:
**How it works**, **What it is made of**, **What it needs**, **Settings**, **See it work** and
**Tests and troubleshooting**. The headings stay at the top while you read: click one to go
there. Each section keeps the title and the number it has in the sheet. The long reading opens
when you click its title.

A module's **flow is drawn**: each step, and on each line what it is taken on. The step it starts
at carries a dot, and a question is dashed. Point at a step to see what leads to it and what
follows. *The same flow as a list* says each line in words.

**About** the accelerator, under the page's title, opens the accelerator's own sheet.

## Install a module

Press **Install**. A panel opens over the page and everything happens in it:

1. **What it installs.** The module, and the ones it needs, each with the reason it is there.
   Modules the instance already has are brought up to this version with it. **How it works**
   shows a module's flow beside the panel.
2. **What the install lacks.** Only what this one needs: a sign-in, the client's licences, where
   the data comes from, a domain. Tick the licence the client bought: what it includes is ticked
   with it, where the accelerator says so
   ([ADR-0089](../adr/0089-a-pack-says-what-a-licence-includes-and-what-is-not-ready.md)). A
   module whose licence is not ticked is left out. For a client without any, tick *The client has
   none of these*.
3. **Check the install.** The page reads the instance as it is now and shows what would change,
   and what is in the way. A module you chose that would be left out is named first, with the
   reason. When something blocks the install, or none of what you chose would be installed, it
   cannot be confirmed.
   The totals come first: modules, plugins turned on for good, rows of data and about how long it
   takes. Then the plan's first page
   ([ADR-0095](../adr/0095-an-install-deletes-what-the-new-version-no-longer-has.md)): what it adds,
   what it changes of ServiceNow's, what it deletes, by name, what cannot be undone, and what is left
   to you, each with **See how**. The modules are folded by process.
4. **Install on …** runs exactly what the check showed. The steps appear as they finish.
   **Stop** cancels the run; what finished is kept. You can close the panel: the install goes on.
5. **The result.** Done, with the report's path and **See what is left to do**, which opens the
   [checklist](#the-checklist). Or
   stopped at a step: what that means, what to do, and **Continue the install**.

An install that stopped earlier, in the console or in a terminal, shows on the Modules page with
**Continue the install**. You do not retype what it was asked. "All of it, as the terminal prints
it" holds the text the command prints in a terminal.

**Several processes, or the whole accelerator.** **Choose what to install**, at the top of the
page, opens one form that asks everything (ADR-0080,
[ADR-0082](../adr/0082-a-set-up-is-asked-and-approved-once.md)):

1. Tick the client's licences. They decide what you can pick.
2. Tick the processes you want, or **Pick all**. Each line says how many modules that is, what it
   brings from another process, and which process needs it. A process that is *not ready yet* says
   why, and **Pick all** leaves it out.
3. **Choose modules** opens a process, to leave single modules out. What needs one of them is left
   out too, and says why. A process that follows the others, such as the
   reports, adds only what fits them, and says what the rest waits for.
4. Say where the data comes from, and its domain where the instance separates data by domain.
5. Under **What it may do without asking you again**, tick what you agree to now: turning on
   plugins, installing or upgrading store applications, setting ServiceNow settings nobody
   changed. Nothing is ticked for you, and nothing is remembered for the next install.
6. With something ticked, **Install on** your instance reads the instance and installs at once. If
   the plan does more than you ticked, nothing is changed: the page says what, and you approve that
   plan or go back. With nothing ticked, **Check the install** shows the plan first.

**Change what to install** goes back to the form as you answered it. **Install** on one module opens
the same form without the processes, and goes straight to its plan when there is nothing to ask.

If someone changed a record on the instance that a new module changes too, that module is not
installed and their version stays. The result lists it under **For you to decide**.

To add a process later, use the same button. A process cannot be removed: ServiceNow does not turn
plugins off again. An accelerator that names no process has **Install the accelerator** instead,
which installs every module the instance can take.

It is one run you can leave alone (ADR-0079):

- It rests between modules, and longer after a plugin, because a developer instance goes offline
  under a long load. If the instance stops answering, the install waits up to 30 minutes and goes
  on by itself. Untick **Rest between modules** where the instance needs none of this. On an
  instance that is not a developer one it starts unticked.
- It says how many modules are done and about how long is left.
- It keeps the computer from going to sleep by itself. Leave the computer
  plugged in and a laptop's lid open: an empty battery or a closed lid still puts it to sleep.
  On Windows, set the computer not to sleep.
- You can reload the page, or close it and open the same address: it finds the install again.

**Several at once.** **Install all** on an open process installs every module of it that can be.
**Select several** puts a tick on each module.

**Demo data is asked for, never chosen for you:**

- **Choose what to install** and **Install all** leave demo modules out. A demo module says *Demo data only*:
  install it yourself.
- **Data** lists the client's own data first, from a folder on this computer, and chooses
  neither. The accelerator's demo data is fictional people, records and history: only for a demo
  instance of your own, never for a client's instance. When you choose it, the page names what it
  brings and waits until you tick that the instance is not a client's.
- Demo modules are installed only with the demo data.

## The checklist

**Checklist**, at the side, says what is left to do on the instance for the modules it has. It is
there once a module is installed, and a finished install leads to it. It is the command
`snagentic accelerator checklist`, and it changes nothing
([ADR-0081](../adr/0081-an-install-ends-in-a-checklist.md)).

| Part | What it holds |
|---|---|
| **For you to do** | Settings that are not set and plugins that are not active, each with why it is needed; jobs to run once; and what each module's own notes leave to the client. **Open in ServiceNow** goes to the record. |
| **Checked for you** | How many modules, plugins and settings are as they should be. **Check again** reads the settings on the instance again. |
| **Try it** | The modules that say, step by step, how to see them work. |
| **Next** | The update sets, to move to the test instance. |

- snagentic checks the settings and the plugins by itself: they leave the list when they are right.
  The plugins are as of the last read of the instance.
- It cannot check a job or a module's notes. Tick **Done** yourself. The ticks are kept on this
  computer, with your [settings](#settings): a colleague does not see them.
- When the instance cannot be read, the page says why, with **Sign in** where that solves it, and
  still lists the rest.

## The client workshop

**Workshop**, at the side, leads the sessions with a client before anything is installed. It is
there for an accelerator that brings one. Use it in the workspace of your demo instance: the page
shows the questions, and the instance shows the process
([ADR-0091](../adr/0091-the-console-leads-a-client-workshop.md)).

1. **Start with a client.** Write their name. Their answers are kept in a folder of that name on
   this computer, never in git. You can close the page and go on another day.
2. **Open a session.** It says who must be there, what to show and what to ask. Leave out a session
   the client does without.
3. **Answer each question** with a button: **Accept** takes our answer, **Change** asks for theirs,
   **Settle later** asks who settles it and by when. Each answer is kept at once. One that cannot be
   used says why. **No** to a condition asks who assessed it and what they decided: with that note
   you can go on. An answer of **None** can leave one of ours without what it needs, such as a
   change board. That question then says so, and waits for the client's own answer.
4. **Fill the lists**, such as people and teams, a row at a time or with **Paste from a
   spreadsheet**. The page gives the headings to send to the client. Paste them with the rows, and
   the columns can be in any order. Where a target of ours is in business days, write `2 days`: a
   day is as long as the client's working hours
   ([ADR-0094](../adr/0094-a-client-who-differs-can-finish-the-workshop.md)).
5. **Make the files** when nothing is open. The new folder holds the client's data, `decisions.md`
   for them to sign and `hand-work.md` with what is left to do after the install. When you
   [install](#install-a-module), choose the client's own data: the form lists the files made, by
   client and day.

**All at once, or step by step.** For a new client who takes everything, hold every session and make
the files once. To start with one process, leave out the other sessions, make the files and install.
Later bring a session back, answer it and make the files again: the first answers are still there.

What is under *For you, not for the client* stays folded: the page is often on a shared screen.

Where a session has a story, *Show it to the client* opens it
([ADR-0093](../adr/0093-a-client-is-shown-a-process-as-a-story.md)). Nothing else is on the screen:
no instance, no paths, no technical words. Go on with *What happens next* or the arrow keys, and
leave with *Close* or Escape. *Use your own words* puts in the name of a service and a team they
know. What they choose in a scene is their answer to that question of the session, and the last page
lists what they decided. *For you* and *For the architect* are folded under each scene: open them
only when you do not share the screen.

In a terminal: `snagentic workshop show`, `save` and `finish`.

## Update sets, plugins, search and health check

At the side, for the instance you work on. They read and change nothing:

- **Update sets**: the open ones and those changed lately. **Open** lists what one holds;
  **Export** writes it to a file on this computer, whose path the page shows. An update that
  holds a secret is left out and named.
- **Plugins**: the plugins and store applications, as of the last read of the instance.
- **Search**: records by name, or, with **Code**, by what their scripts say. **Explain** says
  what a record does and what acts with it.
- **Health check**: whether this computer and the instance have what snagentic needs, and what to
  do about each thing that is missing.

## All tasks

**All tasks** lists every everyday command of snagentic. Each opens as a form made from the
command's own options, with the instance and the accelerator you work on filled in; **More
options** holds the rest. The result is a table, or the text the terminal prints.

A command marked *changes something* says what it does and runs only after **Yes, run it**. When
it would bring demo data, you also tick that the instance is not a client's. Commands that change
an instance are offered only for development instances.

Installing modules, connecting an instance and the settings have pages of their own: the list
leads to them.

## Settings

**Settings**, at the foot of the side, holds what this computer remembers for you:

| Setting | What it does |
|---|---|
| Instances | The folder your workspaces are kept in. Empty is `~/snagentic`. Changing it moves nothing: a workspace left in the old folder is no longer listed. |
| Accelerators | The folder that holds the accelerators, or the repository they come from. Every workspace offers them. A workspace whose `snagentic.yaml` names its own (`accelerators.paths`) uses those first. |
| Clients' data | The folder an install starts from when you choose the client's own data, and where the [workshop](#the-client-workshop) keeps a folder for each client. Empty, the workshop uses `~/snagentic-clients`. |
| The client's licences | For the instance and the accelerator you work on. An install saves the ones you tick, and the next one starts from them. |

**Save** checks each folder first: one that holds no accelerator, for example, is refused and the
one you had is kept. An install still shows every answer before it is checked. Whether the data
is the client's or the demo data is never remembered.

The settings are in one file on this computer; the page names it. Passwords are never in it. In
a terminal: `snagentic settings show` and `snagentic settings save`. Design decision:
[ADR-0076](../adr/0076-a-persons-settings-are-saved.md).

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
- **Little lasts.** The token, the cookie and what the page shows end when the console stops.
  Only your [settings](#settings) are kept, and no password is among them.

On a computer that other people sign in to at the same time, the address is briefly visible to
them in the list of running programs while the browser opens. Use `--no-open` there and open
the address yourself.

## When something is not as expected

| You see | Do |
|---|---|
| "The console has stopped" | Start it again: `snagentic ui`. The old address no longer works. |
| The browser shows "refused" | The address is from an earlier start, or was opened in another browser. Run `snagentic ui` again: it opens the page. |
| `port … on this computer is in use` | Run `snagentic ui` without `--port`, or name another port. |
| `snagentic's console already runs on this computer` | Run `snagentic ui` without `--no-open` or `--foreground`: it opens the one that runs. |
| "The browser did not open" | Open the printed address yourself. |
| `unknown command 'ui'` in the terminal | The snagentic on this computer is 2.37.0 or older. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| The page has no **Connect an instance**, or `snagentic ui` says `no snagentic workspace contains …` | The snagentic on this computer is 2.38.0. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| The page has no list of instances | The snagentic on this computer is 2.39.0 or older. Update it (`snagentic upgrade`), then run `snagentic ui` again. |
| An instance you have is not in the list | Its workspace is not in the folder the list names under it. Move the workspace's folder there, name the folder that holds it in **Settings**, or start the console from the workspace's folder. |
| "Cannot be used" on a row of the list | That workspace was made by an older snagentic. The row says why; connect the instance again from the page to make a new workspace. |
| An instance says its first read stopped part way | Click **Continue connecting**, then **Connect**: it goes on from where it stopped. |
| "This workspace has no instance yet" | Use **Connect an instance** on the page. |
| `directory-not-empty` or `nested-repository` when you connect | The folder you named cannot hold a workspace: it has files in it, or it is inside a git repository. Leave **Folder** empty, or name a new one. |
| "This workspace has no accelerator" | Use **Choose the folder**, and name the folder that holds the accelerators in [Settings](#settings). |
| "the saved settings cannot be read" | The settings file was damaged or saved by a newer snagentic. Update snagentic, or move the file away and save the settings again. |
| "The accelerator … cannot be shown" | That pack is not valid: the page lists what is wrong with it. Whoever keeps the pack fixes it in the pack's own files; then reload the page. The other accelerators work as usual. |
| "The workspace could not be read" | The error above it says why. Fix that, or ask whoever set the workspace up, then reload the page. |
| A sheet shows *Diagram, as its source text* | The page draws a Mermaid flowchart of steps and lines, all of it or none. This diagram is another kind, or uses something else of Mermaid (a subgraph, a style). Whoever keeps the pack draws it as a plain flowchart: see [ADR-0074](../adr/0074-a-sheets-flow-is-given-as-steps-and-lines.md). |
| A section of a module is under *More from its sheet* | Its title is not one the packs' sheets share (*Purpose*, *Data flow*, *Switches* or *Settings*, *Components*, *Delivered*, *Data*, *Demo storyline*, *Client steps*, *Tests*, *Known limits*, *Troubleshooting*), so the page does not know what it is about. Nothing is lost: it is shown whole. See [ADR-0075](../adr/0075-a-modules-sheet-has-named-sections.md). |
| *No description yet* on a module | Its pack has no sheet for it, or the sheet has no opening sentence. Whoever keeps the pack writes it in `modules/<module>/README.md`: see [ADR-0073](../adr/0073-a-module-says-what-it-provides-in-its-sheet.md). |
| An error with a `snagentic …` command in its hint | The hint names the terminal command. In the page, use the matching button (**Sign in**, **Read the instance again**), or ask whoever set the workspace up. |

## What it does not do yet

The console is built in phases (ADR-0071). Phase 1, the accelerator manager, is built; of
phase 2, connecting an instance and the list of every instance are; so is phase 3, every
everyday command as a form.

- Fetching a pack and retiring an instance are the rest of phase 2.
- A new instance goes on being connected in the background, but a page opened again meanwhile
  shows the list of instances, not the steps.
- A form for a command shows its options in the words of the terminal's help.
- A module already installed has no button. To install a newer version of one, use
  `snagentic accelerator install` in a terminal.
- "Installed" is what this workspace's committed reports show. It is not checked against the
  instance.
