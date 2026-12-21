# 017. The local console, phase 2, second part (every instance): plan

- Status: built (2026-12-20), not released. Asked for by the product owner on 2026-12-20, after
  a connection from the page stopped and its workspace could not be found again: "a ui that
  helps you manage all the instances, understand where it is each instance, and switch to the
  instance when it is selected […] otherwise we are making this too complex for new joiners".
- Decision: ADR-0071 (decisions 2 to 4; item 7: "the workspaces are the folders under one root
  (default `~/snagentic`), found by their manifest; no file lists them")
- Before it: `phase-2-connect-an-instance.md`

## 1. Goal

A person starts the console from any folder and sees every instance they have: its address,
the user it signs in as, the folder it is kept in, and whether it is connected. Choosing one
moves the page to it. One whose connection stopped is continued from the list, without typing
its answers again.

## 2. What was missing

- The page worked in one workspace and named no other. A workspace made from the page was
  found again only by starting the console in its folder, which the person had never seen.
- Nothing said that a connection was unfinished: the page showed "This workspace has no
  accelerator" for an instance whose first read had stopped.
- Continuing meant typing the address, the name and the user again.

## 3. What is built

| Part | Where | What |
|---|---|---|
| W1 | `core/workspace` | `findWorkspaces(folder, store, also)`: the folders of one folder that hold a manifest, and the workspace a command is in. One with another layout is named with the reason. Port: `WorkspaceStore.childrenOf`. |
| W2 | `core/sync` | `instanceProgress`: the phase of a mirror and whether the instance is connected, from the pull state and git's refs. Port: `MirrorInspector.pending`. It reads no file of the working tree. |
| W3 | registry | `workspaces` (read-only, no instance, `mcp: false`): the folder, each workspace, each instance with its profile, phase, last read and `ready`. A CLI command too (ADR-0071, item 7). |
| W4 | registry | `SNAGENTIC_WORKSPACES_DIR`: the folder that holds the workspaces when it is not `~/snagentic`. `init` and `onboard` put a new workspace there. |
| W5 | page | **Your instances**: the list, **Open**, **Continue connecting**, **All instances**, **Connect an instance**. Started outside a workspace the page opens on it. |

## 4. Decisions

1. **Connected** means a first read finished and reached the workspace once: what `onboard`
   does (ADR-0056). A later read that waits or that stopped does not undo it; `status` says
   that, and the list does not. The use case says it (`ready`); the page does not derive it.
2. **The list reads no working tree.** The first version used `instanceStatus`, which lists
   local changes: 20 seconds for four large workspaces on the owner's computer. With
   `instanceProgress` the same list takes 0.6 seconds.
3. **One folder, set by an environment variable.** ADR-0071 says one root and no file that
   lists workspaces; it does not say how the root is changed. An environment variable needs no
   state, serves the CLI and the console alike, and a new joiner sets nothing.
4. **The workspace a command is in is listed too**, wherever it is, so a console started in a
   workspace kept elsewhere still shows it.
5. **Going back to the list leaves the workspace.** The page then works where the console was
   started, and the console says which workspace that is, so "Connect an instance" from the
   list says truthfully where the new instance goes.
6. **A test or production instance is acknowledged as read-only again** when its connection is
   continued: the form is filled from the profile, and the person ticks the box. The page never
   acknowledges for them (ADR-0012).
7. **The page words the phase; it decides nothing.** Which instance is connected, and where
   workspaces are kept, are in the use case's output.

## 5. Checked

- Unit tests: core (`findWorkspaces`, `instanceProgress`), adapters (the folder listing, the
  git refs), the use case against real folders with fake mirrors, the page's flow and views.
- In Chrome, from source, on the owner's computer (read-only): the list with the default
  folder and with `SNAGENTIC_WORKSPACES_DIR` naming the owner's `spaces` folder; **Open**, then
  the workspace's page; **All instances** back; **Continue connecting** on a scratch instance
  that was never read, with the form filled from its profile.

## 6. Open

- **A running read is listed as stopped.** While a first read runs, the list says "its first
  read stopped part way": the checkpoint cannot tell the two apart. The instance's lock can.
- **Two workspaces of one instance look alike** in the list but for their folder (the owner
  has three of `pdi15`).
- **One console per person** (ADR-0071, decision 4), the shortcut, fetching a pack and retiring
  a profile: the rest of phase 2.
- **A workspace made from the page still has no accelerator** until its `snagentic.yaml` names
  the packs' folder (ADR-0071, open item 1).
