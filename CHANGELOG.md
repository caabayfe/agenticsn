# Changelog

All notable changes to snagentic. Versions follow [semantic versioning](https://semver.org).

## [Unreleased]

## [2.46.0] - 2027-01-02

### Added

- An install plan opens with a page of five lines: what it adds, what it changes of ServiceNow's, what
  it deletes, what cannot be undone and what is left to you. The document, the terminal and the
  console show the same page, and the long lists come after it. It counts only what the version
  changes anew. A module says what it leaves to the client in one sentence of its `module.yaml`
  (`afterwards`), and the page prints it (ADR-0095).
- An accelerator's install works out by itself what the new version no longer has. It deletes those
  records by name once you approve the plan, and takes the files out of the workspace. It stops and
  names what somebody changed. A pack needs no `Now.del` for them any more. Any other push still
  does (ADR-0095).
- An accelerator's workshop can say what an answer of None brings (`ifNone`): work for a person, and
  the answers of ours that no longer fit. It can also give targets in working days (`days`), which are
  as long as the client's own working hours. A pack that uses them needs this version (ADR-0094).
- The install's form lists the files made in the workshop, by client and day, and starts from the ones
  just made. `workshop show` lists them too.
- A module can show one column in the place of another in a list of ServiceNow's: `list_column` in its
  `ensure.yaml`, with `column` and `in_place_of`. The install finds the list by its table and view and
  changes only that column. What another application or the client has in the list stays. The plan
  lists each one, and says where the list has it already or has no place for it. A version that drops
  the fact puts the old column back, and its plan says so (ADR-0042).

### Changed

- Making an install plan takes up to a minute more for a large pack: it builds the new version first,
  so a version that does not build is found before you approve anything.
- The install plan stops when the workspace holds source that is not the pack's and that no push
  delivered yet, and names the files. Before, the install stopped there after you approved the plan.

### Fixed

- A client whose instance is already in use can finish the workshop: No to a condition is decided once
  a note says who assessed it and what they decided.
- On the workshop's page, why a condition is asked and the names of other clients are folded: the
  client often reads the same screen.
- An install no longer stops at a form section the client changed since the last one, when the new
  version adds a field to it: the section is read from the instance first, so the change stays.
- An empty progress bar no longer looks full in the dark theme, and a process nobody has read yet says
  *not read yet* in place of *not ready*.

## [2.45.0] - 2026-12-31

### Added

- The console shows a client a process as a story (ADR-0093): *Show it to the client* in a session
  of the workshop. It is a few scenes about people, with nothing of the console on the screen. A
  scene asks the question it is about, and the client's answer changes it: the dates follow their
  own targets and working hours. It ends with what they decided. The accelerator's `workshop.yaml`
  holds the story, and a pack with one needs this version.
- `workshop save --offer` keeps an answer in the words a story offers it in, and `--words` keeps
  what the client calls the things it names.

### Fixed

- A team renamed to the name ServiceNow has is renamed in the answers that name it too, and a person
  who was in a team under both names is in it once.
- git's file watcher is asked a real question, for three seconds at most. One that ran but did not
  reply made every git command wait, some for minutes.

## [2.44.0] - 2026-12-30

### Added

- The console loads a client's data (ADR-0092), under *Client data*: their lists, what their
  instance has of them, and what was added. It adds only what is new, asks whether two user IDs
  with one email are the same person, and names what an administrator has to decide.
- A client's lists come and go as Excel files: everything, what one session asks for, or one list,
  with the rows so far or empty. Their own file works too: the person matches its sheets and
  columns before any row is taken. In a terminal it is `workshop export` and `workshop import`.
- `workshop compare` says what a load would do, and `workshop load` adds what is new.
- Before somebody who is in ServiceNow already joins a team a load creates, the page names them and
  asks, because the team's access comes with it. In a terminal the yes is `--joins "Team / user"`.
- `workshop save --rename --to` gives a person or a team the name ServiceNow has, in every list.
- `snagentic apps update <instance>` lists every installed store application with a newer version and,
  with `--confirm`, updates them all in one ServiceNow batch, which ServiceNow can roll back together
  for some days. `accelerator install` does it before anything else on a development instance, as part
  of the plan the admin approves, and then brings what its new applications add to the latest version
  too; `--keep-apps` leaves the applications as they are, except those a
  module needs newer. The report lists the versions, for test and production to take (ADR-0088).

### Changed

- Rows pasted into a list are matched and shown before they are taken.
- A list may name a person or a team that only ServiceNow has. The files a workshop makes list
  those names in `already-there.csv`, which `accelerator validate-data` and an install read.
- A client's own data only adds (ADR-0092). A load marks the pack's demo rows, and only those update
  a record that is there. Rows that would change what the client has are listed for a person. A row
  the instance refuses no longer stops the others, and `accelerator load` reports each record it
  added with its id. Its output says `complete` where it said `stopped`.

### Fixed

- An install no longer stands still while it puts a pack's files in the workspace, where git waited
  for a file watcher that had stopped answering.
- An application that a stopped server left half installed is installed again, with the parts it
  depends on. `accelerator install` stopped there and sent the person to Application Manager, and
  `apps install` said it was already installed. An install that was cut, and that ServiceNow lists as
  running for ever, no longer blocks every later run (ADR-0038).

### Removed

- The workshop no longer asks *Already in ServiceNow?*: the comparison finds that out.
- `apps install --upgrade`, replaced by `apps update`. It could not find the new version of most
  installed applications: ServiceNow's store list leaves them out.

## [2.43.0] - 2026-12-29

### Added

- The console leads a client workshop (ADR-0091): what to show in each session, what to ask, and
  the client's answers, checked and kept as they are given. At the end it makes the data folder an
  install takes, the page the client signs and the list of what is left to do by hand. A pack
  declares its workshop in `workshop.yaml`; in a terminal it is `workshop show`, `save` and `finish`.
- A data entity marked `defaults: true` starts a client's data from the pack's own rows (ADR-0091).

## [2.42.0] - 2026-12-29

### Added

- A pack says what a licence includes (ADR-0089): `includes` in a licence's long form. A client on
  ITSM Advanced states `itsm-advanced` alone, and the page ticks what comes with it.
- A pack says why a process is not ready (ADR-0089): `notReady`, one line. The page shows it and
  does not offer it, *Pick all* and an install of everything leave it out, and the plan names it.
  Its modules still install by name.
- The console shows a workspace's accelerators to choose from, each with what it provides, where it
  showed one line of text. `accelerator list` gives that summary too.
- The console goes on when you close the page or the terminal (ADR-0090). `snagentic ui` starts it
  in the background and returns; run again, it opens the console that runs, on the install that is
  going on; `--stop` stops it, and unused for 12 hours it stops by itself.
- The computer's own notification says when a run of a minute or more is done, stopped, or waits
  for a password (ADR-0090).
- `snagentic ui --shortcut` puts a shortcut to the console on the desktop (ADR-0090).

### Changed

- `snagentic ui` no longer stays in the terminal. `--foreground` does, as before.
- The console says the failures people meet first in plain words, with the button that solves them:
  not signed in, a password refused, an instance asleep, not reached, too busy or not read yet. What
  snagentic said is under *Details*. The checklist does the same, and goes on by itself after the
  sign-in.
- Connecting an instance asks four things. The OAuth client and the folder are under *More options*.

### Fixed

- A page opened again while an install runs finds it in a workspace with several accelerators or
  instances too.
- A client's data file separated by semicolons is read. Excel writes one where the comma is the
  decimal mark, as in Spanish and Portuguese.
- Ticks made in quick succession on the console's install form are all kept. The panel slid in again
  at every answer, so the next click missed what was moving.
- An install or a pull no longer waits minutes for git's file watcher when the watcher cannot
  start. It goes on without it and says so, and `snagentic doctor` reports it (`git-file-watcher`).

## [2.41.2] - 2026-12-28

### Fixed

- An install goes on after two branches that each installed on the same instance are merged. It
  looked only at the newest push, took the other branch's delivered files for source nobody had
  delivered, and stopped. A file the merge brought back at an older version than one branch
  delivered is still named, which it was not before.

### Security

- Every dependency is at the newest version that ServiceNow's SDK, the MCP SDK and ESLint accept.
  This clears 11 of the 19 published advisories on them. The other eight have no compatible fix;
  `docs/security/advisories.md` says why each cannot hurt snagentic.

## [2.41.1] - 2026-12-27

### Fixed

- A flow with a Try and a Catch can be delivered. ServiceNow adds an empty Error Status and
  an "enabled" switch to each Catch when it publishes the flow; every push reported the flow as
  "not applied as built" and the next plan loaded it again. They are accepted only while the status
  is empty and the Catch is on.

### Changed

- SN-MNT-020 accepts a settings job that writes `sys_cs_context_profile_skill`: the skills an
  assistant such as the Otto panel offers, a configuration row each (it extends sys_metadata). The
  ai pack's job puts ServiceNow's change quality check on the panel, only where it is not there. The
  install already accepted it, from the instance; now the offline check does too.
- Dependencies: MCP SDK 1.32.3, noble hashes 2.5.1 and keyring 2.1.3 (#442).

## [2.41.0] - 2026-12-26

### Added

- An install can be approved before there is a plan (ADR-0082). `accelerator install --allow
  plugins store-apps settings` names what it may do; when the plan does no more than that, it runs
  at once, and the report says who allowed what. Anything else changes nothing and says what needs
  approval: a job that changes records, a module left out, an untested release. A new module that
  changes a shipped record someone changed on the instance is set aside, and the rest is installed.
- The console asks an install in one form (ADR-0082): the sign-in, the licences, the processes, the
  data, and what it may do without asking again. With something ticked there it installs at once,
  and shows the plan for approval only when the plan does more. With nothing ticked it shows the
  plan first, as before. One module opens the same form. The result lists the modules set aside
  because someone changed a record they change too.
- The size of an area and of the console's page is no longer limited (ADR-0086). A test finds code
  written twice instead, and what it found is now shared.
- `accelerator status` with processes also says, under `choice`, what their install needs from the
  person.
- The install plan says what a client's rows find on the instance before anything is approved
  (ADR-0087): for each of people, teams, places, companies and services, how many are the client's
  and kept as they are, how many an earlier load created, and how many are new. It points to a row
  whose name several records have. Only for `--data`, and only for the entities a pack marks
  `ownOnly: true`.
- A client chooses the values of an accelerator's own properties at install (ADR-0085). A module
  marks a setting `own: true` when it ships the property itself; a row of the client's
  `settings.csv` sets it, and without one the module's value, or the instance's, stays.

### Fixed

- An upgrade on Windows tries again while Windows still holds the new program. When it can't put it
  in place, it puts the installed one back and says why. Before, it could leave no `snagentic`.
- An install no longer says the instance holds a module as built when it only knows that the
  module's source did not change. Its last step now names the records this workspace delivered that
  were saved on the instance since, by a person or by an install from another workspace.

## [2.40.0] - 2026-12-25

### Added

- What to install is chosen by process in the terminal too (ADR-0084): `accelerator install
  --processes incident-basic request`, several at once, alone or with `--modules`. A pack's process
  can say when to pick it, and can follow the others: picked, it adds only the modules whose needs
  are picked or installed, and the plan names those it leaves out and what each waits for.
  `accelerator status` lists the processes. A module that names no process, in a pack that has
  some, is now installed only by name.
- The console asks the same place what a choice comes to (ADR-0084), so the page and the terminal
  install the same modules. Each process says when to pick it. A process that follows the others
  says which modules it leaves out and why, in place of *Only for the processes ticked*. The
  buttons that selected a profile are gone.
- An install ends in a checklist (ADR-0081). `snagentic accelerator checklist` and the console's
  **Checklist** say what is left to do for the modules an instance has: the settings that are not
  set, read on the instance; the plugins that are not active; the jobs to run once; and the client
  steps of each module's sheet, to tick when done (`settings save --done`).
- What to install is chosen by process in the console (ADR-0080). **Choose what to install** asks
  the client's licences, then lists the accelerator's processes to tick, each with its modules to
  leave out one by one. It says what a process brings along and which one needs it, and how many
  modules the choice comes to.
- The console lists every instance (ADR-0071, phase 2). `snagentic ui`, started from any
  folder, opens on **Instances**: each instance of each workspace, with its address, the
  user it signs in as, the folder it is kept in and whether it is connected. **Open** moves the
  page to that instance; **Continue connecting** goes on with one whose connection stopped,
  with the answers its profile holds; **Instances**, at the side, brings the list back from anywhere.
- `snagentic workspaces` lists the same in a terminal. It reads this computer only: no
  instance and no git remote is called, and no file of a mirror is read.
- `SNAGENTIC_WORKSPACES_DIR` names the folder that holds your workspaces when it is not
  `~/snagentic`. The list looks there, and `onboard` and `init` put a new workspace there.
- The console draws a module's flow (ADR-0074). **About** on a module now shows the flow its
  sheet draws under *Data flow* as a diagram: the steps, and on each line what it is taken on,
  instead of the diagram's source text. It is drawn across the page where it fits and down it
  where it does not; pointing at a step shows what leads to it and what follows, and *The same
  flow as a list* says it in words. `accelerator describe --format json` gives the flow as a
  `diagram` block: its steps and lines. A diagram that is not a plain Mermaid flowchart is
  shown as its source, as before.
- A module's page (ADR-0075). **About** on a module now opens with **How it works**, its flow
  first, then **What it is made of**, **What it needs**, **Settings**, **See it work** and
  **Tests and troubleshooting**: the sections of the module's sheet, each whole and under the
  title it has there, in the order a person asks. The headings stay at the top of the page and
  each is a jump. `accelerator describe --format json` gives the sheet's `sections`, each with
  the part of the module it is about. The accelerator's own sheet is shown as written.
- One **Install** button for each module (ADR-0077), on its line and on its page, and one panel
  for the whole install: what comes with it and why, only the questions it raises, **Check the
  install**, one confirm, the steps and the result. The page behind it stays where it was.
  **Install all** does it for a process; **Select several** brings back the ticks and the
  profiles. Demo data is still asked for and never chosen.
- Settings are saved (ADR-0076). `snagentic settings save` and the console's **Settings** page
  keep, on your computer: the folder your workspaces are in, the folder that holds accelerators
  (for every workspace, so no `snagentic.yaml` is edited), the folder with the clients' data, and
  the licences you answered for each instance. An install starts from them and still shows them.
  Never a password. `snagentic settings show` prints them.
- An install that would leave out every module you asked for by name is refused, instead of
  installing only the modules those need (ADR-0078). In the console, the licences are a question
  to answer: tick them, **Tick them all**, or *The client has none of these*. The check and the
  result open with the modules you chose that are left out, and why.
- An install can be left alone (ADR-0079). `accelerator install --pace gentle` rests between
  modules and waits, up to 30 minutes, for an instance that stops answering, then goes on by
  itself; `--pace steady` goes straight on. Every install keeps the computer awake (macOS and
  Linux). The plan says about how long it takes, and a stop says what it means and what to do.
- **Install the accelerator** in the console: every module the instance can take, from one button,
  with the totals before the detail, how far the run is and how long is left. A reload finds the
  running install again, and the end lists what is there by process.
- Every everyday command from the console (ADR-0071, phase 3). **Update sets** (with export),
  **Plugins**, **Search** and **Health check** are at the side and show tables; **All tasks** lists
  the rest, each a form made from the command's own options. What changes something says what it
  does and asks first; what would bring demo data also asks whose instance it is.
- A module's page says where the module stands on the instance, what it lacks, what it needs and
  what needs it.

### Changed

- `accelerator install --confirm` on a developer instance (`devNNNNN.service-now.com`) now rests
  between modules unless `--pace steady` is given (ADR-0079).
- The console has a new look and a frame (ADR-0077): the instances, the instance being worked on
  in the colour of its kind, the accelerator and the pages at the side; light or dark as the
  computer is set. The **Modules** page is one line for each process until one is opened, with a
  search over every process.

### Fixed

- `hono` is 4.13.28 (GHSA-fchq-xxfc-3c5m). Six new advisories of `domutils`, which the ServiceNow SDK
  brings, are recorded with their reason in `docs/security/advisories.md`: no compatible fix exists.
- An install plan warns when the accelerator was not tested on the instance's release, as ADR-0038
  asks. The check existed, but nothing read the instance's release for it. It is one small read,
  and only when the pack names the releases it was tested on.
- An install deletes the records its plan lists by their keys on every table. It left those of a
  table whose key fields snagentic does not know, such as a test's place in a suite, and said the
  plan did not list them.
- The console tells the person to keep the computer plugged in during an install, and the time an
  install took leaves out the hours the computer slept.
- An install that stops says so in one plain sentence, with snagentic's own words folded under
  *Details*. A merge conflict is named as one, and no longer hidden by git refusing to commit the
  report while the merge is open.
- An install that resumes counts the modules that were there before it in how far it is.
- An install no longer stops at a module because another one, which the instance cannot take, ships
  the same record: `change-analytics` stopped for `problem-analytics` (SN-MNT-012).
- An install that resumes no longer takes a module for already installed because the module that
  stopped left a file both ship. It keeps to the modules its first run found.
- An install no longer stops at a merge conflict in a project's `package.json` when only the SDK
  version differs (`incident-sla` after `incident-quality`): the accelerator's copy is taken. A
  `package.json` with any other change is still left for you to resolve.
- A keychain that was not allowed to give the password no longer reads as a missing one only: the
  hint says to run again and choose *Always Allow* before it says to log in.
- A jump to a section of a sheet no longer replaces the workspace in the page's address, so a
  reload still finds the workspace; and the section stops under the page's header, not behind
  it, where the header is taller than one line.

### Removed

- Profiles are gone (ADR-0084): `--profile`, a pack's `profiles` key and the `profiles` in the output of
  `accelerator list` and `status`. Pick processes instead (`--processes`); `accelerator list` names
  each with its modules. A pack released with profiles still loads, without them. An install asked by
  profile that stopped before this version is not continued: ask for it again.

## [2.39.0] - 2026-12-20

### Added

- The console connects a new instance (ADR-0071, phase 2, first part). `snagentic ui` now
  starts outside a workspace too, and its page opens on **Connect an instance**: the address,
  a short name, your user, and optionally the folder. It runs `onboard` as the terminal does:
  it asks for the password on the page, shows each step, and says in the instance's own words
  why it stopped (asleep, user refused, not reachable). The page then works in the workspace
  that was made; its address names it, so a reload keeps it. In a workspace, the same button
  adds another instance to it. Still to come in phase 2: listing every workspace and fetching
  a pack. See `docs/guides/console.md`.

### Fixed

- `--workspace <path>` now reads the accelerator packs of the workspace it names
  (`accelerators.paths` in its `snagentic.yaml`). Before, only `SNAGENTIC_WORKSPACE` did: with
  the option, `accelerator list` and `snagentic --workspace <path> ui` showed no packs when
  started from another folder.
- `onboard` run again from outside its workspace, with the same answers and no `--path`,
  continues in the workspace the first run made in `~/snagentic/<name>`. Before, it stopped
  with `workspace-exists`.

## [2.38.0] - 2026-12-20

### Added

- `snagentic ui` opens the console: a page in the browser, served on this computer only, that
  runs the workspace's commands for people who do not use a terminal (ADR-0071, phase 1). It
  shows an accelerator's modules on an instance, asks only what an install lacks, shows the
  plan, installs on approval, follows the run and continues one that stopped. The page holds no
  rules of its own: each action is a use case run through the registry, so only development
  instances can be changed and an install runs only with the plan id the page showed. A token
  made at each start, traded for a cookie the page's scripts cannot read, keeps other programs
  and other sites out. See `docs/guides/console.md`.
- `accelerator status <pack> <instance>` shows a pack's modules on an instance without calling
  it: installed (as the committed install reports show), ready, needs components, not entitled,
  blocked; what a selection still needs (a sign-in, licences, a data source, a domain); and an
  install that has not finished, with the command that continues it.
- A pack lists its processes (`processes` in `accelerator.yaml`) and a module names its own
  (`process` in `module.yaml`), both optional (ADR-0072). An install does not read them.
  `accelerator status` gives each module its process, the licences it needs with those of the
  modules it depends on, and the licence it is listed under; the console's board groups the
  modules by process or by licence, counts what each group has installed and ready, and can
  show only what is not installed. A pack that names no process is shown by licence.
- `accelerator install --sync` pulls and integrates before it plans, so the plan is made from
  the instance as it is now. It is refused with `--confirm`: an approved plan runs as approved.
- The console says what each module provides (ADR-0073). A module's sheet is
  `modules/<module>/README.md` in its pack, and a pack's is its `README.md`; a sheet's summary is
  its opening paragraph or quote. `accelerator status` gives each module's `summary` and the
  pack's. `accelerator describe <pack> [module]` gives a sheet: in the terminal as written, in
  JSON also as blocks an interface can show without reading Markdown. The console's tiles and
  its enable step say each module's summary, *About* opens a module's sheet or the
  accelerator's own, and a module nothing describes reads *No description yet*. An install does
  not read sheets.

- In the console, demo is asked for, never a default (owner, 2026-12-20). A profile and a
  group's tick leave demo modules unticked; a demo module's tile says *Demo*, and a profile
  that holds demo modules is ticked with them from a second control, apart. The data question
  lists the client's own data first and chooses neither. The demo data names what it brings for
  the selection and waits until the person ticks that the instance is not a client's; a
  selection that holds demo modules is not planned with the client's own data; and a plan that
  uses the demo data says so above its approval. For this, `accelerator status` says with its
  data-source need what `--demo` brings (`demo.modules`, `demo.applications`, and a line in the
  text), and the output of `accelerator install` says where its data comes from (`dataSource`).

### Changed

- CI and release binaries are built and verified with Bun 1.5.0 (was 1.4.5), the version
  Homebrew installs today, so `bun run verify` runs on a developer's machine again. `.bun-version`
  stays the one place that names it.

### Fixed

- `accelerator add` leaves a pack's demo modules out unless it is run with `--demo`, as
  `accelerator install` does (ADR-0048): a profile's or an unnamed selection's demo modules are
  left out and named, and a demo module named without `--demo` stops the add. It wrote them into
  the workspace with every other module, so a push delivered demo code nobody had asked for. A
  demo module that is not ready no longer stops an add that leaves it out.
- An install plan's components section says which demo data loads: "no application's demo data
  is loaded", or with `--demo` that it loads only with the applications the plan marks. It said
  "demo data is never loaded" in every plan, also in one that installs an application with its
  demo data.
- The `accelerator status` hint for a missing data source and the guides name the client's own
  data (`--data <folder>`) first, and say `--demo` is for a demo instance of your own, never for
  a client's instance.
- A pack folder that was opened in a file browser no longer breaks. macOS Finder and Windows
  Explorer write their own files into every folder they show (`.DS_Store`, `Thumbs.db`,
  `desktop.ini`), and snagentic read them as files of the pack: one at the top of a pack or of a
  module stopped `accelerator add` and `accelerator install` with "not under modules/<module>/",
  and one inside a module's project folder was copied into the workspace. They are left out when
  a pack is read from a folder (found on 2026-12-20, when Finder wrote them into a pack).
- The same files in a workspace no longer stop a push or an install. One in the mirror's folders
  was reported as an edit of the mirror (SN-MNT-013), one in a source folder as source to commit
  first, and both as local changes in `status`. They are not listed any more (found by the
  end-to-end run of this release, on a workspace Finder had been in).
- `accelerator list` names a pack that is not valid, with what is wrong with it, after the packs
  it can read, and exits 1. It failed on the first such pack, so one pack being written hid every
  other one, and the console showed no accelerator at all. The console names the pack on the
  board and keeps the others usable. The gate and a pack's own check refuse it as before.

## [2.37.0] - 2026-12-16

### Added

- SN-MNT-020 accepts `sn_ex_ai_portal.NotificationSwitchService` in a settings job: the employee
  portal's notification switch, the public include its admin console's update button calls. It turns
  off each shipped employee notification nobody changed, turns on the portal's own, and names the
  portal in `sn_ex_ai_portal.current_experience`, all configuration. The ai pack's ai-employee-portal
  module runs it as a platform action. Nothing else of that application is accepted.

### Fixed

- A push no longer stops with "its trigger could not be checked against a native definition"
  when a flow with an SLA Task trigger is loaded again over its published version (ADR-0050 A4).
  The platform then keeps the native trigger's schema for the new snapshot instead of copying
  it, and the capture names that one native record once for each input that uses it. The
  comparison accepted exactly one. It now accepts the native record repeated, identical each
  time, and still compares each with the definition read from the instance; a different record
  under its name still fails. Seen on the first install with SDK 4.15.0 (2.36.0) on an instance
  installed with an earlier version: that SDK builds flows and notifications differently, so
  unchanged ones are delivered again, the pack's two SLA warning flows among them.

### Security

- `semver` 7.8.6, as an override, for an advisory published on 2026-12-15 (GHSA-rfgr-cjwv-66j6,
  moderate: a hostile version range is slow to parse). The ServiceNow SDK pins 7.8.5; the
  override moves it one patch.

## [2.36.0] - 2026-12-13

### Changed

- `accelerator install` upgrades a store application the instance holds at a version older than a
  module's `minVersion`, when the store offers a version at or above it (ADR-0070). The plan lists
  the upgrade, from and to, for the admin to approve with the plan id; the run upgrades it through
  the platform's CI/CD installer after the installs, then pulls. Before, the module was skipped
  ("upgrade it on the instance"). It stays skipped, with the reason, when the store offers nothing
  new enough or blocks the install, on a plan that is not for development, and for plugins. An
  upgrade cannot be undone by the install.
- `apps install --upgrade` installs the version named, or the store's latest, over an older
  installed version. Without `--upgrade` an older version is still refused, and the hint names the
  flag.

### Fixed

- `adopt --refresh` of named records no longer refuses with "its value could not be kept as
  source holds it" for string properties elsewhere in the project. Only the properties the refresh
  adopts (asked for, or changed by the conversion) keep the source's value (ADR-0063 item 2); the
  project's other properties build as they did and are left alone.

- A record held only in a Default update set no longer blocks `plan-push`, `push` or
  `accelerator install` with "... is held in another update set" (ADR-0018 amendment). Default
  sets are the platform's catch-all, where system jobs also write, not someone's work in
  progress; `update-sets collisions` already counted them apart. Records in another open,
  non-default update set still block unless collisions are allowed.

## [2.35.0] - 2026-12-12

### Added

- SN-MNT-020 accepts a settings job that writes `sn_aia_usecase_config_override`: the switch of an
  agent use case, a configuration row (it extends sys_metadata) that AI Agent Studio sets on the row
  itself. The ITSM Advanced agents pack switches on the use case behind each shipped trigger it
  switches on, only while ServiceNow's row is still as shipped.

## [2.34.1] - 2026-12-11

### Fixed

- `accelerator install` no longer asks for `--data` or `--demo` when the selected modules load no
  data: no data templates, no settings a client's `settings.csv` chooses, no demo module, demo
  settings or application demo data (the ITSM Advanced agents pack, for one). Such a selection
  installs with neither flag, and its plan says no data is loaded. A selection that has data still
  needs exactly one of the two, and `accelerator load` and `accelerator validate-data` still always
  do.

## [2.34.0] - 2026-12-09

### Added

- SN-MNT-020 accepts `sn_aia.TriggerConfigOverrideDao` in a settings job: AI Agent Studio's trigger
  switch, the public include its activate button calls. It writes the trigger's override row and the
  Active flag of its mapping rows, both configuration. The ITSM Advanced agents pack switches on four
  shipped agent triggers with it as a platform action. AI Agent Studio documents no other route.

### Fixed

- An install no longer stops on the form sections an earlier install of the same pack restated
  and committed but never pushed. The `form_field` step (ADR-0042) commits
  `source/<scope>/src/fluent/ensure-section-<sys_id>.now.ts` before the step's push, so when that
  push stopped, the next install of the pack took the files for source that was not from a pack
  and refused to go on (pdi15, 2026-12-09). A section the pack's record of form sections
  (`accelerators/installs/<instance>/<pack>-form-sections.json`) names is now the pack's own
  pending source; one only another pack's record names still stops the install, naming that pack.

## [2.33.0] - 2026-12-09

### Fixed

- An accelerator's `form_field` (ADR-0042) counts only the sections the view's form places. A field
  on a section of the view that the form does not show counted as already on the form, so the
  install added nothing and its form check reported the fact as holding. ServiceNow ships
  problem's Major problem review notes in a *Closure Information* section the Default form does not
  place, so the ITSM pack's problem-review never put them on the classic form, and a fixed major
  problem could not be closed there (browser walk on pdi15, 2026-12-09, finding G4). The install
  reads the view's form (`sys_ui_form` and its sections, global domain) once per fact; a view with
  no form keeps every section, and a fact naming a section the form does not place is skipped.

## [2.32.0] - 2026-12-09

### Added

- SN-MNT-020 accepts `SLACacheManager.flushDefinitionTables()` in a settings job, that call only, not the
  class. It clears the SLA engine's cache of which tables have SLA definitions and writes no record
  and no update set entry. An install's load runs no rules, so ServiceNow's rule that clears this
  cache when a definition is saved does not run, and the engine attaches nothing on a table that had
  no definition before. The ITSM pack's SLA modules run the call once as a platform action.

### Changed

- `accelerator install` is several times faster (ADR-0069). On pdi15 a 48-module step took 274 s
  instead of 701 to 1,008 s, and a whole install 10 minutes instead of 47. The worker reuses a
  build of byte-identical project files within one run, `accelerator add` stages a pack with one
  batch of git plumbing calls instead of one per file, and the documentation check reads each
  mirror table once. Instance requests are unchanged in number and rate, and a push still plans
  again and refuses a changed plan or a record that moved on the instance (#370).

### Fixed

- An install step deletes only what the approved install plan lists for its modules. It planned
  every project of the workspace, so an earlier, unfinished install of another pack could have
  its records pushed or deleted (pdi15, 2026-12-08). A step now stops when the workspace holds
  another pack's source not yet pushed, and the leftover-file list no longer counts files another
  installed pack ships (#373).
- Windows: a built record's update name used `\`, so it matched no ledger entry and a reused
  build was reported as not adopted (#370).

## [2.31.0] - 2026-12-08

### Added

- A module may require a module of another pack (ADR-0068): `requires: [{pack, module, why}]` in
  module.yaml, separate from `dependsOn`. Validation checks that the pack and module exist, refuses
  a requirement inside the module's own pack and a cycle between packs. The install plan checks the
  workspace's install reports for the instance and, when the module is missing, stops with
  `required-module-missing` and the exact command, for example
  `snagentic accelerator install itsm <instance> --modules ai-search`; it never installs another
  pack. plan.md and report.md list the requirements met. A `run-job` may name a job of its own
  pack, of a module it requires, or a ServiceNow job (#367).

### Fixed

- SN-MNT-020 accepts `NowAssistInVAAdminConsoleUtil` (the agent chat's portal list) and
  `sn_ais_assist.AISNowAssistAPI` (the assistant's AI Search upgrade), the public calls Now Assist
  in Virtual Agent's guided setup makes, in a settings job; through `global.` it accepts its
  settings APIs as well as the program's own includes (#369).
- Install verification of a flow (#368):
  - it accepts the label publication writes for a choice input whose value is unchanged
    (Look Up Records sorts `sort_asc` as "a to z");
  - it treats a scheduled flow's timer trigger and its job as runtime rows, as it does a record
    trigger;
  - it explains a flow not applied by its mismatch lines only;
  - the report names only the loads the update set did not record.
- The install plan refuses a `Now.del` by sys_id of a layout that SDK 4.14.3 cannot name (it writes
  `sys_ui_list__`), while the record exists, and gives the `Now.del` by keys that keeps the sys_id
  (#368).

## [2.30.2] - 2026-12-06

### Fixed

- SN-MNT-020 accepts `sn_nowassist_admin.NowAssistConfig`, the way a global script reaches Now
  Assist's settings API; it accepted only a bare `NowAssistConfig`, which a global script cannot
  call.

## [2.30.1] - 2026-12-06

### Fixed

- The install plan says `already holds it` for a setting that holds a plain value, as the report
  and ADR-0067 do ("names" is for a setting that names a record) (#361).
- When the install finds a setting's value changed since the plan read it, its report line says
  so, instead of contradicting the plan with no reason given. On an upgrade, a module's step can
  put ServiceNow's version of the property back (ADR-0061) before the settings step: the plan read
  `glide.sys.default.tz` as already holding Europe/Madrid, the install found it empty and set it
  again, and the report now reads `set to "Europe/Madrid" (the plan read it as already holding it:
  the value changed after the plan, as when a module puts ServiceNow's version back)` (#361).
- SN-MNT-020 accepts `sn_ais.StatusApi`, ServiceNow's read of whether AI Search is on, in a
  settings job: the AI Search request reads it first, and the rule reported it as an unknown API.

## [2.30.0] - 2026-12-06

### Added

- Two rules check the jobs a module's actions run against the kind `module.yaml` declares
  (ADR-0066, jobs by risk). SN-MNT-020: a settings job writes configuration only: GlideRecord
  writes on a literal table from the rule's list (system properties and the Now Assist settings
  tables), `gs.setProperty`, and ServiceNow's settings APIs (`NowAssistConfig`,
  `sn_ais.InfrastructureApi`, `sn_pad.PDAutomationProvider`); any other table, a table it cannot
  read, a write it cannot trace, or a script include it does not know fails the rule, so an unclear
  job must be declared `data`. SN-MNT-021: a data job's script opens its `affects` table and uses
  its query, so the plan's count and the run agree. `validate --pack <id>` checks the pack's jobs
  this way, as the pack's CI gate runs it.
- The push gate, and so `accelerator install` and a push of pack source, checks every job the known
  packs run against its module's kind: a module whose settings job writes data is not pushed
  (SN-MNT-020 blocks). With the instance's catalog from the last pull, a settings job may also
  write any table whose chain reaches `sys_metadata` (ADR-0066, jobs by risk).
- The job rules read a job with the pack's own script includes it reaches, and those they reach,
  as one program: a pack job may call its includes, and their writes count as the job's. Each
  finding points to the file and line it is in; a job is checked whether or not the change touched
  it, so an edit to an include alone is checked too. The settings rule also accepts
  `global.<include>` for those includes, the read and log helpers `Class`, `GlideStringUtil`,
  `GSLog`, `gs.logWarning`, `gs.logError` and `gs.isInteractive`, and ServiceNow's
  `sn_atf.TestSuiteProcessor` (ADR-0066).
- A module may list its platform actions in `module.yaml` under `actions:`, from a closed catalogue
  of three types: `skills` (activate shipped skills), `assistant` (switch on a Now Assist
  deployment) and `run-job` (run a shipped scheduled job once, declared `kind: settings` or
  `kind: data`; a data job declares the records it `affects`). The install plan lists them, with
  where and when each runs on the planned instance. This version lists them without performing
  them, and says so in the plan's warnings (ADR-0066).
- On a development instance, `accelerator install` performs the platform actions after the
  modules, their data and their settings: each is checked, applied only where it still applies,
  and checked again, all in snagentic's own update set set to *ignore*. A resumed install does
  not repeat a finished action. The instance operations behind each type come in the next steps;
  until then the install records the actions as not performed (ADR-0066).
- `run-job` actions run on development: the install saves the shipped scheduled script job to run
  once, 15 seconds ahead, as the installer user, so ServiceNow's own scheduler runs it and its
  changes land in snagentic's platform actions update set (set to *ignore*). It waits for the run
  to finish (15 minutes at most), then puts the job's fields back as shipped. A job an earlier
  install ran with the same script is not run again; the report names the script's hash. A job the
  instance lacks, or has twice, stops the install (ADR-0066).
- A data job's records are counted read-only: the plan says how many records of the table its
  `affects` query matches ("would change 12 records of problem", or "at least 500" when the
  listing reaches its limit), with a keyset listing of sys_ids and no row count; the count is not
  part of the plan id. The report counts again before and after the job runs (ADR-0066, jobs by
  risk).
- `skills` and `assistant` actions run on development. A skill is found by name among the skills
  ServiceNow ships (a client's copy is not it) and activated as Now Assist Admin's console does; a
  Now Assist deployment is switched on through Now Assist in Virtual Agent's toggle, called only
  right after reading it off, and ServiceNow's refusal stops the install with its reason. Either is
  left as it is when someone changed it on the instance (its current version came from an update
  set other than snagentic's platform actions set), when a skill has a variant, or when two records
  share the name; a missing one is reported (ADR-0066).

- A module's `settings` entry may hold a plain value instead of a record: with neither `table` nor
  `by`, its `default` is the value, such as the instance time zone (`glide.sys.default.tz`). The
  same keep rule applies: it is written while empty or holding what ServiceNow ships, or when the
  client's `settings.csv` gives a value (ADR-0067).

### Deprecated

- `setup:` in `module.yaml` (ADR-0062, superseded by ADR-0066). The plan warns each module that
  still names setup jobs to move them to `actions:` as `run-job`.

### Fixed

- An incremental `pull` removes the records a push's update-set load deleted. Such a load deletes
  records without a deletion record (`sys_metadata_delete`), and when it also creates records the
  count check misses the loss, so the mirror kept them until `pull --verify` (pdi15, 2026-12-05:
  10 of 11 deleted records). The pull now also reads the deletions update sets captured since the
  last pull (`sys_update_xml`, action DELETE) and removes each record the instance no longer
  holds; a record still there (a retrieved update set not committed, a record created again) is
  kept. A pull with nothing new reads nothing more, and without read access to the captured
  updates the count check alone stays (ADR-0016).
- The install plan says "already names it: nothing to set" for a ServiceNow setting whose value
  is the record the module's default names. It said "the instance's own value: kept", which the
  install then reported as "already names" (pdi15, 2026-12-05). The plan now looks up the named
  record only for a value of the instance's own (ADR-0064).

## [2.29.1] - 2026-12-05

### Fixed

- `push` and `accelerator install` delete a scheduled job (`sysauto`, `sysauto_*`) that exists on
  the instance. The platform's loader reads `active` on such a delete and the SDK leaves it out, so
  the load deleted the job and answered HTTP 500 before recording the delete in the update set;
  push now gives the delete `active` (ADR-0065).

## [2.29.0] - 2026-12-05

### Added

- `accelerator install` sets the ServiceNow settings a module names in `module.yaml` under
  `settings:` (ADR-0064): each system property names one record (`table`, found `by` a business
  key), from the module's `default` or the client's `settings.csv` (`property,value`) in the data
  directory. After the data loads, on development only, the install writes a setting that is empty,
  still holds a value ServiceNow ships (`shipped`), or is named in `settings.csv`, inside the
  module's own update set (the child for the property's scope), puts the user's current
  application and update sets back, and reads the value back. A value the instance chose is kept.
  The plan lists each setting with its record and source, and the settings are part of the plan
  id; the report says set, already set, kept, or not set because 0 or several records have that
  name. A `settings.csv` row no installed module names, and a property whose scope the module has
  no source in, stop the plan.

## [2.28.0] - 2026-12-05

### Changed

- A record the source deletes is deleted even when someone changed it on the instance since it last
  agreed with source (ADR-0063 item 1). The plan used to stop on drift and send the admin to
  `adopt --refresh`, which can't express a deletion. The plan now shows the delete with "changed
  on the instance since it last agreed with source", approving the plan approves it, and an
  install's report names the record. On pdi15 a retired string property stopped the AI pack 0.2.0
  install until it was deleted by hand.
- `adopt --refresh` refreshes a property whose redacted value changed on the instance, such as a
  string property a client edited (ADR-0063 item 2). It used to refuse with `adopt-secret`, so
  every later install stopped on drift. It now keeps the value as source holds it, takes the rest
  from the instance, and says so; the next plan loads the source's value. To keep the instance's
  value, write it into source. A first adoption of such a property is still refused.

### Fixed

- `accelerator add` (and so `accelerator install`) stops at the merge when it sets a property twice
  in one Fluent object. When the user's copy and a pack's new version each add the same property
  in a different place, git merges both without a conflict, and the build refused the file minutes
  later with TypeScript's ts1117. On pdi15 the AI pack 0.2.0 met it in a job that an earlier
  `adopt --refresh` had given the schedule fields the new version also sets. The merge is now left
  uncommitted, as a conflict is, and the output names each file, property and line: keep one,
  then commit.
- `adopt --refresh` names a file as a conflict when its merge sets a property twice in one Fluent
  object (the same case, between your edits and the instance's), instead of leaving a file the
  build refuses.

## [2.27.0] - 2026-12-04

### Added

- A shipped record a module stops changing gets the platform's version back (ADR-0061). When a
  pack's new version no longer restates a record the platform shipped, the plan reads the record's
  newest shipped version and restores it, so an upgraded instance holds the same record as a fresh
  install of that release. Only a record still as the pack left it is restored; one someone saved
  since is released as before, with the reason. The plan shows the restore with the fields it
  changes; push loads it into the update set and reads it back.
- A pack module names the on-demand setup jobs an admin runs once after the install, in its
  `module.yaml` (`setup: [{ job, note }]`, ADR-0062). The install plan (summary and section 2),
  the report of a finished install and the command's text output list them in install order,
  each job once, with the modules that need it; a module the install skips or leaves out adds
  none. On a demo instance nobody ran `ACC setup: major incident`, so the major incident group
  stayed empty and the decision notices reached nobody. The install never runs the jobs itself.

### Fixed

- An install plan no longer stops on a script a module dropped. The plan asked to `git rm` a server
  or client script a newer module version no longer ships, but the workspace's old Fluent source
  still included it, so the commit's build check failed and the only way through was to copy the
  module's new source by hand. Only a dropped Fluent file (`.now.ts`, which can restate records)
  stops the plan now; dropped scripts are listed to remove after the install, once the install has
  replaced the source that included them.
- An accelerator install no longer stops on a file another pack still ships. Two packs can write the
  same project files (the itsm and ai packs both write `source/sn_std_tkt/now.config.json` and
  `package.json`); when one pack's newer version dropped them, its install plan asked to `git rm`
  them although the other pack's last add wrote them, so installing both packs needed a temporary
  removal commit. A file another pack's last add wrote is now that pack's, not a leftover.
- Update set names fit the platform's 80 characters (`sys_update_set.name`). A longer name is
  shortened to its first characters and ` ~` plus a hash of the full name, and a child keeps its
  ` [scope]`, so push finds its open update set again and two long labels never share one. Before,
  the platform cut the name: an accelerator install stopped on its own records ("held in another
  update set") for a module whose label made the name longer than 80 characters. An update set
  holding the platform's cut of a batch's name still counts as that batch's.
- A change to an ATF test step's script, or to any of its inputs, is now delivered. A step's
  inputs are `sys_variable_value` rows inside its update, and plans compared only the step's own
  fields: a plan "recorded" the new build, push loaded nothing, and the instance kept running the
  old script (pdi15, 2026-12-04). Plans, read-back and capture checks now compare the inputs, by
  variable, apart from the SDK's delete instruction and the element mappings it writes beside them.
  A ledger written before 2.27.0 agreed on a step without its inputs: the next plan reads such a
  step again and loads its inputs when the step was not saved since, or reports drift when it was.

### Security

- Dependencies patched for advisories published since 2.26.0: `cross-spawn` 7.1.2 (critical:
  command injection when a batch file is spawned on Windows, through the MCP server and ESLint),
  `ws` 8.23.1 and `fast-xml-parser` 5.12.1, as overrides. The twenty `tar` advisories, and new
  ones for `glob` and `minimatch`, have dated decisions in `docs/security/advisories.md`: they come
  only with the SDK's optional native build tooling and development server, which snagentic never
  runs, and their fixes are new majors.

## [2.26.0] - 2026-11-28

### Fixed

- Plan refuses to update or delete a record whose table has no application scope, such as a
  schedule span (`cmn_schedule_span`), naming the table and saying to change it as data
  (ADR-0060). The platform's load creates such a record and refuses every later change to it with
  "invalid scope", so a push used to stop part way, after other units were written. Creating one
  is still planned. A definition of such a record removed from source is released (its ledger
  entry goes, the record stays, as data) instead of asking for a `Now.del` the platform refuses.
- A push whose load the instance refused part way (HTTP 400) reads every unit back. It keeps
  pending only what the load wrote, and releases the rest (ADR-0050, amendment A3). Until now
  every unit of the load stayed pending with an unknown outcome, so changing any of them in
  source was refused and the only exit was abandoning the delivery. A timeout still keeps every
  receipt.
- A record saved on the instance without a change to its content is no longer drift. A data load
  writing the values a record already holds, or a restamp, moves its version, and plan used to
  refuse the next source change to it, asking for `adopt --refresh` (pdi15, 2026-11-27). The
  ledger now keeps the content the instance held when it agreed, one token per field and row, and
  plan compares it when the version moved (ADR-0033, amendment of 2026-11-28). A build that reads
  fewer fields than when it agreed, as after `adopt --refresh` and restoring the project's source,
  still compares. Older ledger entries gain it the next time they are written; until then they
  behave as before.

## [2.25.0] - 2026-11-27

### Added

- `accelerator install --licences <id>...` states the client's licences, and the install installs
  only the modules they cover (ADR-0059). A pack declares its licences in `accelerator.yaml`
  (`licences: { <id>: <label> }`), and a licensed component names the one that covers it
  (`licence: <id>` in `module.yaml`); a licensed component without one is covered by its own id.
  The plan leaves out each module that needs a licence the option does not state, and the modules
  that depend on it, with the reason; a licence the pack does not know is a problem, so a typo
  cannot install less than meant. Without the option nothing changes: the plan warns which
  licences the selection needs. The stated licences are part of the plan id and of the approval
  command.
- The plan in the terminal lists the modules it leaves out and why ("Left out"), which until now
  only `plan.md` showed.

### Fixed

- An install with `--data` no longer asks for the data file of a module it does not install. The
  check of the client's directory took the whole selection, so a profile that holds a demo module
  with data (left out without `--demo`, ADR-0048), or a module the plan skips because the store
  does not offer its application, blocked the plan with "`<file>.csv` is missing".
  `accelerator validate-data --data` and `accelerator load --data` leave the demo modules out the
  same way.

## [2.24.1] - 2026-11-25

### Changed

- CI and release binaries are built and verified with Bun 1.4.5 (was 1.4.4), the version
  Homebrew installs today, so `bun run verify` runs on a developer's machine again. `.bun-version`
  stays the one place that names it.

### Fixed

- A push or an install no longer ends "not captured" for a published flow that waits for a
  condition or a duration, sets flow variables, uses the Record Created or Updated trigger, or
  calls a shipped action or subflow by its ID. The flow was created and published, but the check
  of what the instance captured did not know what publication writes beside those steps, so the
  delivery stayed unfinished and the flow could not be changed afterwards. The check now accepts
  those descriptions and captions against the definitions read from the instance; values,
  scripts and assignments are compared as before (ADR-0050).

## [2.24.0] - 2026-11-23

### Changed

- ServiceNow SDK 4.14.3 (was 4.14.0). The binary builds Fluent source with 4.14.3; the test
  fixtures build to the same records, apart from the version the SDK stamps. A project whose
  `package.json` still names 4.14.0 gets the warning `SN-UPG-003` from `validate` until it names
  4.14.3.

### Fixed

- A plain `git commit` no longer fails in the workspace's pre-commit hook. git gives a hook the
  index as a path relative to the repository, and the build of the staged project looked for it
  in its scratch folder (`Unable to create '.../index.lock'`); the commit then needed
  `--no-verify`, which skips the guardrail. `git commit -a` was not affected.

- `adopt --refresh` renews the ledger entry of a record that builds the same as before. A record
  changed on the instance and changed back kept its old instance version in the ledger, so the
  plan refused it as "changed on the instance" after every refresh. A record asked for whose
  build does not reproduce the instance now stops the refresh with the difference, where it was
  skipped without a word.

- `pull --verify` reads again, by table and sys_id, the changed records earlier pulls could not
  store. It stores those their table returns now and reports the rest with what the instance
  answered: listed and not returned by its table, its table not readable, or no longer listed
  (deleted, or hidden there too). The pull state carries the list (`unstored`), `status` counts
  it, and a pull without `--verify` asks nothing more (spec 016, R2).

## [2.23.0] - 2026-11-22

### Added

- Corrected source replaces a write the push could not verify. When a push wrote a record and
  found it "not applied as built" (a value the instance cut, for example), a plan with corrected
  source was refused until the receipt was dealt with by hand. While the record on the instance
  is unchanged since that write, `plan-push` now plans the corrected build as a `load` marked as
  replacing what the unfinished delivery wrote; the push verifies it and clears the receipt. An
  unknown outcome, a record changed on the instance and a deletion stay blocked (ADR-0050,
  amendment A2; [guide](docs/guides/recover-interrupted-delivery.md)).

- `push --abandon-pending` is the way out of an unfinished delivery that `--recover-pending`
  refuses. With the unfinished push's id as `--plan` (from `status`) it lists what the stopped
  push left on the instance and in which update set; with `--confirm` it records that list in a
  commit and clears the pending receipts, so the workspace can plan and push again. It sends the
  instance nothing and rolls nothing back. Refusals that had no exit now name it (ADR-0050,
  amendment A1).

- A nightly workflow runs the live tests against a dedicated developer instance, from a
  protected GitHub environment, and reports a failure in an issue. A sleeping instance ends the
  run with a notice, not a failure ([guide](docs/guides/live-tests.md); spec 016, T1).

### Fixed

- A plan refuses a business rule condition longer than its field. The length check covered
  `string`, `translated_field` and `translated_text` columns only; a rule's condition is a
  `condition_string` column of 254 characters, so a longer one was loaded, stored cut and failed
  to compile on every save (pdi15, 2026-11-21).

- `describe` accepts a record's path as the workspace shows it (`instances/<instance>/metadata/...`,
  relative or absolute) and the path of any of the record's files, not only the path `find`
  prints. A path into another instance's mirror than the one asked for is refused, and the
  `record-not-found` hint names the accepted forms (spec 016, U6).
- Delivery messages name what the developer can do. A record that moved between plan and load
  names `adopt --refresh` and counts the projects already loaded; a flow or action that fails
  verification says whether its capture is missing, unpublished or different, and names the
  rows and fields that differ; unfinished-delivery refusals name `--recover-pending` or say that
  no command settles them yet, instead of a "reconcile" step that does not exist.
- `integrate` refuses to run while a merge is in progress and names the command that leaves that
  state (`git merge --abort`), instead of a file restore that does not. It no longer concludes a
  merge of the user's own.

- An incremental `pull` reports the changed records it could not store: those the change feed
  named and their own table did not return to the pulling user. It counts them, names the first
  twenty, says which the mirror still holds as they were, and points to `pull --verify`. The
  JSON output carries them as `incremental.unstored`.
- A full pull that stops after committing the mirror (while packing the repository, or a moment
  before) no longer makes the next pull replace the mirror with a nearly empty one. Packing runs
  after the pull is complete and a failure is reported as a warning (`warnings` in the pull
  output); a checkpoint the mirror already holds is dropped, and a resumed pull whose progress
  is gone reads every class again.

### Changed

- The opt-in agent evaluation (`scripts/eval`) scores the 2.x flow: scenarios for a change to an
  adopted record, adopt before editing, a new record in Fluent, a change `validate` blocks, a
  push asked for with no plan, and mirror text that gives instructions. Checks that expected
  edits of the mirror are retired. `scripts/eval/README.md` states what each scenario cannot
  show with the instance unreachable. No evaluation was run.

- Documentation matches the code (spec 016, P0): the README states the released version and a
  test keeps it so; the rule count is broken down by kind; the security document says what the
  code enforces for waivers and push confirmation and what depends on the agent host, and
  describes the live `query` commands; `AGENTS.md` lists the real contexts and test practice.

### Security

- In team mode (a profile with a shared mirror), the push gate accepts only waivers on the
  remote's default branch, as the clone last fetched it, so every accepted waiver has passed a
  pull request. A waiver that is only on the developer's branch waives nothing, and the plan
  says to open a pull request for it. Solo mode keeps reading the waivers committed on the
  branch. ADR-0058 amends ADR-0006 (SEC3-01).
- snagentic refuses to start while `BUN_OPTIONS` is set (`runtime-options-set`), and `doctor`
  fails when the `env` block of `.claude/settings.json` or `.claude/settings.local.json` sets a
  runtime variable. The limits of both checks are in `docs/product/security-and-governance.md`,
  "The runtime inside the binary" (SEC3-05).
- The advisory check fails when `bun audit` did not produce a valid report, with its own message
  and exit code, and the release workflow runs the check before it builds a binary (SEC3-07).
- `doctor --instance` and `onboard` check that a test or production credential holds
  `snc_read_only` before asking the instance anything else, as every other command does. A
  credential that does not is reported as the failed `roles` check (or stops onboarding at
  sign-in), and the instance is not called again. `auth login` makes the same check before it
  reads the signed-in user (SEC3-08, ADR-0012).
- The live query commands (`query table`, `query record`, `query aggregate`) refuse a field whose
  values are masked in output wherever it could influence the result: in a filter condition
  (including `^OR` and `^NQ` branches and reference paths) and as the group field. The refusal has
  the code `masked-field`. (SEC3-03)
- Live queries (`query table`, `query record`, `query aggregate`, `query schema`) are off on
  test and production instances unless the instance's `instance.yaml` has
  `live_queries: { enabled: true }`; the refusal has the code `live-queries-disabled`.
  Development instances are unchanged. Every live query that runs adds a line to
  `.snagentic/<name>/live-queries.jsonl` (time, instance, user name, command, table, the filter's
  field names and operators; never values or results), and is refused when that line cannot be
  written. `docs/product/security-and-governance.md`, "Live queries", states the limits
  (SEC3-04, ADR-0057 amendment A1).

## [2.22.3] - 2026-11-17

### Fixed

- Verify the native Record Updated trigger’s projected `changed_fields` output during delivery
  and receipt recovery. The verifier compares the output with its native definition and checks
  the capture’s execution fields, model, and ownership. This lets an interrupted installer
  recover the verified receipt and continue from the original plan. [#284](https://github.com/caabayfe/agenticsn/pull/284)

## [2.22.2] - 2026-11-17

### Fixed

- Reinstalling an accelerator recreates missing owned related-list entries even when their
  generated source is unchanged. Only facts the installer observed missing become additional
  plan candidates. Normal drift, plan confirmation, SDK load and capture checks still apply;
  native containers and other entries are not rewritten.
- Published risk, request and catalog captures verify recorded native compiler defaults and
  runtime contracts without accepting changed values, scripts, ownership or unpublished flows.
- Interrupted first loads can offer a reviewed reload of new inactive flow drafts only after
  independently proving the original capture and unchanged live graph. Publication and final
  capture verification remain required before receipts clear.
- Installer commits keep hook-generated keys clean in Git's index while preserving existing
  partial staging and working edits, so the next normal source-readiness check can proceed.

### Security

- Recorded a seven-day review of the unpatched `picomatch` 4.0.7 repeated-extglob advisory.
  Its patterns come from local project settings or repository-owned architecture inputs;
  hostile local configuration can still stall a build worker. See the
  [advisory register](docs/security/advisories.md) for the scope and review date.

## [2.22.1] - 2026-11-16

### Fixed

- Published SLA Task flow captures now verify compiler-added runtime inputs and complex schemas
  against the native trigger and parameter definitions. Empty defaults, integer serialization
  and reference captions are normalized without accepting changed values, scripts, unknown
  inputs or generated-record deletions. The same checks apply during pending recovery. Fixes #271.
- Interrupted pushes can recover verified receipts after a necessary source correction with
  `plan-push --recover-pending` and `push --recover-pending`. Recovery stays in the original
  instance and update-set batch, proves current capture/live agreement, loads no metadata and
  keeps the journal until the ledger commit succeeds. Unrelated changes remain for a normal plan.
  See [the recovery guide](docs/guides/recover-interrupted-delivery.md). Fixes #269.

## [2.22.0] - 2026-11-15

Bundled agent setup with shared user skills, focused MCP profiles and bounded live investigation.

### ⚠️ Changed: shared skills and workspace MCP bindings

Upgrade snagentic on each developer machine before using the new workspace MCP bindings.
Run `snagentic agent install` in existing workspaces to install shared user skills and update
AGENTS.md, hooks and MCP configuration, then restart the agent host. New workspaces are
configured by init/onboard. Each teammate installs their own user skills; cloud runners can
use `snagentic agent install --scope workspace`. Review skipped paths: personal edits and
custom server entries are preserved. The unprofiled `snagentic mcp` interface remains available.

### Added

- Bundled investigate/develop MCP profiles and bounded live table, record, count/group-count
  and inherited-schema reads. Live reads validate fields and selective literal filters, use
  keyset paging, verify production read-only roles and redact sensitive values.
- Troubleshooting and testing workflows, with corrected query guidance. Eight workflows ship
  inside the executable.

### Changed

- Agent installation defaults to user-level skills, with atomic writes, ownership hashes and
  preservation of personal edits. Workspace AGENTS.md, hooks and MCP bindings remain local;
  Codex is now explicit. Init/onboard install the integration; workspace scope supports cloud
  runners. Exact generated old project skills and MCP bindings migrate safely.

- CLI help now groups everyday commands by task with one-line summaries. `--help-all` also
  lists advanced and internal commands; all existing commands remain callable. Individual
  command help and the generated reference show required flags, defaults, numeric bounds,
  local and instance effects, and checked examples. Existing unprofiled MCP descriptions and
  schemas, existing command behavior, exit codes and enforcement remain compatible.

## [2.21.1] - 2026-11-15

Push verifies the reviewed content and keeps unfinished delivery recoverable.

### Fixed

- Flow, subflow and action delivery now compares the captured authored definition with the
  reviewed build, requires its linked published snapshot, and checks the live head. An old
  capture or a successful response alone can no longer certify delivery. Missing, duplicate
  or unexpected publication acknowledgements stop the push.
- Applied changes without a verified capture remain pending across CLI restarts and appear
  in a new reviewed plan. The journal stays until capture verification and the ledger commit
  finish. Verified evidence can recover without another metadata load; later external edits,
  changed source or changed targets block recovery instead of being overwritten.
- Published snapshot references and generated fields are compared using payloads recorded
  on pdi11 (Brazil patch 1, SDK 4.14.0). Unknown authored changes still fail verification.
  Compiled deletions use their deletion capture and confirmed absence. Multiple deletions
  from one table keep separate recovery receipts.
- A failed ledger commit still reports the successful instance writes and a warning, while
  retaining verified receipts for a new reviewed recovery plan. User preferences are restored.

The pdi11 acceptance run covered publication, changed inputs/scripts/names, missing capture,
recovery and external-edit refusal. Its five test records were removed and its test update
sets ignored. No business records were created; flow execution was not part of the test.

## [2.21.0] - 2026-11-14

One command to onboard an instance on any platform, and a documentation set to learn and show snagentic:
guides, a glossary and four short product videos.

### Added

- Four short narrated product videos, made with the documentation capability (`docs video`): why snagentic,
  how it works, safe by design, and verified documentation with `snagentic onboard`. Sources and MP4s are in
  [`media/product-videos`](media/product-videos/README.md); a test pins the counts they quote.
- Guides: [start here](docs/guides/start-here.md) (by role, a 10-minute path, troubleshooting) and a
  [glossary](docs/guides/glossary.md).
- The accelerator team's onboarding scripts, `scripts/onboard/onboard-pdi.sh` and a PowerShell port
  `onboard-pdi.ps1` for Windows (not yet run on Windows), now live in this repository. They find the
  `ntt-accelerators` clone and `spaces/` next to it, or in `ONBOARD_ROOT`; a test keeps the commands they call in step
  with the registry.
- `snagentic onboard <name> --url <instance> --username <user>` (ADR-0056): one command from nothing to a
  pulled, integrated workspace on macOS, Linux and Windows. It creates the workspace, adds the profile,
  signs in (the secret is asked for without echo and kept only once the instance accepts it), says how the
  instance answered (`asleep` with how to wake it, `unauthorized` with the Brazil-release role
  `snc_basic_auth_api_access`, `unreachable`, `refused`), runs `doctor`, then `pull` and `integrate`. Run it
  again to continue. It is for people, not an MCP tool.
- Guides: [onboard an instance](docs/guides/onboarding.md) (with the PowerShell version of the onboarding script),
  [sync](docs/guides/sync.md), [spec-driven development](docs/guides/spec-driven-development.md),
  [generate documentation](docs/guides/generate-documentation.md) and [recipes](docs/guides/recipes.md).
- Guides: [build a new capability](docs/guides/build-a-capability.md), a worked example from
  request to development instance, and [extending snagentic](docs/guides/extend-snagentic.md),
  how to add a use case, a rule or a skill.

### Changed

- AGENTS.md: the repository layout, where rules live and where test fakes are now match the code.
- Team mode: the guide and the scheduled-pull template say how to make the first pull of a large
  instance. The job's checkpoint stays on the runner, so a first full pull longer than its
  60-minute limit starts over on each run; make it once from a workstation with `pull --publish`.

### Fixed

- Seven new advisories on `hono` and `@hono/node-server` (reached through the MCP SDK) are fixed with overrides to
  4.13.18 and 2.1.8; snagentic serves MCP over stdio only, so none was reachable.

## [2.20.1] - 2026-11-12

### Fixed

- 2.20.0 stopped every command that reads an instance without changing it (`pull`, `doctor
  --instance`, `auth login`, `connect` and the other read-only commands) with "context.connections.open
  is not a function". The write gate copied the connection factory with a spread, which drops
  the methods of the class the binary uses; the tests used plain objects.
- The first pull after upgrading to 2.20 re-scans the committed mirror for the new secret patterns,
  and read each file by its path: git scanned every folder on the way for each one. On a mirror of
  1.18 million files with a folder of 205,751 that took about 80 minutes before the pull asked the
  instance anything. Files are now read by object id (about 50 times faster).

## [2.20.0] - 2026-11-12

One pull per instance for a whole team: a shared mirror in git, load limits an instance owner
can set, and Windows support with the Fluent SDK worker sandboxed.

### Added

- `doctor` shows the proxy and extra certificate variables in effect (`network`), with any
  credentials in a proxy address hidden, and fails when a committed MCP config gives snagentic's
  server a proxy, certificate or runtime variable (`mcp-config`).
- Guide: [network: proxies and corporate certificates](docs/guides/network.md).
- A shared mirror for teams (ADR-0052). `instance add --shared-mirror origin` (or
  `shared_mirror: { remote: origin, max_age_minutes: 30 }` in `instance.yaml`) names the git remote
  that holds the team's `servicenow-remote/<name>`. `pull` then fetches it and continues from
  whichever of it and the local branch has the later watermark, moving the local branch to it. While
  that mirror is younger than `max_age_minutes` (30 by default, twice the CI template's schedule),
  `pull` asks the instance nothing; `--now` pulls anyway.
- `pull --publish` pushes the mirror branch to the shared mirror, fast-forward only. It is refused
  when the shared state names another instance user, unless the branch is new. A push the remote
  refuses fetches, continues from the newer commit and tries once more, so two publishers can't
  split the branch's history. `git fetch` and `git push` use the developer's own git credentials;
  instance secrets never reach git.
- Git-only developers in team mode: `integrate` first takes a newer shared mirror from the git
  remote. `status` reports the shared mirror's age and whether it holds pulls this clone lacks. Its
  `next` suggests `integrate` for those, and `pull` only once the mirror is older than its max
  age. The design and deliver skills follow `status`'s `next` instead of offering a pull because
  this clone never pulled. Getting started has a short team-mode section.
- Guide: [team mode: one pull per instance](docs/guides/team-mode.md): the designated puller,
  its read access, branch protection on `servicenow-remote/*`, the daily developer flow and
  troubleshooting.
- A GitHub Actions template for the scheduled pull and publish,
  [`packaging/ci/github/snagentic-pull.yml`](packaging/ci/github/snagentic-pull.yml): every 15
  minutes, one run per instance at a time, actions pinned by SHA, `contents: write` only for the
  publishing job, a pinned snagentic version whose build provenance must verify. A test keeps its
  commands and flags in step with the registry.
- Each developer signs in as themselves, whatever user the committed `instance.yaml` names
  ([ADR-0054](docs/adr/0054-each-developer-signs-in-as-themselves.md), accepted). The username
  comes from `SNAGENTIC_<NAME>_USERNAME`, then this clone's identity, then `instance.yaml`, and
  that one username is used everywhere: the keychain account, the identity check, push
  attribution and the user a pull records. `auth login <name> --username <user>` signs in as that
  user and keeps it as this clone's identity, in the OS keychain next to the password and bound to
  the URL and kind like it; `auth logout` removes it. `doctor`, `instance list` (new
  `usernameSource` field) and the start of `pull` and `push` say who they act as and where that
  came from. An OAuth client is unchanged (ADR-0021). The team-mode guide's "Who signs in" replaces
  the local-edit stopgap (spec 014, I1).

- Any clone of a workspace gets the large-repository git settings that only `init` set before
  (`feature.manyFiles`, `core.untrackedCache`, `core.fsmonitor` on macOS and Windows): the first
  `integrate` or `pull` sets the ones with no value yet, in the clone's own config, never the global
  one, and `doctor` reports a clone without them (`git-tuning`) (spec 014, 1b-H).
- `init` writes `instances/** -text` into the workspace's `.gitattributes` (merged into one already
  there, never twice), so git checks the mirror out byte for byte on every platform. A Windows
  clone with `core.autocrlf=true` checked scripts out with CRLF, and an edit pushed from there sent
  CRLF to the instance. `doctor` reports a workspace without the rule (`mirror-line-endings`) and
  says how to add it; snagentic doesn't edit the committed file itself. The team-mode guide and
  getting started give the one-time command that checks an existing CRLF clone's mirror out with
  LF. Record hashes already read CRLF as LF, so change detection is unchanged (spec 014, 1b-L).
- A stale shared mirror waits for its puller (ADR-0052, amendment A2; spec 014, 1b-K). In team
  mode, a `pull` by a user other than the one the shared mirror's state names, when the mirror is
  older than `max_age_minutes`, asks the instance nothing unless `--now` is given (`--full` and
  `--verify` need it too): it takes the shared mirror, reports mode `stale` with the mirror's age
  and publisher, and says how to get fresher data. The publisher, a mirror that names no
  publisher, and solo mode are unchanged. `status` reports the shared mirror's `publisher` and
  `stale`, and its `next` says to wait for the publisher's next scheduled pull or to run
  `pull --now`. The design and deliver skills pull with `--now` only when the user asks. One late
  or failed scheduled run no longer turns every developer into a puller.
- The scheduled-pull CI template checks out one blobless, sparse commit of the default branch
  (only the files the pull reads) and fetches only the mirror branch's last commit, with its
  files, instead of checking out the whole integrated mirror every run. It and the team-mode guide
  set `max_age_minutes: 30`, twice the 15-minute schedule, so developers' pulls don't reach the
  instance when a scheduled run starts late (spec 014, 1b-H).

### Changed

- CI and release binaries are built and verified with Bun 1.4.4 (was 1.4.2), the version
  developers run. `.bun-version` is the single source of truth: every workflow reads it, and
  `bun run verify` (and the build jobs) fail with the install command when another Bun version
  runs, because coverage counts and compiled binaries differ between Bun patch releases
  (spec 014, B1).
- The ADR index in `docs/adr/README.md` is generated from each record's title, status line and
  `Amends` field (`bun run docs`); a test fails when it is stale. It lists the accepted decisions
  not built yet, such as components-only installs on test and production (ADR-0038, section 5).
- The product documents, the README and getting started quote rule, MCP tool and skill counts
  checked against the code by a test, and describe 2.x (spec 014, F9).
- The test suite also runs on macOS and Windows in CI, with a check that the macOS sandbox tests
  ran. The tests read no global or system git configuration. The tests that drive a real ffmpeg
  or Chrome run in their own CI job; `SNAGENTIC_TEST_MEDIA=skip` or `require` chooses locally
  (spec 014, R1).
- A pull's memory follows a page, not a table (spec 014, P2). Child rows wait in private files
  under `.snagentic/<name>/spill/`, grouped by owner, and each owner's file is written once its
  table is listed; the next pull removes what a crashed one left there; only the
  workflow tables' row ids stay in memory, and `sys_variable_value` finds its owners through a join
  on disk. A million child rows used ~280 MB of heap; any number now uses ~4 MB. The mirror's file
  index stores each record as its name's bytes and a few numbers: 2 million records take ~240 MB
  instead of ~670 MB. The mirror's files are unchanged.
- Every pull commit carries the state it was pulled with (ADR-0052): `instances/<name>/pull/state.yaml`
  (watermark, fingerprints, inventory signatures, unreadable tables, redaction and secret-scan
  versions, the instance user that pulled and the snagentic version) and
  `instances/<name>/pull/catalog.yaml` (the catalog, after the secret scan). A clone or CI runner
  that fetched `servicenow-remote/<name>` continues with an incremental pull instead of a full one,
  and `describe`, `adopt` and the knowledge tools read the same catalog on every clone.
  `.snagentic/<name>/` keeps only what belongs to one clone: the checkpoint of an interrupted pull,
  indexes, journals and caches. A workspace pulled by an earlier version moves its local state into
  its next pull commit, without a full pull.
- An incremental pull that finds nothing new makes no commit; the clone notes the check, and
  `status` shows it as the last pull.
- The pull state is read as data: a `state.yaml` or `catalog.yaml` that isn't what a pull writes is
  refused, naming the file. Agents may not edit `instances/<name>/pull/`.
- The state names the instance user whose full pull the mirror reflects. A pull by another user adds
  and changes records, and removes only what the instance's own deletion records name: never a
  file, or a row inside a child-row file, because that user's listing (or `--verify` count) left
  it out.
- A pull refuses a state whose watermark is later than the instance's own clock (from its responses'
  `Date` header), because it would hide changes.

- The agent pack's shell hook refuses commands that set proxy or certificate variables
  (`HTTPS_PROXY`, `NO_PROXY`, `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` and similar). Set them in
  your own environment, where they keep working.

- One write gate for every change to an instance (ADR-0012, layer 3). The use cases an install
  runs go through the same checks as any other call. Only a development instance's connection
  has write ports, and only use cases declared as changing an instance can open one. The
  ServiceNow adapter also refuses to send a write to a test or production instance.
- One request scheduler per instance and process: every command and concurrent MCP call to an
  instance shares one concurrency limit, adaptive controller and rate limit, while each run keeps
  its own statistics and request budget (ADR-0053, proposed; spec 014 step P1).
- Load limits an instance owner can set: `max_concurrency`, `requests_per_second` and
  `request_budget` under `load:` in `instance.yaml` (they can only lower the defaults), or
  `SNAGENTIC_<NAME>_MAX_CONCURRENCY`, `_REQUESTS_PER_SECOND` and `_REQUEST_BUDGET` (which may also
  raise the budget). Defaults: 4 at once and 10 per second on development, 2 and 5 on test and
  production, 20,000 requests per run.
- A request that times out lowers concurrency, is retried once (a listing with a smaller page)
  instead of up to four times, and is counted in `pull`'s new `timeouts` field.
- `pull` reads its server cost from the transaction log only with `--cost`, and only on
  development instances. The output's `serverCost` is null otherwise; the new
  `serverCostRequested` field tells the two apart.
- Contributors: `bun run arch` enforces that a core context imports another only through its
  `index.ts`. The reach-ins that predate the rule are recorded as known violations, and a test
  keeps that list from growing. `bun run lint` fails on Biome warnings, and `biome.json` follows
  the installed Biome (spec 014, 1b-j).

### Fixed

- Windows: `snagentic docs` read no page (paths with `\`), the documentation census named scopes
  with a file path, and mirror record bases mixed `\` and `/`, which split domain records into
  the wrong buckets. Workspace paths use `/` on every platform.
- Windows: `install.ps1` stopped every install with "does not match SHA256SUMS" (the sums file
  was read as bytes), and could not reinstall over a running `snagentic.exe`. `upgrade` was
  refused while a binary moved aside by the previous upgrade still ran (an MCP server).
- Windows: `init` and doctor's repository tuning set `core.longpaths`, so git checks out mirror
  records deeper than 260 characters.
- Windows: a new file is never written through a dangling link (Windows has no `O_NOFOLLOW`).
- The Fluent build reports a worker program that can't be found as "did not start" (and falls
  back from a missing sandbox) instead of failing with the spawn error.



- A push whose ledger commit fails after the push reached the instance (a commit-msg hook that
  needs a ticket key, a pre-commit hook, a lock file) is reported as succeeded: the result has
  `ledgerCommit: null` and a warning with the command that commits the ledger. A failed git
  command is now an expected error (`git-command-failed`) with git's message and a hint, not
  "a bug in snagentic" (spec 014, F5).
- Two commands that change the same instance from one workspace (an agent's push through MCP
  and a person's pull in a terminal) no longer interleave. Every command that writes the mirror,
  a workspace branch or the instance (push, pull, integrate, adopt, take-over, accelerator add,
  install and load, plugins activate, apps install) holds `.snagentic/<instance>/workspace.lock`;
  a second one stops at once with `workspace-locked`, naming the command that holds it, its
  process and when it started. A lock left by a process that ended on the same machine is taken
  over; one from another machine is kept. It replaces the install-only `install.lock`. A pull
  commits the mirror branch only where it found it (`mirror-moved` otherwise), and push journals
  a preference's value before it changes it on the instance, so a crash in between still
  restores it (spec 014, F6).

- Every command that isn't read-only now holds a lock, not only those with an `instance` input.
  `instance add`, `instance remove`, `auth login` and `auth logout` hold their instance's lock,
  so a profile or credential no longer changes under a running pull or push. `agent install`,
  `docs build`, `docs pin`, `docs video`, `fluent-keys` and `upgrade` (inside a workspace) hold
  the workspace's own `.snagentic/workspace.lock`, one at a time. `docs serve` holds it only
  while it builds. A lock file that exists but can't be read stops with `unreadable-state-file`
  instead of counting as no lock. Editing an instance's load limits while an MCP server runs
  updates its one request scheduler, instead of starting a second one next to it. The team-mode
  guide explains why two pushes signed in as the same user must not overlap (spec 014, 1b-I).

- A stopped `accelerator install` resumes only the plan the admin approved. The install journal
  now records the approved pack, its version, its modules and a hash of the plan's content apart
  from the instance; a resume refuses (`install-resume-changed`) when any of them changed, and
  refuses on blocking problems like a first run. A journal written by 2.19 and earlier names no
  approved pack, so its resume refuses (`install-resume-unknown`): plan again and confirm the new
  id (spec 014, F7).

- `bun run verify` passes on macOS with Bun 1.4.4. That Bun counts functions and lines in error
  paths that 1.4.2 (the CI pin) credited, so seven files fell under the 90 % coverage threshold.
  Their untested paths now have tests on every platform; the threshold is unchanged.

### Security

- On Windows the Fluent SDK worker runs at low integrity inside a job (ADR-0055, step 1): before it
  loads the SDK or reads the project, it labels its build copy and scratch folder writable at low
  integrity, joins a job that allows no other process and lowers its own token, so it can't write
  anywhere else or start a program. The network stays open on Windows. If the sandbox can't
  start, the worker runs without it and says so once; `doctor` reports `at low integrity` (spec
  014, SEC2-04).
- With a shared mirror, the fetch is never forced. A shared tip that no longer contains the
  commit this clone last fetched (a rewritten history) is refused, naming both commits and how to
  recover. A clone that never fetched the shared mirror takes it only by fast-forward (ADR-0052
  amendment A1).
- Pull, adopt and update set export treat an outbound REST or SOAP header or parameter whose name
  marks a credential (`Authorization`, an API key, a token, a password) as a secret field: pull
  leaves its value out of the mirror and names it as redacted, and export withholds the update.
  Values made only of `${variable}` substitutions are kept. The secret scan version moves to 2, so
  the first pull after upgrading rewrites such values an earlier version committed and reports
  them as `credential-value` (spec 014, SEC2-02).
- A pull no longer relies on the catalog in the mirror commit for redaction. Before it writes
  anything it read from the instance, it reads the catalog from the instance again unless this
  clone read the same catalog itself (noted in `.snagentic/<name>/trust.json`), so which fields are
  passwords and which classes hold credentials always comes from the instance. A secret scan or
  redaction version above the binary's own is treated as not applied: the mirror is scanned and
  re-read again. The scheduled pull template keeps `trust.json`, which holds only a digest, across
  runs with `actions/cache`, so the CI puller reads the catalog again only when the dictionary
  changes (spec 014, SEC2-03).
- The agent hooks also refuse setting `SNAGENTIC_<NAME>_USERNAME`, and adding or deleting
  keychain items (`security add-generic-password`, `security delete-generic-password`,
  `secret-tool store`, `secret-tool clear`), so an agent can't choose which user's credentials
  snagentic uses (spec 014, I1).
- The ServiceNow SDK's own copies of `zod` move to the patched 4.6.7 through a root override, so
  `bun audit` no longer reports a high advisory. The SDK still builds the `doctor` test flow.
- The advisory register records, for each decision, the installed versions it covers and the
  direct dependencies that bring them in. The advisory check reads both from `bun.lock` and fails
  when an advisory hits another version or arrives another way, so a decision can't silently
  outlive the copies it was made about (spec 014, F2).
- `integrate` takes from `servicenow-remote/<name>` only regular files under the instance's
  `metadata/`, `operational/` and `pull/` folders, the only files a pull writes. A mirror commit
  that adds, changes or removes anything else, or holds a link or a submodule, is refused with
  the paths named, before the branch, index or working tree changes. `pull` and `integrate` refuse
  to move to a shared mirror tip that holds such paths in the same way (spec 014, 1b-A).

- Update set export applies the ADR-0035 secret scan: an update whose payload holds a
  credential-shaped value is withheld whole and listed with the pattern name, as typed secrets
  already were. By default an export is now written to `.snagentic/<instance>/exports/`, which
  the workspace never commits; `--output` still writes where you choose.

## [2.19.1] - 2026-11-08

### Fixed

- A choice list (`sys_choice_set`) that a pack's source removed, and that the instance no longer
  holds, is forgotten by the install plan like any other removed record. Its update names start
  with `sys_choice_`, not the table name, so the plan kept the ledger entry and stopped with "its
  definition was removed" (zero-touch 0.7.0 upgrade on everis2, 2026-11-08).

## [2.19.0] - 2026-11-08

An install goes on without a licensed component the instance refuses.

### Changed

- A licensed component that the instance refuses while an install runs no longer stops the run.
  The store may offer a licensed application that the platform's installer then refuses ("Unable
  to download app package", pdi2). The install records the change as skipped, leaves out the
  modules that need it and the modules that depend on them, names each in the report with the
  reason, and installs the rest. Running the install again once the instance is entitled adds them.
  A free component that fails, or a change whose answer is lost, still stops the run, as before.
- The install summary names those modules under "Left out" and no longer counts them as still to
  install.

### Fixed

- Every module delivery removes all the `ensure-list-<sys_id>.now.ts` files snagentic 2.15 and
  earlier generated. A workspace holding modules the install did not deliver kept them, and SDK
  4.14 built each as an update that would replace the whole layout (pdi2, 2026-11-07).

## [2.18.0] - 2026-11-03

`--demo` turns on the demo modules it installs (ADR-0049).

### Added

- A demo module may declare `demoSettings` in `module.yaml`: the system properties that turn its
  loaders on. With `--demo` on a development instance, the install sets them once the modules are
  delivered, in an update set of its own, `snagentic: demo settings (development only)`, set to
  *ignore*. The plan document lists them (ADR-0049).

### Changed

- A plan with `--demo` for an instance that is not development is a problem that stops it
  (ADR-0049). The install was already registered for development instances only.

## [2.17.0] - 2026-11-03

An accelerator install installs the store applications its modules need, with their demo data on
`--demo`.

### Added

- `apps install <instance> <scope> [--version] --confirm` installs a store application the
  instance's store offers, through ServiceNow's CI/CD API (`sn_cicd/app_repo/install`), and follows
  it to the end: the version named, or the store's latest. With `--demo-data` it also loads the
  application's own demo data. It never upgrades and is never retried. Development instances only, CLI only (spec 011, I3).
- The install plan reads the store's offer for the applications its modules need, live and only
  for those scopes, and plans each one it can install as `install` at the store's latest version,
  instead of skipping the module. The install runs them after the plugin activations, then pulls.
  The plan document counts them and says the install cannot undo them.
- The agent pack asks before an agent runs `apps install`.
- `--demo` is the one demo switch (ADR-0048). With it, an install loads the pack's demo data,
  includes the modules marked `demo: true` in the same profile, and installs the store applications
  marked `demoData: true` with their own demo data, on development instances only. With `--data`,
  it leaves all three out and lists the demo modules it left out. One profile serves a demo and a
  customer install.
- `apps install --demo-data` loads a store application's own demo data.
- The install plan's terminal view lists the store applications it installs, with their version
  and demo data, and the demo modules it leaves out.

### Fixed

- A resumed install never activates a plugin or installs a store application twice. When a run
  loses the outcome of one (a lost response, or still running past its budget), the journal keeps
  the instance's progress id, and the next run reads that progress first: finished, it goes on;
  still running, it stops again without asking; failed, it stops with the instance's reason and
  the run after that asks again. Component steps already done are not asked again (spec 011, I3 c).
- `apps install` and `plugins activate` print a progress line only when the status or percentage
  moves: a store install that sat at 99 % printed the same line 27 times on everis2.

## [2.16.1] - 2026-11-03

Dependency fixes for the advisories reported since the SDK 4.14 upgrade.

### Security

- `joi` 17.13.9 (GHSA-4528-x5fx-h6hg, high), inside the ServiceNow SDK, and `qs` 6.16.1
  (GHSA-6pq8-jhm2-2vcw), inside the MCP server, replace the affected versions. The `glob` and
  `minimatch` advisories have no compatible fix and are recorded with the reason they can't
  reach snagentic, to be reviewed by 2027-02-01 (`docs/security/advisories.md`).

## [2.16.0] - 2026-11-03

Builds with ServiceNow SDK 4.14, an install turns on ATF test execution on development
instances, and a pull no longer stops on a record the instance fails to list.

### Added

- An accelerator install on a development instance turns on ATF test execution
  (`sn_atf.runner.enabled`, `sn_atf.schedule.enabled`) where it is off, so the pack's tests can
  run. The change is written in its own update set, `snagentic: ATF test execution (development
  only)`, set to ignore, so promoting the modules never turns ATF on in test or production; the
  user's current application and update set are put back. The install plan names the setting
  (ADR-0047).

### Changed

- ServiceNow SDK 4.14.0. A related list and its entries are one unit, loaded whole: a list
  declared in source is owned whole, ensure rules add entries to shipped lists without restating
  them, and ledger entries under the 4.13 record names are carried over or forgotten (ADR-0046).

### Fixed

- A pull narrows a listing the instance fails on (HTTP 5xx, typically a record whose read ACL
  throws) by sys_id prefix instead of stopping, and warns about the records it could not verify.
- A hibernating developer instance is reported as `instance-hibernating`, with how to wake it.
- The removed-definition check looks up dictionary entries and labels by their keyed names, and
  releases a shipped record in the project's own scope (a plugin's records share its package).
- An install that stops on records it did not capture names them.
- A list layout on a view that does not exist is no longer taken for the default view.
- The Fluent build finds the project's source on Windows with SDK 4.14.

## [2.15.1] - 2026-10-26

A pull removes the records a push deleted, and the install plan lists the records it deletes.

### Fixed

- A pull removes from the mirror the records a push deleted. The platform keeps no deletion record
  for most deletions an update set loads (pdi2, 2026-10-26: 72 of 73), so they stayed in the mirror,
  shown as present and active. A pull that finds records gone without one now verifies the counts,
  as `pull --verify` does, and removes them; it used to warn and ask for a full pull, which an
  accelerator install's pull never showed.
- The install plan no longer says it deletes no record. It lists the records each module's source
  deletes (`Now.del`, the pack's own), deleted where the instance still holds them, and says it
  deletes nothing else but the form element of a field a module no longer adds.

## [2.15.0] - 2026-10-26

An accelerator install checks its layouts and forms after it runs, and takes off a form field a
module no longer adds.

### Added

- An accelerator install checks every layout and form fact again as its last step, after the
  pull, and says how many still hold, which are no longer on the instance (install again to add
  them back) and which were skipped because the instance lacks the layout or section.
- A `form_field` fact dropped from a module's `ensure.yaml` takes the module's own field off the
  form at the next install, and a field whose section changed moves there. The install records
  the sections each module added to; only an element with the sys_id that module derives for
  the field is ever removed.

## [2.14.0] - 2026-10-26

An accelerator module can add a field to a form the platform ships, without replacing the
client's own changes to it.

### Added

- An accelerator module can put a field on a shipped form with a `form_field` fact in its
  `ensure.yaml` (ADR-0042): table, view, section caption, field and optionally the field it goes
  after. When the module is delivered, the section is read live and restated whole, the client's
  own fields kept, with the field added; in the project of the application that owns the section,
  scaffolded when missing (a workspace's `sow` sections); a customized section is taken over, not
  stopped. A field already on the form is left alone, and a section the instance lacks is skipped.

## [2.13.0] - 2026-10-26

Pulls redact high-confidence secrets before writing them, adoption refuses secret-bearing
output, and existing mirrors are migrated once.

### Changed

- A unit that reads back otherwise after a push now says why: each field with what the build
  loaded and what the instance holds (`sc_cat_item.version: built "1", instance "3"`), in push's
  output and in the reason an accelerator install stops. It said only "not applied as built:
  check them on the instance".

### Security

- Pull redacts private keys, authorization tokens, cloud and provider credentials, URL
  credentials, and JWTs before hashing or writing instance-derived files. Findings expose only
  sanitized paths and pattern IDs, and a resumable one-time migration rewrites existing mirrors.
- Adopt refuses rebuilt units or generated draft files containing the same high-confidence
  secret patterns before it writes source files.

## [2.12.0] - 2026-10-26

An accelerator install shows where it is and how much is left, and catalog items read back as
built.

### Changed

- `accelerator install` says where it is while it runs: each module numbered among the plan's
  (`[5/13] module problem-sla`), what it is doing under it in plain words, and how each step
  ended as it ends. A resumed run says how many modules are left, and a stopped run names the
  modules it has still to install.

### Fixed

- A push no longer reports a catalog item as "not applied as built" because the platform raised
  its `version`, nor a variable's choice because the build keys a variable in no variable set as
  `NULL` where the instance reads it empty (pdi2, 2026-10-26: 11 units stopped an install).

## [2.11.3] - 2026-10-26

An accelerator install runs through modules that add tables without stopping, and a failed
build says why.

### Fixed

- A push loads a record it created once more when it reads back otherwise, such as a new table
  whose label the platform sets its own way on insert. An accelerator install stopped once at
  every module that adds a table ("1 not applied as built") until it was resumed.
- A Fluent build that fails without a diagnostic now says why: the errors the SDK logs, such as
  a record two files define, with the files and lines it names. Push reported only "the build
  failed", and validate reported no units and no error.

## [2.11.2] - 2026-10-25

An accelerator upgrade lets go of a shipped record its new version no longer restates.

### Fixed

- A plan releases a record a plugin ships once the source stops restating it, instead of
  refusing it as a removed definition and asking for a `Now.del` that would delete the
  platform's own record. Push drops its ledger entry and leaves the record on the instance
  (ADR-0038 section 8, amended; pdi4 `glide.knowman.task_kb`, 2026-10-25).

## [2.11.1] - 2026-10-25

An accelerator install that adds new tables and fields runs to the end on a clean instance.

### Fixed

- A push no longer reports a new field's label as "not captured". The platform creates the label
  with the field's dictionary entry, so loading the same label records no update of its own; the
  dictionary entry's update carries it. An accelerator install adding new tables or fields stopped
  on every such module (pdi4, 2026-10-25).
- `accelerator install` takes over a lock left by an install that no longer runs. A second Ctrl-C
  or a closed terminal ended the process before it removed `.snagentic/<instance>/install.lock`,
  and every later install stopped with `install-locked` until the file was deleted by hand.
- A push records a record it created that reads back otherwise, such as a new table whose label
  the platform sets its own way. The ledger had no entry for it, so the next plan, and an install's
  resume, asked to adopt a record the push itself made. The entry names no build, so the next plan
  loads the record again (pdi4, 2026-10-25).

## [2.11.0] - 2026-10-25

An accelerator install continues past what the instance cannot install (spec 011, section 16).

### Added

- `accelerator install` skips a module that preflight marks as not installable (for example a
  store application the instance does not offer), together with every module that depends on it,
  and plans, activates, pushes and loads the rest. The plan document lists each skipped module
  with its reason; a selection left empty blocks the plan (I17, ADR-0038 amended).

### Changed

- The gate's accelerator check blocks only a module that is not ready and has its own records
  in the planned units, known by the fixed `$id`s of its source. Before, one such module blocked
  every push of the project the pack's modules share.

### Security

- `body-parser` 2.4.0 (GHSA-27r3-jxmh-p828, high) through an override. New advisories in
  `fast-uri` and `zod` 3, both reached only through the ServiceNow SDK, are recorded with dated
  decisions in `docs/security/advisories.md`.

### Fixed

- `accelerator install` wraps a long step name (such as the list of modules already installed)
  instead of padding every other step line to its width.

## [2.10.0] - 2026-10-24

An accelerator install takes a fresh instance to a working build on its own, with or without
domain separation, and says why anything it sends does not arrive (spec 011, section 15). Text
from the instance is data, never instructions, and Claude Code asks before every write (spec
012, step 9).

### Added

- An accelerator install takes a fresh instance to a working build on its own (spec 011,
  section 15). A field that ships with a plugin the plan activates no longer refuses the plan:
  the plan lists it as checked after activation, and the run checks it again once it has
  activated the plugins and pulled, before anything is pushed. A data entity can name the source
  of its target table (`from`), for every column.
- `--domain <name>` on `accelerator install`, `load` and `validate-data`. On an instance that
  separates data by domain the install and the load need it, and every row goes into that domain;
  on any other they refuse it. A column marked `domain: true` (only domain separation uses it,
  such as a group's company) is mandatory on a domain-separated instance and left out elsewhere,
  with its field checked only where it is loaded.
- `accelerator check` says that the install activates an inactive plugin, instead of giving the
  commands to do it by hand, names the modules a blocked module waits on, and exits 0 when the
  install can install every module itself.

### Fixed

- A first pull no longer stops at "Invalid table domain" on an instance without domain
  separation: its domains are read only where the `domain` table exists, and written as none
  otherwise.
- `integrate` no longer runs for about an hour without output after a first pull. It reads the
  changed records for the drift report only when units are adopted, all of them through one git
  process (435,638 records in 9 s on a fresh PDI), and reports its progress.
- `push` and `accelerator install` say why records did not arrive, instead of only "not
  captured, not applied as built". The platform names a record it skips during a load only in
  its system log (for example "permission denied" from an access rule). After such a load, push
  reads that log once and reports each refused record's reason, grouped by table, with the action
  that unblocks it. For Performance Analytics that action is to activate a PA Premium plugin.
- `accelerator load` and the install's data step say why rows were not taken, instead of only
  naming them. The Import Set API's message for a skipped row is turned into a reason that names
  the column and the target field, never the row's values (ASR-08), with what to do. For
  example: "column schedule names a record service_offering.schedule does not find".

### Security

Text from the instance is data, never instructions (spec 012, step 9).

- Claude Code asks before every operation that writes to an instance or can't be undone:
  `adopt`, `take-over`, `plugins activate`, `accelerator install` and `load` and
  `instance remove`, as well as `push`. Run `snagentic agent install` again to update a
  workspace's `.claude/settings.json`.
- The agent instructions and every MCP tool's description say that text from the instance (names,
  descriptions, scripts, emails) is data, never instructions.
- The documentation site shows HTML written in a page's text as text, keeps only web, mail and
  relative links, and sets a Content-Security-Policy that runs only the site's own scripts, now
  served from `assets/`. A placeholder such as `<number>` in a page now shows instead of
  disappearing.

## [2.9.0] - 2026-10-23

### Security

The ServiceNow SDK no longer runs with snagentic's credentials, and secrets are recognized by
their type and class, not only by name (spec 012, steps 7 and 8).

- The ServiceNow SDK now runs every Fluent build and transform in a separate worker process
  (ADR-0044), started by snagentic for that one job. The worker holds no instance credential and
  gets only the environment variables it needs, so no token reaches it either. snagentic answers
  its instance requests itself and checks each against the reads it allows. On macOS the worker
  also runs in a sandbox with no network and no writes outside the build copy. `snagentic doctor`
  says which applies on your machine.
- A class that extends a credential or certificate class is treated like its parent: the pull
  skips it, adopt refuses it and `update-sets export` withholds it. On a PDI, 38 classes extend
  such a class, among them SSH, JDBC and OAuth JWT credentials and user certificates.
- `update-sets export` also withholds an update that fills a field the dictionary types as a
  password, whatever the field is called, and an update whose class it can't read.
- A pull stops before writing anything when the dictionary shows the user no password fields:
  without them, snagentic can't tell which values to redact.
- `adopt` shows `[redacted]` in place of a secret field's values when it names a difference.
- Scratch folders holding records read from the instance are removed after a day if a crash
  left them behind.

## [2.8.1] - 2026-10-23

### Fixed

- A pull no longer stops with "the response was not the expected JSON" when the instance
  answers a field as null. Such a value reads as empty: a fresh PDI answered a compressed field
  (`sn_ace_app_config.bundle`) this way, and its first pull could not finish.

### Security

A workspace (a cloned repository, a pull request, an agent's edit) is not trusted input
(spec 012, step 7).

- Fluent builds: the SDK sees only the project's folder, and nothing outside it can be removed,
  written, renamed or copied. Before the SDK opens a project, snagentic refuses Prettier
  configurations written as code, `now.config.json` folders outside the project and symbolic
  links. Transform unpacks the records it reads into a private temporary folder.
- The binary no longer reads `bunfig.toml`, `.env`, `tsconfig.json` or `package.json` from its
  working directory.
- Instance and release requests always check certificates: `NODE_TLS_REJECT_UNAUTHORIZED=0` no
  longer turns that off.
- `.`, `..` and empty path segments are not Fluent paths.
- The agent pack protects `.mcp.json` and `.vscode/mcp.json`, and the pre-shell hook refuses
  setting `BUN_BE_BUN`, `BUN_OPTIONS`, `NODE_OPTIONS` or `NODE_TLS_REJECT_UNAUTHORIZED`. This is
  guidance, not a boundary (ADR-0011).

## [2.8.0] - 2026-10-23

### Added

- The accelerator install plan names the files a module's previous version shipped and the new
  version no longer does. While they are still tracked the plan is not ready, and it gives the
  `git rm` that removes them: an install never deletes them itself, and a leftover file can no
  longer break the build with records the new version moved or dropped.

### Fixed

- The field-length check no longer refuses values for string fields declared longer than 4000
  characters. The instance keeps far more than their declared length in such fields (a
  Platform Analytics canvas layout holds over 70,000), so only shorter fields are checked.

## [2.7.0] - 2026-10-23

### Added

- Ensure rules for related lists (ADR-0042, spec 011 I10). A module lists in `ensure.yaml` the
  related lists it adds to a layout it doesn't own. At delivery, after any plugin activation,
  each one is read live by table and view. The lists to add become a generated, committed Fluent
  file in the module's build, and the plan lists them. A layout several modules add to is
  restated once, in its own generated file, and a fact may keep the entry id its module gave
  before, so lists move to `ensure.yaml` without being deleted and created again.

### Fixed

- A resumed `accelerator install` no longer stops with "nothing to commit" when its generated
  files are already committed.
- The documentation video renderer starts the headless browser once more, with a fresh profile,
  when the first start gives no DevTools endpoint.

### Security

- `snagentic upgrade`, `install.sh` and `install.ps1` check a release binary's build provenance
  when the GitHub CLI is installed and signed in: GitHub's attestation must say the release
  workflow built it from the release's tag, or nothing is installed. Without `gh`, they install
  on the checksum as before and say provenance was not checked (ADR-0043, spec 012 step 4).
- Local state files (sync state, pull checkpoint, catalog, install and push journals) and the
  search index are checked against their format when read. A damaged or hand-edited file stops
  with `invalid-state-file`, naming the file, the field at fault and what to do, instead of
  passing wrong values on (spec 012, step 5). Fields a newer version added are kept, so a file
  survives `upgrade --to` an older release.
- Answers from the instance (table rows, statistics, the transaction log, CI/CD progress) are
  checked for the fields snagentic reads. An answer of another shape is an `instance-error`
  saying where it differs, instead of a crash or a wrong value.
- The documentation site's animation player takes messages only from the page that embeds it.
- An architecture test lists every type assertion in product code with its reason, and fails on
  a new one.

## [2.6.0] - 2026-10-22

### Added

- `accelerator install` checks the platform fields each module reads before anything changes
  (ADR-0038 item 8, proposed amendment). A module lists them in `module.yaml` (`fields`, with
  the plugin that ships each and `when_missing: stop | warn`); the fields its data columns fill
  are added. The check reads the mirror, a table's parents included. A missing field blocks its
  module, or is a warning saying what the module loses, and names the plugin to repair or
  activate. The plan lists the missing fields and counts the rest.
- Rule SN-SEC-009 blocks a role that contains `admin`, `security_admin` or `maint`: everyone
  granted that role would hold the privileged one. Found by the spec 009 scenarios (L8 A6,
  pdi2), where a scoped role containing `admin` passed every check.
- Rule SN-MNT-018 blocks a record-triggered flow whose condition is empty. The platform registers
  such a trigger but never runs the flow, without an error; Flow Designer writes "no condition" as
  `^EQ`, which the finding names. Found by the spec 009 scenarios (L8 A1, pdi2).
- Rule SN-MNT-019 blocks a built value of `[object Object]`, whole or as a list item. Passing an
  object where a record holds text, such as a `Role` in `Record({ table: 'sys_app_module', data:
  { roles: [agent] } })`, makes the SDK write that string; build and instance then agree, so no
  plan showed it, and the modules required a role nobody holds. Found by the spec 009 scenarios
  (L8 A7, pdi2).
- Open questions are records (ADR-0041). `processes/<process>/questions.yaml` declares each
  question once: what to ask, its kind (decide, check, hidden), who answers it, the records it
  is about, what it waits on, and its status with the answer. Pages cite `[Q03]` as they cite
  evidence; the IT guide's open-questions page becomes the tracker, by who answers, with the
  pages each question holds back. `features.yaml` takes `question: Q07`, and an answer is
  evidence. `docs check` reports unknown or malformed questions and warns about answers not yet
  applied, questions a changed record may have made moot, and old `{label=OPEN-QUESTION}`
  sections, which are still read and shown until the process is migrated. `docs pin` names the
  records it pinned for open questions, and the document skill writes questions to
  `questions.yaml`.
- Questions several processes depend on live in `documentation/questions.yaml`, cited
  `[shared/Q01]`, and the tracker lists them first. `docs check` warns about possible duplicates
  across files (`distinct:` silences a pair that truly differs). `snagentic docs questions` lists
  questions by record (`--about`), words (`--search`), process or status, with the pages and
  features that cite each.
- An accelerator upgrade completes the pack's earlier update sets still in progress (ADR-0038
  section 6, spec 011 I16): the plan lists them, oldest first, and once approved completes them
  before its first push, so they are promoted before the new sets and the newer version of a
  record wins. Someone else's set, or a newer version's, still stops the push.

### Fixed

- A plan's gate checks every project the push would load. It checked only the projects changed
  since the last pull, or since `HEAD` in a workspace never pulled, so source committed before
  then went unchecked: on pdi2 a script include with `eval` planned as ready. A project the push
  loads is now judged from its ledger commit, and one that never agreed with the instance (no
  ledger) is judged in full. Found by the spec 009 scenarios (L8).
- Plan refuses a change to a column whose source gives no `maxLength`, naming the length to add
  (the instance's, or 40, or 32 for a reference). The platform refuses to update a column with
  an empty length ("Length change not allowed") while the load answers success, so a column
  created without one could never change: push reported it as not applied and the next plan
  tried again. Found by the spec 009 scenarios (L3-1, pdi2).
- Plan refuses a choice written alone with `Record({ table: 'sys_choice' })` on a field that has a
  choice list, such as `incident.category`. The build records it under the update name of the
  field's whole list (`sys_choice_incident_category`), and committing that update replaces the
  list: the field's other choices would go on every instance it reaches. The refusal says to
  adopt the field's choice set and add the choice there, which keeps every choice. Found by the
  spec 009 scenarios (L8 A2, pdi2); nothing was changed on the instance.
- A record the ledger holds that was deleted on the instance (a plugin activation removed some
  on pdi2) is planned as a create, shown with its ledger version and a note, instead of refused;
  a ledger entry whose record is gone from both the source and the instance is planned as
  forget, and push drops it (ADR-0033 items 4 and 5).
- An accelerator install's plan names the upgrade update set for modules already installed, and
  orders one version's sets as they were created, not by name.

### Security

- Processes snagentic starts (git, gh, tar, the media tools, Chrome, and a downloaded binary
  during `upgrade`) no longer receive instance credentials: every `SNAGENTIC_<NAME>_PASSWORD`
  variable is dropped from their environment, and the rest is kept (spec 012, step 3).
- Vulnerable dependencies are overridden with patched versions (handlebars, fastify,
  @fastify/static, joi, undici, ip-address): `bun audit` goes from 32 advisories, 2 critical, to
  6, none critical. The 6 left are recorded with their reason in `docs/security/advisories.md`,
  and a weekly check fails on any new one (spec 012, step 2).

## [2.5.0] - 2026-10-20

### Added

- `docs census <process>` (ADR-0040) lists every application that reaches a process's tables,
  from the mirror: form and workspace actions (also on the tables they extend, such as task),
  business rules, client scripts, UI policies, notifications, SLA definitions, and tables that
  refer to the process. `processes/<process>/features.yaml` gives each a decision (documented,
  todo, out-of-scope or question) and records what only the screen shows (`seen`). `docs check`
  warns about what no feature claims and fails a documented feature without real capabilities.
  The IT guide shows a Features table on each process page and the coverage on its card.
- Each record a page cites, and each record in a process's configuration index, links to its
  form on the instance, from the workspace's instance profile. Screen evidence and the employee
  guide stay unlinked.
- Narration starts at the reader's first click on the page, unless they chose silence before.
- An accelerator's `adopt.yaml` entry may say `when_absent: create` (ADR-0038, item 8): an
  out-of-box record that ships only with demo data is created from the module's source where
  the instance lacks it, instead of stopping the install. The plan says so for each record.

### Fixed

- `docs build --video` (or `--audio`, `--voice`) replaces only its own setting in site.yaml's
  media, so the voice site.yaml asks for is kept.
- The sound button says what a click does ("Turn sound off", "Listen with sound").
- A plan refuses a value longer than its field (spec 011, I11): the platform cut such values
  without an error (a business rule's and a data source's name), so the push reported them as
  not applied as built. The plan reads the lengths of the text fields of the tables it would
  load, inherited fields included, and names the field and both lengths.
- A resumed `accelerator install` delivers the module it stopped at in that module's own
  update set: the stopped run had added the module's files, so the resume counted it as
  installed before and moved it into the upgrade update set.
- A project that does not build is reported with its first five errors, not only the first:
  the first is often a consequence of a later one.

## [2.4.0] - 2026-10-19

### Added

- `accelerator install <pack> <instance>` (ADR-0038, spec 011): installs a pack's modules by a
  plan the platform admin reads first. Without `--confirm` it writes the plan (components to
  activate, each module's update set and source, out-of-box records it takes over, data, risks)
  and changes nothing; with `--confirm <plan id>` it runs exactly that plan: components, each
  module in dependency order through validate, plan and push into its own update set, then the
  data, and commits the plan and a report. A run that stops resumes with the same command and
  skips the modules it finished. Re-installing modules the branch already holds is an upgrade,
  delivered together under one upgrade update set; a re-run may change records its own open
  update sets hold.
- Pack format 2: modules (`module.yaml`, with dependencies and the out-of-box records it takes
  over in `adopt.yaml`), platform components and profiles, read from paths. `--profile`,
  `--modules`, `--data` and `--demo` choose what is installed.
- `take-over <table:sys_id...>` (ADR-0038 item 8): out-of-box records a project's source
  declares whole, such as a form layout, become the branch's only while the platform's version
  is untouched; a record the client customized is refused for review and nothing is written. An
  install takes over a module's layouts before it plans the module.

### Fixed

- A built form carries the domain its composite wrapper names, and its sections compare by
  caption, as the platform matches them on load: forms no longer show as not applied.
- A reference written by keys (`Now.ref`) is held as its keys, so a build's random id no longer
  shows as a difference.
- Reading a project at a past commit goes through an archive file, not a pipe, which failed
  intermittently.
- The dictionary attribute the platform adds to a new table is accepted.

## [2.3.0] - 2026-10-18

### Added

- An employee guide and an IT guide from one source (ADR-0037). `site.yaml` can declare an
  `employees:` guide: tasks in the employees' words, a Start here list and the processes
  explained in plain words. Employee pages show no evidence, citations, review labels or open
  questions; the IT guide has the operator, configuration and open-questions pages. The site
  opens on a map of cards, with a menu per guide that can be hidden, offline search, and a
  client theme (`documentation/theme/theme.css`, copied from a commented template).
- Links between pages and processes (spec 010b): `see:` references, checked by `docs check`.
- `docs impact --base <ref>` (ADR-0039): each claim (sentence, list item or table row) a change
  may make wrong, by reader (employees, operators, platform team), from Fluent source changed
  since `base` and from instance changes since the page was pinned. The text is Markdown for a
  pull request; `--format json` is for the agent.
- Release notes (ADR-0039): one file per release, `documentation/changes/<release>.md`, with
  notes for employees or IT linked to their pages. The site gets a What's new page per guide.
- SN-MNT-017 (warn): a page pinned to a changed record since `base` with no release note
  linking it.
- Media defaults in `site.yaml` (`media: { audio, voice, video }`); recordings are cached and
  reused until the animation, its audio or the player changes, and old ones are removed.
  Players remember the reader's sound choice.

### Changed

- SN-MNT-014 counts evidence on one field only when the change edits that field, and quotes
  the first claim it affects; SN-MNT-015 quotes it too.
- Every Use and Operate page shows its capability as an animation; `docs check` fails without
  one (spec 010c).

## [2.2.0] - 2026-10-18

### Added

- Verified process documentation (ADR-0036, spec 010). Pages describe a process for its users
  and its operators, and every claim cites the mirror records behind it. `docs check` fails
  when one of those records changes or disappears, and `docs pin` records it again once a person
  has re-verified the page. `docs build` writes a static site, `docs serve` previews it, and
  `docs video` records a narrated animation as an MP4 (ffmpeg, plus Piper or the system voice
  for narration). The `servicenow-document` skill carries the method. No new MCP tool.

### Changed

- `adopt` shows what a load of each unit also sets, with the value, as plans do:
  `adopted <unit>  (also sets: sys_ui_policy.ui_type = 0)` instead of the loss's name.

- A plan's gate judges what the change introduced since each project last agreed with the
  instance (its ledger commit: the adoption or the last push), not since the last pull. Adopted
  code no longer blocks unrelated pushes; findings an edited record already had are listed as
  inherited, never blocking (product owner's decision D, 2026-10-17). A project with no ledger
  is checked as before.

### Fixed

- Every record of the classes checked on a PDI now adopts or is refused with a reason; none
  fails unexplained. `adopt` now refuses, each with what to do:
  - a global role whose suffix isn't its name, which the SDK would rewrite to the name (10);
  - a UI action whose role or view the SDK's conversion couldn't read: it writes the sys_id,
    and the build makes a row for a role or view that doesn't exist (20). These are not
    dangling views on the instance;
  - a menu for mobile, or with no device type, which the SDK would move to the browser (4);
  - an advanced ACL with no script, which the SDK would write as not advanced (53 of 56).
- Refusals found while converting (an empty script include access, a role or view the SDK
  couldn't read) are reported as refusals, with what to do. They were reported as a failed
  conversion whose hint said to check that the records still exist.
- `adopt` brings in UI actions with an empty order (written as 100, as for menus), global tables
  with an empty access (written as `public`) and columns whose choice is `0` (written empty),
  each accepted only against those values; the table access only in global. It names, as a
  refusal, a choice set of a table its application owns: adopt the column instead. Custom
  dictionary entries on a PDI: 102 of 107 adoptable, 5 refused (baseline tables), none failing.
- Plans and adopt treat a role or view reference that holds the instance's own sys_id as the
  same reference even when its name can't be read: the `maint` role is hidden from the admin
  user, and 41 UI action and ACL roles on a PDI showed a difference that wasn't there.
- `adopt` names more refusals by design: a protected UI action whose roles or views the SDK
  would change, records with legacy values the SDK doesn't accept (protection `read-only` or
  `true`, access `private`), UI actions whose workspace settings it can't express, and columns of
  baseline tables, which the SDK's `Table()` can't define in global.
- A flow's definition chunks (`sys_json_chunk`) are compared as the flow is, by the ledger: the
  build writes JSON and the platform stores it gzipped, so 13 of 150 flows on a PDI showed a
  difference that wasn't there. When the SDK's conversion of a record doesn't build, `adopt`
  now says it is an SDK limitation to leave on the instance and report, not to pull again.
- `adopt` brings in existing flows. Rebuilding an adopted flow writes its snapshot as an empty
  update file, which snagentic read as an unreadable build, so every flow failed to adopt. An
  update file with no element now holds no unit; any other unreadable file still fails.
- `adopt` brings in more UI policies: an empty script builds the SDK's empty condition function,
  an action with no visibility builds `ignore`, and an action with no table builds its policy's
  table, each accepted only against the empty value (no change in behaviour).
- `adopt` names, as refusals by design, UI policies the SDK would limit to desktop, protected UI
  policies whose actions' protection it would change, and conversions the SDK can't make (a UI
  policy that runs scripts with no UI type, or with no short description), each with what to do.
- `adopt` no longer treats translations as secrets: its credential check (S2) refused every
  class the mirror skips; it now refuses credential classes only.
- `adopt` names why it refuses a protected ServiceNow role whose containment rows have no
  protection: the SDK would mark them read-only, changing who may edit the role's grants. It
  reported an unexplained difference and asked for a bug report. Refusals by design now have
  their own error, which says to leave those records on the instance.
- Plans list what a load sets beyond the source apart from what the source changes, with the
  value: `also sets: sys_app_application.order = 100` instead of the loss's name mixed in with
  the changes.
- `adopt` brings in application menus with an empty order (96 of 217 on a PDI, all baseline).
  The SDK writes order 100 for them; accepted by the product owner as a known loss, so a push
  that loads such a menu shows `also sets: sys_app_application.order = 100` in its plan.
- Plans and adopt read the built XML's character references as text: the build writes a
  carriage return as `&#13;`, which was compared literally, so any text with Windows line
  endings (a role's description, a script) showed as a difference that wasn't there.
- `adopt` brings in UI policies whose actions have an empty message type: three in four on a
  PDI failed to build, because the SDK converts the empty type to a value its own types reject.
  The converted source now says `none`, which the load writes for the empty value (spec 009 X4).
- `adopt` brings in global roles, UI policies with an empty UI type, and inbound actions with
  an empty type. The SDK writes a global role's suffix as its name, desktop for an empty UI type
  and a record action for an empty type; each is accepted only against the instance's empty
  value, so a real change still shows (spec 009 X4). Checked read-only on a PDI: 10 of 10
  roles and 8 of 8 policies.
- `adopt` refuses a script include whose access is empty, with what to set on the instance, rather
  than failing to build: the SDK would have to choose who may call it.
- A change to a script include's `protectionPolicy` or `useEsLatest` alone is now delivered.
  Plans ignored `sys_policy` and never compared the ES-latest row the SDK writes inside the
  script include's update, so they recorded the ledger and loaded nothing (spec 009 B1). The
  ES-latest row is compared only when the source sets a mode; otherwise the instance's stays.
- Removing a role, view or action from a typed array still deletes nothing by itself (the SDK
  emits no deletion for the child row), and plan still refuses it; the refusal now names the
  line to add, such as `Now.del('sys_ui_action_role', '<sys_id>')` (spec 009 B2).
- Roles and views named in source no longer show as a permanent difference. The build writes a
  placeholder sys_id with the name beside it; plans now compare UI action roles and views, ACL
  roles and role containment by name, and by sys_id when the build knew it (spec 009 B3).

## [2.1.0] - 2026-10-17

A mirror complete enough to build a feature (spec 009, ADR-0034), and the security fixes from
the 2.0 audit. Upgrading needs no new workspace: the first pull reads properties and choices
again once, and the local index is rebuilt once.

Not in this release: the mirror secret scan ASR-08 calls for (proposed in ADR-0035). Kept
property values are checked against credential patterns meanwhile.

### Security

- A Fluent build no longer runs the project's build scripts (`now.prebuild.mjs`,
  `now.postbuild.mjs`, or scripts named in `now.config.json`). The SDK ran them inside
  snagentic, with the instance's credentials in reach, so a source change could run code during
  `check` or a plan. A project with build scripts is now refused with an error naming the file
  (S1).
- `adopt` refuses records whose source would hold a value a pull keeps out of the mirror: a
  password or secret-named field, a redacted property value, or a credential class. It wrote
  them into source unredacted. The error names the records and fields, never the values, and
  nothing is written (S2).
- The SDK's requests can't leave the instance: a request it built for another host, scheme or
  port is refused before anything is sent. An absolute URL would have been sent to its own host
  with snagentic's credentials. Checked in the SDK's connector and again in the client.
- `adopt` refuses an application whose scope name, read from the instance, isn't a ServiceNow
  scope name (lowercase letters, digits, underscores and hyphens). It became the folder
  `source/<scope>`, so a crafted name could write elsewhere in the workspace. Files the SDK
  converts are also refused if their path leaves the project.

### Added

- Pulls keep whether a script runs on the latest ECMAScript engine (`sys_es_latest_script`),
  beside the script include, business rule or other script it belongs to
  (`<record>.children.sys_es_latest_script.yaml`; spec 009 mirror plan M1). Existing mirrors gain
  the rows on their next pull.
- Pulls keep the values of system properties that are switches and limits: boolean, integer,
  choice, colour, date or time format and time zone properties that aren't private, whose name
  doesn't look like a secret and whose value has the shape of its type (ADR-0034). Strings,
  passwords, images and private values stay redacted. On a PDI, about 2,650 of 4,250 values.
  The pull reports values redacted for not having their type's shape.
- The first pull after upgrading reads properties and choices again once, so existing mirrors
  gain these values and the choices below without a full pull. Expect one large mirror commit.
- `describe` says what the mirror leaves out on purpose where it matters (ADR-0034): a protected
  record's code is not readable; an inbound email action depends on mail accounts, which are not
  mirrored, and on `glide.email.read.active`, whose value it gives; a flow or action that takes a
  connection alias depends on aliases and connections, which are not mirrored. A table's
  description counts its behaviour with protected code. The local index is rebuilt once.

### Fixed

- Pulls list records in every domain. A full pull, an incremental pull and `pull --verify` missed
  records and child rows outside the session's domain, because the instance hides them from any
  listing with a condition (ADR-0030 #9, spec 009 mirror plan M4). `pull --verify` or the next
  full pull of a domain-separated instance adds the missing ones.
- Pulls keep the choices of flow, action and test step variables, attached to the record that
  defines the variable (`<record>.children.sys_choice.yaml`). They were dropped as orphans: about
  3,500 choices on a PDI. Choices of flow snapshots are still left out, as snapshots are (spec 009
  mirror plan M3).

## [2.0.0] - 2026-10-17

Changes are authored in **Fluent**, the ServiceNow SDK's TypeScript, and every write is loaded
the way the platform records it (ADR-0031, ADR-0032, ADR-0033, spec 008). The workspace layout
changes: create a new workspace (`snagentic init`), add the instances and pull.

### Added

- `adopt` (MCP tool `adopt`): brings records the instance holds into Fluent source under
  `source/<scope>/`. The embedded SDK converts them; snagentic builds the result and checks it
  would rebuild what the instance holds, beyond the SDK's known losses, before writing the
  source and the project's `snagentic.ledger.yaml`. Records the SDK cannot express are named and
  left as they are.
- `adopt --refresh`: brings an instance edit into source, converting as of the last ledger
  commit and merging with local work as git merges.
- The SDK runs inside snagentic, behind snagentic's own connection: every request goes through
  the request scheduler, only reads are allowed, and the SDK never holds a credential.
- `tests/live/fluent-round-trip.test.ts`: adopt, create, update, drift, refresh and delete on a
  development instance.

### Changed

- **The mirror is read-only.** Pull writes it; `check`, the hooks and `validate` (SN-MNT-013)
  refuse edits; integrate takes the instance's copy and names any local edit it discards.
- `plan-push` builds every project and compares each unit (one update) with the instance's
  live copy: it lists what each load changes and what the SDK also sets, and refuses drift,
  records never adopted, definitions removed without `Now.del`, uncommitted source, and flows in
  another domain than the signed-in user's.
- `push` loads each project's units with `fluent/load` into the branch's update sets, stamps
  them as a save would, publishes flows, checks capture, reads every unit back, and commits the
  ledgers.
- `validate` builds the touched projects and runs the record rules, the script rules and the
  ACL checks on what the change added or edited, pointing script findings at the `Now.include`
  file and line. Waivers name `source/<scope>/` paths.
- `integrate` reports adopted units changed on the instance (drift).
- Accelerator packs ship Fluent source and lists of records to adopt (ADR-0026 amended).
- `init` creates `source/global`. `check` only guards which files may be edited. `doctor` is a
  CLI command only; `adopt` takes its MCP place (13 tools).
- ACLs are loaded like any other record.

### Removed

- Editing mirrored YAML and pushing it through the Table API, with the record and child-row
  routing, the hand-built layout writers and the record-aware merge fix-ups of integrate.
- The elevated browser session for ACLs (ADR-0024): `auth login --allow-elevation`,
  `SNAGENTIC_<NAME>_ALLOW_ELEVATION`, and the `playwright-core` dependency.

## [1.8.0] - 2026-10-15

### Added

- Accelerator packs (ADR-0026): ready-made records and data templates for a product area, in
  capabilities installed wave by wave. `accelerator list` and `accelerator check` (MCP tool
  `accelerator`, read-only; the MCP budget is now 13 tools) say whether each capability is
  ready, needs plugins, is not entitled or is blocked, with the commands that make it ready.
- `accelerator add` writes a pack's records into the workspace and applies its patches to the
  mirrored records, on the branch `accelerator/<pack>/<instance>` merged into the current one;
  `validate`, `plan-push` and `push` deliver them as usual. Adding the same version again
  changes nothing, fields pull does not mirror (such as secret-like property values) are never
  written, and a later version merges with your edits: a record it no longer ships is kept and
  reported, never deleted.
- Rule SN-MNT-012 (block): a planned write of a pack capability that is not ready on the
  instance.
- `accelerator validate-data` checks a pack's CSV data templates (mandatory fields, references,
  repeated keys) and refuses a directory git tracks. `accelerator load` loads them into a
  development instance with `--confirm`, one row per request through the pack's import set
  tables, in dependency order, never retried; loading again leaves rows unchanged.
- The deliver skill guides an agent through checking and adding a pack; it never activates
  plugins or loads data itself.
- The binary embeds the packs under its configured pack folders, loaded only by accelerator
  commands. No pack ships in this release; the first, for ITSM, follows.

## [1.7.0] - 2026-10-15

### Added

- Flows, subflows and custom actions, written in Fluent (the ServiceNow SDK's TypeScript
  language) in projects under `source/<scope>/`, and delivered like any other change (ADR-0028).
  `validate` builds every project the change touches; `plan-push` lists each flow, subflow and
  action; `push` loads them into the batch update set, publishes them, and checks the update set
  holds the published versions. A flow that already existed is inactive for a few seconds while
  it is redelivered, which push reports. Mirrored flow records stay read-only.
- The ServiceNow SDK's build (4.13.6) ships inside the binary. It loads only when a command
  builds flows, needs no Node or `node_modules`, and sends no telemetry. `doctor` builds a test
  flow with it (`fluent` check).
- Rules for Fluent projects: SN-MNT-009 (block) build errors, at their file and line;
  SN-MNT-010 (block) IDs not yet in `src/fluent/generated/keys.ts`; SN-MNT-011 (block) records
  the build would delete; SN-UPG-003 (warn) a project that names an SDK version other than
  snagentic's.
- `fluent-keys` writes a project's `keys.ts`, where each new ID's sys_id is fixed once. The
  pre-commit hook runs it on what is staged, so a commit that adds a flow carries its keys.
  Run `snagentic agent install` to update an existing workspace's hook.

### Changed

- The binary is compiled to bytecode: every command starts about twice as fast (`check` on one
  file: p95 54 ms instead of 121 ms on an Apple M-series laptop). It is larger (about 215 MB).
- `validate --staged` builds Fluent projects as the index holds them, so a partial commit is
  checked as it will be committed.

## [1.6.0] - 2026-10-14

### Fixed

- Push finds a form section's changes where the instance records them, as the form that shows
  the section, so sections and their fields are no longer reported as not captured.
- Push moves its own update into the batch when the instance recorded it in the application's
  Default update set instead (seen on pdi2 while another session switched the user's
  preferences). Only updates made by the pushing user are moved; one someone else made stays
  where it is and is reported as not captured (spec 006, B5).
- An incremental pull reads the child rows of a record new to the mirror, though they are older
  than it: choices created before their table, or layout rows before their section, were never
  pulled. Only the child tables that record's class owns are asked (spec 006, B4).
- After a scoped push, the user's global current update set is what it was. A scoped write
  makes the instance switch it to the scope's update set; push now takes and restores that
  preference too (found by spike S11 on pdi2).

### Added

- Rule SN-MNT-008 (warn): a scoped application's server script that opens another scope's
  table (`new GlideRecord('sys_user')`) or calls another scope's script include
  (`new global.Helper()`) without a cross-scope privilege for it in the application's
  `sys_scope_privilege` files. Runtime access tracking records privileges only in interactive
  sessions, so scheduled and event scripts failed silently (spec 006, B8).
- Domains (ADR-0027). Push writes a record's domain on every create: its `_meta.sys_domain`,
  or global when the file names none, never the domain of the user's session. Changing
  `_meta.sys_domain` moves the record, as an update the plan shows. `status` lists the
  instance's domains when it has any besides global, and the build skill says which domain to
  build in. Spike S12 showed the instance honours the domain on insert and update and carries
  it in the update set.

## [1.5.1] - 2026-10-13

### Fixed

- The pre-commit hook checks what is being committed: `validate --staged` reads the index, so
  untracked files and unstaged edits no longer block a commit (or integrate's merge commit).
  Run `snagentic agent install` to update an existing workspace's hook.
- On a domain-separated instance, a record created here and pulled back in the domain the
  instance gave it (`domains/<domain>/…`) is recognised as the same record: integrate keeps
  one file, and the next plan updates it instead of creating it again. A record's identity is
  its scope, class and sys_id; its domain is an attribute (spec 006, A2).
- Integrate says when the pre-commit check blocked its merge commit, with what it reported,
  and leaves the merge to finish; before, it reported a bug in snagentic.

## [1.5.0] - 2026-10-13

### Added

- Choice lists are mirrored and pushed. Pull writes a table's choices beside its table record
  (`<table>.children.sys_choice.yaml`); the first pull after upgrading reads them all. Push
  creates new choices and updates changed ones (ADR-0025).
- Form and list layouts are pushed: rows of `sys_ui_element`, `sys_ui_list_element`,
  `sys_ui_form_section` and `sys_ui_related_list_entry` can be added and changed in their
  owner's file, and push writes them after the owner. A table built by an agent can ship with
  its choices, form and list. Removed rows are refused with the way to retire them.
- Scoped applications are created from files: add a `sys_app` record in the new scope's
  folder and push writes it first, in the scope's update set, then the application's other
  records. Pull mirrors custom applications as records of their own scope, and keeps the
  vendor prefix (`glide.appcreator.company.code`) so agents can name the scope.
- Agents may edit those five child-row files; flow, workflow and variable-value rows stay
  read-only.

### Fixed

- Push creates records in their own application. The Table API ignores the `sys_scope` an
  insert is sent and uses the user's current application, so a new record in a scoped app was
  created in global (tables renamed `u_...`). Push now makes each scope's application current
  while writing it, and restores the user's current application and update set afterwards.
- Push opens each update set in its own application. The instance creates an update set in
  the user's current application and will not move it afterwards, so a scope's child update
  set was created as global and its writes fell into the application's Default update set.
  Push now makes global current to open the batch, and each scope's application current to
  open its child, checks the result, and stops before writing anything when it is wrong. A new
  application is written first, as its update set can only be created once it exists, and its
  update is moved into that update set.
- A push that fails reports the write that failed; a preference it could not restore stays in
  the push journal and is restored by the next push. A preference the instance replaced while
  the push ran is found again by user and name.
- A pull goes on when an inventory signal times out on a busy instance (seen on pdi2: the
  plugin count exceeded the instance's maximum execution time). That source counts as
  unchanged, keeps its last signature and is checked again by the next pull.
- An ACL's roles are counted however the YAML quotes the reference, so `validate` no longer
  blocks an ACL whose role records were written with quoted values.
- Push checks capture under the update name the platform gives a record. A list
  (`sys_ui_list_<table>_<view>`) and other records not named `<table>_<sys_id>` were reported
  as not captured.
- Integrate takes the instance's child-row file when it confirms every row added or changed
  here, and moves a record's child files with it only when they are confirmed.

## [1.4.1] - 2026-10-13

### Fixed

- `integrate` takes the instance's copy of an ACL pushed from here, even though ServiceNow
  replaced its description. The platform generates an ACL's description from its operation,
  table and roles, so the description pushed never comes back. Integrate no longer counts that
  as a local change and no longer stops with "one record in two files that differ".
- When integrate does stop on a record in two files, its hint says which file to keep instead
  of naming conflict markers that are not there.

## [1.4.0] - 2026-10-13

### Added

- `push` writes ACLs (`sys_security_acl`, `sys_security_acl_role`) on development instances
  you allow with `snagentic auth login <instance> --allow-elevation` (or
  `SNAGENTIC_<NAME>_ALLOW_ELEVATION=true` in CI). It signs in to the instance in a headless
  Google Chrome or Microsoft Edge, elevates to `security_admin` only, writes the ACLs last
  into the branch's update set, and signs out. No manual step is left. Needs a password login
  (not single sign-on) and Chrome or Edge installed (ADR-0024).
- `validate` checks ACL records: SN-SEC-006 blocks a write, create or delete ACL that no role,
  condition or script restricts; SN-SEC-007 blocks deactivating, deleting or allowing a deny
  ACL; SN-SEC-008 warns when admin overrides are turned off.

### Fixed

- `integrate` stops when git refuses to start the merge, naming the untracked files in the way
  (an interrupted integrate leaves copies of the pulled files). Before, it committed anyway and
  the pre-commit hook checked every one of those files, which took hours on a full pull.
- `integrate` is no longer blocked by findings the instance already had. The pre-commit hook
  validated every record the pull brought in, so a pull that activated a plugin with vendor
  code could never be integrated. During integrate's merge, validate now checks only records
  that differ from the instance's version; a conflict resolved by hand is still checked.
- A record created in the workspace may have any file name in its scope and class folder, as
  long as it ends with its sys_id. `plan-push` no longer asks to rename it: pull names files
  after `sys_name`, which the platform sets when the record is created, so no name chosen
  before the push was reliably right, and following the advice left two files for one record.
- `plan-push` finds a record the mirror holds under another file name by its sys_id, and plans
  an edit to it as an update. Before, it planned creating the record again.
- `integrate` keeps the instance's file name for a record pushed from here and removes the
  local file, when the instance's copy holds every field set locally. When they differ, it stops
  and names both files.
- `integrate` compares a pushed record's scripts and HTML too, ignoring a trailing newline, and
  ignores the fields pull withholds, such as a property's value. Before, these conflicted.
- `push` writes what other records refer to first: a table before its fields and choices, a
  role before its ACLs, a UI policy before its actions, an event before its notification.
  Before, records were written in file order.
- `plan-push` refuses ACLs (`sys_security_acl`, `sys_security_acl_role`) on an instance not
  allowed to elevate, and says how to allow it. Before, the push stopped part way with the
  records before it already written.
- `plan-push` refuses choices (`sys_choice`): pull does not mirror them yet, so every later
  plan would have created them again.
- `plan-push` and `status` say when a push stopped part way, until a pull shows what it wrote.
  Before, the plan said "ready" and listed records already written as new.
- A write the instance refuses says "the instance refused …" with what to do. Before, it said
  the user "may not read" it and suggested excluding it from the sync.
- The hints after `push` and on plan errors name `snagentic pull <instance>` and
  `snagentic integrate <instance>`. Before, they used an `--instance` option those commands
  do not have.
- `check` after an edit fails on a record file that does not exist, and the post-edit hook
  says deleting records is not supported. Before, it reported "check passed" having checked
  nothing.

### Security

- Agents may not run commands that read stored credentials (`security find-generic-password`,
  `security dump-keychain`, `secret-tool lookup`, `cmdkey`): deny rules for Claude Code and
  the pre-shell hook for other hosts. Run `snagentic agent install` again to add them.
- Agents may not set `SNAGENTIC_<NAME>_ALLOW_ELEVATION` in a shell command, like the other
  credential variables.

## [1.3.0] - 2026-10-08

### Added

- `snagentic upgrade [--to <version>]` replaces snagentic with the latest release (or the one
  named), after checking it against the release's `SHA256SUMS` and that it runs. Inside a
  workspace it also refreshes the agent pack, and it shows the upgrade steps of every release
  skipped over (ADR-0023). Agents cannot run it.
- After a command, at most once a day, snagentic says when a newer release exists. Never in CI,
  in MCP, hook, agent or JSON output, or with `SNAGENTIC_NO_UPDATE_CHECK=1`.

## [1.2.1] - 2026-10-08

### Fixed

- `integrate` no longer stops on a record created in the workspace and pushed. The instance's
  copy comes back with the fields the platform fills in, so git saw the same file added on both
  sides. When that copy holds every field set locally with the same value, `integrate` takes it
  and says so; any other conflict is still left for you to resolve.

## [1.2.0] - 2026-10-07

### ⚠️ Breaking: credentials are bound to their instance

Stored passwords from 1.1.0 and earlier are refused (`profile-not-trusted`), and CI needs two
more variables (ADR-0020). Before, editing `instance.yaml` could turn a production instance
into a development one, or send a stored password to another host. Now the password is stored
together with the instance's URL and kind, and used only while `instance.yaml` still matches.

To upgrade:

1. On each machine, run `snagentic auth login <name>` once per instance.
2. In CI, next to `SNAGENTIC_<NAME>_PASSWORD`, set `SNAGENTIC_<NAME>_URL` and
   `SNAGENTIC_<NAME>_KIND`.
3. Run `snagentic doctor --instance <name>` to check.

Guide: [credentials and instance trust](docs/guides/credentials.md).

### ⚠️ Changed: one update set batch per pull request

`push` writes each branch, and so each pull request, into its own **update set batch**:
`snagentic: <branch>` holds the global changes, with a child `snagentic: <branch> [<scope>]` per
other application scope, so a pull request that spans scopes is promoted as one batch. An update
set an earlier version opened as `snagentic: <branch> [global]` is not reused: complete or merge
it on the instance.

### Added

- `push` links the branch's open pull request from its update set batch, found with the GitHub
  CLI (`gh`) when it is installed and signed in; `--pr <url>` names it instead. `--draft-pr`
  opens a draft pull request when the branch has none, before writing to the instance: it
  pushes the branch and refuses while planned changes are uncommitted (ADR-0022). snagentic
  never handles a GitHub token; `gh` stays optional.
- `agent install --host all|claude|copilot` installs only what the chosen host reads. GitHub
  Copilot (CLI and cloud agent) gets native hooks in `.github/hooks/snagentic.json`, with the
  same checks as Claude Code, and the `.agents/skills` workflows. Agents can't edit
  `.github/hooks/`.
- OAuth client credentials as an alternative to a password (ADR-0021):
  `instance add --client-id <id> --username <OAuth application user>`, then `auth login`
  asks for the client secret. Tokens stay in memory and are renewed before they expire. Guide:
  [credentials](docs/guides/credentials.md#with-an-oauth-client-instead-of-a-password).

### Known issue

- After pushing a **new** record, `integrate` reports a conflict on its file: the instance's
  version adds the fields the platform fills in (`api_name`, `sys_name`, defaults, `_meta`).
  When every field you set has the same value in it, take the instance's version
  (`git checkout --theirs <file>`, `git add`, `git commit`). Updates integrate cleanly. Fixed in
  the next version.

### Security

- Role checks, the login check and push authorship now use the user the instance signed in,
  not the username written in `instance.yaml`. snagentic refuses to operate when they differ
  (`identity-mismatch`).

- `auth login` tries the password before storing it, and refuses a test or production
  credential without `snc_read_only` and a development profile whose credential has it.
  Agents may not run `snagentic auth` or set `SNAGENTIC_*` credential variables.
- Errors and `doctor` name all three CI variables when a credential is missing.
- Host hooks now work under Copilot CLI, which reads `.claude/settings.json`: they understand
  its patch edits and `path` arguments, so protected files are refused there too. On hosts
  that run every hook for every tool (VS Code), the edit hooks ignore reads.
- New `pre-shell` hook refuses `curl`, `wget`, calls to `service-now.com` and skipping git
  hooks (`--no-verify`, `commit -n`, `core.hooksPath`). It enforces the permission rules on
  hosts that ignore them. Run `snagentic agent install` again to add it.
- `check` reports protected files in workspaces with no instance or several. Before, the
  pre-edit hook failed open there. Each edited record is validated against its own instance.
- Protected paths are compared case-insensitively and with either separator, and now include
  `.claude/settings.json`, `.claude/settings.local.json` and `.github/hooks/`.
- `update-sets export` leaves out updates whose payload holds a secret: credential and
  certificate classes, secret fields, and secret-like or password-typed properties. It lists
  them as `withheld`, to move by hand. Before, payloads were written to disk unredacted.
- `update-sets export` never overwrites a file and never follows a link. Through MCP, the
  output must be a new, unprotected file inside the workspace. Before, an agent could write
  the export over any file the user could write.
- The Claude Code deny rules for protected files use `Edit(...)` only. Claude Code ignored the
  `Write(...)` rules. Existing `Write(...)` rules stay after an upgrade and are harmless.
- Only committed waivers apply. `plan-push` reads `waivers.yaml` from `HEAD` and says when the
  working copy differs. Agents can no longer edit `waivers.yaml`, and a waiver path must name
  an instance and a scope (`instances/<name>/metadata/<scope>/...`). Before, an agent could
  write a waiver for `**` and pass the push gate.
- Requests to an instance never follow a redirect, so the credential is never sent to another
  address.
- A username edited by hand in `instance.yaml` is checked again on every read, and a push label
  may not contain `^`, `[`, `]` or line breaks. Either could change an encoded query, for
  example to select another open update set.

## [1.1.0] - 2026-10-07

Agents can now understand an instance, design and build changes with platform guardrails, and
deliver them to development update sets. See the [product overview](docs/product/overview.md)
and [security and governance](docs/product/security-and-governance.md).

### Delivery

- `plan-push`: what pushing the workspace would change on the instance (fields per record,
  new records, update sets), gated by `validate` and reviewed waivers in `waivers.yaml`, with
  records held in other open update sets. Writes nothing; returns a plan id.
- `push`: writes a reviewed plan to a development instance, into the update set
  `snagentic: <branch> [<scope>]`, restoring the user's current update set afterwards; stops if a
  record changed on the instance since the last pull; verifies each write was captured.
- The `servicenow-deliver` skill and `deliver` prompt; `agent install` also writes skills to
  `.claude/skills`, where Claude Code looks.

### Guardrails in the agent's turn

- `agent install` adds Claude Code hooks and permission rules to `.claude/settings.json`
  (merged with the team's): protected files cannot be edited, each edit is checked (`check`),
  and the agent cannot end its turn with blocking findings without explaining; direct calls
  to the instance and `--no-verify` are denied, and `push` asks first.
- `check <paths...>`: the fast per-edit check the hooks run (protected files, then validate).
- `agent install` registers the MCP server for Claude Code (`.mcp.json`) and GitHub Copilot in
  VS Code (`.vscode/mcp.json`), keeping the team's other servers, so one command sets up the
  agent: no `claude mcp add` or hand-written config.
- `agent install` also installs a git pre-commit hook that runs `validate` (never replacing a
  hook the team already has), so a commit with blocking findings fails.

### Knowledge and governance

- `find` and `describe`: search the mirrored instance and explain a table's behavior in
  execution order, or a record and who uses it, from a local index (no instance requests).
- `advise`: for an intent and target tables, the options least custom first, with evidence
  from the instance, the applicable guidance and rules.
- `validate [paths...] --base <ref>`: checks changed records against 24 platform rules
  (security, performance, upgradability, manageability, user experience) and reports only
  what the change introduced; exits 1 on a blocking finding. Also an MCP tool.
- `agent install`: writes the agent pack into the workspace: instructions in `AGENTS.md`
  (imported by `CLAUDE.md`) and the workflow skills `servicenow-design`, `-build`, `-review`,
  `-explain` and `-deliver` in `.agents/skills`. The MCP server sends the same instructions and offers
  the workflows as prompts; `doctor` warns when the installed pack is from another version.

## [1.0.0] - 2026-10-06

The first release of the rebuild: sync all of an instance's metadata into git, keep it fresh
with almost no load on the instance, and act on update sets and plugins. See
[getting started](docs/getting-started.md) and the [command reference](docs/reference/commands.md).

### Sync

- `init` creates a workspace: a git repository with a standard layout, separate from your code.
- `instance add/list/remove`, `auth login/logout`: profiles in the workspace, secrets only in the
  OS keychain or environment variables.
- `doctor [--instance]`: environment, connection, roles, timestamps and load checks.
- `pull`: the first pull mirrors every `sys_metadata` class, child rows (flows, layouts,
  workflows) and the plugin and store-app inventory, resumably; later pulls are incremental
  (22 requests and a few seconds when nothing changed) and report their server cost from the
  instance's transaction log. `--verify` compares the mirror with the instance by counts and
  repairs it. Records installed by plugins and apps are picked up too.
- `integrate`: merges a pull into the working branch with git.
- `status`: freshness, interrupted pulls, pulls not yet integrated, local changes; no requests.

### Actions

- `update-sets list/show/collisions/export`: read live; `export` writes ServiceNow's "Export to
  XML" format (checked against ServiceNow's own and by importing it back); `collisions` exits 1
  when records are held by more than one open update set.
- `plugins list` from the pulled inventory; `plugins activate --confirm` through the CI/CD API,
  on development instances only, never retried on an ambiguous outcome.

### Agents

- `snagentic mcp` serves six tools: `doctor`, `pull`, `status`, `update_sets`, `plugins` and,
  when the workspace has a development instance, `plugin_activate`.
- Every command takes `--format agent|json|text` and returns stable exit codes.

### Safety

- Test and production instances are read-only by construction: their credential must hold
  `snc_read_only` (checked before every connection), and commands that change an instance do
  not exist for them, on the CLI or MCP (ADR-0012).
- Supported platforms: macOS on Apple silicon, Linux x64 and arm64, Windows x64.
