# 0088. An install brings every store application to its latest version first

- Status: Accepted (2026-12-29, asked for by the product owner: "the pack should have a step to do
  that, so we always work with the latest version")
- Date: 2026-12-29
- Requirements: G1, ASR-15, ASR-16
- Replaces: 0070 (one upgrade per application a module finds too old)
- Relates to: 0012 (writes on development only), 0016 (instance load), 0038 (the install plan),
  0048 (demo data), 0082 (limits)

## Context

ServiceNow ships ITSM, the portal, the workspaces and Otto as store applications, each with its own
releases between two platform upgrades. A pack built and tested on the latest versions meets older
ones on a client's instance. pdi15 (2026-12-29) had 1,014 active applications, 344 of them with a
newer version, 24 across a major version, a few weeks after it was created.

ADR-0070 upgraded an application only when a module declared a `minVersion` above it, one by one.
Two things were wrong with it:

- It keeps an instance at the oldest version that still works, which is not what we test.
- It read the new version from `sys_remote_app`, which lists what the store offers and the instance
  **lacks**. Of the 344 applications above, one was there, with an old version. For an installed
  application, the version the store offers is on its own record, `sys_store_app.latest_version`.

ServiceNow updates only four applications by itself (pdi15: the ones it manages, such as Build
Agent). Everything else waits for an administrator.

## Decision

1. **`snagentic apps update <instance>` lists every active store application with a newer version**,
   from and to, major versions first, and changes nothing. With `--confirm <plan id>` it updates them
   all. `--only` names the applications to update, to do it in rounds.
2. **One batch.** The update is one ServiceNow batch install (`POST /api/sn_cicd/app/batch/install`),
   the operation ServiceNow's own automatic updates use. ServiceNow orders the dependencies and keeps
   one rollback for all of it. It never loads demo data (ADR-0048). It also updates what an
   application depends on, so with `--only` more can change than was named (pdi15: the Zoom connector
   brought two others). In its answer the application is `item_id`; the documentation says `id`.
3. **`accelerator install` does it first, on a development instance.** The plan lists the updates and
   they are part of its id: a version published after the approval needs a new approval. They run
   before the plugins, the new applications and the modules, so everything after them is delivered
   to, and tested on, the latest versions.
   **What the new applications bring is updated in a second batch**, right after they are installed.
   It cannot be in the first one: it is not on the instance yet, and it comes at the versions its
   parent was built with. The ITSM Advanced app brought 45 applications to pdi15, 39 of them outdated.
   Only applications that were not there when the plan was approved are touched, so approving the new
   application approves this; the plan says so and the report counts them.
4. **`--keep-apps` leaves the applications as they are**, except the ones a chosen module needs newer.
   It is for a client who controls the updates, and for a small fix that should not move anything
   else.
5. **An approval by limits needs its own limit, `app-updates`** (ADR-0082). `store-apps` stays what it
   was: the applications the modules need. Nobody who allowed that allowed the other 340.
6. **An application the instance refuses does not stop the rest**, nor does a batch that refuses all
   of them: one a client may never update would otherwise stop every later install. The report names
   it with the instance's reason. Modules that need its new version are left out if it is licensed; otherwise the
   install stops, as for any other component.
7. **The report lists every version, from and to, and the name of the batch to undo.** Test and
   production take the versions proven on development, never "the latest" of another day. Installing
   there is still on hold (ADR-0012 allows no write today), so for now the list is for the person who
   does it.
8. **The latest version is read from the application's record**, through `sys_scope`, the table the
   inventory already uses: the integration user may not read `sys_store_app` itself. If the instance
   does not show the version, the command says so. It never reports "nothing to update" for something
   it could not read.

**Removed:** `apps install --upgrade`, the install's step per upgraded application, and the text that
went with them.

## Consequences

- The first install on an instance takes longer, by the time its updates take (pdi15: 344 applications
  in 51 minutes, in four batches), and the instance is slow meanwhile.
- **During a large batch the instance may answer nothing for minutes** (pdi15: about six, near the end
  of 199 applications). Reading the progress changes nothing, so snagentic keeps asking for 15 minutes
  before it says it does not know how the batch ended.
- Every later install moves what came out since. That is the purpose; `--keep-apps` is the way out.
- **An update can change what a client's people see.** The plan puts major versions first, for the
  administrator to read their release notes. snagentic does not show those notes.
- **An update can bring a fault of ServiceNow's own.** Admin Center 6.5.4 (pdi15, 2026-12-29) hid
  every item of the application menu that has no query, 2,566 of 3,590, from administrators too.
  Nothing reported it. An install saw it only because it reads back every record it delivers, and one
  of them was such an item. After a large batch, look at the menu, the portal and the workspaces, and
  run the test suites, before people work on the instance.
- **An update can make ServiceNow install more by itself.** Setup Hub Common 7.0.2 (`sn_ia_common`)
  brings the job *Zero Touch Install Entitled Resources*. Every 6 hours, on non-production instances
  only, it installs applications the licence includes and ServiceNow marked for it. On pdi15
  (2026-12-29) it added Impact, Cloud Cost Management, Portfolio Planning and Strategic Planning within
  eight hours of the update. Tests running there stood still for 27 minutes during one of them, and
  the server had gone down during another; the cause of that is not proven. No plan of ours lists
  these applications. The plan and `apps update` warn before an update crosses that version, and an
  install approved by limits stops and asks (ADR-0082): no limit covers it. ServiceNow's way out is the property `sn_ia_common.zti_completed` set to `true`, or the
  job deactivated. snagentic changes neither: whether a client wants the applications they pay for is
  theirs to decide, before the update.
- Undoing is ServiceNow's, not snagentic's: the batch plan keeps a rollback for some days (10 by
  default). It takes back all the applications of that batch together. After later work on the
  instance, a follow-up fix is usually the better way.
- ServiceNow refreshes "latest version" from its store by a daily job, so a version published today may
  show tomorrow.
- Instance load: a plan reads one more list. The update itself is one request, followed every 15 s.
- The platform's own patch is not a store application, and is not part of this.

## Alternatives considered

- **Keep ADR-0070 and raise every `minVersion` at each pack release.** Hundreds of applications no
  module names decide how the portal and the workspaces look.
- **Turn on ServiceNow's automatic updating.** It covers the applications ServiceNow manages, not the
  ones a pack builds on, and updates at a moment nobody chose.
- **One request per application, as before.** 344 requests in an order we would have to work out, with
  344 things to undo.
- **Update by default only on a new instance.** The install cannot tell a new instance from an old one
  safely, and the old one is where versions drift.
